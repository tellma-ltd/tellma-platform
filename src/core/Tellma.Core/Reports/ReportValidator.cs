// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Data.Queries;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §3.4: the save-time check of a definition document against the tenant's schema,
    // with no database round trip. This class owns the binding, the root, the kind block, the
    // counts, the terms' paths and kinds, trees, having and top, the chart's dimensions and
    // measure, the displays and formats (§3.2, rule 11), the drill-through columns and the
    // parameters' keys, types, entities and displays (§4.5, §4.6). The parameters are typed by
    // their uses (§4.2), read from the statement the compiler plans; each default compiles as a
    // constant (§4.3); and the statement compiles as a run's would (rule 5), whose diagnostics
    // say why an expression fails. Save stores a bare-path expression as the path it is (§3.1),
    // and the parameters as the expressions use them: typed, added and removed (§4.2).
    /// <summary>Checks a stored report's definition document against the tenant's schema and normalizes it.</summary>
    /// <param name="stacks">The stack registry, which says which roots and entities serve queries.</param>
    /// <param name="schemas">The query schemas, one per multilingual shape.</param>
    /// <param name="engine">The query language engine, which types expressions and compiles defaults.</param>
    /// <param name="enums">The composition's C# enums, each under its name.</param>
    /// <param name="valueSets">The composition's value sets.</param>
    /// <param name="metadata">The entity metadata, which says which entities are top-level.</param>
    /// <param name="compiler">The report compiler, which plans the statement and checks that it compiles.</param>
    internal sealed partial class ReportValidator(
        IStackRegistry stacks,
        QueryexSchemaProvider schemas,
        QueryexEngine engine,
        NamedEnums enums,
        IValueSetRegistry valueSets,
        IEntityMetadataProvider metadata,
        ReportCompiler compiler)
    {
        /// <summary>
        ///     A parameter key's grammar as JSON Schema spells it: a letter, then up to 63 letters,
        ///     digits and underscores. ECMAScript's <c>$</c> ends the text, unlike .NET's, which
        ///     matches before a final line feed, so the validator matches with its own anchors.
        /// </summary>
        public const string ParameterKeyPattern = "^[A-Za-z][A-Za-z0-9_]{0,63}$";

        /// <summary>The most columns a list holds.</summary>
        public const int MaxListColumns = 100;

        /// <summary>The most terms a summary holds.</summary>
        public const int MaxSummaryColumns = 50;

        /// <summary>The most row dimensions a pivot holds.</summary>
        public const int MaxPivotRows = 5;

        /// <summary>The most column dimensions a pivot holds.</summary>
        public const int MaxPivotColumns = 3;

        /// <summary>The most measures a pivot holds.</summary>
        public const int MaxPivotMeasures = 20;

        /// <summary>The most drill-through columns a document lists.</summary>
        public const int MaxDrillColumns = 50;

        /// <summary>The most parameters a document declares.</summary>
        public const int MaxParameters = 20;

        /// <summary>The largest <c>top</c> of a list.</summary>
        public const int MaxListTop = 10_000;

        /// <summary>The largest <c>top</c> of a summary or a chart.</summary>
        public const int MaxGroupedTop = 1_000;

        /// <summary>The most choices an enum display lists.</summary>
        public const int MaxChoices = 100;

        /// <summary>The longest a label may be, in UTF-16 code units.</summary>
        public const int MaxLabelLength = 255;

        /// <summary>The parameter types, by their names as a document spells them.</summary>
        private static readonly IReadOnlyList<(string Name, QueryexType Type)> ParameterTypes =
        [
            ("Numeric", QueryexType.QxNumeric),
            ("String", QueryexType.QxString),
            ("Bool", QueryexType.QxBool),
            ("Date", QueryexType.QxDate),
            ("DateTime", QueryexType.QxDateTime),
            ("DateTimeOffset", QueryexType.QxDateTimeOffset),
            ("Guid", QueryexType.QxGuid),
        ];

        /// <summary>The parameter types' names, as a document spells them.</summary>
        public static IEnumerable<string> ParameterTypeNames => ParameterTypes.Select(static entry => entry.Name);

        /// <summary>The stack registry.</summary>
        private readonly IStackRegistry _stacks = stacks ?? throw new ArgumentNullException(nameof(stacks));

        /// <summary>The query schemas.</summary>
        private readonly QueryexSchemaProvider _schemas = schemas ?? throw new ArgumentNullException(nameof(schemas));

        /// <summary>The query language engine.</summary>
        private readonly QueryexEngine _engine = engine ?? throw new ArgumentNullException(nameof(engine));

        /// <summary>The named C# enums.</summary>
        private readonly NamedEnums _enums = enums ?? throw new ArgumentNullException(nameof(enums));

        /// <summary>The value sets.</summary>
        private readonly IValueSetRegistry _valueSets = valueSets ?? throw new ArgumentNullException(nameof(valueSets));

        /// <summary>The entity metadata.</summary>
        private readonly IEntityMetadataProvider _metadata = metadata ?? throw new ArgumentNullException(nameof(metadata));

        /// <summary>The report compiler.</summary>
        private readonly ReportCompiler _compiler = compiler ?? throw new ArgumentNullException(nameof(compiler));

        /// <summary>Checks a document and normalizes it.</summary>
        /// <param name="root">The report's root entity, as stored.</param>
        /// <param name="kind">The report's kind.</param>
        /// <param name="json">The document's JSON.</param>
        /// <param name="shape">The tenant's multilingual shape, whose schema the document is checked against.</param>
        /// <param name="before">
        ///     The stored document the save replaces and its Queryex version, which the document keeps
        ///     when none of its expressions changed; null for a new report.
        /// </param>
        /// <returns>
        ///     The bound document, normalized when it has no problem; its problems, the stored form
        ///     over the size limit among them; its JSON when normalizing changed it and it fits; and
        ///     the Queryex version it was checked and is stored under.
        /// </returns>
        public ReportValidation Validate(string root, ReportKind kind, string json, MultilingualShape shape, (string Json, int QueryexVersion)? before = null)
        {
            ArgumentNullException.ThrowIfNull(root);
            ArgumentNullException.ThrowIfNull(json);

            // --- The binding: a document that does not bind has that one problem ---
            if (!ReportDocuments.TryParse(json, out ReportDocument? document, out ReportProblem? problem))
            {
                return new ReportValidation(null, [problem!], null, QueryexLanguage.Version);
            }

            // --- The stored document the save replaces, when it still binds: a version is kept only for expressions it holds ---
            (ReportDocument, int)? stored = before is (string storedJson, int version) && ReportDocuments.TryParse(storedJson, out ReportDocument? old, out _)
                ? (old!, version)
                : null;

            // --- The rules, over the document as written; then its stored form ---
            Run run = new(this, _schemas.Map(shape), root, kind, document!, stored);
            run.Check();
            string? rewritten = run.Changed ? JsonSerializer.Serialize(run.Document, TellmaJson.Options) : null;

            // --- The stored form within the size limit too: its encoder escapes what the author may have written plainly ---
            int size = rewritten is null ? 0 : Encoding.UTF8.GetByteCount(rewritten);
            return size > ReportDocuments.MaxSize
                ? new ReportValidation(
                    run.Document,
                    [.. run.Problems, ReportProblem.Of(ReportValidationCodes.TooLarge, string.Empty, ("size", size), ("max", ReportDocuments.MaxSize))],
                    null,
                    run.QueryexVersion)
                : new ReportValidation(run.Document, run.Problems, rewritten, run.QueryexVersion);
        }

        /// <summary>
        ///     Checks a bound document as a run checks an inline one: every rule, against the tenant's
        ///     schema, under the current query language version; nothing is stored, so the stored
        ///     form's size is not checked.
        /// </summary>
        /// <param name="root">The report's root entity.</param>
        /// <param name="kind">The report's kind.</param>
        /// <param name="document">The bound document.</param>
        /// <param name="shape">The tenant's multilingual shape, whose schema the document is checked against.</param>
        /// <returns>The document, normalized when it has no problem; its problems; and the version it was checked under.</returns>
        public ReportValidation Validate(string root, ReportKind kind, ReportDocument document, MultilingualShape shape)
        {
            ArgumentNullException.ThrowIfNull(root);
            ArgumentNullException.ThrowIfNull(document);
            Run run = new(this, _schemas.Map(shape), root, kind, document, before: null);
            run.Check();
            return new ReportValidation(run.Document, run.Problems, Rewritten: null, run.QueryexVersion);
        }

        /// <summary>
        ///     Checks the parameters a coded report declares in code, each with its type stated and
        ///     its keys already judged: each entity names a top-level entity that serves queries,
        ///     and each display and format suits its parameter's type, as a document's parameters
        ///     are checked. Nothing references them, so no type is inferred.
        /// </summary>
        /// <param name="parameters">The parameters, each with a well-formed key, unique ignoring case, and a stated type.</param>
        /// <returns>The problems, each at its parameter's pointer, <c>/parameters/{index}</c>.</returns>
        internal IReadOnlyList<ReportProblem> CheckDeclaredParameters(IReadOnlyList<ReportParameter> parameters)
        {
            ArgumentNullException.ThrowIfNull(parameters);

            // A document of the parameters alone: no expression references them, and a parameter's
            // rules read no schema, so the root and the kind are placeholders the run never checks.
            ReportDocument document = new(1, parameters, Filter: null, List: null, Summary: null, Pivot: null, Chart: null, DrillColumns: null);
            Run run = new(this, _schemas.Map(MultilingualShape.Primary), string.Empty, ReportKind.List, document, before: null);
            run.CheckDeclaredParameters();
            return run.Problems;
        }

        /// <summary>
        ///     The Queryex version a save stores a document under: the stored one when no expression
        ///     changed, else the current one. The stored one is never stamped anew, so a version this
        ///     engine does not compile, older or newer, keeps its meaning for an engine that does.
        /// </summary>
        /// <param name="stored">The version of the stored form the save replaces; null for a new report.</param>
        /// <param name="same">Whether the save changes no expression.</param>
        /// <param name="current">The version this engine writes.</param>
        /// <param name="supported">Whether this engine compiles a version.</param>
        /// <returns>The version; null when no expression changed and this engine does not compile the stored version, which refuses the save.</returns>
        internal static int? KeptVersion(int? stored, bool same, int current, Func<int, bool> supported)
        {
            ArgumentNullException.ThrowIfNull(supported);
            return stored is not int version || !same ? current
                : supported(version) ? version
                : null;
        }

        /// <summary>
        ///     Whether a document's stored form holds the expressions of the one it replaces, in order
        ///     and spelled alike: its filter, having, term and ordering expressions and its defaults.
        /// </summary>
        /// <param name="stored">The stored document the save replaces.</param>
        /// <param name="normalized">The document as it is stored.</param>
        /// <returns>True when no expression changed, so the stored Queryex version still reads them.</returns>
        internal static bool SameExpressions(ReportDocument stored, ReportDocument normalized)
        {
            ArgumentNullException.ThrowIfNull(stored);
            ArgumentNullException.ThrowIfNull(normalized);
            return ReportDocuments.Expressions(normalized).SequenceEqual(ReportDocuments.Expressions(stored), StringComparer.Ordinal);
        }

        /// <summary>A parameter type by its name, ignoring case.</summary>
        /// <param name="name">The name.</param>
        /// <returns>The canonical name and the type; null when the name is no parameter type.</returns>
        internal static (string Name, QueryexType Type)? ParameterType(string name)
        {
            foreach ((string Name, QueryexType Type) entry in ParameterTypes)
            {
                if (string.Equals(entry.Name, name, StringComparison.OrdinalIgnoreCase))
                {
                    return entry;
                }
            }

            return null;
        }

        /// <summary>A display's wire spelling, as the document writes it.</summary>
        /// <param name="display">The display.</param>
        /// <returns>The spelling, such as <c>monthName</c>.</returns>
        internal static string? Spelling(ReportDisplay? display)
        {
            return display is null ? null : JsonSerializer.SerializeToElement(display.Value, TellmaJson.Options).GetString();
        }

        /// <summary>A query language type's name, as the wire spells it.</summary>
        /// <param name="type">The type.</param>
        /// <returns>The name, such as <c>Numeric</c>; null when the type is not known.</returns>
        internal static string? Spelling(QueryexType? type)
        {
            return type?.ToString()[2..];
        }

        /// <summary>A parameter's key: a letter, then up to 63 letters, digits and underscores.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex(@"\A[A-Za-z][A-Za-z0-9_]{0,63}\z", RegexOptions.CultureInvariant)]
        internal static partial Regex ParameterKey();

        /// <summary>A plain identifier: a path segment that a column key can hold.</summary>
        /// <returns>The pattern.</returns>
        [GeneratedRegex(@"\A[\p{L}_][\p{L}\p{Nd}_]*\z", RegexOptions.CultureInvariant)]
        private static partial Regex Identifier();
    }
}
