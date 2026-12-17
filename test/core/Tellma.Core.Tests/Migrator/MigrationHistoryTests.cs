// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Migrator;
using Tellma.Core.Migrator.Sql;

namespace Tellma.Core.Tests.Migrator
{
    /// <summary>
    ///     The migrator's check of a database's migration history against its own: a history behind,
    ///     current or ahead is migrated as before, and only one that records a migration the migrator
    ///     does not carry while the migrator still has some to apply is refused, naming the database
    ///     and both sides, before anything runs.
    /// </summary>
    public sealed class MigrationHistoryTests
    {
        /// <summary>The migrator's own migrations.</summary>
        private static readonly string[] Known = ["20260101000000_Initial", "20260201000000_Second", "20260301000000_Third"];

        [Fact]
        public void A_fresh_database_has_every_migration_pending()
        {
            Assert.Equal(Known, MigrationHistory.Check([], Known, "Tellma.test.1"));
        }

        [Fact]
        public void A_database_behind_has_the_rest_pending()
        {
            Assert.Equal(["20260301000000_Third"], MigrationHistory.Check(Known[..2], Known, "Tellma.test.1"));
        }

        [Fact]
        public void A_current_database_has_nothing_pending()
        {
            Assert.Empty(MigrationHistory.Check(Known, Known, "Tellma.test.1"));
        }

        [Fact]
        public void A_database_ahead_has_nothing_pending_and_is_not_refused()
        {
            Assert.Empty(MigrationHistory.Check([.. Known, "20260401000000_Future"], Known, "Tellma.test.1"));
        }

        [Fact]
        public void A_migration_added_between_applied_ones_is_pending_and_not_refused()
        {
            // Two branches' migrations merged out of id order: nothing the migrator lacks is recorded.
            Assert.Equal(["20260201000000_Second"], MigrationHistory.Check([Known[0], Known[2]], Known, "Tellma.test.1"));
        }

        [Fact]
        public void A_database_migrated_before_its_migrations_were_rewritten_is_refused()
        {
            // The squash replaced the first two migrations with one under a new id.
            string[] rewritten = ["20261201000000_Initial", "20261201000001_Fourth"];

            MigratorFailureException refused = Assert.Throws<MigratorFailureException>(
                () => MigrationHistory.Check(Known, rewritten, "Tellma.e2e.acme.catalog"));

            Assert.Contains("'Tellma.e2e.acme.catalog'", refused.Message, StringComparison.Ordinal);
            Assert.Contains(MigrationHistory.DivergedPhrase, refused.Message, StringComparison.Ordinal);
            Assert.Contains("3 migration(s) (20260101000000_Initial, 20260201000000_Second, 20260301000000_Third)", refused.Message, StringComparison.Ordinal);
            Assert.Contains("2 migration(s) (20261201000000_Initial, 20261201000001_Fourth)", refused.Message, StringComparison.Ordinal);
        }

        [Fact]
        public void A_refusal_names_three_ids_on_a_side_and_counts_the_rest()
        {
            string[] applied = ["20250101000000_A", "20250102000000_B", "20250103000000_C", "20250104000000_D", "20250105000000_E"];

            MigratorFailureException refused = Assert.Throws<MigratorFailureException>(
                () => MigrationHistory.Check(applied, Known, "Tellma.test.1"));

            Assert.Contains("5 migration(s) (20250101000000_A, 20250102000000_B, 20250103000000_C and 2 more)", refused.Message, StringComparison.Ordinal);
        }
    }
}
