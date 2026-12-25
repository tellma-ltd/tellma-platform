// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>One document's parameter inference and compile check.</summary>
    internal sealed partial class ReportValidator
    {
        /// <summary>The engine's code of a parameter whose uses demand incompatible types.</summary>
        private const string ConflictingParameterTypes = "QX3400";

        // Spec 0033 §4.2, §4.3 and §3.4 rule 5: the validator plans the statement a run compiles,
        // reads what its clauses reference through one discovery, and types each parameter from
        // its uses. A referenced parameter the list lacks is added and an unreferenced one is
        // removed when the document is stored; each default compiles as a constant item of its
        // parameter's type; and the statement compiles under the report profile with every
        // referenced parameter declared, each engine diagnostic reported at the member it is in.
        /// <summary>One document's check.</summary>
        private sealed partial class Run
        {
            /// <summary>The planned statement; null when the root, the kind block or every term is at fault.</summary>
            private ReportPlan? _plan;

            /// <summary>The engine's problems, from planning and the compile check, reported once the rules have run.</summary>
            private readonly List<ReportProblem> _expressions = [];

            /// <summary>Each referenced parameter's uses, by name ignoring case.</summary>
            private readonly Dictionary<string, ParameterUse> _uses = new(StringComparer.OrdinalIgnoreCase);

            /// <summary>Each referenced listed parameter's inferred type and entity, by index, for the stored form; a null where it states its own.</summary>
            private readonly Dictionary<int, (string? Type, string? Entity)> _filled = [];

            /// <summary>Each listed parameter's declared type, by index, when its key is valid and its type known.</summary>
            private readonly Dictionary<int, QueryexType> _types = [];

            /// <summary>The referenced parameters the list lacks, in order of first use, as the stored form adds them.</summary>
            private readonly List<ReportParameter> _added = [];

            /// <summary>The pointers of the attributes refused for a type with no order, whose aggregate the engine refuses as well.</summary>
            private readonly HashSet<string> _unorderable = new(StringComparer.Ordinal);

            /// <summary>The Queryex version the document is checked and stored under.</summary>
            public int QueryexVersion { get; private set; } = QueryexLanguage.Version;

            /// <summary>
            ///     Plans the statement and reads what it references. The version is the stored one
            ///     when the stored form's expressions are the ones before the save, else the current one;
            ///     a stored one this engine does not compile refuses the save and plans nothing.
            /// </summary>
            private void Plan()
            {
                ReportPlanning? planning = _root is null ? null : Planned(QueryexLanguage.Version);
                if (StoredVersion(planning?.Plan) is not int version)
                {
                    // Spec 0033 §2.1 keeps the stored version; compiling its text under another would change what it means.
                    QueryexVersion = before!.Value.QueryexVersion;
                    Add(ReportValidationCodes.QueryexVersionUnsupported, string.Empty, ("version", QueryexVersion));
                    return;
                }

                QueryexVersion = version;
                if (planning is not null && QueryexVersion != QueryexLanguage.Version)
                {
                    planning = Planned(QueryexVersion);
                }

                // Planning's own refusals repeat the rules'; only what the engine found in an expression is new.
                _plan = planning?.Plan;
                _expressions.AddRange(planning?.Problems.Where(static problem => problem.Code == ReportValidationCodes.InvalidExpression) ?? []);
                foreach (ParameterUse use in _plan?.Discovery.Parameters ?? [])
                {
                    _ = _uses.TryAdd(use.Name, use);
                }
            }

            /// <summary>Plans the document under a Queryex version.</summary>
            /// <param name="version">The version.</param>
            /// <returns>What planning found.</returns>
            private ReportPlanning Planned(int version)
            {
                // The content slot only chooses which twin orders a text, which compiles alike in every slot.
                return validator._compiler.Plan(new ReportPlanRequest(rootName, kind, Document, map.Shape, ContentSlot: 1, version));
            }

            /// <summary>
            ///     The version the document is stored under: the stored one when no expression of its
            ///     stored form changed, else the current one.
            /// </summary>
            /// <param name="plan">The plan under the current version, whose discovery says which parameters stay; null when there is none.</param>
            /// <returns>The version; null when no expression changed and this engine does not compile the stored one.</returns>
            private int? StoredVersion(ReportPlan? plan)
            {
                if (before is not (ReportDocument stored, int version))
                {
                    return QueryexLanguage.Version;
                }

                // The stored form's expressions: the bare paths rewritten, and the defaults of the parameters that stay.
                ReportDocument written = Rewritten(Document);
                if (plan is not null && written.Parameters is IReadOnlyList<ReportParameter> parameters)
                {
                    written = written with
                    {
                        Parameters = [.. parameters.Where(parameter => parameter?.Key is string key
                            && plan.Discovery.Parameters.Any(use => string.Equals(use.Name, key, StringComparison.OrdinalIgnoreCase)))],
                    };
                }

                return KeptVersion(version, SameExpressions(stored, written), QueryexLanguage.Version, QueryexLanguage.IsSupported);
            }

            /// <summary>A parameter's uses, by its key ignoring case.</summary>
            /// <param name="key">The key.</param>
            /// <returns>The uses; null when no expression references it.</returns>
            private ParameterUse? Use(string key)
            {
                return _uses.GetValueOrDefault(key);
            }

            /// <summary>
            ///     A listed parameter's type, as the expressions see it: the
            ///     stated one, else the inferred one; none when a stated one contradicts its uses.
            /// </summary>
            /// <param name="parameter">The parameter.</param>
            /// <param name="use">Its uses; null when no expression references it.</param>
            /// <param name="stated">Its stated type; null when it states none or misspells it.</param>
            /// <param name="pointer">Its pointer.</param>
            /// <returns>The type to declare it with; null when it is not known.</returns>
            private QueryexType? InferType(ReportParameter parameter, ParameterUse? use, QueryexType? stated, string pointer)
            {
                // Unreferenced, or nothing planned: as stated.
                if (use is null)
                {
                    return stated;
                }

                QueryexType? inferred = Inferred(use);
                if (parameter.Type is null)
                {
                    // Unconstrained is the author's to decide; conflicting is the engine's QX3400.
                    if (inferred is null && use.Conflicts.Count == 0)
                    {
                        Add(ReportValidationCodes.ParameterTypeRequired, pointer, ("key", parameter.Key));
                    }

                    return inferred;
                }

                if (stated is QueryexType type && inferred is QueryexType solved && type != solved)
                {
                    Add(ReportValidationCodes.ParameterTypeIncompatible, pointer + "/type", ("key", parameter.Key), ("type", Spelling(type)), ("inferred", Spelling(solved)));
                    return null;
                }

                return stated;
            }

            /// <summary>The type a parameter's uses infer, when it is one a parameter may have.</summary>
            /// <param name="use">The uses.</param>
            /// <returns>The type; null when the uses leave it unconstrained, conflict, or infer a type no parameter has.</returns>
            private static QueryexType? Inferred(ParameterUse use)
            {
                return use.InferredType is QueryexType type && ParameterTypes.Any(entry => entry.Type == type) ? type : null;
            }

            /// <summary>
            ///     The entity a parameter's uses imply: the one whose key the path it is
            ///     compared with ends at, or whose key that path's foreign key holds.
            /// </summary>
            /// <param name="use">The uses.</param>
            /// <returns>The entity's name; null when the uses compare it with no one path, or the path ends elsewhere.</returns>
            private string? Implied(ParameterUse use)
            {
                if (_root is null || use.ComparedWith is not { Count: > 0 } segments)
                {
                    return null;
                }

                // --- The navigations to the path's owner, then its last segment: the owner's key or a foreign key ---
                EntityDescriptor owner = _root;
                foreach (string segment in segments.Take(segments.Count - 1))
                {
                    if (owner.Navigations.FirstOrDefault(navigation => string.Equals(navigation.Name, segment, StringComparison.OrdinalIgnoreCase)) is not NavigationDescriptor step)
                    {
                        return null;
                    }

                    owner = step.Target;
                }

                string last = segments[^1];
                EntityDescriptor? entity = string.Equals(owner.Key.Name, last, StringComparison.OrdinalIgnoreCase)
                    ? owner
                    : owner.Navigations.FirstOrDefault(navigation => string.Equals(navigation.ForeignKey.Name, last, StringComparison.OrdinalIgnoreCase))?.Target;
                return entity is null ? null : map.Find(entity)?.Name;
            }

            /// <summary>
            ///     The entity the stored form gives a parameter that states none: the implied one, when
            ///     the parameter is numeric, the entity may be picked from, and no display or format is
            ///     stated, which an entity's picker would refuse.
            /// </summary>
            /// <param name="parameter">The parameter; null for one the list lacks.</param>
            /// <param name="type">Its type, stated or inferred.</param>
            /// <param name="implied">The entity its uses imply; null for none.</param>
            /// <returns>The entity's name; null to store none.</returns>
            private string? InferredEntity(ReportParameter? parameter, QueryexType? type, string? implied)
            {
                return implied is not null
                    && type == QueryexType.QxNumeric
                    && parameter is null or { Entity: null, Display: null, Format: null }
                    && Pickable(implied)
                    ? implied
                    : null;
            }

            /// <summary>
            ///     The referenced parameters the list lacks, each typed by its uses; the
            ///     conflicting uses of a parameter that states no type; and the stored list's count.
            /// </summary>
            private void CheckReferences()
            {
                if (_plan is null)
                {
                    return;
                }

                IReadOnlyList<ReportParameter?> listed = Document.Parameters ?? [];
                foreach (ParameterUse use in _plan.Discovery.Parameters)
                {
                    if (listed.Any(parameter => parameter?.Key is string key && string.Equals(key, use.Name, StringComparison.OrdinalIgnoreCase)))
                    {
                        continue;
                    }

                    // --- Its problems are reported where it is first used ---
                    string pointer = use.Occurrences.Count > 0 ? _plan.Locate(use.Occurrences[0]).Pointer : string.Empty;
                    if (!ParameterKey().IsMatch(use.Name))
                    {
                        Add(ReportValidationCodes.ParameterKeyInvalid, pointer, ("key", use.Name));
                        continue;
                    }

                    QueryexType? inferred = Inferred(use);
                    if (inferred is QueryexType type)
                    {
                        _declarations.Add(new QueryexParameterDeclaration(use.Name, type, IsNotNull: false));
                    }
                    else if (use.Conflicts.Count == 0)
                    {
                        Add(ReportValidationCodes.ParameterTypeRequired, pointer, ("key", use.Name));
                    }

                    // --- Added optional, labelled with its key ---
                    _added.Add(new ReportParameter(
                        use.Name,
                        Label1: use.Name,
                        Label2: null,
                        Label3: null,
                        LabelKey: null,
                        Required: null,
                        Default: null,
                        Type: Spelling(inferred),
                        Entity: InferredEntity(null, inferred, Implied(use)),
                        Display: null,
                        Format: null));
                }

                // --- The conflicting uses of a parameter whose type is not stated (§4.2 step 3) ---
                foreach (QueryexDiagnostic diagnostic in _plan.Discovery.Diagnostics)
                {
                    if (diagnostic.Code == ConflictingParameterTypes
                        && diagnostic.Arguments.FirstOrDefault(static argument => argument.Key == "name").Value is string name
                        && !listed.Any(parameter => parameter is { Key: string key, Type: not null } && string.Equals(key, name, StringComparison.OrdinalIgnoreCase)))
                    {
                        _problems.Add(_plan.Problem(diagnostic));
                    }
                }

                // --- The stored list within the count, unless the list as written is already over it ---
                int stored = _filled.Count + _added.Count;
                if (stored > MaxParameters && listed.Count <= MaxParameters)
                {
                    Add(ReportValidationCodes.TermCount, "/parameters", ("count", stored), ("min", 0), ("max", MaxParameters));
                }
            }

            /// <summary>
            ///     Each default of a typed parameter that stays compiles as a constant item of its
            ///     parameter's type: no path, no parameter. Its problems point at the default.
            /// </summary>
            private void CheckDefaults()
            {
                if (Document.Parameters is not IReadOnlyList<ReportParameter> parameters)
                {
                    return;
                }

                // --- The defaults, in one constant statement as a run evaluates them ---
                List<(int Index, ConstantItem Item)> items = [];
                for (int index = 0; index < parameters.Count; index++)
                {
                    if (parameters[index]?.Default is string text
                        && _types.TryGetValue(index, out QueryexType type)
                        && (_plan is null || _filled.ContainsKey(index)))
                    {
                        items.Add((index, new ConstantItem(text, type)));
                    }
                }

                if (items.Count == 0)
                {
                    return;
                }

                QueryexResult<CompiledQuery> result = validator._engine.EvaluateConstant(
                    [.. items.Select(static item => item.Item)],
                    new ConstantCompilationOptions { Schema = map.Schema, QueryexVersion = QueryexVersion, Limits = QueryexProfiles.ReportLimits });

                // --- Each problem at its item's default; a ceiling of the statement as a whole at the list ---
                foreach (QueryexDiagnostic diagnostic in result.Diagnostics)
                {
                    (string pointer, QueryexSpan span) = ConstantIndex(diagnostic.Location) is int item && item < items.Count
                        ? (Child("/parameters", items[item].Index) + "/default", diagnostic.Span)
                        : ("/parameters", default);
                    _problems.Add(ReportPlan.Invalid(diagnostic, pointer, span));
                }
            }

            /// <summary>
            ///     Rule 5: the statement a run compiles, under the report profile, with every referenced
            ///     parameter whose type is known declared and none omitted; then the engine's problems,
            ///     each once and none the rules already reported.
            /// </summary>
            private void CheckCompile()
            {
                if (_plan is not null)
                {
                    QueryexParameterDeclaration[] declared = [.. _declarations.Where(declaration => _uses.ContainsKey(declaration.Name))];
                    string[] untyped = [.. _uses.Keys.Where(name => !declared.Any(declaration => string.Equals(declaration.Name, name, StringComparison.OrdinalIgnoreCase)))];
                    _expressions.AddRange(validator._compiler.Check(_plan, map.Schema, declared, untyped));
                }

                // An attribute refused for its type reports nothing more: the engine refuses the aggregate it is read as.
                foreach (ReportProblem problem in ReportCompiler.Distinct(_expressions))
                {
                    if (!_problems.Any(seen => ReportCompiler.Same(seen, problem))
                        && !_unorderable.Any(pointer => problem.Pointer.StartsWith(pointer + "/", StringComparison.Ordinal)))
                    {
                        _problems.Add(problem);
                    }
                }
            }

            /// <summary>
            ///     The parameters as the stored form lists them: each referenced one with its type in
            ///     its canonical spelling and an absent type and entity inferred, then the referenced
            ///     ones the list lacks; an unreferenced one is removed.
            /// </summary>
            /// <param name="written">The parameters as written; null for none.</param>
            /// <returns>The list; the written instance when nothing changed; null when every parameter was removed.</returns>
            private IReadOnlyList<ReportParameter>? NormalizedParameters(IReadOnlyList<ReportParameter>? written)
            {
                if (_plan is null)
                {
                    return Each(written, CanonicalType);
                }

                // --- The listed parameters that stay: no declaration can name an unreferenced one (spec 0008 §6.3) ---
                List<ReportParameter> parameters = [];
                for (int index = 0; index < (written?.Count ?? 0); index++)
                {
                    if (_filled.TryGetValue(index, out (string? Type, string? Entity) filled))
                    {
                        ReportParameter parameter = CanonicalType(written![index]);
                        parameters.Add(filled is (null, null) ? parameter : parameter with { Type = filled.Type ?? parameter.Type, Entity = filled.Entity ?? parameter.Entity });
                    }
                }

                parameters.AddRange(_added);

                // --- The written list when every parameter stayed as it was; none when every one went ---
                bool unchanged = written is null
                    ? parameters.Count == 0
                    : parameters.Count == written.Count && parameters.Select((parameter, index) => ReferenceEquals(parameter, written[index])).All(static same => same);
                return unchanged ? written : parameters.Count == 0 ? null : parameters;
            }

            /// <summary>The item index of a constant statement's diagnostic location, such as <c>Constant[2]</c>.</summary>
            /// <param name="location">The location.</param>
            /// <returns>The index; null for another location, or none.</returns>
            private static int? ConstantIndex(string? location)
            {
                const string Prefix = "Constant[";
                return location is not null
                    && location.StartsWith(Prefix, StringComparison.Ordinal)
                    && location.EndsWith(']')
                    && int.TryParse(location.AsSpan(Prefix.Length, location.Length - Prefix.Length - 1), NumberStyles.None, CultureInfo.InvariantCulture, out int index)
                    ? index
                    : null;
            }
        }
    }
}
