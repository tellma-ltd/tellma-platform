// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Tellma.Identity.Data;

namespace Tellma.Identity.Migrations
{
    /// <summary>
    ///     Applies the identity engine's migrations to a store from outside the engine's host: the
    ///     entry a distribution's migrator calls to migrate the in-proc store (schema
    ///     <c>idsvr</c> in its catalog), and the programmatic twin of the <c>dotnet ef database
    ///     update</c> an operator runs against a standalone store.
    /// </summary>
    /// <remarks>
    ///     The context is built exactly as the design-time factory builds it — the Identity store
    ///     options from <see cref="TellmaIdentityModelDefaults" /> and this assembly as the
    ///     migrations assembly — so what it applies is what <c>dotnet ef</c> scaffolded. A missing
    ///     database is created, in the platform collation the model carries.
    /// </remarks>
    public static class TellmaIdentityStore
    {
        /// <summary>Applies every pending identity migration to the database the connection string names.</summary>
        /// <param name="connectionString">The store's connection string; its principal needs DDL rights.</param>
        /// <returns>A task that completes when the store is at the engine's last migration.</returns>
        public static Task MigrateAsync(string connectionString)
        {
            return MigrateAsync(connectionString, CancellationToken.None);
        }

        /// <summary>Applies every pending identity migration to the database the connection string names.</summary>
        /// <param name="connectionString">The store's connection string; its principal needs DDL rights.</param>
        /// <param name="cancellationToken">Aborts the migration between statements.</param>
        /// <returns>A task that completes when the store is at the engine's last migration.</returns>
        public static async Task MigrateAsync(string connectionString, CancellationToken cancellationToken)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(connectionString);

            await using ServiceProvider modelServices = CreateModelServices();
            await using TellmaIdentityDbContext context = CreateContext(connectionString, modelServices);

            // A missing database has no history to check: the migration creates it.
            if (await context.Database.CanConnectAsync(cancellationToken))
            {
                EnsureHistoryContinues(
                    [.. await context.Database.GetAppliedMigrationsAsync(cancellationToken)],
                    [.. context.Database.GetMigrations()],
                    context.Database.GetDbConnection().Database);
            }

            await context.Database.MigrateAsync(cancellationToken);
        }

        /// <summary>
        ///     Refuses a store whose migration history has diverged from the engine's: it records a
        ///     migration this assembly does not carry while this assembly still has migrations to
        ///     apply, as a store migrated before its migrations were rewritten does. Applying the
        ///     rewritten migrations would run again over the objects the old ones created and fail
        ///     part-way; a history that is behind is migrated, and one that is ahead is left as it is.
        /// </summary>
        /// <param name="applied">The store's applied migration ids.</param>
        /// <param name="known">This assembly's migration ids.</param>
        /// <param name="name">The store's database name, which the refusal names.</param>
        /// <exception cref="InvalidOperationException">The history has diverged.</exception>
        internal static void EnsureHistoryContinues(IReadOnlyList<string> applied, IReadOnlyList<string> known, string name)
        {
            HashSet<string> appliedSet = new(applied, StringComparer.Ordinal);
            HashSet<string> knownSet = new(known, StringComparer.Ordinal);
            List<string> pending = [.. known.Where(id => !appliedSet.Contains(id))];
            List<string> unknown = [.. applied.Where(id => !knownSet.Contains(id))];
            if (pending.Count > 0 && unknown.Count > 0)
            {
                throw new InvalidOperationException(
                    $"The identity store in database '{name}' was not migrated: its migration history has diverged from this engine's. "
                    + $"It records {unknown.Count} migration(s) the engine does not carry (first {unknown[0]}) while the engine would apply {pending.Count} (first {pending[0]}); "
                    + "its migrations were rewritten after the store was migrated. Drop the store's database and migrate again (a development or test database), "
                    + "or migrate it with the release that last migrated it.");
            }
        }

        /// <summary>
        ///     The application services the identity model reads while it is built: the Identity
        ///     store options, schema version 3 in particular, without which the passkeys table would
        ///     silently vanish from the model.
        /// </summary>
        /// <returns>The service provider; the caller disposes it.</returns>
        internal static ServiceProvider CreateModelServices()
        {
            ServiceCollection services = new();
            services.Configure<IdentityOptions>(TellmaIdentityModelDefaults.ConfigureStoreOptions);
            return services.BuildServiceProvider();
        }

        /// <summary>Builds the identity context over SQL Server, with this assembly's migrations.</summary>
        /// <param name="connectionString">The store's connection string.</param>
        /// <param name="modelServices">The provider from <see cref="CreateModelServices" />.</param>
        /// <returns>The context; the caller disposes it.</returns>
        internal static TellmaIdentityDbContext CreateContext(string connectionString, IServiceProvider modelServices)
        {
            DbContextOptionsBuilder<TellmaIdentityDbContext> builder = new();
            builder.UseSqlServer(connectionString, static sql => sql.MigrationsAssembly(TellmaIdentityConstants.MigrationsAssemblyName));
            builder.UseApplicationServiceProvider(modelServices);
            return new TellmaIdentityDbContext(builder.Options);
        }
    }
}
