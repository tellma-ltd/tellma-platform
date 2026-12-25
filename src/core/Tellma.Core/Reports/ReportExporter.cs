// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Access;
using Tellma.Core.Crud.Query;
using Tellma.Core.Excel;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §12.1: an export runs the report exactly as run would, under the caller's
    // permissions and arguments. A stored or an inline report reads through IReportEngine.PagesAsync
    // up to the synchronous cap, or the background one in a job. A coded report resolves by key: a
    // platform export invokes the report action through the invoker, under the report's securable,
    // with the arguments bound into its arguments record (keys matched ignoring case, an absent key
    // leaving its member null); a custom export invokes the export action, synchronously only; a
    // report without an export refuses both routes. export/start checks what it can before it
    // queues a job (the report loads, the caller may read it, the arguments bind), so a job rarely
    // fails on what the request could have been told, and labels the job with the report's title.
    // The routes admit any member, so the source authorizes here, on both routes and again in the
    // job: a key resolves first, for every caller alike; a coded report asks for its action's own
    // securable and nothing of core.Report; a stored or an inline report asks for core.Report's Read
    // before its document is bound or its row is read, and the engine then checks the data.
    /// <summary>Runs reports' exports: synchronous, started in the background, and run in a job. Scoped.</summary>
    /// <param name="engine">The report engine, which pages stored and inline reports.</param>
    /// <param name="registry">The coded reports, by key, with their report and export actions.</param>
    /// <param name="invoker">Invokes a coded report's action under its securable.</param>
    /// <param name="access">Checks the source's securable: the reports' read, or a coded report's own.</param>
    /// <param name="unattended">Checks the same securable before a job is queued, which cannot sign in again.</param>
    /// <param name="workbooks">Writes the pages as a workbook.</param>
    /// <param name="contexts">Builds a workbook's context from the request's.</param>
    /// <param name="starts">Queues the background export.</param>
    /// <param name="reports">The reports' collaborators, whose titles render a coded report's title key.</param>
    /// <param name="accessor">The request's context: the tenant's settings and the content slot.</param>
    /// <param name="options">The exports' limits.</param>
    internal sealed class ReportExporter(
        ReportEngine engine,
        CodedReportRegistry registry,
        IApiActionInvoker invoker,
        IAccessEvaluator access,
        UnattendedWork unattended,
        ReportWorkbooks workbooks,
        ExcelContextFactory contexts,
        ExcelJobStarts starts,
        ReportServiceDependencies reports,
        IRequestContextAccessor accessor,
        IOptions<ExcelOptions> options)
    {
        /// <summary>The route a synchronous refusal past the cap names.</summary>
        public const string Remedy = "export/start";

        /// <summary>The resource key of a report export's job label.</summary>
        public const string JobLabel = "Core_Job_ExportReport";

        /// <summary>The label's argument holding the report's title.</summary>
        public const string TitleArgument = "title";

        /// <summary>The member a request's arguments sit under, which an argument's refusal names.</summary>
        private const string ArgumentsProperty = nameof(ReportExportRequest.Arguments);

        /// <summary>What a stored or an inline report's export requires before the report is loaded.</summary>
        private static readonly SecurableRef ReadReports = new(CoreResources.Report, AccessActions.Read);

        /// <summary>The report engine.</summary>
        private readonly ReportEngine _engine = engine ?? throw new ArgumentNullException(nameof(engine));

        /// <summary>The coded reports.</summary>
        private readonly CodedReportRegistry _registry = registry ?? throw new ArgumentNullException(nameof(registry));

        /// <summary>The action invoker.</summary>
        private readonly IApiActionInvoker _invoker = invoker ?? throw new ArgumentNullException(nameof(invoker));

        /// <summary>The caller's access decisions.</summary>
        private readonly IAccessEvaluator _access = access ?? throw new ArgumentNullException(nameof(access));

        /// <summary>Checks the grant of work a job runs as the caller.</summary>
        private readonly UnattendedWork _unattended = unattended ?? throw new ArgumentNullException(nameof(unattended));

        /// <summary>The workbook writer.</summary>
        private readonly ReportWorkbooks _workbooks = workbooks ?? throw new ArgumentNullException(nameof(workbooks));

        /// <summary>The workbooks' contexts.</summary>
        private readonly ExcelContextFactory _contexts = contexts ?? throw new ArgumentNullException(nameof(contexts));

        /// <summary>The background jobs' starts.</summary>
        private readonly ExcelJobStarts _starts = starts ?? throw new ArgumentNullException(nameof(starts));

        /// <summary>The renderer of titles.</summary>
        private readonly ReportTitles _titles = (reports ?? throw new ArgumentNullException(nameof(reports))).Titles;

        /// <summary>The request's context.</summary>
        private readonly IRequestContextAccessor _accessor = accessor ?? throw new ArgumentNullException(nameof(accessor));

        /// <summary>The exports' limits.</summary>
        private readonly ExcelOptions _options = (options ?? throw new ArgumentNullException(nameof(options))).Value;

        /// <summary>The background cap: the most rows a job writes, within one worksheet.</summary>
        private int BackgroundCap => Math.Min(_options.MaxExportRows, ExcelOptions.MaxWorksheetDataRows);

        /// <summary>Exports a report synchronously.</summary>
        /// <param name="request">The report and its arguments.</param>
        /// <param name="cancellationToken">Stops the export.</param>
        /// <returns>The workbook.</returns>
        /// <exception cref="BadRequestException">The request names no report or more than one, an unknown key, or a coded report without an export.</exception>
        /// <exception cref="ForbiddenException">The caller holds no grant to read reports, for a stored or an inline one, or none on a coded report's securable.</exception>
        /// <exception cref="LimitExceededException">The rows exceed the synchronous cap, or a pivot's sheet a worksheet.</exception>
        public async Task<ExportOutcome> ExportAsync(ReportExportRequest request, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(request);
            int cap = _options.MaxSynchronousExportRows;
            string? remedy = cap < BackgroundCap ? Remedy : null;
            ReportWorkbookRun run = new(_contexts.Create(), cap, remedy, ReportMetrics.SyncMode, Title: null, Progress: null);

            // --- A coded report: its own export action, or the platform's over its one page ---
            if (Coded(request) is CodedReportDescriptor coded)
            {
                return coded.Export switch
                {
                    CodedReportExport.Custom => await CustomAsync(coded, request.Arguments, cancellationToken).ConfigureAwait(false),
                    CodedReportExport.Platform => await _workbooks.WriteAsync(CodedPageAsync(coded, request.Arguments, cancellationToken), run, cancellationToken).ConfigureAwait(false),
                    CodedReportExport.None => throw NoExport(coded),
                    _ => throw NoExport(coded),
                };
            }

            // --- A stored or an inline report, once the caller may read reports, page by page within the cap ---
            await RequireAsync(ReadReports, cancellationToken).ConfigureAwait(false);
            return await _workbooks.WriteAsync(_engine.PagesAsync(Source(request), request.Arguments, cap, cancellationToken), run, cancellationToken).ConfigureAwait(false);
        }

        /// <summary>
        ///     Starts a report's background export: checks the report loads, the caller may read it and
        ///     its arguments bind, then queues the job, labelled with the report's title.
        /// </summary>
        /// <param name="request">The report and its arguments.</param>
        /// <param name="cancellationToken">Cancels the checks and the enqueue.</param>
        /// <returns>The queued job.</returns>
        /// <exception cref="BadRequestException">
        ///     The request names no report or more than one, an unknown key, or a coded report whose
        ///     export is its own or none; or the arguments name a parameter twice in two cases.
        /// </exception>
        /// <exception cref="ValidationException">
        ///     A required argument is missing, or an argument does not convert, at <c>arguments.&lt;key&gt;</c>;
        ///     or the report reads under a sensitive securable, so it exports only while the caller waits.
        /// </exception>
        /// <exception cref="ForbiddenException">The caller holds no grant to read reports, for a stored or an inline one, or none on a coded report's securable.</exception>
        public async Task<JobAccepted> StartAsync(ReportExportRequest request, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(request);
            string title;
            IEnumerable<SecurableRef> pairs;
            if (Coded(request) is CodedReportDescriptor coded)
            {
                // --- A coded report: the platform's export only; a custom export is synchronous ---
                if (coded.Export == CodedReportExport.Custom)
                {
                    throw new BadRequestException(
                        $"The coded report '{coded.Key}' exports through its own action, which runs only synchronously; export it through export.",
                        Arguments(coded.Key));
                }

                if (coded.Export != CodedReportExport.Platform)
                {
                    throw NoExport(coded);
                }

                ApiActionDescriptor action = ActionOf(coded);
                SecurableRef securable = new(coded.Securable.Resource, coded.Securable.Action);
                await _unattended.RequireGrantAsync(securable, cancellationToken).ConfigureAwait(false);
                _ = Bind(coded, action, request.Arguments);
                RequestContext context = _accessor.Current;
                pairs = [securable];
                title = _titles.Keyed(coded.TitleKey, context.TenantSettings, ContentSlots.Of(context) - 1);
            }
            else
            {
                // --- A stored or an inline report: once the caller may read reports, loaded, and its root's read checked ---
                await _unattended.RequireGrantAsync(ReadReports, cancellationToken).ConfigureAwait(false);
                ReportSource source = Source(request);
                (ReportKind kind, string? described, IReadOnlyList<string> reads) = await _engine.DescribeAsync(source, request.Arguments, cancellationToken).ConfigureAwait(false);
                title = described ?? (source is ReportSource.Inline inline ? inline.Title ?? inline.Root : kind.ToString());
                pairs = reads.Select(static entity => new SecurableRef(entity, AccessActions.Read)).Prepend(ReadReports);
            }

            ReportExportJobArguments arguments = new(CoreResources.Report, _starts.Culture, request);
            JobMessage label = new(JobLabel, new Dictionary<string, object?>(StringComparer.Ordinal) { [TitleArgument] = title });
            return await _starts.ExportAsync(arguments, pairs, label, cancellationToken).ConfigureAwait(false);
        }

        /// <summary>Runs a report's export in its background job, as its requester, under the job's localization.</summary>
        /// <param name="request">The report and its arguments, as the start received them.</param>
        /// <param name="run">The job's context and progress.</param>
        /// <param name="cancellationToken">Stops the export.</param>
        /// <returns>The workbook.</returns>
        /// <exception cref="BadRequestException">The report can no longer be exported in the background.</exception>
        /// <exception cref="ForbiddenException">The requester no longer holds the grant the start checked.</exception>
        /// <exception cref="LimitExceededException">The rows exceed the background cap, or a pivot's sheet a worksheet.</exception>
        public async Task<ExportOutcome> RunAsync(ReportExportRequest request, ExportRun run, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(request);
            ArgumentNullException.ThrowIfNull(run);
            int cap = BackgroundCap;
            ReportWorkbookRun export = new(run.Context, cap, Remedy: null, ReportMetrics.BackgroundMode, Title: null, run.Progress);

            // --- A coded report's platform export over its one page ---
            if (Coded(request) is CodedReportDescriptor coded)
            {
                return coded.Export == CodedReportExport.Platform
                    ? await _workbooks.WriteAsync(CodedPageAsync(coded, request.Arguments, cancellationToken), export, cancellationToken).ConfigureAwait(false)
                    : throw NoExport(coded);
            }

            // --- A stored or an inline report's pages, the reports' read checked again: it may be gone since the start ---
            await RequireAsync(ReadReports, cancellationToken).ConfigureAwait(false);
            return await _workbooks.WriteAsync(_engine.PagesAsync(Source(request), request.Arguments, cap, cancellationToken), export, cancellationToken).ConfigureAwait(false);
        }

        /// <summary>Binds a request's arguments into a coded report's arguments record.</summary>
        /// <param name="report">The report.</param>
        /// <param name="action">The action whose arguments record they bind.</param>
        /// <param name="arguments">The request's arguments; null for none.</param>
        /// <returns>The record; null for an action that takes none.</returns>
        /// <exception cref="BadRequestException">Keys that differ only in case name a parameter more than once.</exception>
        /// <exception cref="ValidationException">A required argument is missing, or an argument does not bind, each at <c>arguments.&lt;key&gt;</c>.</exception>
        internal static object? Bind(CodedReportDescriptor report, ApiActionDescriptor action, IReadOnlyDictionary<string, JsonElement>? arguments)
        {
            ArgumentNullException.ThrowIfNull(report);
            ArgumentNullException.ThrowIfNull(action);
            if (action.RequestType is not Type type)
            {
                return null;
            }

            // --- Each parameter's value: the one key that equals its key ignoring case ---
            JsonObject body = [];
            List<ValidationError> errors = [];
            foreach (CodedReportParameter parameter in report.Parameters)
            {
                KeyValuePair<string, JsonElement>[] matches = arguments is null ? [] : [.. arguments.Where(argument => string.Equals(argument.Key, parameter.Key, StringComparison.OrdinalIgnoreCase))];
                if (matches.Length > 1)
                {
                    throw new BadRequestException(
                        $"The arguments name the parameter '{parameter.Key}' more than once.",
                        new Dictionary<string, object?>(StringComparer.Ordinal) { ["parameter"] = parameter.Key });
                }

                JsonElement? value = matches.Length == 1 && matches[0].Value.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined) ? matches[0].Value : null;
                if (value is not JsonElement given)
                {
                    // An absent key leaves its member null; a required one the method does not default is refused.
                    if (parameter is { Required: true, HasDefault: false })
                    {
                        errors.Add(Error(parameter.Key, ReportValidationCodes.ArgumentRequired, ("key", parameter.Key)));
                    }

                    continue;
                }

                // --- The value converts by its parameter's type, as a run's does, then binds its member's type; else it is refused naming the parameter's type ---
                Type member = type.GetProperty(parameter.Key, BindingFlags.Public | BindingFlags.Instance)?.PropertyType ?? typeof(JsonElement);
                if (Member(parameter, member, given) is JsonNode bound)
                {
                    body[parameter.Key] = bound;
                }
                else
                {
                    errors.Add(Error(parameter.Key, ReportValidationCodes.ArgumentInvalid, ("key", parameter.Key), ("type", parameter.Type)));
                }
            }

            return errors.Count > 0 ? throw new ValidationException(errors) : body.Deserialize(type, TellmaJson.Options);
        }

        // Spec 0033 §4.3: an argument converts by the scalar grammars of its parameter's type, or
        // from its URL text, whichever route carries it. A result echoes a number as the wire's
        // decimal text, so an export that sends a run's echo back (spec 0034 §9) hands an integer
        // member "1012" rather than 1012; the member binds the converted value, written in the
        // member's own type, and a fraction or a value past the range of an integer member is refused.
        /// <summary>
        ///     One argument as its arguments record's member binds it: converted by its parameter's
        ///     type, as a run converts it, then written as the member's type.
        /// </summary>
        /// <param name="parameter">The parameter.</param>
        /// <param name="member">The member's type.</param>
        /// <param name="given">The argument, not null.</param>
        /// <returns>The member's JSON value; null when the argument does not bind.</returns>
        private static JsonNode? Member(CodedReportParameter parameter, Type member, JsonElement given)
        {
            // --- A parameter of a type the grammars know: converted, then narrowed to the member's type ---
            Type underlying = Nullable.GetUnderlyingType(member) ?? member;
            if (ReportValidator.ParameterType(parameter.Type) is (_, QueryexType declared))
            {
                return QueryArgumentValues.TryConvert(declared, given, urlText: true, out object? converted) && Narrow(converted!, underlying) is object typed
                    ? JsonSerializer.SerializeToNode(typed, underlying, TellmaJson.Options)
                    : null;
            }

            // --- Otherwise the member's own binding judges the value as it was sent ---
            try
            {
                _ = JsonSerializer.Deserialize(given, member, TellmaJson.Options);
                return JsonNode.Parse(given.GetRawText());
            }
            catch (Exception failure) when (failure is JsonException or NotSupportedException or FormatException or OverflowException or InvalidOperationException)
            {
                return null;
            }
        }

        /// <summary>A converted argument as a value of its member's type: a number narrowed to an integer member exactly, any other value as it is.</summary>
        /// <param name="value">The converted argument.</param>
        /// <param name="member">The member's type, its nullable wrapper removed.</param>
        /// <returns>The value; null when it is a fraction or out of range for an integer member, or of another type than the member's.</returns>
        private static object? Narrow(object value, Type member)
        {
            if (member.IsInstanceOfType(value))
            {
                return value;
            }

            // A number arrives as a decimal; an integer member takes it whole and within its range only.
            return value is not decimal number || decimal.Truncate(number) != number ? null : member switch
            {
                _ when member == typeof(int) && number is >= int.MinValue and <= int.MaxValue => (int)number,
                _ when member == typeof(long) && number is >= long.MinValue and <= long.MaxValue => (long)number,
                _ => null,
            };
        }

        /// <summary>A coded report's custom export: its export action invoked under the report's securable.</summary>
        /// <param name="report">The report.</param>
        /// <param name="arguments">The request's arguments.</param>
        /// <param name="cancellationToken">Stops the export.</param>
        /// <returns>The workbook the action wrote.</returns>
        private async Task<ExportOutcome> CustomAsync(CodedReportDescriptor report, IReadOnlyDictionary<string, JsonElement>? arguments, CancellationToken cancellationToken)
        {
            ApiActionDescriptor export = _registry.ExportActionOf(report.Key)
                ?? throw new InvalidOperationException($"The coded report '{report.Key}' exports through an action the registry does not hold.");
            await RequireAsync(export.Securable, cancellationToken).ConfigureAwait(false);
            object? answered = await _invoker.InvokeAsync(export, Bind(report, export, arguments), cancellationToken).ConfigureAwait(false);
            return answered as ExportOutcome ?? throw new InvalidOperationException($"The export action of the coded report '{report.Key}' answered no workbook.");
        }

        /// <summary>A coded report's one page: its action invoked under its securable, the result titled by the interceptor.</summary>
        /// <param name="report">The report.</param>
        /// <param name="arguments">The request's arguments.</param>
        /// <param name="cancellationToken">Stops the run.</param>
        /// <returns>The page.</returns>
        private async IAsyncEnumerable<ReportResult> CodedPageAsync(
            CodedReportDescriptor report,
            IReadOnlyDictionary<string, JsonElement>? arguments,
            [EnumeratorCancellation] CancellationToken cancellationToken)
        {
            ApiActionDescriptor action = ActionOf(report);
            await RequireAsync(action.Securable, cancellationToken).ConfigureAwait(false);
            object? answered = await _invoker.InvokeAsync(action, Bind(report, action, arguments), cancellationToken).ConfigureAwait(false);
            yield return answered as ReportResult ?? throw new InvalidOperationException($"The coded report '{report.Key}' answered no report result.");
        }

        // The invoker checks a coded report's action again as it runs it; this check comes before the
        // arguments bind, so a caller without the grant is refused as such, whatever they sent.
        /// <summary>Requires the caller's grant on a source's securable.</summary>
        /// <param name="securable">The securable; null for an action that has none.</param>
        /// <param name="cancellationToken">Cancels the check.</param>
        /// <returns>A task that completes when the caller holds the grant.</returns>
        /// <exception cref="ForbiddenException">The caller holds no grant on the securable.</exception>
        private async Task RequireAsync(SecurableRef? securable, CancellationToken cancellationToken)
        {
            if (securable is not null)
            {
                _ = await _access.RequireAsync(securable.Resource, securable.Action, cancellationToken).ConfigureAwait(false);
            }
        }

        /// <summary>The coded report a request names, refusing a request that names none or more than one report.</summary>
        /// <param name="request">The request.</param>
        /// <returns>The report; null for a stored or an inline one.</returns>
        /// <exception cref="BadRequestException">The request names no report, more than one, or an unknown key.</exception>
        private CodedReportDescriptor? Coded(ReportExportRequest request)
        {
            int named = (request.Id is null ? 0 : 1) + (request.Inline is null ? 0 : 1) + (request.Key is null ? 0 : 1);
            return named != 1
                ? throw new BadRequestException("Name exactly one of a stored report's id, an inline report and a coded report's key.")
                : request.Key is not string key
                ? null
                : _registry.Find(key) ?? throw new BadRequestException($"No coded report has the key '{key}'.", Arguments(key));
        }

        /// <summary>A coded report's action.</summary>
        /// <param name="report">The report.</param>
        /// <returns>The action.</returns>
        /// <exception cref="BadRequestException">The report is one a feature registered without an action, which has no platform export.</exception>
        private ApiActionDescriptor ActionOf(CodedReportDescriptor report)
        {
            return _registry.ActionOf(report.Key) ?? throw NoExport(report);
        }

        /// <summary>The stored or inline report a request names.</summary>
        /// <param name="request">The request, which names exactly one of the two.</param>
        /// <returns>The source.</returns>
        private static ReportSource Source(ReportExportRequest request)
        {
            if (request.Inline is not ReportInline inline)
            {
                return new ReportSource.Stored(request.Id!.Value, request.DashboardId);
            }

            // An inline report's name tags its run and labels its logs, cut to a title's length.
            ReportDocument document = ReportService.InlineDocument(inline);
            string? name = inline.Name is string named ? ReportTitles.Cut(named) : null;
            return new ReportSource.Inline(inline.Root, inline.Kind, document, name, inline.Title);
        }

        /// <summary>The refusal of a coded report that offers no export.</summary>
        /// <param name="report">The report.</param>
        /// <returns>The refusal.</returns>
        private static BadRequestException NoExport(CodedReportDescriptor report)
        {
            return new BadRequestException($"The coded report '{report.Key}' offers no export.", Arguments(report.Key));
        }

        /// <summary>A refusal's arguments naming a coded report's key.</summary>
        /// <param name="key">The key.</param>
        /// <returns>The arguments.</returns>
        private static Dictionary<string, object?> Arguments(string key)
        {
            return new Dictionary<string, object?>(StringComparer.Ordinal) { ["key"] = key };
        }

        /// <summary>An argument's refusal, at <c>arguments.&lt;key&gt;</c>.</summary>
        /// <param name="key">The parameter's key.</param>
        /// <param name="code">The code.</param>
        /// <param name="arguments">The code's arguments.</param>
        /// <returns>The error.</returns>
        private static ValidationError Error(string key, string code, params (string Name, object? Value)[] arguments)
        {
            return new ValidationError(
                ValidationPath.Root.Property(ArgumentsProperty).Property(key),
                code,
                arguments.ToDictionary(static argument => argument.Name, static argument => argument.Value, StringComparer.Ordinal));
        }
    }

    // Spec 0033 §12.1: the reports' service is public, so the exporter it delegates to, which is the
    // platform's own, is reached through this holder, resolved from the request's scope on first use.
    /// <summary>The reports' export routes, as the reports' service runs them. Scoped.</summary>
    public sealed class ReportExports
    {
        /// <summary>The exporter, resolved on first use.</summary>
        private readonly Lazy<ReportExporter> _exporter;

        /// <summary>Creates the holder.</summary>
        /// <param name="exporter">Resolves the exporter on first use.</param>
        internal ReportExports(Func<ReportExporter> exporter)
        {
            ArgumentNullException.ThrowIfNull(exporter);
            _exporter = new Lazy<ReportExporter>(exporter, LazyThreadSafetyMode.None);
        }

        /// <summary>The exporter.</summary>
        internal ReportExporter Exporter => _exporter.Value;
    }
}
