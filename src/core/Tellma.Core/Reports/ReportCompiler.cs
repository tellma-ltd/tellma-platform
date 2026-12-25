// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Crud.Query;
using Tellma.Core.Data.Queries;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §8.3 steps 4–5 and §8.4: the compiler turns a definition document into its kind's
    // statement without touching the database. Planning composes the statement's text from the
    // terms (§8.4's table, the identity columns, the ordering in the active slot, the totals'
    // measures); a plan is cached (§8.10) and every run adds its viewer's filter, page and arguments.
    // Save's compile check (§3.4 rules 5, 6 and 10) compiles the first page's statement with every
    // parameter declared and none omitted, and reports what the engine finds at the document's
    // members. A document the engine cannot read term by term — an expression that is not exactly
    // one item — is refused while planning, so its neighbours' problems are still reported.
    /// <summary>Plans a report's statement from its definition document, and checks that it compiles.</summary>
    /// <param name="engine">The query language engine.</param>
    /// <param name="schemas">The query schemas, one per multilingual shape.</param>
    /// <param name="stacks">The stack registry, which says which roots serve queries and how a child root reaches its owner.</param>
    /// <param name="surfaces">The query surfaces, whose default ordering a list without one takes.</param>
    /// <param name="displayNames">The display names' renderer, whose columns a navigation selects.</param>
    /// <param name="enums">The composition's named enums, which resolving a column key reads.</param>
    /// <param name="options">The reports' options: the default page and the caps a chart and a pivot probe.</param>
    internal sealed partial class ReportCompiler(
        QueryexEngine engine,
        QueryexSchemaProvider schemas,
        IStackRegistry stacks,
        QuerySurfaces surfaces,
        IDisplayNames displayNames,
        NamedEnums enums,
        IOptions<ReportsOptions> options)
    {
        /// <summary>The engine's code of a list where one value is expected.</summary>
        internal const string ListNotPermitted = "QX2009";

        /// <summary>The engine's code of a parameter no declaration names.</summary>
        internal const string UndeclaredParameter = "QX3007";

        /// <summary>The engine's code of a measure that does not aggregate.</summary>
        internal const string MeasureMustAggregate = "QX4011";

        /// <summary>The engine's code of a text longer than its call site's ceiling.</summary>
        internal const string MaxInputLength = "QX5001";

        /// <summary>The engine's code of a text of more tokens than its call site's ceiling.</summary>
        internal const string MaxTokens = "QX5002";

        /// <summary>The engine's codes of a call site's ceilings: length, tokens, depth, typed nodes, list items, joins and parameters.</summary>
        private static readonly string[] Ceilings = [MaxInputLength, MaxTokens, "QX5003", "QX5004", "QX5005", "QX5006", "QX5007"];

        /// <summary>The query language engine.</summary>
        private readonly QueryexEngine _engine = engine ?? throw new ArgumentNullException(nameof(engine));

        /// <summary>The query schemas.</summary>
        private readonly QueryexSchemaProvider _schemas = schemas ?? throw new ArgumentNullException(nameof(schemas));

        /// <summary>The stack registry.</summary>
        private readonly IStackRegistry _stacks = stacks ?? throw new ArgumentNullException(nameof(stacks));

        /// <summary>The query surfaces.</summary>
        private readonly QuerySurfaces _surfaces = surfaces ?? throw new ArgumentNullException(nameof(surfaces));

        /// <summary>The display names' renderer.</summary>
        private readonly IDisplayNames _displayNames = displayNames ?? throw new ArgumentNullException(nameof(displayNames));

        /// <summary>The named enums.</summary>
        private readonly NamedEnums _enums = enums ?? throw new ArgumentNullException(nameof(enums));

        /// <summary>The reports' options.</summary>
        private readonly IOptions<ReportsOptions> _options = options ?? throw new ArgumentNullException(nameof(options));

        /// <summary>Plans a document's statement.</summary>
        /// <param name="request">The document, its root and kind, the tenant's shape, the active content slot and the document's Queryex version.</param>
        /// <returns>
        ///     The plan, and the problems planning found. A plan with problems leaves out the terms
        ///     at fault and must not run; the plan is null when nothing of the statement could be planned.
        /// </returns>
        /// <exception cref="ArgumentOutOfRangeException">The content slot is not 1, 2 or 3.</exception>
        public ReportPlanning Plan(ReportPlanRequest request)
        {
            ArgumentNullException.ThrowIfNull(request);
            ArgumentOutOfRangeException.ThrowIfLessThan(request.ContentSlot, 1);
            ArgumentOutOfRangeException.ThrowIfGreaterThan(request.ContentSlot, 3);
            return new Planner(this, _schemas.Map(request.Shape), request).Run();
        }

        /// <summary>
        ///     Save's compile check of a plan: each term fits its role, and the first page's statement
        ///     compiles under the report profile with every parameter declared and none omitted.
        /// </summary>
        /// <param name="plan">The plan, with no planning problem left out of it but the terms at fault.</param>
        /// <param name="schema">The schema of the tenant's shape, the plan's root among its entities.</param>
        /// <param name="parameters">Every parameter the document references whose type is known, nullable.</param>
        /// <param name="untyped">The referenced parameters whose type is not known, already reported, whose uses are not reported again.</param>
        /// <returns>The problems, each once.</returns>
        public IReadOnlyList<ReportProblem> Check(
            ReportPlan plan,
            QueryexSchema schema,
            IReadOnlyList<QueryexParameterDeclaration> parameters,
            IReadOnlyCollection<string> untyped)
        {
            ArgumentNullException.ThrowIfNull(plan);
            ArgumentNullException.ThrowIfNull(schema);
            ArgumentNullException.ThrowIfNull(parameters);
            ArgumentNullException.ThrowIfNull(untyped);
            List<ReportProblem> problems = [];
            bool Reported(QueryexDiagnostic diagnostic)
            {
                // A use of a parameter whose type is not known is that parameter's problem, reported with it;
                // when a ceiling stopped discovery, which parameters are referenced is not known, and the ceiling is the problem.
                return diagnostic.Code != UndeclaredParameter
                    || (plan.ReadInFull && !diagnostic.Arguments.Any(argument => argument.Key == "name" && untyped.Contains(argument.Value.TrimStart('@'), StringComparer.OrdinalIgnoreCase)));
            }

            // --- Rule 6: a dimension and an attribute group, so each is a row-level value (QX4002) ---
            foreach (ReportPlannedTerm term in plan.Terms)
            {
                if (term is { Role: ReportTermRole.Dimension or ReportTermRole.Attribute, Expression: string text })
                {
                    QueryexResult<ValidatedExpression> result = _engine.Validate(text, new ValidationOptions
                    {
                        Schema = schema,
                        Root = plan.Root,
                        Mode = QueryexMode.Value,
                        QueryexVersion = plan.QueryexVersion,
                        Parameters = parameters,
                        Limits = QueryexProfiles.ReportLimits,
                    });
                    problems.AddRange(result.Diagnostics.Where(Reported).Select(diagnostic => ReportPlan.Invalid(diagnostic, term.Member, diagnostic.Span)));
                }
            }

            // --- Rule 6: a chart's measure aggregates; a summary's and a pivot's are checked as the statement's measures ---
            foreach (ReportPlannedTerm term in plan.Terms)
            {
                if (plan.Kind == ReportKind.Chart && term is { Role: ReportTermRole.Measure, Aggregates: false })
                {
                    problems.Add(ReportPlan.Invalid(new QueryexDiagnostic(MeasureMustAggregate, new QueryexSpan(0, term.Text.Length), null, []), term.Member, new QueryexSpan(0, term.Text.Length)));
                }
            }

            // --- Rule 5: the first page as a run compiles it, a summary's totals' measures and probe included ---
            ReportStatement statement = plan.Statement()
                ?? throw new InvalidOperationException("The first page of a report always has a statement: a top is at least 1.");
            QueryexResult<CompiledQuery> compiled = _engine.CompileQuery(statement.Spec, new QueryCompilationOptions
            {
                Schema = schema,
                QueryexVersion = plan.QueryexVersion,
                ContentSlot = plan.ContentSlot,
                Parameters = parameters,
                Limits = QueryexProfiles.ReportLimits,
            });

            // A measure's problem replaces the select's at the same member and span: the measures'
            // rule (QX4011) is the one that names what a totals row needs (spec 0010 §F.14).
            List<(ReportProblem Problem, bool Measure)> located = [.. compiled.Diagnostics
                .Where(Reported)
                .Select(diagnostic => (statement.Problem(diagnostic), diagnostic.Location?.StartsWith("Measures", StringComparison.Ordinal) == true))];
            problems.AddRange(located
                .Where(entry => entry.Measure || !located.Any(other => other.Measure && SameSite(other.Problem, entry.Problem)))
                .Select(static entry => entry.Problem));

            // --- A select item no page can carry, refused at its term as a query's select item is ---
            if (compiled.Value is CompiledQuery selected)
            {
                problems.AddRange(Unselectable(statement, selected));
            }

            // --- A pivot's member statements, as a run compiles them; a member already at fault is not reported again ---
            foreach (ReportMemberPlan members in plan.Members)
            {
                QueryexResult<CompiledQuery> tree = _engine.CompileQuery(members.Spec, new QueryCompilationOptions
                {
                    Schema = schema,
                    QueryexVersion = plan.QueryexVersion,
                    ContentSlot = plan.ContentSlot,
                    Parameters = parameters,
                    Limits = QueryexProfiles.ReportLimits,
                });
                ReportProblem[] found = [.. tree.Diagnostics.Where(Reported).Select(members.Problem), .. tree.Value is CompiledQuery read ? Unselectable(members, read) : []];
                problems.AddRange(found.Where(problem => !problems.Any(seen => seen.Pointer == problem.Pointer)));
            }

            // --- Rule 6: a summary has a grouping key or a measure; constants alone list nothing. A term left out reported its own problem ---
            if (plan.Kind == ReportKind.Summary && plan.Complete && compiled.Value is CompiledQuery query)
            {
                bool grouped = plan.Terms.Any(term => term.Aggregates || term.Ordinals.Any(ordinal => ordinal < query.Columns.Count && query.Columns[ordinal].IsGroupingKey));
                if (!grouped)
                {
                    problems.Add(ReportProblem.Of(ReportValidationCodes.TermCount, "/summary/columns", ("count", 0), ("min", 1), ("max", ReportValidator.MaxSummaryColumns)));
                }
            }

            return Distinct(problems);
        }

        /// <summary>
        ///     The select items of a compiled statement that no page can carry, each at the member of
        ///     the term that selects it: a geography value has no JSON encoding, so a list's column
        ///     cannot read one, as a query's select item cannot. A grouped kind never compiles one,
        ///     since a grouping key must be comparable.
        /// </summary>
        /// <param name="statement">The statement.</param>
        /// <param name="query">The statement, compiled.</param>
        /// <returns>The problems, each once; empty when every item can be carried.</returns>
        internal static IReadOnlyList<ReportProblem> Unselectable(ReportStatement statement, CompiledQuery query)
        {
            ArgumentNullException.ThrowIfNull(statement);
            ArgumentNullException.ThrowIfNull(query);
            return Distinct(QueryPlanner.Unselectable(query, statement.Spec.Select).Select(statement.Problem));
        }

        /// <summary>
        ///     The select items of a compiled member statement that no page can carry, each at the
        ///     attribute that selects it: a tree's members carry their attributes as read, so a
        ///     geography attribute has no encoding there either.
        /// </summary>
        /// <param name="members">The member statement.</param>
        /// <param name="query">The statement, compiled.</param>
        /// <returns>The problems, each once; empty when every item can be carried.</returns>
        internal static IReadOnlyList<ReportProblem> Unselectable(ReportMemberPlan members, CompiledQuery query)
        {
            ArgumentNullException.ThrowIfNull(members);
            ArgumentNullException.ThrowIfNull(query);
            return Distinct(QueryPlanner.Unselectable(query, members.Spec.Select).Select(members.Problem));
        }

        /// <summary>Whether an engine code is one of a call site's ceilings, which stop the text at fault and the ones after it.</summary>
        /// <param name="code">The code.</param>
        /// <returns>True for a ceiling's code.</returns>
        internal static bool IsCeiling(string code)
        {
            return Ceilings.Contains(code, StringComparer.Ordinal);
        }

        /// <summary>The problems, each once: the same code at the same member, with the same arguments, counts once.</summary>
        /// <param name="problems">The problems.</param>
        /// <returns>The first of each.</returns>
        internal static IReadOnlyList<ReportProblem> Distinct(IEnumerable<ReportProblem> problems)
        {
            List<ReportProblem> distinct = [];
            foreach (ReportProblem problem in problems)
            {
                if (!distinct.Any(seen => Same(seen, problem)))
                {
                    distinct.Add(problem);
                }
            }

            return distinct;
        }

        /// <summary>Whether two problems are the same: one code at one member with equal arguments.</summary>
        /// <param name="first">The first problem.</param>
        /// <param name="second">The second problem.</param>
        /// <returns>True when they are.</returns>
        internal static bool Same(ReportProblem first, ReportProblem second)
        {
            return first.Code == second.Code
                && first.Pointer == second.Pointer
                && first.Arguments.Count == second.Arguments.Count
                && first.Arguments.All(argument => second.Arguments.TryGetValue(argument.Key, out object? other) && Equals(argument.Value, other));
        }

        /// <summary>Whether two engine problems sit at the same member and span.</summary>
        /// <param name="first">The first problem.</param>
        /// <param name="second">The second problem.</param>
        /// <returns>True when they do.</returns>
        private static bool SameSite(ReportProblem first, ReportProblem second)
        {
            return first.Pointer == second.Pointer
                && Equals(first.Arguments.GetValueOrDefault("start"), second.Arguments.GetValueOrDefault("start"))
                && Equals(first.Arguments.GetValueOrDefault("length"), second.Arguments.GetValueOrDefault("length"));
        }
    }

    /// <summary>What a plan is made from.</summary>
    /// <param name="Root">The report's root, as stored.</param>
    /// <param name="Kind">The report's kind.</param>
    /// <param name="Document">The bound document.</param>
    /// <param name="Shape">The tenant's multilingual shape, which admits the text twins a term selects.</param>
    /// <param name="ContentSlot">The request's content language slot, 1 to 3, which a text or a navigation orders by.</param>
    /// <param name="QueryexVersion">The Queryex version the document's expressions are written in.</param>
    internal sealed record ReportPlanRequest(
        string Root,
        ReportKind Kind,
        ReportDocument Document,
        MultilingualShape Shape,
        int ContentSlot,
        int QueryexVersion);

    /// <summary>What planning a document found.</summary>
    /// <param name="Plan">The plan; null when nothing of the statement could be planned.</param>
    /// <param name="Problems">The problems; a plan with any must not run.</param>
    internal sealed record ReportPlanning(ReportPlan? Plan, IReadOnlyList<ReportProblem> Problems);
}
