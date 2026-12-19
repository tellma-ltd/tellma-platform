// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Tellma.Identity.IntegrationTests.Infrastructure;
using Tellma.Identity.Migrations;

namespace Tellma.Identity.IntegrationTests
{
    /// <summary>
    ///     The committed migration chain produces the full identity schema on a real SQL Server:
    ///     Identity tables including passkeys (schema version 3), OpenIddict's four tables, the
    ///     engine's own tables, and the prune-supporting CreationDate-leading index.
    /// </summary>
    [Collection(SqlServerCollectionDefinition.Name)]
    [Trait("Category", "Integration")]
    public sealed class MigrationsTests(SqlServerFixture fixture)
    {
        [Fact]
        public async Task Initial_migration_creates_the_full_schema()
        {
            // The migrator's entry, which builds the context exactly as the design-time factory
            // does (schema version 3 included), against a database it creates itself.
            string connectionString = fixture.ReserveDatabase("idmig");
            await TellmaIdentityStore.MigrateAsync(connectionString, TestContext.Current.CancellationToken);

            await using SqlConnection connection = new(connectionString);
            await connection.OpenAsync(TestContext.Current.CancellationToken);

            // Every table lives in the dedicated schema.
            HashSet<string> tables = [];
            await using (SqlCommand command = connection.CreateCommand())
            {
                command.CommandText =
                    "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = 'idsvr'";
                await using SqlDataReader reader = await command.ExecuteReaderAsync(TestContext.Current.CancellationToken);
                while (await reader.ReadAsync(TestContext.Current.CancellationToken))
                {
                    tables.Add(reader.GetString(0));
                }
            }

            foreach (string expected in (string[])
                ["AspNetUsers", "AspNetUserPasskeys", "AspNetUserLogins", "AspNetUserTokens",
                 "OpenIddictApplications", "OpenIddictAuthorizations", "OpenIddictScopes", "OpenIddictTokens",
                 "Sessions", "SessionClients", "SessionClientAuthorizations", "SingleUseCodes", "TemporaryAccessPasses", "AuditEvents", "SsoTickets"])
            {
                Assert.Contains(expected, tables);
            }

            // The prune-supporting index exists on the tokens table and leads with CreationDate
            // (the prune query's dominant bound), so SQL Server can seek the old rows.
            await using (SqlCommand command = connection.CreateCommand())
            {
                command.CommandText =
                    "SELECT c.name FROM sys.indexes i "
                    + "JOIN sys.tables t ON i.object_id = t.object_id "
                    + "JOIN sys.schemas s ON t.schema_id = s.schema_id "
                    + "JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.key_ordinal = 1 "
                    + "JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id "
                    + "WHERE s.name = 'idsvr' AND t.name = 'OpenIddictTokens' "
                    + "AND i.name = 'IX_OpenIddictTokens_CreationDate'";
                object? leadingColumn = await command.ExecuteScalarAsync(TestContext.Current.CancellationToken);
                Assert.Equal("CreationDate", leadingColumn);
            }

            // The INCLUDE list covers the prune's residual predicate — including AuthorizationId,
            // which its authorization-status join needs. Measured on a 50k-row table shaped the way
            // the prune job finds one: without AuthorizationId the optimizer chose a clustered
            // scan, with it a seek. Plan choice is statistics-dependent, so a mostly-prunable store
            // may still legitimately scan.
            HashSet<string> includedColumns = [];
            await using (SqlCommand command = connection.CreateCommand())
            {
                command.CommandText =
                    "SELECT c.name FROM sys.indexes i "
                    + "JOIN sys.tables t ON i.object_id = t.object_id "
                    + "JOIN sys.schemas s ON t.schema_id = s.schema_id "
                    + "JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 1 "
                    + "JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id "
                    + "WHERE s.name = 'idsvr' AND t.name = 'OpenIddictTokens' "
                    + "AND i.name = 'IX_OpenIddictTokens_CreationDate'";
                await using SqlDataReader reader = await command.ExecuteReaderAsync(TestContext.Current.CancellationToken);
                while (await reader.ReadAsync(TestContext.Current.CancellationToken))
                {
                    includedColumns.Add(reader.GetString(0));
                }
            }

            Assert.Equal(
                ["AuthorizationId", "ExpirationDate", "Status"],
                includedColumns.OrderBy(static c => c, StringComparer.Ordinal));
        }

        [Fact]
        public async Task A_store_whose_migration_history_has_diverged_is_refused_and_left_as_it_was()
        {
            // A store migrated before its last migration was rewritten: the history names the old
            // migration, which this engine does not carry, and lacks the rewritten one. Applying it
            // would create objects that already exist; the store is refused before anything runs.
            string connectionString = fixture.ReserveDatabase("iddiverged");
            await TellmaIdentityStore.MigrateAsync(connectionString, TestContext.Current.CancellationToken);
            await ExecuteAsync(
                connectionString,
                $"DELETE FROM [dbo].[__EFMigrationsHistory] WHERE [MigrationId] = N'{TellmaIdentityConstants.LatestMigration}'; "
                + "INSERT INTO [dbo].[__EFMigrationsHistory] ([MigrationId], [ProductVersion]) VALUES (N'20000101000000_Rewritten', N'10.0.0');");
            List<string> before = await HistoryAsync(connectionString);

            InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(
                () => TellmaIdentityStore.MigrateAsync(connectionString, TestContext.Current.CancellationToken));

            Assert.Contains("migration history has diverged", refused.Message, StringComparison.Ordinal);
            Assert.Contains("20000101000000_Rewritten", refused.Message, StringComparison.Ordinal);
            Assert.Contains(TellmaIdentityConstants.LatestMigration, refused.Message, StringComparison.Ordinal);
            Assert.Equal(before, await HistoryAsync(connectionString));
        }

        [Fact]
        public async Task A_store_that_is_ahead_of_the_engine_is_not_refused()
        {
            // A store behind the engine is the fresh one every migration starts from, above.
            string connectionString = fixture.ReserveDatabase("idahead");
            await TellmaIdentityStore.MigrateAsync(connectionString, TestContext.Current.CancellationToken);
            List<string> current = await HistoryAsync(connectionString);

            // Ahead: a later engine's migration is recorded beyond this one's last; there is nothing to apply.
            await ExecuteAsync(
                connectionString,
                "INSERT INTO [dbo].[__EFMigrationsHistory] ([MigrationId], [ProductVersion]) VALUES (N'99991231235959_Future', N'10.0.0');");
            await TellmaIdentityStore.MigrateAsync(connectionString, TestContext.Current.CancellationToken);

            Assert.Equal([.. current, "99991231235959_Future"], await HistoryAsync(connectionString));
        }

        /// <summary>Runs a statement against the store.</summary>
        /// <param name="connectionString">The store's connection string.</param>
        /// <param name="statement">The statement.</param>
        private static async Task ExecuteAsync(string connectionString, string statement)
        {
            await using SqlConnection connection = new(connectionString);
            await connection.OpenAsync(TestContext.Current.CancellationToken);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = statement;
            _ = await command.ExecuteNonQueryAsync(TestContext.Current.CancellationToken);
        }

        /// <summary>The store's recorded migrations, in id order.</summary>
        /// <param name="connectionString">The store's connection string.</param>
        /// <returns>The ids.</returns>
        private static async Task<List<string>> HistoryAsync(string connectionString)
        {
            List<string> ids = [];
            await using SqlConnection connection = new(connectionString);
            await connection.OpenAsync(TestContext.Current.CancellationToken);
            await using SqlCommand command = connection.CreateCommand();
            command.CommandText = "SELECT [MigrationId] FROM [dbo].[__EFMigrationsHistory] ORDER BY [MigrationId];";
            await using SqlDataReader reader = await command.ExecuteReaderAsync(TestContext.Current.CancellationToken);
            while (await reader.ReadAsync(TestContext.Current.CancellationToken))
            {
                ids.Add(reader.GetString(0));
            }

            return ids;
        }
    }
}
