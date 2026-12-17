// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Identity.Services.Seeding
{
    /// <summary>
    ///     Judges an identity store's migration history against the engine's before the engine's
    ///     migrations are applied to it. A history that is behind is migrated, and one that is
    ///     ahead is left as it is. One that records a migration the engine does not carry while the
    ///     engine still has migrations to apply has diverged: another build migrated the store, or
    ///     its migrations were rewritten after it was migrated, and applying the engine's would run
    ///     again over objects the others created and fail part-way.
    /// </summary>
    public static class IdentityMigrationHistory
    {
        /// <summary>The words every refusal carries, which tooling may search a failure's text for.</summary>
        public const string DivergedPhrase = "migration history has diverged";

        /// <summary>Describes a diverged history, or answers null for one the engine may migrate.</summary>
        /// <param name="applied">The store's applied migration ids.</param>
        /// <param name="known">The engine's migration ids.</param>
        /// <param name="name">The store's database name, which the description names.</param>
        /// <returns>The refusal's message, or null when the history has not diverged.</returns>
        public static string? Divergence(IReadOnlyList<string> applied, IReadOnlyList<string> known, string name)
        {
            ArgumentNullException.ThrowIfNull(applied);
            ArgumentNullException.ThrowIfNull(known);

            // Migration ids compare ordinally, as EF Core's own history lookups compare them.
            HashSet<string> appliedSet = new(applied, StringComparer.Ordinal);
            HashSet<string> knownSet = new(known, StringComparer.Ordinal);
            List<string> pending = [.. known.Where(id => !appliedSet.Contains(id))];
            List<string> unknown = [.. applied.Where(id => !knownSet.Contains(id))];

            return pending.Count == 0 || unknown.Count == 0
                ? null
                : $"The identity store in database '{name}' was not migrated: its {DivergedPhrase} from this engine's. "
                    + $"It records {unknown.Count} migration(s) the engine does not carry (first {unknown[0]}) while the engine would apply {pending.Count} (first {pending[0]}). "
                    + "Another build migrated it (one from another branch, or a release whose migrations this one lacks), or its migrations were rewritten after it was migrated. "
                    + "Migrate it with a build that carries every migration it records; a development or test database may instead be dropped and migrated again.";
        }
    }
}
