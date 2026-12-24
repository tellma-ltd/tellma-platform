// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using System.Collections.Concurrent;
using System.Globalization;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Composition;
using Tellma.Core.Migrator;
using Tellma.Core.Testing.Blobs;
using Tellma.Distro.Acme.Migrator;
using Tellma.Identity.Migrations;
using Tellma.Testing.Support.Sql;

namespace Tellma.Distro.Acme.TestSupport
{
    /// <summary>What one migrator run printed and returned.</summary>
    /// <param name="ExitCode">The exit code.</param>
    /// <param name="Output">The report.</param>
    /// <param name="Error">Usage errors and composition problems.</param>
    internal sealed record MigratorResult(int ExitCode, string Output, string Error)
    {
        /// <summary>The report's lines.</summary>
        public IReadOnlyList<string> Lines => Output.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        /// <inheritdoc />
        public override string ToString()
        {
            return $"exit {ExitCode}\n{Output}\n{Error}";
        }
    }

    /// <summary>
    ///     Acme's deployment for one test: a catalog and a tenant database prefix of its own on the
    ///     suite's server, over Acme's own configuration files with only the catalog, the credential
    ///     and the prefix replaced. The migrator runs in process exactly as its <c>Program.cs</c> runs
    ///     it, with Acme's slug, composition and identity store.
    /// </summary>
    internal sealed class AcmeMigrator
    {
        /// <summary>The public origin every host of the deployment serves.</summary>
        public const string PublicOrigin = "https://localhost:4200";

        /// <summary>The tenant ids whose databases the fixture drops at the end: the two seeds and the sequence's first.</summary>
        private static readonly int[] TrackedTenants = [1, 2, 1000, 1001];

        /// <summary>The tenants a Development <c>migrate</c> provisions, the seeds of Acme's development settings.</summary>
        private static readonly int[] SeedTenants = [1, 2];

        /// <summary>The first id the catalog's own sequence hands out; a <c>provision</c> may request a smaller one only.</summary>
        private const int FirstSequenceTenant = 1000;

        private readonly SqlServerFixture _sql;

        /// <summary>Initializes a deployment whose catalog does not exist yet.</summary>
        /// <param name="sql">The suite's server.</param>
        /// <param name="prefix">The prefix identifying the test.</param>
        public AcmeMigrator(SqlServerFixture sql, string prefix)
        {
            _sql = sql;
            CatalogName = sql.NewDatabaseName(prefix);
            DatabasePrefix = sql.NewDatabaseName(prefix + "_t");
            foreach (int tenant in TrackedTenants)
            {
                sql.Track(TenantDatabaseName(tenant));
            }

            // The server's own credential is the profile: a catalog row names only server and database.
            SqlConnectionStringBuilder credential = new(sql.MasterConnectionString);
            credential.Remove("Data Source");
            credential.Remove("Initial Catalog");
            credential.MaxPoolSize = 10;

            Values = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase)
            {
                ["Tellma:PublicOrigin"] = PublicOrigin,
                ["Tellma:Catalog:ConnectionString"] = CatalogConnectionString,
                ["Tellma:Sql:Profiles:default"] = credential.ConnectionString,
                ["Tellma:Sql:DatabasePrefix"] = DatabasePrefix,
            };
        }

        /// <summary>The catalog's name.</summary>
        public string CatalogName { get; }

        /// <summary>The catalog's connection string.</summary>
        public string CatalogConnectionString => _sql.ConnectionString(CatalogName);

        /// <summary>The prefix of the tenant databases' default names.</summary>
        public string DatabasePrefix { get; }

        /// <summary>
        ///     The folder, on the server's machine, where the deployment's databases are made ahead of
        ///     the run that needs them, as the empty databases the migrator also accepts; null to have
        ///     the migrator create them itself, in the server's default folder. By default the folder
        ///     <see cref="SqlDatabaseCreation.FolderVariable" /> names. A test of the creation itself
        ///     sets null.
        /// </summary>
        public string? DatabaseFolder { get; init; } =
            Environment.GetEnvironmentVariable(SqlDatabaseCreation.FolderVariable) is { } folder && !string.IsNullOrWhiteSpace(folder) ? folder : null;

        /// <summary>The settings over Acme's configuration files that every run and every host reads; a test changes them between runs.</summary>
        public Dictionary<string, string?> Values { get; }

        /// <summary>A further composition every run adds to Acme's.</summary>
        public Action<TellmaBuilder>? Compose { get; set; }

        /// <summary>
        ///     A further change every run makes to the host's services, after the composition is
        ///     realised, such as the route its identity-server client takes to a test's web host.
        /// </summary>
        public Action<IServiceCollection>? Services { get; set; }

        /// <summary>The environment every run runs in: Development, as a developer's checkout runs, unless a test names another.</summary>
        public string EnvironmentName { get; set; } = "Development";

        /// <summary>The connection string each run handed the identity store's migration, in order.</summary>
        public ConcurrentQueue<string> IdentityStoreConnectionStrings { get; } = new();

        /// <summary>A tenant database's default name.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The name.</returns>
        public string TenantDatabaseName(int tenantId)
        {
            return string.Create(CultureInfo.InvariantCulture, $"{DatabasePrefix}.{tenantId}");
        }

        /// <summary>A tenant database's connection string.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The connection string.</returns>
        public string TenantConnectionString(int tenantId)
        {
            return _sql.ConnectionString(TenantDatabaseName(tenantId));
        }

        /// <summary>Runs one command, in Development as a developer's checkout runs it.</summary>
        /// <param name="args">The command line.</param>
        /// <returns>What it printed and returned.</returns>
        public async Task<MigratorResult> RunAsync(params string[] args)
        {
            await CreateDatabasesAheadAsync(args);

            using StringWriter output = new(CultureInfo.InvariantCulture);
            using StringWriter error = new(CultureInfo.InvariantCulture);
            Dictionary<string, string?> values = new(Values, StringComparer.OrdinalIgnoreCase);
            Action<TellmaBuilder>? extra = Compose;
            Action<IServiceCollection>? services = Services;

            int code = await TellmaMigrator.RunAsync(
                args,
                AcmeComposition.Slug,
                builder =>
                {
                    AcmeComposition.Compose(builder);
                    extra?.Invoke(builder);
                },
                // Acme's own identity store, recording the connection string it is handed.
                connectionString =>
                {
                    IdentityStoreConnectionStrings.Enqueue(connectionString);
                    return TellmaIdentityStore.MigrateAsync(connectionString);
                },
                new MigratorRunSettings
                {
                    MigrationsAssembly = typeof(AcmeDesignTimeFactory).Assembly,
                    Out = output,
                    Error = error,
                    EnvironmentName = EnvironmentName,

                    // Acme's appsettings.json and appsettings.Development.json, which the migrator
                    // project links and copies beside the suite.
                    ContentRootPath = AppContext.BaseDirectory,
                    ConfigureConfiguration = configuration => configuration.AddInMemoryCollection(values),
                    // Blobs in memory, so the container step and the startup gate's probe never write
                    // under the developer's application data.
                    ConfigureServices = collection =>
                    {
                        _ = collection
                            .AddLogging(static logging => logging.ClearProviders())
                            .AddInMemoryBlobs();
                        services?.Invoke(collection);
                    },
                },
                TestContext.Current.CancellationToken);

            return new MigratorResult(code, output.ToString().ReplaceLineEndings("\n"), error.ToString().ReplaceLineEndings("\n"));
        }

        /// <summary>
        ///     Creates, in <see cref="DatabaseFolder" />, those of the databases a run would create that
        ///     do not exist yet. The migrator names no files, so its own would go to the server's
        ///     default folder. Without a folder nothing is created.
        /// </summary>
        /// <param name="args">The run's command line.</param>
        /// <returns>A task that completes when the databases exist.</returns>
        private async Task CreateDatabasesAheadAsync(string[] args)
        {
            if (DatabaseFolder is null)
            {
                return;
            }

            List<string> databases = [];
            switch (args[0])
            {
                // The catalog, and the seeds' databases, which only the development settings name.
                case "migrate":
                    databases.Add(CatalogName);
                    if (!args.Contains("--catalog-only") && EnvironmentName == "Development")
                    {
                        databases.AddRange(SeedTenants.Select(TenantDatabaseName));
                    }

                    break;

                // The tenant the command names, or the one its catalog's sequence hands out next. An id
                // of the sequence's band is a tenant that exists already, or a request that is refused.
                case "provision":
                    int option = Array.IndexOf(args, "--tenant");
                    int tenant = option < 0 ? await NextTenantAsync() : int.Parse(args[option + 1], CultureInfo.InvariantCulture);
                    if (option < 0 || tenant < FirstSequenceTenant)
                    {
                        databases.Add(TenantDatabaseName(tenant));
                    }

                    break;

                default:
                    break;
            }

            CancellationToken token = TestContext.Current.CancellationToken;
            foreach (string database in databases)
            {
                if (await SqlServerFixture.ScalarAsync<int>(_sql.MasterConnectionString, $"SELECT IIF(DB_ID(N'{database}') IS NULL, 0, 1);") == 0)
                {
                    _sql.Track(database);
                    await SqlDatabaseCreation.CreateInFolderAsync(_sql.MasterConnectionString, database, DatabaseFolder, token);
                }
            }
        }

        /// <summary>The id the catalog's sequence hands out next.</summary>
        /// <returns>The id.</returns>
        private Task<int> NextTenantAsync()
        {
            return SqlServerFixture.ScalarAsync<int>(
                CatalogConnectionString,
                "SELECT CONVERT(int, ISNULL(CONVERT(int, [last_used_value]) + CONVERT(int, [increment]), CONVERT(int, [start_value]))) "
                + "FROM [sys].[sequences] WHERE [object_id] = OBJECT_ID(N'[catalog].[sq_Tenants]');");
        }

        /// <summary>Runs <c>migrate</c> and asserts that it converged.</summary>
        /// <returns>What it printed.</returns>
        public async Task<MigratorResult> MigrateAsync()
        {
            MigratorResult result = await RunAsync("migrate");
            Assert.True(result.ExitCode == MigratorExitCodes.Converged, result.ToString());
            return result;
        }

        /// <summary>
        ///     Runs <c>set-state</c>, as an operator moves a tenant, and asserts that the catalog holds
        ///     the new state.
        /// </summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="state">The new state.</param>
        /// <param name="reason">Why, as the operator states it; null for none.</param>
        /// <returns>A task that completes when the catalog holds the state.</returns>
        public async Task SetStateAsync(int tenantId, TenantState state, string? reason = null)
        {
            List<string> args = ["set-state", "--tenant", tenantId.ToString(CultureInfo.InvariantCulture), "--state", state.ToString()];
            if (reason is not null)
            {
                args.AddRange(["--reason", reason]);
            }

            MigratorResult result = await RunAsync([.. args]);
            Assert.True(result.ExitCode == MigratorExitCodes.Converged, result.ToString());
            Assert.Equal(state.ToString(), await StateAsync(tenantId));
        }

        /// <summary>
        ///     Sets a tenant's database <c>READ_ONLY</c>, as an operator does after freezing the tenant
        ///     for a relocation.
        /// </summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>A task that completes when the database is read-only.</returns>
        public async Task SetDatabaseReadOnlyAsync(int tenantId)
        {
            await SqlServerFixture.ExecuteAsync(
                _sql.MasterConnectionString, $"ALTER DATABASE [{TenantDatabaseName(tenantId)}] SET READ_ONLY WITH ROLLBACK IMMEDIATE;");

            // The rollback ended every session on the database, the ones this process's earlier
            // migrator runs left pooled among them; a host started next must not be handed one.
            SqlConnection.ClearAllPools();
            Assert.Equal(1, await SqlServerFixture.ScalarAsync<int>(
                _sql.MasterConnectionString, $"SELECT CONVERT(int, [is_read_only]) FROM [sys].[databases] WHERE [name] = N'{TenantDatabaseName(tenantId)}';"));
        }

        /// <summary>A tenant's state, as the catalog holds it.</summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>The state's name, or null for no row.</returns>
        public Task<string?> StateAsync(int tenantId)
        {
            return SqlServerFixture.ScalarAsync<string>(
                CatalogConnectionString, string.Create(CultureInfo.InvariantCulture, $"SELECT [State] FROM [catalog].[Tenants] WHERE [Id] = {tenantId};"));
        }
    }
}
