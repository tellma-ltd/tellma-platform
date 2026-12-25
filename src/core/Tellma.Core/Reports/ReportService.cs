// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §2: the stored reports' stack. On top of the shareable service's ownership rules it
    // fills an empty title with the default one in each content slot's tenant language, derives it
    // again when the root or the kind changes under a slot that still holds the old default, binds
    // the definition document strictly, stamps the query language version its expressions were
    // written in, keeps the seeds' codes to the seeds (§13), and refuses to delete a report a
    // dashboard's widget shows (§5.6). The document is checked against the tenant's schema (§3.4),
    // and stored with a bare-path expression as its path (§3.1). The three sharing actions delegate to the shareable's
    // commands (§5.4); the audience delegates to the audience resolver (§6); a run delegates to the
    // report engine (§8); an export, of a stored, inline or coded report, to the exporter (§12.1).
    /// <summary>
    ///     The stored reports' stack service: default titles, the document's check and version,
    ///     reserved codes, the sharing actions, the audience, the run and the exports.
    /// </summary>
    /// <param name="factory">The pipeline factory the scope resolves.</param>
    /// <param name="commands">The reports' sharing commands.</param>
    /// <param name="dashboards">The read-through into dashboards, which says which reports a widget shows.</param>
    /// <param name="audiences">The audience resolver, which says who sees a report and why.</param>
    /// <param name="engine">The report engine, which runs stored and inline reports.</param>
    /// <param name="dependencies">The platform's collaborators of the service.</param>
    /// <param name="exports">The exports' routes, which export stored, inline and coded reports.</param>
    /// <exception cref="ArgumentNullException">An argument is null.</exception>
    public class ReportService(
        IEntityPipelineFactory factory,
        IShareCommands<Report> commands,
        IDashboardReadThrough dashboards,
        IAudienceResolver audiences,
        IReportEngine engine,
        ReportServiceDependencies dependencies,
        ReportExports exports)
        : ShareableService<Report, ReportShare>(factory, commands)
    {
        /// <summary>The name of the action that runs a stored or an inline report, the one action besides the coded reports' that answers a report result.</summary>
        internal const string RunAction = "run";

        /// <summary>The property of a delete's targets, under which a target's error sits.</summary>
        private const string IdsProperty = "Ids";

        /// <summary>The most dashboard titles a delete's refusal names per report.</summary>
        private const int DashboardsNamed = 5;

        /// <summary>The most dashboards whose audiences see a report through them.</summary>
        private const int DashboardsThrough = 20;


        /// <summary>The read-through into dashboards.</summary>
        private readonly IDashboardReadThrough _dashboards = dashboards ?? throw new ArgumentNullException(nameof(dashboards));

        /// <summary>The platform's collaborators.</summary>
        private readonly ReportServiceDependencies _dependencies = dependencies ?? throw new ArgumentNullException(nameof(dependencies));

        /// <summary>The audience resolver.</summary>
        private readonly IAudienceResolver _audiences = audiences ?? throw new ArgumentNullException(nameof(audiences));

        /// <summary>The report engine.</summary>
        private readonly IReportEngine _engine = engine ?? throw new ArgumentNullException(nameof(engine));

        /// <summary>The exports' routes.</summary>
        private readonly ReportExports _exports = exports ?? throw new ArgumentNullException(nameof(exports));

        /// <summary>Shares reports with users: merges each user grant into every target and notifies each newly granted user.</summary>
        /// <param name="context">The action's context.</param>
        /// <param name="arguments">The user grants to set and the users whose grants to remove.</param>
        /// <returns>A task that completes when the writes are composed.</returns>
        [EntityAction(ShareableNames.ShareAction, Action = "Share", Description = "Shares reports with users.")]
        public Task ShareAsync(ActionContext<Report, int> context, ShareArguments arguments)
        {
            return Commands.ShareAsync(context, arguments);
        }

        /// <summary>Shares reports with roles or everyone: merges each role grant, and the Everyone grant, into every target.</summary>
        /// <param name="context">The action's context.</param>
        /// <param name="arguments">The role grants to set, the roles whose grants to remove, and the Everyone grant's fate.</param>
        /// <returns>A task that completes when the writes are composed.</returns>
        [EntityAction(ShareableNames.PublishAction, Action = "Publish", Description = "Shares reports with roles or everyone.")]
        public Task PublishAsync(ActionContext<Report, int> context, PublishArguments arguments)
        {
            return Commands.PublishAsync(context, arguments);
        }

        /// <summary>Changes the owner of reports, removing the new owner's own grant.</summary>
        /// <param name="context">The action's context.</param>
        /// <param name="arguments">The new owner.</param>
        /// <returns>A task that completes when the writes are composed.</returns>
        [EntityAction(ShareableNames.TransferAction, Action = "Transfer", Description = "Changes the owner of reports.")]
        public Task TransferAsync(ActionContext<Report, int> context, TransferArguments arguments)
        {
            return Commands.TransferAsync(context, arguments);
        }

        // Spec 0033's non-goals and spec 0016 §11.5: report tools for agents are a later release, under the
        // reserved tellma_report. Until then run and audience stay off tellma_action: the agent
        // endpoint's one limit is the tellma-mcp rate, so an agent would run reports outside the
        // tellma-reports lanes (spec 0016 §8.2), and a run's root is not checked against the stacks
        // hidden from agents, which every other tool keeps out of an agent's context.
        /// <summary>
        ///     Says which users see a report and why: each member with its reasons and highest access,
        ///     each grant with its members, and who among them cannot read the report's root; the
        ///     audiences of the dashboards that show the report see it through them.
        /// </summary>
        /// <param name="request">The report.</param>
        /// <param name="cancellationToken">Cancels the reads.</param>
        /// <returns>The audience.</returns>
        /// <exception cref="NotFoundException">The caller cannot read or share the report, or it does not exist.</exception>
        [ApiAction("audience", Action = AccessActions.Share, Mutation = false, Idempotent = true, Long = true, Mcp = McpExposure.Hidden)]
        [RatePolicy(TellmaRatePolicies.Reports)]
        public async Task<ShareAudience> AudienceAsync(IdRequest request, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(request);
            string resource = CoreResources.Report;
            string id = request.Id.ToString(CultureInfo.InvariantCulture);
            if (request.Id is <= 0 or > int.MaxValue)
            {
                throw new NotFoundException(resource, [id]);
            }

            // --- The report's root, whose Read its members need to see its data; a row the caller cannot read is not found ---
            int reportId = (int)request.Id;
            RowPage page = await QueryAsync(
                new QueryRequest { Select = nameof(Report.Root), Filters = [$"{nameof(Report.Id)} = {id}"], IncludeInactive = true },
                cancellationToken).ConfigureAwait(false);
            if (page.Rows.RowCount == 0 || ((string?[])page.Rows.GetBuffer(0))[0] is not string root)
            {
                throw new NotFoundException(resource, [id]);
            }

            // --- The dashboards that show it, each once, the first twenty by id ---
            IReadOnlyList<(int ReportId, int Id, string? Title)> showing = await _dashboards.DashboardsUsing([reportId]).ConfigureAwait(false);
            int[] through = [.. showing.Select(static dashboard => dashboard.Id).Distinct().Order().Take(DashboardsThrough)];

            // --- The audience, under the caller's Share decision on the report ---
            return await _audiences.ResolveAsync(
                new AudienceQuery(resource, reportId, [new SecurableRef(root, AccessActions.Read)], CoreResources.Dashboard, through),
                cancellationToken).ConfigureAwait(false);
        }

        // Hidden from agents until tellma_report ships, as audience is.
        /// <summary>
        ///     Runs a stored or an inline report under the caller's permissions: a stored one the caller
        ///     may see directly or through a dashboard, an inline one validated in full. A list or a
        ///     summary returns one page; a chart every point.
        /// </summary>
        /// <param name="request">The report, its arguments and the page.</param>
        /// <param name="cancellationToken">Cancels the run, and its statement on the server.</param>
        /// <returns>The self-describing result.</returns>
        /// <exception cref="BadRequestException">
        ///     The request names neither or both of a stored and an inline report, or its page is
        ///     malformed.
        /// </exception>
        /// <exception cref="NotFoundException">The stored report does not exist, or the caller may not see it.</exception>
        /// <exception cref="ForbiddenException">The caller may not read the report's root, or one of its paths.</exception>
        /// <exception cref="ValidationException">
        ///     The inline document is invalid; an argument is missing or does not convert; or a measure
        ///     of a document its user can fix divided by zero or overflowed.
        /// </exception>
        /// <exception cref="InvalidQueryException">The stored report's document no longer compiles.</exception>
        /// <exception cref="LimitExceededException">The page, or the chart's points, exceed their limit.</exception>
        [ApiAction(RunAction, Action = AccessActions.Read, Mutation = false, Idempotent = true, Long = true, Mcp = McpExposure.Hidden)]
        [RatePolicy(TellmaRatePolicies.Reports, HonorsPriority = true)]
        public async Task<ReportResult> RunAsync(ReportRunRequest request, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(request);

            // --- Exactly one report, and a page within the grammar; the take's ceiling is the engine's ---
            if ((request.Id is null) == (request.Inline is null))
            {
                throw new BadRequestException("Name exactly one of a stored report's id and an inline report.");
            }

            if (request.Skip < 0 || request.Take is < 1)
            {
                throw new BadRequestException(
                    "The skip must be zero or more and the take one or more.",
                    Arguments(("skip", request.Skip), ("take", request.Take)));
            }

            ReportPage page = new(request.Skip, request.Take ?? _dependencies.DefaultTake, request.IncludeCount);

            // --- A stored report by its id, through the dashboard when one is named ---
            if (request.Inline is not ReportInline inline)
            {
                return await _engine.RunAsync(new ReportSource.Stored(request.Id!.Value, request.DashboardId), request.Arguments, page, cancellationToken).ConfigureAwait(false);
            }

            // --- An inline report: its document bound strictly; a dashboard never shows one. Its name
            // tags the run's span and labels its logs, so it is cut to a title's length as its title is ---
            ReportDocument document = InlineDocument(inline);
            string? name = inline.Name is string named ? ReportTitles.Cut(named) : null;
            return await _engine.RunAsync(new ReportSource.Inline(inline.Root, inline.Kind, document, name, inline.Title), request.Arguments, page, cancellationToken).ConfigureAwait(false);
        }

        /// <summary>
        ///     Exports a stored, an inline or a coded report as a workbook, running it exactly as a run
        ///     would under the caller's permissions: a list or a summary of at most the synchronous
        ///     export's rows, or any pivot or chart.
        /// </summary>
        /// <param name="request">The report and its arguments.</param>
        /// <param name="cancellationToken">Cancels the export, and its statements on the server.</param>
        /// <returns>The workbook.</returns>
        /// <exception cref="BadRequestException">
        ///     The request names no report or more than one, a coded report's key no report has, or a
        ///     coded report without an export.
        /// </exception>
        /// <exception cref="NotFoundException">The stored report does not exist, or the caller may not see it.</exception>
        /// <exception cref="ForbiddenException">
        ///     The caller may not read reports, for a stored or an inline one, or its root or one of its
        ///     paths; or a coded report, which asks for its own securable and no grant on the reports.
        /// </exception>
        /// <exception cref="ValidationException">The inline document is invalid, or an argument is missing or does not convert.</exception>
        /// <exception cref="LimitExceededException">
        ///     The rows exceed the synchronous export's, naming the background route when it writes
        ///     more, or a pivot's sheet is wider or longer than a worksheet.
        /// </exception>
        // A workbook is no tool result, so the agents read reports through their own tool instead
        // (spec 0033 §12, spec 0016 §11.6). The routes admit any member, since they also export the
        // coded reports, whose readers may hold no grant on the reports: the exporter authorizes by
        // the source the request names (spec 0033 §12.1).
        [ApiAction("export", MemberOnly = true, Mutation = false, Idempotent = true, Long = true, Mcp = McpExposure.Hidden)]
        [RatePolicy(TellmaRatePolicies.Reports)]
        public Task<ExportOutcome> ExportAsync(ReportExportRequest request, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(request);
            return _exports.Exporter.ExportAsync(request, cancellationToken);
        }

        /// <summary>
        ///     Starts a background export of a stored, an inline or a coded report, once the report
        ///     loads, the caller may read it and its arguments bind. Allowed on a read-only tenant,
        ///     since it only reads.
        /// </summary>
        /// <param name="request">The report and its arguments.</param>
        /// <param name="cancellationToken">Cancels the checks and the enqueue.</param>
        /// <returns>The job; its export row exists once the job has a file for it.</returns>
        /// <exception cref="BadRequestException">
        ///     The request names no report or more than one, a coded report's key no report has, a
        ///     coded report whose export is its own, which runs only synchronously, or one without an
        ///     export; or it is too large for a job.
        /// </exception>
        /// <exception cref="NotFoundException">The stored report does not exist, or the caller may not see it.</exception>
        /// <exception cref="ForbiddenException">
        ///     The caller may not read reports, for a stored or an inline one, or its root; or a coded
        ///     report, which asks for its own securable and no grant on the reports.
        /// </exception>
        /// <exception cref="ValidationException">The inline document is invalid, or an argument is missing or does not convert.</exception>
        // A start only enqueues, so it takes no reports' permit, as no stack's export/start does
        // (spec 0016 §4.3, §8.2).
        [ApiAction("export/start", MemberOnly = true, Mutation = true, Idempotent = false, AllowWhenReadOnly = true, Mcp = McpExposure.Hidden)]
        public Task<JobAccepted> StartExportAsync(ReportExportRequest request, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(request);
            return _exports.Exporter.StartAsync(request, cancellationToken);
        }

        /// <summary>Stamps the owners, then fills each empty title with the default one in every empty configured slot.</summary>
        /// <param name="context">The save's context.</param>
        /// <returns>A task that completes when the rows are filled.</returns>
        protected override async Task PreprocessAsync(SaveContext<Report> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            await base.PreprocessAsync(context).ConfigureAwait(false);

            // An empty title fills every empty configured slot, each in its tenant language; a slot
            // the caller typed keeps its text.
            TenantSettings? settings = context.Context.TenantSettings;
            int slots = ReportTitles.Slots(settings);
            foreach (Report row in context.Entities)
            {
                if (!string.IsNullOrWhiteSpace(row.Title1))
                {
                    continue;
                }

                for (int slot = 0; slot < slots; slot++)
                {
                    if (string.IsNullOrWhiteSpace(Slot(row, slot)))
                    {
                        SetSlot(row, slot, _dependencies.Titles.Default(row.Root, row.Kind, settings, slot));
                    }
                }
            }
        }

        /// <summary>
        ///     Runs the ownership rules, then checks each document against the tenant's schema and
        ///     stores it normalized, stamps its query language version, derives the default titles
        ///     again under a changed root or kind, and keeps the seeds' codes to the seeds.
        /// </summary>
        /// <param name="context">The save's context.</param>
        /// <returns>A task that completes when the rules ran.</returns>
        protected override async Task ValidateAsync(SaveContext<Report> context)
        {
            ArgumentNullException.ThrowIfNull(context);

            // The base loads the before images, which every rule below reads.
            await base.ValidateAsync(context).ConfigureAwait(false);
            TenantSettings? settings = context.Context.TenantSettings;
            MultilingualShape shape = settings?.Shape
                ?? throw new InvalidOperationException("The tenant's settings are not loaded in this scope, so a report's document has no schema to be checked against.");
            int slots = ReportTitles.Slots(settings);
            for (int index = 0; index < context.Entities.Count; index++)
            {
                Report row = context.Entities[index];
                Report? before = context.IsNew(index) ? null : context.Before(index);

                // --- The document, checked against the tenant's schema and stored normalized; its version follows its expressions ---
                int version = QueryexLanguage.Version;
                if (row.DefinitionJson is string json)
                {
                    (string, int)? stored = before is { DefinitionJson: string storedJson } ? (storedJson, before.QueryexVersion) : null;
                    ReportValidation validation = _dependencies.Validator.Validate(row.Root ?? string.Empty, row.Kind, json, shape, stored);
                    foreach (ReportProblem problem in validation.Problems)
                    {
                        context.Errors.Add(index, static x => x.DefinitionJson, problem.Code, problem.Arguments);
                    }

                    version = validation.QueryexVersion;
                    if (validation.Rewritten is string normalized)
                    {
                        row.DefinitionJson = normalized;
                    }
                }

                row.QueryexVersion = version;

                // --- The default titles, derived again where a slot still holds the before image's ---
                if (before is not null && (!string.Equals(before.Root, row.Root, StringComparison.Ordinal) || before.Kind != row.Kind))
                {
                    for (int slot = 0; slot < slots; slot++)
                    {
                        string? text = Slot(row, slot);
                        if (text is not null && string.Equals(text, _dependencies.Titles.Default(before.Root, before.Kind, settings, slot), StringComparison.Ordinal))
                        {
                            SetSlot(row, slot, _dependencies.Titles.Default(row.Root, row.Kind, settings, slot));
                        }
                    }
                }

                // --- A seed's code, set or changed only in a system scope ---
                if (!context.Context.IsSystem
                    && row.Code is string code
                    && (before is null || !string.Equals(before.Code, code, StringComparison.Ordinal))
                    && _dependencies.ReservedPrefixes.FirstOrDefault(prefix => code.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) is string reserved)
                {
                    context.Errors.Add(index, static x => x.Code, ReportValidationCodes.CodeReserved, Arguments(("prefix", reserved)));
                }
            }
        }

        /// <summary>Runs the ownership rules, then refuses to delete each report a dashboard's widget shows.</summary>
        /// <param name="context">The delete's context.</param>
        /// <returns>A task that completes when the rules ran.</returns>
        protected override async Task ValidateDeleteAsync(DeleteContext<Report, int> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            await base.ValidateDeleteAsync(context).ConfigureAwait(false);
            if (context.Ids.Count == 0)
            {
                return;
            }

            // --- The dashboards that show the targets, each report's titles the caller can read first ---
            IReadOnlyList<(int ReportId, int Id, string? Title)> dashboardsUsing = await _dashboards.DashboardsUsing([.. context.Ids.Distinct()]).ConfigureAwait(false);
            ILookup<int, (int ReportId, int Id, string? Title)> byReport = dashboardsUsing.ToLookup(static entry => entry.ReportId);
            for (int index = 0; index < context.Ids.Count; index++)
            {
                (int ReportId, int Id, string? Title)[] shown = [.. byReport[context.Ids[index]].DistinctBy(static entry => entry.Id).OrderBy(static entry => entry.Id)];
                if (shown.Length == 0)
                {
                    continue;
                }

                // Up to five readable titles are named; "others" counts the rest, and "named" lets the
                // message say what it can when the caller can read none of them.
                string[] titles = [.. shown.Select(static entry => entry.Title).OfType<string>().Take(DashboardsNamed)];
                context.Errors.Add(
                    ValidationPath.Root.Property(IdsProperty).Index(index),
                    ReportValidationCodes.InUse,
                    Arguments(("dashboards", string.Join(", ", titles)), ("others", shown.Length - titles.Length), ("named", titles.Length)));
            }
        }

        /// <summary>An inline report's document, bound strictly: a member it does not know, or a value of the wrong shape, is its problem.</summary>
        /// <param name="inline">The inline report.</param>
        /// <returns>The document.</returns>
        /// <exception cref="BadRequestException">The report names no root, or no kind.</exception>
        /// <exception cref="ValidationException">The document does not bind, at <c>inline.document</c>.</exception>
        internal static ReportDocument InlineDocument(ReportInline inline)
        {
            string json = inline.Document.ValueKind == JsonValueKind.Undefined ? string.Empty : inline.Document.GetRawText();
            return inline.Root is null || !Enum.IsDefined(inline.Kind)
                ? throw new BadRequestException("An inline report names its root and its kind.")
                : ReportDocuments.TryParse(json, out ReportDocument? document, out ReportProblem? problem)
                ? document!
                : throw new ValidationException(
                [
                    new ValidationError(
                        ValidationPath.Root.Property(nameof(ReportRunRequest.Inline)).Property(nameof(ReportInline.Document)),
                        problem!.Code,
                        problem.Arguments),
                ]);
        }

        /// <summary>A title's text in one content slot.</summary>
        /// <param name="row">The row.</param>
        /// <param name="slot">The zero-based slot.</param>
        /// <returns>The text.</returns>
        private static string? Slot(Report row, int slot)
        {
            return slot switch
            {
                0 => row.Title1,
                1 => row.Title2,
                _ => row.Title3,
            };
        }

        /// <summary>Sets a title's text in one content slot.</summary>
        /// <param name="row">The row.</param>
        /// <param name="slot">The zero-based slot.</param>
        /// <param name="text">The text.</param>
        private static void SetSlot(Report row, int slot, string text)
        {
            switch (slot)
            {
                case 0:
                    row.Title1 = text;
                    break;
                case 1:
                    row.Title2 = text;
                    break;
                default:
                    row.Title3 = text;
                    break;
            }
        }

        /// <summary>An error's arguments.</summary>
        /// <param name="pairs">The arguments' names and values.</param>
        /// <returns>The arguments.</returns>
        private static Dictionary<string, object?> Arguments(params (string Name, object? Value)[] pairs)
        {
            Dictionary<string, object?> arguments = new(StringComparer.Ordinal);
            foreach ((string name, object? value) in pairs)
            {
                arguments[name] = value;
            }

            return arguments;
        }
    }
}
