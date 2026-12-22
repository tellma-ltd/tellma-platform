// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Collections.Frozen;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Composition;
using Tellma.Core.Crud.Enlistment;
using Tellma.Core.Queryex;
using Tellma.Core.Sharing;

namespace Tellma.Core.Reports
{
    // Spec 0033 §13: one step per seed, at order 900, after every pack's and distribution's steps,
    // so the roles a seed names exist. It upserts the row by its code as an enlisted save in the
    // step's provisioning frame, with no owner (the system scope gives a new row none) and titles
    // from the seed's keys in each tenant language; a re-run rewrites the document and the titles.
    // A row that holds the code and has an owner is a user's, never adopted. Grants are written on
    // insert only, by one declared-write statement in the same frame, so an administrator's later
    // shares stick; a role the tenant lacks is skipped with a warning.
    /// <summary>
    ///     <c>core.report-seeds/&lt;code&gt;</c>: keeps one standard report in the tenant, with no
    ///     owner, and publishes it to its seed's roles when it inserts it.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The step reads the row that holds the seed's code, active or not. With none, it inserts
    ///         the report and grants each of the seed's roles the tenant has; with one no one owns, it
    ///         rewrites the root, kind, document, titles and descriptions and leaves the grants as they
    ///         are; with one a user owns, it writes nothing and logs <see cref="ReportEvents.SeedCodeTaken" />.
    ///     </para>
    ///     <para>
    ///         Its constructor reaches no service, so the startup gate can create it outside a tenant
    ///         to read its name, order and version; its work resolves the tenant scope's services.
    ///     </para>
    /// </remarks>
    /// <param name="seed">The seed, with its document's text and the feature that ships it.</param>
    internal sealed class ReportSeedProvisioningStep(ContributedReportSeed seed) : ITenantProvisioningStep, IEnlists<Report>
    {
        /// <summary>The prefix of every seed step's name, which the seed's code follows.</summary>
        public const string NamePrefix = "core.report-seeds/";

        /// <summary>The order every seed step runs at: after every pack's (100 to 199) and distribution's (200 to 899) steps.</summary>
        public const int StepOrder = 900;

        /// <summary>The seed this step keeps.</summary>
        public ContributedReportSeed Seed { get; } = seed ?? throw new ArgumentNullException(nameof(seed));

        /// <inheritdoc />
        public string Name => NamePrefix + Seed.Seed.Code;

        /// <inheritdoc />
        public int Order => StepOrder;

        /// <inheritdoc />
        public int Version => Seed.Seed.Version;

        /// <inheritdoc />
        public async Task RunAsync(TenantProvisioningContext context)
        {
            ArgumentNullException.ThrowIfNull(context);
            IServiceProvider services = context.Services;
            ReportSeed definition = Seed.Seed;
            ILogger logger = services.GetRequiredService<ILoggerFactory>().CreateLogger(ReportEvents.Category);
            RequestContext request = services.GetRequiredService<IRequestContextAccessor>().Current;
            TenantSettings settings = request.TenantSettings
                ?? throw new InvalidOperationException($"The step '{Name}' runs in a tenant scope whose settings are loaded; the scope has none.");

            // --- The row that holds the code, and the seed's roles the tenant has, in one read ---
            ITenantDatabase database = services.GetRequiredService<ITenantDatabase>();
            IDataBatch read = database.CreateBatch(BatchPurpose.Read);
            BatchResult<EntityQueryResult<Report>> held = read.Query(new EntityQuery<Report>
            {
                Select = $"{nameof(Report.Id)},{nameof(Report.OwnerId)}",
                Filter = FilterTree.Leaf($"{nameof(Report.Code)} = {Literal(definition.Code)}"),
            });
            BatchResult<EntityQueryResult<Role>>? roles = definition.PublishTo.Count == 0 ? null : read.Query(new EntityQuery<Role>
            {
                Select = $"{nameof(Role.Id)},{nameof(Role.Code)}",
                Filter = FilterTree.Leaf($"{nameof(Role.Code)} in ({string.Join(", ", definition.PublishTo.Select(static grant => Literal(grant.RoleCode)))})"),
            });
            _ = await read.ExecuteAsync().ConfigureAwait(false);

            // --- A user's report holds the code: it is never adopted ---
            Report? existing = held.Value.Entities.SingleOrDefault();
            if (existing is { OwnerId: not null })
            {
                ReportsLog.SeedCodeTaken(logger, definition.Code, existing.Id);
                return;
            }

            // --- The row: inserted, or rewritten in place by its id ---
            ReportServiceDependencies dependencies = services.GetRequiredService<ReportServiceDependencies>();
            Report row = Row(existing?.Id ?? 0, dependencies.Titles, settings);
            IOpenWriteHost host = services.GetRequiredService<IOpenWriteHost>();
            EnlistedSave<Report> saved = await this.EnlistSaveAsync(host, [row], new EnlistSaveOptions { Source = SaveSource.System }).ConfigureAwait(false);

            // --- On insert only: the grants to the roles the tenant has, by one statement in the frame ---
            List<string> missing = [];
            if (existing is null)
            {
                (List<(int RoleId, ShareAccess Access)> grants, missing) = Grants(definition, roles?.Value.Entities ?? []);
                if (grants.Count > 0)
                {
                    int reportId = saved.Rows[0].Id;
                    var shape = ShareableShape.Of(services.GetRequiredService<IEntityMetadataProvider>(), typeof(Report), typeof(ReportShare));
                    ((IOpenWriteStatements)host).OnPersist(batch => Grant(batch, shape, reportId, grants, request.Now));
                }
            }

            _ = await host.PersistAsync().ConfigureAwait(false);

            // --- Once the insert persisted: each grant skipped for a role the tenant lacks ---
            foreach (string role in missing)
            {
                ReportsLog.SeedRoleMissing(logger, definition.Code, role);
            }
        }

        /// <summary>The seed's row: its code, root, kind and document, and its titles and descriptions in each tenant language.</summary>
        /// <param name="id">The stored row's id; 0 for a new row.</param>
        /// <param name="titles">The renderer of keyed titles.</param>
        /// <param name="settings">The tenant's settings, whose languages name each slot's language.</param>
        /// <returns>The row.</returns>
        internal Report Row(int id, ReportTitles titles, TenantSettings settings)
        {
            ArgumentNullException.ThrowIfNull(titles);
            ArgumentNullException.ThrowIfNull(settings);
            ReportSeed definition = Seed.Seed;

            // --- One text per configured content slot; a slot the tenant does not configure stays empty ---
            int slots = ReportTitles.Slots(settings);
            string?[] title = new string?[ReportTitles.MaxSlots];
            string?[] description = new string?[ReportTitles.MaxSlots];
            for (int slot = 0; slot < slots; slot++)
            {
                title[slot] = titles.Keyed(definition.TitleKey, settings, slot);
                description[slot] = definition.DescriptionKey is string key ? titles.KeyedDescription(key, settings, slot) : null;
            }

            return new Report
            {
                Id = id,
                Code = definition.Code,
                Title1 = title[0]!,
                Title2 = title[1],
                Title3 = title[2],
                Description1 = description[0],
                Description2 = description[1],
                Description3 = description[2],
                Root = definition.Root,
                Kind = definition.Kind,
                DefinitionJson = Seed.Document,
            };
        }

        /// <summary>The grants of the seed's roles the tenant has, and the codes of those it lacks, which are skipped.</summary>
        /// <param name="definition">The seed.</param>
        /// <param name="roles">The tenant's roles of the seed's codes.</param>
        /// <returns>The grants and the missing roles' codes, each in the seed's order.</returns>
        internal static (List<(int RoleId, ShareAccess Access)> Grants, List<string> Missing) Grants(ReportSeed definition, IReadOnlyList<Role> roles)
        {
            ArgumentNullException.ThrowIfNull(definition);
            ArgumentNullException.ThrowIfNull(roles);

            // Role codes compare as the codes' column compares them: without regard to case.
            Dictionary<string, int> byCode = new(StringComparer.OrdinalIgnoreCase);
            foreach (Role role in roles)
            {
                if (role.Code is string code)
                {
                    _ = byCode.TryAdd(code, role.Id);
                }
            }

            List<(int RoleId, ShareAccess Access)> grants = [];
            List<string> missing = [];
            foreach ((string roleCode, ShareAccess access) in definition.PublishTo)
            {
                if (byCode.TryGetValue(roleCode, out int roleId))
                {
                    grants.Add((roleId, access));
                }
                else
                {
                    missing.Add(roleCode);
                }
            }

            return (grants, missing);
        }

        // The statement mirrors a share's insert: the grant row's id from the share table's sequence,
        // shared by the system user at the step's time, and inserted only where the grant is absent.
        // It declares the share table as its write; no stack owns that table, so the caller's
        // authority admits it, and the access guards weigh it with the frame's other writes.
        /// <summary>Appends the statement that grants the new report to the roles.</summary>
        /// <param name="batch">The persist batch.</param>
        /// <param name="shape">The reports' sharing shape, which names the share table and its row column.</param>
        /// <param name="reportId">The new report's id.</param>
        /// <param name="grants">The grants.</param>
        /// <param name="now">The time the grants are recorded at.</param>
        private static void Grant(IDataBatch batch, ShareableShape shape, int reportId, List<(int RoleId, ShareAccess Access)> grants, DateTimeOffset now)
        {
            TableName table = shape.Share.Table;
            SqlIdentifier target = new($"{table.Schema}.{table.Name}");
            SqlIdentifier sequence = new($"{table.Schema}.sq_{table.Name}");
            SqlIdentifier column = new(shape.Row.ForeignKey.Column);
            List<ShareGrantList> rows = [.. grants.Select((grant, index) => new ShareGrantList { Index = index, RowId = reportId, RoleId = grant.RoleId, Access = grant.Access.ToString() })];
            int sharer = WellKnownIds.SystemUserId;
            _ = batch.Sql(
                $"""
                INSERT INTO {target} ([Id], {column}, [UserId], [RoleId], [Access], [SharedById], [SharedAt])
                SELECT NEXT VALUE FOR {sequence}, [g].[RowId], NULL, [g].[RoleId], [g].[Access], {sharer}, {now}
                FROM {rows} AS [g]
                WHERE NOT EXISTS (
                    SELECT 1 FROM {target} AS [s] WITH (UPDLOCK, HOLDLOCK)
                    WHERE [s].{column} = [g].[RowId] AND [s].[UserId] IS NULL AND [s].[RoleId] = [g].[RoleId]);
                """,
                new SqlOptions(writes: FrozenSet.Create(table)));
        }

        /// <summary>A string literal of the query language: the text in single quotes, each quote doubled.</summary>
        /// <param name="text">The text.</param>
        /// <returns>The literal.</returns>
        private static string Literal(string text)
        {
            return "'" + text.Replace("'", "''", StringComparison.Ordinal) + "'";
        }
    }
}
