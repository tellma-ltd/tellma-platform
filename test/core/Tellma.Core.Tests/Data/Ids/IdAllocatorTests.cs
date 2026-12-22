// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using System.Data;
using System.Diagnostics.Metrics;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data;
using Tellma.Core.Data.Batches;
using Tellma.Core.Data.Ids;
using Tellma.Core.Queryex;
using Tellma.Core.Tenancy;
using Tellma.Core.Tests.Data.Batches;
using Tellma.Core.Tests.Data.Saves;

namespace Tellma.Core.Tests.Data.Ids
{
    /// <summary>
    ///     The id allocator with no database: the exact deficit of a payload, children included; the
    ///     buffer it is served from and the reservation statement for the rest; the ids a reservation
    ///     gives back before a persist and keeps after one; the temporary ids it rewrites; the refills
    ///     that ride a batch; and the buffer a duplicate primary key drops.
    /// </summary>
    public sealed class IdAllocatorTests : IDisposable
    {
        /// <summary>The fixture tenant the harness's connection reports.</summary>
        private const int Tenant = 1;

        /// <summary>The fixture tenant's database where its connection cannot tell where it lives, which proves no move.</summary>
        private static readonly LocatedDatabase Unplaced = new(location: null);

        /// <summary>The composition over the save model.</summary>
        private readonly BatchHarness _harness = new(compose: SaveModel.Compose);

        private static CancellationToken Token => TestContext.Current.CancellationToken;

        private IdAllocator Allocator => _harness.Executor.Allocator;

        [Fact]
        public void A_warm_buffer_serves_the_exact_deficit_of_every_table_and_appends_nothing()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Allocator.Replenish(Tenant, typeof(Compartment), 300, 309);
            Allocator.Replenish(Tenant, typeof(Item), 500, 509);
            Crate[] crates = [Packed(compartments: 2, items: 1), Packed(compartments: 1, items: 2), new Crate { Id = 42, Name = "existing" }];
            DataBatch batch = _harness.Batch(BatchPurpose.Validate);

            using IdReservation reservation = Allocator.Reserve(batch, typeof(Crate), crates);

            // Two new crates, three compartments, four items: the existing crate counts for nothing.
            Assert.True(reservation.IsImmediate);
            Assert.Empty(batch.Statements);
            Assert.Equal(8, Allocator.Buffered(Tenant, typeof(Crate)));
            Assert.Equal(7, Allocator.Buffered(Tenant, typeof(Compartment)));
            Assert.Equal(6, Allocator.Buffered(Tenant, typeof(Item)));
        }

        [Fact]
        public void A_buffered_reservation_is_immediate_when_every_table_is_covered_and_assigns_at_once()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Allocator.Replenish(Tenant, typeof(Compartment), 300, 309);
            Allocator.Replenish(Tenant, typeof(Item), 500, 509);
            Crate[] crates = [Packed(compartments: 2, items: 1), new Crate { Id = 42, Name = "existing" }];

            using IdReservation reservation = Allocator.ReserveBuffered(Unplaced, typeof(Crate), crates)!;
            reservation.Assign(crates);

            Assert.True(reservation.IsImmediate);
            Assert.Equal([100, 42], crates.Select(static crate => crate.Id));
            Assert.Equal([300, 301], crates[0].Compartments!.Select(static compartment => compartment.Id));
            Assert.Equal((9, 8, 8), (Allocator.Buffered(Tenant, typeof(Crate)), Allocator.Buffered(Tenant, typeof(Compartment)), Allocator.Buffered(Tenant, typeof(Item))));
        }

        [Fact]
        public void A_buffered_reservation_that_any_table_falls_short_of_is_none_and_leaves_every_buffer_as_it_was()
        {
            // The crates are covered, the compartments are not: the crates' take goes back too.
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Allocator.Replenish(Tenant, typeof(Compartment), 300, 300);
            Crate[] crates = [Packed(compartments: 2, items: 0)];

            Assert.Null(Allocator.ReserveBuffered(Unplaced, typeof(Crate), crates));
            Assert.Equal((10, 1), (Allocator.Buffered(Tenant, typeof(Crate)), Allocator.Buffered(Tenant, typeof(Compartment))));
            Assert.Equal(0, crates[0].Id);

            // The next reservation is served from the front, as if nothing was taken.
            Allocator.Replenish(Tenant, typeof(Compartment), 301, 301);
            using IdReservation reservation = Allocator.ReserveBuffered(Unplaced, typeof(Crate), crates)!;
            reservation.Assign(crates);
            Assert.Equal((100, 300, 301), (crates[0].Id, crates[0].Compartments![0].Id, crates[0].Compartments![1].Id));
        }

        [Fact]
        public void A_cold_reservation_is_one_statement_per_short_table_sized_to_the_shortfall_and_the_low_water_mark()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 101);
            DataBatch batch = _harness.Batch(BatchPurpose.Validate);

            using IdReservation reservation = Allocator.Reserve(batch, typeof(Crate), [Packed(compartments: 0, items: 0), Packed(compartments: 0, items: 0), Packed(compartments: 0, items: 0)]);

            // Two from the buffer, one from the statement, which tops the buffer up to 64 as well.
            Assert.False(reservation.IsImmediate);
            BatchStatement statement = Assert.Single(batch.Statements);
            Assert.Equal(
                """
                DECLARE @tb0_first sql_variant, @tb0_last sql_variant;
                EXEC sys.sp_sequence_get_range @sequence_name = N'[sv].[sq_Crates]', @range_size = @tb0_p0, @range_first_value = @tb0_first OUTPUT, @range_last_value = @tb0_last OUTPUT;
                SELECT CAST(@tb0_first AS int) AS [First], CAST(@tb0_last AS int) AS [Last], (SELECT MAX([Id]) FROM [sv].[Crates]) AS [MaxId];
                """,
                statement.Text,
                ignoreLineEndingDifferences: true);
            Assert.Equal(65L, ((ScalarParameter)Assert.Single(statement.Parameters)).Value);
            Assert.Empty(statement.Writes);
            Assert.Equal(0, Allocator.Buffered(Tenant, typeof(Crate)));

            // The ids are not in hand until the batch ran.
            InvalidOperationException early = Assert.Throws<InvalidOperationException>(() => reservation.Assign([]));
            Assert.Contains("not reserved yet", early.Message, StringComparison.Ordinal);
        }

        [Fact]
        public void A_long_sequence_reads_its_range_as_bigint()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Validate);

            using IdReservation reservation = Allocator.Reserve(batch, typeof(Ledger), [new Ledger()]);

            Assert.Contains("CAST(@tb0_first AS bigint) AS [First]", Assert.Single(batch.Statements).Text, StringComparison.Ordinal);
        }

        [Fact]
        public void A_reservation_disposed_before_any_persist_returns_its_ids_to_the_front_of_the_buffer()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 104);
            Allocator.Replenish(Tenant, typeof(Crate), 200, 204);
            Crate[] first = [new Crate(), new Crate(), new Crate(), new Crate(), new Crate(), new Crate()];
            IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), first);
            reservation.Assign(first);
            Assert.Equal([100, 101, 102, 103, 104, 200], first.Select(static crate => crate.Id));
            Assert.Equal(4, Allocator.Buffered(Tenant, typeof(Crate)));

            // A validation failure: the ids go back, in order, ahead of the rest.
            reservation.Dispose();
            reservation.Dispose();
            Assert.Equal(10, Allocator.Buffered(Tenant, typeof(Crate)));

            Crate[] again = [new Crate(), new Crate(), new Crate(), new Crate(), new Crate(), new Crate(), new Crate()];
            using IdReservation next = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), again);
            next.Assign(again);
            Assert.Equal([100, 101, 102, 103, 104, 200, 201], again.Select(static crate => crate.Id));
        }

        [Fact]
        public async Task A_reservation_whose_rows_a_persist_attempted_to_save_returns_nothing()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Crate crate = new() { Name = "new" };
            IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), [crate]);
            reservation.Assign([crate]);
            DataBatch persist = _harness.Batch(BatchPurpose.Persist);
            _ = persist.Save([crate]);

            // The send fails, but it may have reached the server: the id may be in the table.
            _ = await BatchHarness.SealAsync(persist);
            reservation.Dispose();

            Assert.Equal(9, Allocator.Buffered(Tenant, typeof(Crate)));
            Assert.False(Allocator.HoldOf(crate)!.IsReturned);
        }

        [Fact]
        public async Task A_batch_saving_rows_whose_reservation_was_disposed_after_the_save_was_composed_is_refused()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Crate crate = new() { Name = "new" };
            IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), [crate]);
            reservation.Assign([crate]);
            DataBatch persist = _harness.Batch(BatchPurpose.Persist);
            _ = persist.Save([crate]);

            // The ids went back to the buffer, where the next reservation takes them: the batch never sends.
            reservation.Dispose();
            InvalidOperationException refusal = await Assert.ThrowsAsync<InvalidOperationException>(() => persist.ExecuteAsync(Token));

            Assert.Contains("disposed before the batch executed", refusal.Message, StringComparison.Ordinal);
            Assert.Equal(10, Allocator.Buffered(Tenant, typeof(Crate)));
            ReservationHold hold = Allocator.HoldOf(crate)!;
            Assert.True(hold.IsReturned);
            Assert.False(hold.TryMarkPersistAttempted());
        }

        [Fact]
        public async Task A_range_reserved_for_a_reservation_disposed_before_its_batch_ran_returns_to_the_front_of_the_buffer()
        {
            using MetricCollector<long> returned = Collector(DataTelemetryNames.IdReturned);
            Allocator.Replenish(Tenant, typeof(Crate), 100, 100);
            DataBatch batch = _harness.Batch(BatchPurpose.Validate);
            IdReservation reservation = Allocator.Reserve(batch, typeof(Crate), [new Crate(), new Crate(), new Crate()]);

            // --- Disposed before its batch ran: the id taken from the buffer goes back at once ---
            reservation.Dispose();
            Assert.Equal(1, Allocator.Buffered(Tenant, typeof(Crate)));

            // --- The batch runs later: its range's head (two ids) goes back too, ahead of the rest ---
            await RunRangeAsync(batch, first: 1000, last: 1065, maxId: null);

            Assert.Equal(67, Allocator.Buffered(Tenant, typeof(Crate)));
            Assert.Equal([1, 2], returned.GetMeasurementSnapshot().Select(static measurement => measurement.Value));
            Crate[] next = [new Crate(), new Crate(), new Crate(), new Crate()];
            using IdReservation again = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), next);
            again.Assign(next);
            Assert.Equal([1000, 1001, 100, 1002], next.Select(static crate => crate.Id));
        }

        [Fact]
        public void A_buffer_drops_exactly_its_ids_at_or_below_a_tables_largest_id()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 104);
            Allocator.Replenish(Tenant, typeof(Crate), 200, 204);
            Allocator.Replenish(Tenant, typeof(Crate), 300, 304);
            SequenceInfo sequence = Allocator.SequenceOf(_harness.Services.GetRequiredService<IEntityMetadataProvider>().Get(typeof(Crate)));

            Allocator.DropAtOrBelow(Tenant, sequence, 202);

            Assert.Equal(7, Allocator.Buffered(Tenant, typeof(Crate)));
            Crate[] rows = [.. Enumerable.Range(0, 7).Select(static _ => new Crate())];
            using IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), rows);
            reservation.Assign(rows);
            Assert.Equal([203, 204, 300, 301, 302, 303, 304], rows.Select(static crate => crate.Id));
        }

        [Fact]
        public async Task A_refill_that_finds_the_sequence_behind_keeps_only_the_ids_above_the_table_and_counts_it()
        {
            using MetricCollector<long> healed = Collector(DataTelemetryNames.IdHealed);
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            _ = batch.Save([new Crate { Id = 42, Name = "existing" }]);
            _ = await BatchHarness.SealAsync(batch);

            // The refill reads 54 ids from 200 while the table already holds 205: ids up to 205 may collide.
            await RunRangeAsync(batch, first: 200, last: 253, maxId: 205, statement: 1);

            Assert.Equal(1, Assert.Single(healed.GetMeasurementSnapshot()).Value);
            Assert.Equal(48, Allocator.Buffered(Tenant, typeof(Crate)));
            Crate[] rows = [new Crate()];
            using IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), rows);
            reservation.Assign(rows);
            Assert.Equal(206, rows[0].Id);
        }

        [Fact]
        public async Task Ids_another_reservation_held_across_a_refill_found_behind_never_return_to_the_buffer()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Crate[] held = [new Crate(), new Crate(), new Crate(), new Crate(), new Crate()];
            IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), held);
            Assert.True(reservation.IsImmediate);

            // --- A refill finds the table holding 205 while the sequence issues from 200 ---
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            _ = batch.Save([new Crate { Id = 42, Name = "existing" }]);
            _ = await BatchHarness.SealAsync(batch);
            await RunRangeAsync(batch, first: 200, last: 258, maxId: 205, statement: 1);
            Assert.Equal(53, Allocator.Buffered(Tenant, typeof(Crate)));

            // --- The reservation fails validation: its ids are at or below the table's, so they are discarded ---
            reservation.Dispose();

            Assert.Equal(53, Allocator.Buffered(Tenant, typeof(Crate)));
            Crate[] next = [new Crate()];
            using IdReservation again = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), next);
            again.Assign(next);
            Assert.Equal(206, next[0].Id);
        }

        [Fact]
        public async Task A_heal_that_fails_still_raises_the_floor_so_the_reservations_taken_ids_never_return()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 101);
            Crate[] rows = [new Crate(), new Crate(), new Crate()];
            DataBatch batch = _harness.Batch(BatchPurpose.Validate);
            IdReservation reservation = Allocator.Reserve(batch, typeof(Crate), rows);

            // The range starts under the table's largest id; the heal's round trip is refused.
            await RunRangeAsync(batch, first: 200, last: 264, maxId: 205);
            InvalidOperationException failure = Assert.Throws<InvalidOperationException>(() => reservation.Assign(rows));
            _ = Assert.IsType<BatchHarness.RefusedConnection.RefusedException>(failure.InnerException);

            reservation.Dispose();
            Assert.Equal(0, Allocator.Buffered(Tenant, typeof(Crate)));
        }

        [Fact]
        public async Task A_refill_found_behind_stops_the_buffers_refills_and_reports_once_until_a_reservation_reads_a_range()
        {
            using MetricCollector<long> healed = Collector(DataTelemetryNames.IdHealed);
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);

            // --- The first refill finds the sequence 100,000 behind and keeps nothing ---
            DataBatch first = _harness.Batch(BatchPurpose.Persist);
            _ = first.Save([new Crate { Id = 42, Name = "existing" }]);
            _ = await BatchHarness.SealAsync(first);
            await RunRangeAsync(first, first: 200, last: 253, maxId: 100_200, statement: 1);
            Assert.Equal(0, Allocator.Buffered(Tenant, typeof(Crate)));

            // --- Later batches writing the table carry no refill ---
            DataBatch second = _harness.Batch(BatchPurpose.Persist);
            _ = second.Save([new Crate { Id = 42, Name = "existing" }]);
            _ = await BatchHarness.SealAsync(second);
            _ = Assert.Single(second.Statements);
            Assert.Equal(1, Assert.Single(healed.GetMeasurementSnapshot()).Value);

            // --- A reservation reads a range above the table: refills resume ---
            DataBatch validate = _harness.Batch(BatchPurpose.Validate);
            Crate[] rows = [new Crate()];
            using IdReservation reservation = Allocator.Reserve(validate, typeof(Crate), rows);
            await RunRangeAsync(validate, first: 100_201, last: 100_265, maxId: 100_200);
            reservation.Assign(rows);
            Assert.Equal(100_201, rows[0].Id);

            Crate[] more = [new Crate()];
            using IdReservation immediate = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), more);
            Assert.Equal(63, Allocator.Buffered(Tenant, typeof(Crate)));
            DataBatch third = _harness.Batch(BatchPurpose.Persist);
            _ = third.Save([new Crate { Id = 43, Name = "existing" }]);
            _ = await BatchHarness.SealAsync(third);
            Assert.Equal(2, third.Statements.Count);
            Assert.Contains("@sequence_name = N'[sv].[sq_Crates]'", third.Statements[1].Text, StringComparison.Ordinal);
        }

        [Fact]
        public void A_failure_the_caller_maps_surfaces_as_itself_and_any_other_is_wrapped()
        {
            Exception[] mapped =
            [
                new DataAccessRetryExhaustedException(new TimeoutException(), attempts: 3),
                new TenantUnavailableException(Tenant, TenantState.Frozen, TenantProblemCodes.Frozen, retryAfter: null),
                new OperationCanceledException(),
            ];
            foreach (Exception failure in mapped)
            {
                Exception thrown = Assert.ThrowsAny<Exception>(() => FailedHold(failure).Assign([new Crate()]));
                Assert.Same(failure, thrown);
            }

            KeyNotFoundException defect = new();
            InvalidOperationException wrapped = Assert.Throws<InvalidOperationException>(() => FailedHold(defect).Assign([new Crate()]));
            Assert.Same(defect, wrapped.InnerException);
        }

        [Fact]
        public async Task Freezing_a_tenant_forgets_its_buffers_and_no_other_tenants()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Allocator.Replenish(Tenant + 1, typeof(Crate), 100, 109);
            Crate[] held = [new Crate()];
            IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), held);
            IdBufferTenantListener listener = _harness.Services.GetServices<ITenantStateListener>().OfType<IdBufferTenantListener>().Single();
            TenantDescriptor tenant = new(Tenant, "Fixture", null, null, ["en"], TenantCategory.Live, TenantState.Active, null);

            // --- A name change keeps the buffers; the freeze for a restore forgets them ---
            await listener.OnStateChangedAsync(tenant with { Name1 = "Renamed" }, TenantState.Active);
            Assert.Equal(9, Allocator.Buffered(Tenant, typeof(Crate)));
            await listener.OnStateChangedAsync(tenant with { State = TenantState.Frozen }, TenantState.Active);

            Assert.Equal(0, Allocator.Buffered(Tenant, typeof(Crate)));
            Assert.Equal(10, Allocator.Buffered(Tenant + 1, typeof(Crate)));

            // --- An id held across the freeze returns to the forgotten buffer, never to the new database's ---
            reservation.Dispose();
            Assert.Equal(0, Allocator.Buffered(Tenant, typeof(Crate)));

            // --- Leaving the freeze, and leaving the registry, forget again ---
            Allocator.Replenish(Tenant, typeof(Crate), 500, 509);
            await listener.OnStateChangedAsync(tenant, TenantState.Frozen);
            Assert.Equal(0, Allocator.Buffered(Tenant, typeof(Crate)));
            Allocator.Replenish(Tenant, typeof(Crate), 500, 509);
            await listener.OnRemovedAsync(tenant);
            Assert.Equal(0, Allocator.Buffered(Tenant, typeof(Crate)));
        }

        [Fact]
        public void Two_tenants_whose_databases_issue_the_same_ids_never_share_a_buffer()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 104);
            Allocator.Replenish(Tenant + 1, typeof(Crate), 100, 104);

            Crate[] mine = [new Crate(), new Crate()];
            using IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), mine);
            reservation.Assign(mine);

            // The harness's batches are the first tenant's: the second tenant's buffer is untouched.
            Assert.Equal([100, 101], mine.Select(static crate => crate.Id));
            Assert.Equal(3, Allocator.Buffered(Tenant, typeof(Crate)));
            Assert.Equal(5, Allocator.Buffered(Tenant + 1, typeof(Crate)));
        }

        [Fact]
        public void A_buffer_filled_from_another_database_than_the_tenants_current_one_is_dropped()
        {
            // The tenant moved to another database and this instance never saw it frozen: the ids
            // buffered from the old database must never serve the new one.
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109, new TenantLocation("old-server", "tellma_1", "default"));
            Allocator.Replenish(Tenant, typeof(Crate), 500, 504, new TenantLocation("new-server", "tellma_1", "default"));

            Crate[] crates = [new Crate(), new Crate()];
            using IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), crates);
            reservation.Assign(crates);

            Assert.Equal([500, 501], crates.Select(static crate => crate.Id));
            Assert.Equal(3, Allocator.Buffered(Tenant, typeof(Crate)));
        }

        [Fact]
        public void A_buffered_reservation_serves_no_id_a_buffer_from_another_database_holds_and_drops_that_buffer()
        {
            // The tenant moved to another database: the ids buffered from the old one must not serve
            // the reservation a save makes before any batch exists.
            TenantLocation current = new("new-server", "tellma_1", "default");
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109, new TenantLocation("old-server", "tellma_1", "default"));
            Crate[] crates = [new Crate()];

            Assert.Null(Allocator.ReserveBuffered(new LocatedDatabase(current), typeof(Crate), crates));
            Assert.Equal((0, 0), (crates[0].Id, Allocator.Buffered(Tenant, typeof(Crate))));

            // --- A buffer the current database filled serves at once ---
            Allocator.Replenish(Tenant, typeof(Crate), 500, 509, current);
            using IdReservation reservation = Allocator.ReserveBuffered(new LocatedDatabase(current), typeof(Crate), crates)!;
            reservation.Assign(crates);

            Assert.Equal((500, 9), (crates[0].Id, Allocator.Buffered(Tenant, typeof(Crate))));
        }

        [Fact]
        public void A_buffer_compares_its_database_as_sql_server_names_it_whatever_the_credentials()
        {
            SequenceInfo crates = Allocator.SequenceOf(_harness.Services.GetRequiredService<IEntityMetadataProvider>().Get(typeof(Crate)));
            SequenceBuffer buffer = new(Tenant, crates, new TenantLocation("Server-A", "Tellma_1", "default"));

            Assert.True(buffer.IsFrom(new TenantLocation("server-a", "tellma_1", "rotated")));
            Assert.False(buffer.IsFrom(new TenantLocation("server-b", "tellma_1", "default")));
            Assert.False(buffer.IsFrom(new TenantLocation("server-a", "tellma_2", "default")));

            // A connection that cannot tell its database proves no move.
            Assert.True(buffer.IsFrom(null));
            Assert.True(new SequenceBuffer(Tenant, crates).IsFrom(new TenantLocation("server-b", "tellma_1", "default")));
        }

        [Fact]
        public void Temporary_ids_are_rewritten_in_a_self_reference_a_child_parent_key_and_a_grandchild_parent_key()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Allocator.Replenish(Tenant, typeof(Compartment), 300, 309);
            Allocator.Replenish(Tenant, typeof(Item), 500, 509);
            Item item = new() { Id = -1, CompartmentId = -1, Label = "x" };
            Compartment compartment = new() { Id = -1, CrateId = -1, Items = [item] };
            Crate outer = new() { Id = -1, Name = "outer", Compartments = [compartment] };
            Crate inner = new() { Id = -2, Name = "inner", OuterId = -1 };
            Crate stray = new() { Name = "stray", OuterId = -9 };
            Crate existing = new() { Id = 42, Name = "existing", OuterId = -2 };
            Crate[] rows = [inner, outer, stray, existing];

            using IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), rows);
            reservation.Assign(rows);

            // Ids in payload order; references to a temporary id follow it, whichever row defines it.
            Assert.Equal((100, 101, 102), (inner.Id, outer.Id, stray.Id));
            Assert.Equal(101, inner.OuterId);
            Assert.Equal(100, existing.OuterId);
            Assert.Equal((300, 101), (compartment.Id, compartment.CrateId));
            Assert.Equal((500, 300), (item.Id, item.CompartmentId));

            // A temporary id no row defines is left for the pipeline to report.
            Assert.Equal(-9, stray.OuterId);
        }

        [Fact]
        public void Two_new_rows_of_one_table_sharing_a_temporary_id_are_refused_and_nothing_is_taken()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);

            _ = Assert.Throws<ArgumentException>(
                () => Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), [new Crate { Id = -1 }, new Crate { Id = -1 }]));

            Assert.Equal(10, Allocator.Buffered(Tenant, typeof(Crate)));
        }

        [Fact]
        public void A_payload_changed_between_reserve_and_assign_is_refused()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Crate[] rows = [new Crate(), new Crate()];
            using IdReservation reservation = Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(Crate), rows);

            _ = Assert.Throws<InvalidOperationException>(() => reservation.Assign([rows[0]]));
            _ = Assert.Throws<InvalidOperationException>(() => reservation.Assign([.. rows, new Crate()]));

            reservation.Assign(rows);
            _ = Assert.Throws<InvalidOperationException>(() => reservation.Assign(rows));
        }

        [Fact]
        public void A_sibling_has_no_sequence()
        {
            InvalidOperationException refusal = Assert.Throws<InvalidOperationException>(
                () => Allocator.Reserve(_harness.Batch(BatchPurpose.Validate), typeof(CrateExtra), [new CrateExtra()]));

            Assert.Contains("no sequence", refusal.Message, StringComparison.Ordinal);
        }

        [Fact]
        public async Task A_batch_writing_a_buffered_table_below_the_low_water_mark_carries_its_refill()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Allocator.Replenish(Tenant, typeof(Compartment), 300, 399);
            Allocator.Replenish(Tenant, typeof(Item), 500, 563);
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            _ = batch.Save([new Crate { Id = 42, Name = "existing" }]);

            _ = await BatchHarness.SealAsync(batch);

            // The crates' buffer holds 10 of 64; the compartments' and items' are at the mark; the ledgers' was never used.
            Assert.Equal(2, batch.Statements.Count);
            BatchStatement refill = batch.Statements[1];
            Assert.Contains("@sequence_name = N'[sv].[sq_Crates]'", refill.Text, StringComparison.Ordinal);
            Assert.Equal(54L, ((ScalarParameter)Assert.Single(refill.Parameters)).Value);
            Assert.Single(batch.ExecutedSteps.Skip(1));
        }

        [Fact]
        public async Task A_batch_writing_a_table_whose_buffer_was_never_used_carries_no_refill()
        {
            DataBatch batch = _harness.Batch(BatchPurpose.Persist);
            _ = batch.Save([new Crate { Id = 42, Name = "existing" }]);

            _ = await BatchHarness.SealAsync(batch);

            _ = Assert.Single(batch.Statements);
        }

        [Fact]
        public void A_duplicate_primary_key_drops_that_sequences_buffer_and_no_other()
        {
            Allocator.Replenish(Tenant, typeof(Crate), 100, 109);
            Allocator.Replenish(Tenant, typeof(Compartment), 300, 309);

            Allocator.OnDuplicateKey(Tenant, "IX_Crates_Name");
            Assert.Equal(10, Allocator.Buffered(Tenant, typeof(Crate)));

            Allocator.OnDuplicateKey(Tenant + 1, "PK_Crates");
            Assert.Equal(10, Allocator.Buffered(Tenant, typeof(Crate)));

            Allocator.OnDuplicateKey(Tenant, "PK_Crates");
            Assert.Equal(0, Allocator.Buffered(Tenant, typeof(Crate)));
            Assert.Equal(10, Allocator.Buffered(Tenant, typeof(Compartment)));
        }

        public void Dispose()
        {
            _harness.Dispose();
        }

        /// <summary>
        ///     Plays a batch's range statement as if the server ran it: its reader reads the range given,
        ///     its completion applies, and the batch's completion steps run.
        /// </summary>
        /// <param name="batch">The batch.</param>
        /// <param name="first">The range's first id.</param>
        /// <param name="last">The range's last id.</param>
        /// <param name="maxId">The table's largest id; null for an empty table.</param>
        /// <param name="statement">The index of the range statement in the batch.</param>
        /// <returns>A task that completes when the steps ran.</returns>
        private static async Task RunRangeAsync(DataBatch batch, long first, long last, long? maxId, int statement = 0)
        {
            using DataTable range = new();
            _ = range.Columns.Add("First", typeof(long));
            _ = range.Columns.Add("Last", typeof(long));
            _ = range.Columns.Add("MaxId", typeof(long));
            _ = range.Rows.Add(first, last, maxId is long value ? value : DBNull.Value);
            using DataTableReader reader = new(range);
            ResultSetCursor cursor = new(reader);

            await batch.Statements[statement].Reader!(cursor, Token);
            await cursor.EndAsync(Token);
            cursor.ApplyCompletions();
            foreach (Func<CancellationToken, Task> step in batch.ExecutedSteps)
            {
                await step(Token);
            }
        }

        /// <summary>A crate reservation whose one table's statement ran but failed to settle its ids.</summary>
        /// <param name="failure">The failure.</param>
        /// <returns>The reservation's hold.</returns>
        private ReservationHold FailedHold(Exception failure)
        {
            EntityMetadata crates = _harness.Services.GetRequiredService<IEntityMetadataProvider>().Get(typeof(Crate));
            ReservationHold hold = new(Allocator, crates);
            ReservationHold.Need need = hold.Add(new SequenceBuffer(Tenant, Allocator.SequenceOf(crates)), [], pending: 1);
            hold.Fail(need, failure);
            return hold;
        }

        /// <summary>A collector of one of the data layer's counters, from now on.</summary>
        /// <param name="name">The counter.</param>
        /// <returns>The collector.</returns>
        private MetricCollector<long> Collector(string name)
        {
            return new MetricCollector<long>(_harness.Services.GetRequiredService<IMeterFactory>(), DataTelemetryNames.MeterName, name);
        }

        /// <summary>A new crate with new compartments, each with new items.</summary>
        /// <param name="compartments">The compartments.</param>
        /// <param name="items">The items of each compartment.</param>
        /// <returns>The crate.</returns>
        private static Crate Packed(int compartments, int items)
        {
            return new Crate
            {
                Name = "packed",
                Compartments = [.. Enumerable.Range(0, compartments).Select(_ => new Compartment { Items = [.. Enumerable.Range(0, items).Select(static _ => new Item { Label = "item" })] })],
            };
        }

        /// <summary>
        ///     The fixture tenant's database, which tells only its tenant and where it lives: a buffered
        ///     reservation reads nothing else of it, and it never opens a connection or composes a batch.
        /// </summary>
        /// <param name="location">Where the database lives; null when it cannot tell.</param>
        private sealed class LocatedDatabase(TenantLocation? location) : ITenantDatabase, IBatchConnection
        {
            /// <inheritdoc />
            public int TenantId => Tenant;

            /// <inheritdoc />
            public TenantLocation? Location => location;

            /// <inheritdoc />
            public QueryexSchema Schema => throw new NotSupportedException("A buffered reservation reads no schema.");

            /// <inheritdoc />
            public QueryexContextValues Context => throw new NotSupportedException("A buffered reservation binds no context values.");

            /// <inheritdoc />
            public MultilingualShape Shape => throw new NotSupportedException("A buffered reservation compiles no query.");

            /// <inheritdoc />
            public int ContentSlot => throw new NotSupportedException("A buffered reservation compiles no query.");

            /// <inheritdoc />
            public int? UserId => null;

            /// <inheritdoc />
            public IDataBatch CreateBatch(BatchPurpose purpose)
            {
                throw new NotSupportedException("A buffered reservation composes no batch.");
            }

            /// <inheritdoc />
            public ValueTask<SqlConnection> AcquireAsync(CancellationToken cancellationToken)
            {
                throw new NotSupportedException("A buffered reservation opens no connection.");
            }

            /// <inheritdoc />
            public ValueTask ReleaseAsync(SqlConnection connection)
            {
                return ValueTask.CompletedTask;
            }
        }
    }
}
