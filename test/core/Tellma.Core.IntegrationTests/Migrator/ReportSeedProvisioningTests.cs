// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Text.Json;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Testing.Support.Logging;

namespace Tellma.Core.IntegrationTests.Migrator
{
    /// <summary>
    ///     The standard reports' provisioning against a real server, driven through the migrator: a
    ///     seed is inserted with no owner, titled from its keys and published to the roles the tenant
    ///     has, once; a raised version rewrites its row alone and leaves its grants; a seed the
    ///     composition drops keeps its row; and a user's report holding a seed's code is never adopted.
    /// </summary>
    [Trait("Category", "Integration")]
    public class ReportSeedProvisioningTests(SqlServerFixture sql)
    {
        /// <summary>The seeds' feature's name, which prefixes their codes.</summary>
        private const string Feature = "seeds";

        /// <summary>The seed published to a role the tenant has and one it lacks.</summary>
        private const string First = "seeds.first";

        /// <summary>The seed whose version stays put.</summary>
        private const string Second = "seeds.second";

        /// <summary>The seed the composition drops after its first run.</summary>
        private const string Removed = "seeds.removed";

        /// <summary>The seed whose code a user's report holds.</summary>
        private const string Taken = "seeds.taken";

        /// <summary>A gadget list, the document a user's report holds.</summary>
        private const string UserDocument = /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Id" } ] } }""";

        /// <summary>The test's cancellation token.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>
        ///     A seed's lifecycle over three runs: inserted with its grants once; a raised version re-runs
        ///     its step alone, rewriting its row and keeping its shares as they stand; a dropped seed keeps
        ///     its row; and an owned report that holds a seed's code is left as it is, with a warning.
        /// </summary>
        /// <returns>A task that completes when the runs were checked.</returns>
        [Fact]
        public async Task A_seed_is_inserted_with_its_grants_once_rewritten_on_a_raised_version_alone_and_never_adopts_an_owned_row()
        {
            // --- A provisioned tenant without seeds, then the roles and a user's report holding a seed's code ---
            MigratorHarness migrator = new(sql, "rpt_seeds");
            migrator.Seed(1);
            _ = await migrator.RunConvergedAsync("migrate");
            string tenant = migrator.TenantConnectionString(1);
            await SqlServerFixture.ExecuteAsync(
                tenant,
                Stamped("[core].[Roles]", "[Id], [Name1], [Code]", "(NEXT VALUE FOR [core].[sq_Roles], N'Readers', N'Readers')"),
                Stamped(
                    "[core].[Reports]",
                    "[Id], [Code], [Title1], [Root], [Kind], [DefinitionJson], [QueryexVersion], [OwnerId]",
                    $"(NEXT VALUE FOR [core].[sq_Reports], N'{Taken}', N'Mine', 'probe.Gadget', 'List', N'{UserDocument}', 1, 1)"));
            int readers = await SqlServerFixture.ScalarAsync<int>(tenant, "SELECT [Id] FROM [core].[Roles] WHERE [Code] = N'Readers';");
            int taken = await IdAsync(tenant, Taken);

            // --- The second run seeds all four, each its own step ---
            StateCapturingLoggerProvider logs = new();
            migrator.Services = services => services.AddSingleton<ILoggerProvider>(logs);
            migrator.Compose = static builder => builder.AddFeature(new SeedsFeature(firstVersion: 1, withRemoved: true));
            MigratorResult seeded = await migrator.RunConvergedAsync("migrate");
            Assert.Contains("tenant 1: migrated (0 migration(s), 4 step(s))", seeded.Lines);

            // A new seed: no owner, titled and described from its keys in the tenant's one language.
            ReportRow first = await RowAsync(tenant, First);
            Assert.Equal((null, "List", null, "Reports", "probe.Gadget", "List", true), (first.OwnerId, first.Title1, first.Title2, first.Description, first.Root, first.Kind, first.IsActive));
            Assert.Equal("Name", JsonDocument.Parse(first.Document).RootElement.GetProperty("list").GetProperty("columns")[0].GetProperty("path").GetString());

            // Its grant to the role the tenant has, by the system user; the role it lacks skipped with a warning.
            Assert.Equal([(readers, "View", 1)], await GrantsAsync(tenant, first.Id));
            Assert.Equal([(readers, "Edit", 1)], await GrantsAsync(tenant, (await RowAsync(tenant, Second)).Id));
            CapturedLogEntry missing = Assert.Single(logs.Entries, static entry => entry.EventId.Id == ReportEvents.SeedRoleMissing);
            Assert.Equal((LogLevel.Warning, "Standard report seeds.first was inserted, and its grant to role Auditors was skipped because the tenant has no such role."), (missing.Level, missing.Message));

            // The user's report holding a seed's code: untouched, ungranted, and warned about.
            ReportRow mine = await RowAsync(tenant, Taken);
            Assert.Equal((taken, 1, "Mine", UserDocument), (mine.Id, mine.OwnerId, mine.Title1, mine.Document));
            Assert.Empty(await GrantsAsync(tenant, taken));
            CapturedLogEntry adopted = Assert.Single(logs.Entries, static entry => entry.EventId.Id == ReportEvents.SeedCodeTaken);
            Assert.Equal(LogLevel.Warning, adopted.Level);
            Assert.Contains($"report {taken}, which holds its code, has an owner", adopted.Message, StringComparison.Ordinal);
            Assert.Equal(1, await SqlServerFixture.ScalarAsync<int>(tenant, $"SELECT [Version] FROM [dbo].[__TellmaProvisioning] WHERE [Step] = N'core.report-seeds/{Taken}';"));

            // --- An administrator retitles the seeds and removes the first's grant ---
            await SqlServerFixture.ExecuteAsync(
                tenant,
                $"UPDATE [core].[Reports] SET [Title1] = N'Retitled', [DefinitionJson] = N'{UserDocument}' WHERE [Code] IN (N'{First}', N'{Second}', N'{Removed}');",
                $"DELETE FROM [core].[ReportShares] WHERE [ReportId] = {first.Id};");

            // --- The third run raises the first's version and drops a seed: the first's step alone runs ---
            migrator.Compose = static builder => builder.AddFeature(new SeedsFeature(firstVersion: 2, withRemoved: false));
            MigratorResult raised = await migrator.RunConvergedAsync("migrate");
            Assert.Contains("tenant 1: migrated (0 migration(s), 1 step(s))", raised.Lines);

            // The first is rewritten in place, its document and title restored, its grants left as the administrator left them.
            ReportRow rewritten = await RowAsync(tenant, First);
            Assert.Equal((first.Id, null, "List", first.Document), (rewritten.Id, rewritten.OwnerId, rewritten.Title1, rewritten.Document));
            Assert.Empty(await GrantsAsync(tenant, first.Id));
            Assert.Equal(2, await SqlServerFixture.ScalarAsync<int>(tenant, $"SELECT [Version] FROM [dbo].[__TellmaProvisioning] WHERE [Step] = N'core.report-seeds/{First}';"));

            // The second did not run, and the dropped seed keeps its row as it stands.
            Assert.Equal("Retitled", (await RowAsync(tenant, Second)).Title1);
            Assert.Equal("Retitled", (await RowAsync(tenant, Removed)).Title1);
            Assert.Equal(1, await SqlServerFixture.ScalarAsync<int>(tenant, $"SELECT COUNT(*) FROM [core].[Reports] WHERE [Code] = N'{First}';"));
        }

        /// <summary>An insert statement with the audit stamps of the system user appended to each row.</summary>
        /// <param name="table">The table.</param>
        /// <param name="columns">The columns, without the stamps.</param>
        /// <param name="rows">The rows, each a parenthesized list of values.</param>
        /// <returns>The statement.</returns>
        private static string Stamped(string table, string columns, params string[] rows)
        {
            IEnumerable<string> stamped = rows.Select(static row => row[..^1] + ", SYSDATETIMEOFFSET(), 1, SYSDATETIMEOFFSET(), 1)");
            return $"INSERT INTO {table} ({columns}, [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById]) VALUES {string.Join(", ", stamped)};";
        }

        /// <summary>The id of the report that holds a code.</summary>
        /// <param name="tenant">The tenant database's connection string.</param>
        /// <param name="code">The code.</param>
        /// <returns>The id.</returns>
        private static Task<int> IdAsync(string tenant, string code)
        {
            return SqlServerFixture.ScalarAsync<int>(tenant, $"SELECT [Id] FROM [core].[Reports] WHERE [Code] = N'{code}';");
        }

        /// <summary>Reads the report that holds a code.</summary>
        /// <param name="tenant">The tenant database's connection string.</param>
        /// <param name="code">The code.</param>
        /// <returns>The report's stored fields.</returns>
        private static async Task<ReportRow> RowAsync(string tenant, string code)
        {
            await using SqlConnection connection = new(tenant);
            await connection.OpenAsync(Token);
            await using SqlCommand command = new(
                "SELECT [Id], [OwnerId], [Title1], [Title2], [Description1], [Root], [Kind], [DefinitionJson], [IsActive] FROM [core].[Reports] WHERE [Code] = @code;",
                connection);
            _ = command.Parameters.AddWithValue("@code", code);
            await using SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            Assert.True(await reader.ReadAsync(Token), $"No report holds the code '{code}'.");
            return new ReportRow(
                reader.GetInt32(0),
                reader.IsDBNull(1) ? null : reader.GetInt32(1),
                reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.IsDBNull(4) ? null : reader.GetString(4),
                reader.GetString(5),
                reader.GetString(6),
                reader.GetString(7),
                reader.GetBoolean(8));
        }

        /// <summary>Reads a report's role grants, by role id.</summary>
        /// <param name="tenant">The tenant database's connection string.</param>
        /// <param name="reportId">The report.</param>
        /// <returns>Each grant's role, access and sharer.</returns>
        private static async Task<List<(int? RoleId, string Access, int SharedById)>> GrantsAsync(string tenant, int reportId)
        {
            await using SqlConnection connection = new(tenant);
            await connection.OpenAsync(Token);
            await using SqlCommand command = new("SELECT [RoleId], [Access], [SharedById] FROM [core].[ReportShares] WHERE [ReportId] = @id ORDER BY [RoleId];", connection);
            _ = command.Parameters.AddWithValue("@id", reportId);
            await using SqlDataReader reader = await command.ExecuteReaderAsync(Token);
            List<(int?, string, int)> grants = [];
            while (await reader.ReadAsync(Token))
            {
                grants.Add((reader.IsDBNull(0) ? null : reader.GetInt32(0), reader.GetString(1), reader.GetInt32(2)));
            }

            return grants;
        }

        /// <summary>A report's stored fields.</summary>
        /// <param name="Id">The id.</param>
        /// <param name="OwnerId">The owner; null for a standard report.</param>
        /// <param name="Title1">The title.</param>
        /// <param name="Title2">The second title.</param>
        /// <param name="Description">The description.</param>
        /// <param name="Root">The root.</param>
        /// <param name="Kind">The kind.</param>
        /// <param name="Document">The definition document.</param>
        /// <param name="IsActive">Whether it is active.</param>
        private sealed record ReportRow(int Id, int? OwnerId, string Title1, string? Title2, string? Description, string Root, string Kind, string Document, bool IsActive);

        /// <summary>
        ///     The seeds' feature: four gadget lists, the first published to a role the tenant has and
        ///     one it lacks, the second to the role it has, one the test can drop, and one whose code
        ///     a user's report holds. Their titles and descriptions are the platform's own keys.
        /// </summary>
        /// <param name="firstVersion">The first seed's version.</param>
        /// <param name="withRemoved">Whether the droppable seed is composed.</param>
        private sealed class SeedsFeature(int firstVersion, bool withRemoved) : ITellmaFeature
        {
            /// <summary>The embedded document every seed shows.</summary>
            private const string Document = "Tellma.Core.IntegrationTests.Migrator.gadget-seed.json";

            /// <inheritdoc />
            public string Name => Feature;

            /// <inheritdoc />
            public void Declare(FeatureDeclaration declaration)
            {
                // The seeds read the probe feature's gadgets, which the distribution composes.
                ArgumentNullException.ThrowIfNull(declaration);
            }

            /// <inheritdoc />
            public void Contribute(FeatureContribution contribution)
            {
                ArgumentNullException.ThrowIfNull(contribution);
                _ = contribution
                    .ReportSeed(Seed(First, firstVersion, ("Readers", ShareAccess.View), ("Auditors", ShareAccess.View)))
                    .ReportSeed(Seed(Second, 1, ("Readers", ShareAccess.Edit)))
                    .ReportSeed(Seed(Taken, 1, ("Readers", ShareAccess.View)));
                if (withRemoved)
                {
                    _ = contribution.ReportSeed(Seed(Removed, 1));
                }
            }

            /// <summary>A gadget list seed.</summary>
            /// <param name="code">The code.</param>
            /// <param name="version">The version.</param>
            /// <param name="grants">The role grants.</param>
            /// <returns>The seed.</returns>
            private static ReportSeed Seed(string code, int version, params (string RoleCode, ShareAccess Access)[] grants)
            {
                return new ReportSeed(code, "probe.Gadget", ReportKind.List, Document, "Core_ReportKind_List", "Core_Report_Plural", grants, version);
            }
        }
    }
}
