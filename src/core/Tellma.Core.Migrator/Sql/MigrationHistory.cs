// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace Tellma.Core.Migrator.Sql
{
    /// <summary>
    ///     Refuses to migrate a database whose migration history has diverged from the migrator's:
    ///     the history records a migration the migrator does not carry while the migrator still has
    ///     migrations to apply. That is a database migrated by a build whose migrations were later
    ///     rewritten (squashed or regenerated): applying the rewritten ones would run again over the
    ///     objects the old ones created and fail part-way, on an object that already exists. A history
    ///     that is a prefix of the migrator's is behind and is migrated; one that extends the
    ///     migrator's is ahead and is left alone, as before.
    /// </summary>
    internal static class MigrationHistory
    {
        /// <summary>The phrase every refusal carries, which a script that runs the migrator can match.</summary>
        public const string DivergedPhrase = "migration history has diverged";

        /// <summary>How many migration ids a refusal names on each side before it summarizes the rest.</summary>
        private const int NamedIds = 3;

        /// <summary>
        ///     Throws when the database's applied migrations and the migrator's own have diverged; returns
        ///     the migrator's pending migrations otherwise.
        /// </summary>
        /// <param name="database">The migration context's database facade.</param>
        /// <param name="name">The database's name, which the refusal names.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The migrator's migrations the database has not applied, in order.</returns>
        /// <exception cref="MigratorFailureException">The history has diverged.</exception>
        public static async Task<IReadOnlyList<string>> PendingAsync(DatabaseFacade database, string name, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(database);
            IReadOnlyList<string> applied = [.. await database.GetAppliedMigrationsAsync(cancellationToken).ConfigureAwait(false)];
            IReadOnlyList<string> known = [.. database.GetMigrations()];
            return Check(applied, known, name);
        }

        /// <summary>
        ///     The decision over two histories: the migrator's pending migrations, or the refusal when
        ///     the database also records migrations the migrator does not carry.
        /// </summary>
        /// <param name="applied">The database's applied migration ids.</param>
        /// <param name="known">The migrator's migration ids.</param>
        /// <param name="name">The database's name, which the refusal names.</param>
        /// <returns>The migrator's migrations the database has not applied, in the migrator's order.</returns>
        /// <exception cref="MigratorFailureException">The history has diverged.</exception>
        public static IReadOnlyList<string> Check(IReadOnlyList<string> applied, IReadOnlyList<string> known, string name)
        {
            ArgumentNullException.ThrowIfNull(applied);
            ArgumentNullException.ThrowIfNull(known);

            // Migration ids compare ordinally, as EF Core's own history lookups compare them.
            HashSet<string> appliedSet = new(applied, StringComparer.Ordinal);
            HashSet<string> knownSet = new(known, StringComparer.Ordinal);
            List<string> pending = [.. known.Where(id => !appliedSet.Contains(id))];
            List<string> unknown = [.. applied.Where(id => !knownSet.Contains(id))];

            // --- Behind, current or ahead: nothing to refuse; otherwise the refusal, before anything runs ---
            return pending.Count == 0 || unknown.Count == 0
                ? pending
                : throw new MigratorFailureException(
                    $"The database '{name}' was not migrated: its {DivergedPhrase} from this migrator's. It records {Describe(unknown)} that this migrator does not carry, "
                    + $"while this migrator would apply {Describe(pending)}. Another build migrated it (one from another branch, or a release whose migrations this one lacks), "
                    + "or its migrations were rewritten after it was migrated. Migrate it with a build that carries every migration it records; "
                    + "a development or test database may instead be dropped and migrated again.");
        }

        /// <summary>Names the first few migration ids of a list and counts the rest.</summary>
        /// <param name="ids">The ids, at least one.</param>
        /// <returns>The description.</returns>
        private static string Describe(List<string> ids)
        {
            string named = string.Join(", ", ids.Take(NamedIds));
            return ids.Count <= NamedIds
                ? $"{ids.Count} migration(s) ({named})"
                : $"{ids.Count} migration(s) ({named} and {ids.Count - NamedIds} more)";
        }
    }
}
