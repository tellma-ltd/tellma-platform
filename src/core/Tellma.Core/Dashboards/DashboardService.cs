// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §3 and §7: the stored dashboards' stack. On top of the shareable service's
    // ownership rules (spec 0033 §5.1) it fills an empty title with the default one in each content
    // slot's tenant language (§3.1). The three sharing actions delegate to the shareable's commands
    // and the audience to the audience resolver, as the reports' do (§3.2). The save rules are the
    // stack's DashboardValidator component (§5); the view extra its DashboardViewContributor (§6.1).
    /// <summary>The stored dashboards' stack service: default titles, the sharing actions and the audience.</summary>
    /// <param name="factory">The pipeline factory the scope resolves.</param>
    /// <param name="commands">The dashboards' sharing commands.</param>
    /// <param name="audiences">The audience resolver, which says who sees a dashboard and why.</param>
    /// <param name="runner">The guarded batch runner, which reads a dashboard's widgets for its audience.</param>
    /// <param name="coded">The coded reports, whose securables a coded report's widget needs.</param>
    /// <param name="dependencies">The platform's collaborators of the service.</param>
    /// <exception cref="ArgumentNullException">An argument is null.</exception>
    public class DashboardService(
        IEntityPipelineFactory factory,
        IShareCommands<Dashboard> commands,
        IAudienceResolver audiences,
        IGuardedBatchRunner runner,
        ICodedReportRegistry coded,
        DashboardServiceDependencies dependencies)
        : ShareableService<Dashboard, DashboardShare>(factory, commands)
    {
        /// <summary>The resource key of the default title.</summary>
        internal const string DefaultTitleKey = "Core_Dashboard_DefaultTitle";

        /// <summary>The most data securables an audience counts the readers of: one per widget at most.</summary>
        private const int MaxDataSecurables = Dashboard.MaxWidgets;

        /// <summary>The audience resolver.</summary>
        private readonly IAudienceResolver _audiences = audiences ?? throw new ArgumentNullException(nameof(audiences));

        /// <summary>The guarded batch runner.</summary>
        private readonly IGuardedBatchRunner _runner = runner ?? throw new ArgumentNullException(nameof(runner));

        /// <summary>The coded reports.</summary>
        private readonly ICodedReportRegistry _coded = coded ?? throw new ArgumentNullException(nameof(coded));

        /// <summary>The platform's collaborators.</summary>
        private readonly DashboardServiceDependencies _dependencies = dependencies ?? throw new ArgumentNullException(nameof(dependencies));

        /// <summary>Shares dashboards with users: merges each user grant into every target and notifies each newly granted user.</summary>
        /// <param name="context">The action's context.</param>
        /// <param name="arguments">The user grants to set and the users whose grants to remove.</param>
        /// <returns>A task that completes when the writes are composed.</returns>
        [EntityAction(ShareableNames.ShareAction, Action = "Share", Description = "Shares dashboards with users.")]
        public Task ShareAsync(ActionContext<Dashboard, int> context, ShareArguments arguments)
        {
            return Commands.ShareAsync(context, arguments);
        }

        /// <summary>Shares dashboards with roles or everyone: merges each role grant, and the Everyone grant, into every target.</summary>
        /// <param name="context">The action's context.</param>
        /// <param name="arguments">The role grants to set, the roles whose grants to remove, and the Everyone grant's fate.</param>
        /// <returns>A task that completes when the writes are composed.</returns>
        [EntityAction(ShareableNames.PublishAction, Action = "Publish", Description = "Shares dashboards with roles or everyone.")]
        public Task PublishAsync(ActionContext<Dashboard, int> context, PublishArguments arguments)
        {
            return Commands.PublishAsync(context, arguments);
        }

        /// <summary>Changes the owner of dashboards, removing the new owner's own grant.</summary>
        /// <param name="context">The action's context.</param>
        /// <param name="arguments">The new owner.</param>
        /// <returns>A task that completes when the writes are composed.</returns>
        [EntityAction(ShareableNames.TransferAction, Action = "Transfer", Description = "Changes the owner of dashboards.")]
        public Task TransferAsync(ActionContext<Dashboard, int> context, TransferArguments arguments)
        {
            return Commands.TransferAsync(context, arguments);
        }

        // Hidden from agents as the reports' audience is: the agent endpoint applies only the
        // tellma-mcp rate, never the tellma-reports lanes this route runs in (spec 0016 §8.2).
        /// <summary>
        ///     Says which users see a dashboard and why: each member with its reasons and highest
        ///     access, each grant with its members, and, for each distinct securable the dashboard's
        ///     report widgets need, who among them lacks it.
        /// </summary>
        /// <param name="request">The dashboard.</param>
        /// <param name="cancellationToken">Cancels the reads.</param>
        /// <returns>The audience.</returns>
        /// <exception cref="NotFoundException">The caller cannot read or share the dashboard, or it does not exist.</exception>
        [ApiAction("audience", Action = AccessActions.Share, Mutation = false, Idempotent = true, Long = true, Mcp = McpExposure.Hidden)]
        [RatePolicy(TellmaRatePolicies.Reports)]
        public async Task<ShareAudience> AudienceAsync(IdRequest request, CancellationToken cancellationToken = default)
        {
            ArgumentNullException.ThrowIfNull(request);
            string resource = CoreResources.Dashboard;
            string id = request.Id.ToString(CultureInfo.InvariantCulture);
            if (request.Id is <= 0 or > int.MaxValue)
            {
                throw new NotFoundException(resource, [id]);
            }

            // --- The dashboard, which the caller must read; a row the caller cannot read is not found ---
            int dashboardId = (int)request.Id;
            RowPage page = await QueryAsync(
                new QueryRequest { Select = nameof(Dashboard.Id), Filters = [$"{nameof(Dashboard.Id)} = {id}"], IncludeInactive = true },
                cancellationToken).ConfigureAwait(false);
            if (page.Rows.RowCount == 0)
            {
                throw new NotFoundException(resource, [id]);
            }

            // --- The data securables of its report widgets, then the audience under the caller's Share decision ---
            IReadOnlyList<SecurableRef> data = await DataSecurablesAsync(dashboardId, cancellationToken).ConfigureAwait(false);
            return await _audiences.ResolveAsync(new AudienceQuery(resource, dashboardId, data, null, null), cancellationToken).ConfigureAwait(false);
        }

        /// <summary>Stamps the owners, spells each parameter's type canonically, then fills each empty title with the default one in every empty configured slot.</summary>
        /// <param name="context">The save's context.</param>
        /// <returns>A task that completes when the rows are filled.</returns>
        protected override async Task PreprocessAsync(SaveContext<Dashboard> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            await base.PreprocessAsync(context).ConfigureAwait(false);

            // An empty title fills every empty configured slot, each in its tenant language; a slot
            // the caller typed keeps its text. Each parameter's type is stored in its canonical
            // spelling, as a report's are, so the client's parameter bar reads its own vocabulary.
            TenantSettings? settings = context.Context.TenantSettings;
            int slots = ReportTitles.Slots(settings);
            foreach (Dashboard row in context.Entities)
            {
                row.ParametersJson = DashboardRules.CanonicalParameters(row.ParametersJson);
                if (!string.IsNullOrWhiteSpace(row.Title1))
                {
                    continue;
                }

                for (int slot = 0; slot < slots; slot++)
                {
                    if (string.IsNullOrWhiteSpace(Slot(row, slot)))
                    {
                        SetSlot(row, slot, _dependencies.Titles.Keyed(DefaultTitleKey, settings, slot));
                    }
                }
            }
        }

        /// <summary>
        ///     The distinct securables a member needs to see the data of a dashboard's report widgets,
        ///     in the order of each one's first widget by id: a stored report's root under Read, and
        ///     a coded report's own securable. A widget whose report no longer exists needs none.
        /// </summary>
        /// <param name="dashboardId">The dashboard.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>At most twenty-four securables.</returns>
        private async Task<IReadOnlyList<SecurableRef>> DataSecurablesAsync(int dashboardId, CancellationToken cancellationToken)
        {
            // The widgets read with no filter: the caller read the dashboard, which authorises them.
            const string Dashboard = "d";
            string report = _dependencies.Shape.ReportNavigation;
            BatchResult<EntityQueryResult<DashboardWidget>>? read = null;
            EntityQueryResult<DashboardWidget> widgets = await _runner.RunAsync(
                BatchPurpose.Read,
                (_, batch) =>
                {
                    read = batch.Query(new EntityQuery<DashboardWidget>
                    {
                        Select = $"{nameof(DashboardWidget.Type)}, {nameof(DashboardWidget.ReportId)}, {nameof(DashboardWidget.ReportKey)}, {report}.{nameof(Report.Root)}",
                        Filter = FilterTree.Leaf($"{nameof(DashboardWidget.DashboardId)} = @{Dashboard}"),
                        Arguments = new QueryArguments().Add(new QueryexParameterDeclaration(Dashboard, QueryexType.QxNumeric, IsNotNull: true), (decimal)dashboardId),
                        OrderBy = nameof(DashboardWidget.Id),
                    });
                    return ValueTask.CompletedTask;
                },
                (_, _) => read!.Value,
                cancellationToken).ConfigureAwait(false);

            // --- Each widget's securable, first occurrence first ---
            var roots = widgets.Related.Sets.Values
                .SelectMany(static set => set.Entities)
                .OfType<Report>()
                .GroupBy(static row => row.Id)
                .ToDictionary(static group => group.Key, static group => group.First().Root);
            List<SecurableRef> securables = [];
            foreach (DashboardWidget widget in widgets.Entities)
            {
                SecurableRef? securable = widget.ReportId is int reportId
                    ? roots.TryGetValue(reportId, out string? root) ? new SecurableRef(root, AccessActions.Read) : null
                    : widget.ReportKey is string key ? _coded.Find(key)?.Securable : null;
                if (securable is not null && !securables.Contains(securable))
                {
                    securables.Add(securable);
                }
            }

            return [.. securables.Take(MaxDataSecurables)];
        }

        /// <summary>A title's text in one content slot.</summary>
        /// <param name="row">The row.</param>
        /// <param name="slot">The zero-based slot.</param>
        /// <returns>The text.</returns>
        private static string? Slot(Dashboard row, int slot)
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
        private static void SetSlot(Dashboard row, int slot, string text)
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
    }
}
