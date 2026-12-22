// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.Metrics.Testing;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using System.Diagnostics.Metrics;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Data;
using Tellma.Core.Data.Batches;
using Tellma.Core.Data.Trees;
using Tellma.Core.Queryex;
using Tellma.Core.Tenancy;
using Tellma.Testing.Entities;

namespace Tellma.Core.IntegrationTests.Data
{
    /// <summary>
    ///     The update, delete and tree statements against a fixture database: the not-found, row
    ///     security and stamp checks; the cap and the count of a query's keys; children, siblings and
    ///     blob captures gone with their root in one round trip; a referenced row; a tree's paths,
    ///     cycle fence, depth limit and counts after a save, an activation and a delete with
    ///     descendants; a save under a node a concurrent save moves, and two concurrent saves that
    ///     together close a cycle; the verify statement repairing drift; and the instruments of each.
    /// </summary>
    /// <param name="fixture">The class's database, reset before each test.</param>
    [Trait("Category", "Integration")]
    public class WriteStatementTests(SaveDatabase fixture) : IClassFixture<SaveDatabase>, IAsyncLifetime
    {
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await fixture.ResetAsync();
        }

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            GC.SuppressFinalize(this);
            return ValueTask.CompletedTask;
        }

        [Fact]
        public async Task A_delete_by_ids_of_a_missing_or_a_hidden_row_is_not_found_and_deletes_nothing()
        {
            Widget shown = NewWidget("w1", "shown");
            Widget hidden = NewWidget("w2", "hidden");
            _ = await CreateAsync(shown, hidden);

            BatchAssertionFailedException absent = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Widget>.ByIds([shown.Id, 999_999], null, null))));
            BatchAssertionFailedException concealed = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Widget>.ByIds([shown.Id, hidden.Id], FilterTree.Leaf("Name1 != 'hidden'"), null))));

            Assert.Equal((TellmaSqlErrors.NotFound, TellmaSqlErrors.NotFoundCode), (absent.Number, absent.Code));
            Assert.Equal([999_999L], absent.MissingIds);
            Assert.Equal([hidden.Id], concealed.MissingIds);
            Assert.Equal(2, await CountAsync("[fixture].[Widgets]"));
        }

        [Fact]
        public async Task A_delete_by_ids_of_a_row_outside_the_grant_filter_is_refused_and_deletes_nothing()
        {
            Widget granted = NewWidget("w1", "granted");
            Widget other = NewWidget("w2", "other");
            _ = await CreateAsync(granted, other);

            RowSecurityException refusal = await Assert.ThrowsAsync<RowSecurityException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Widget>.ByIds([granted.Id, other.Id], null, FilterTree.Leaf("Name1 = 'granted'")))));

            Assert.NotNull(refusal.StatementOrdinal);
            Assert.Equal(2, await CountAsync("[fixture].[Widgets]"));
        }

        [Fact]
        public async Task A_delete_with_a_stale_stamp_is_a_conflict_that_names_the_last_modifier()
        {
            Widget widget = NewWidget("w1", "widget");
            _ = await CreateAsync(widget);
            DateTimeOffset read = widget.ModifiedAt;
            BatchResult<UpdateReceipt>? renamed = null;
            _ = await RunAsync(batch => renamed = batch.Update(new UpdateSpec<Widget>.ByIds([widget.Id], null, null, new Dictionary<string, object?> { ["Name1"] = "renamed" })));
            DateTimeOffset stored = await StampAsync(widget.Id);

            ConcurrencyConflictException conflict = await Assert.ThrowsAsync<ConcurrencyConflictException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Widget>.ByIds([widget.Id], null, null, [read]))));

            ConflictRow row = Assert.Single(conflict.Conflicts);
            Assert.Equal((widget.Id, false, stored, WellKnownIds.SystemUserId), (row.Id, row.IsMissing, row.ModifiedAt, row.ModifiedById));
            Assert.Equal([widget.Id], renamed!.Value.UpdatedIds);

            // --- The stamp it now holds deletes it ---
            _ = await RunAsync(batch => batch.Delete(new DeleteSpec<Widget>.ByIds([widget.Id], null, null, [stored])));
            Assert.Equal(0, await CountAsync("[fixture].[Widgets]"));
        }

        [Fact]
        public async Task A_delete_takes_the_children_grandchildren_and_sibling_with_its_root_and_captures_their_blobs_in_one_round_trip()
        {
            await fixture.SeedBlobsAsync(11, 12);
            WidgetPart part = new() { Ordinal = 1, Notes = "a", DrawingId = 12, PartNotes = [new WidgetPartNote { Text = "note" }] };
            Widget widget = NewWidget("w1", "widget", part);
            widget.ImageId = 11;
            Widget kept = NewWidget("w2", "kept", new WidgetPart { Ordinal = 1, Notes = "b" });
            _ = await CreateAsync(widget, kept);
            await SqlServerFixture.ExecuteAsync(fixture.ConnectionString, string.Create(CultureInfo.InvariantCulture, $"INSERT INTO [fixture].[WidgetExtras] ([Id], [Note]) VALUES ({widget.Id}, N'extra');"));

            // --- The delete, and the captures read back in the same batch ---
            DeleteHandle? handle = null;
            BatchResult<RawResult>? captured = null;
            BatchOutcome outcome = await RunAsync(batch =>
            {
                handle = batch.Delete(new DeleteSpec<Widget>.ByIds([widget.Id], null, null));
                captured = batch.Sql(
                    $"SELECT (SELECT CONCAT([RowId], ':', [OldBlobId], ':', ISNULL(CAST([NewBlobId] AS varchar(11)), '-')) FROM {handle.Captures[0].Identifier}) + '|' + (SELECT CONCAT([RowId], ':', [OldBlobId], ':', ISNULL(CAST([NewBlobId] AS varchar(11)), '-')) FROM {handle.Captures[1].Identifier}) AS [Captured];",
                    new SqlOptions(resultSets: 1));
            });

            Assert.Equal(1, outcome.RoundTrips);
            Assert.Equal([widget.Id], handle!.Receipt.Value.DeletedIds);
            Assert.Equal($"{widget.Id}:11:-|{part.Id}:12:-", ((string[])captured!.Value.ResultSets[0].GetBuffer(0))[0]);
            Assert.Equal((1, 1, 0, 0), (await CountAsync("[fixture].[Widgets]"), await CountAsync("[fixture].[WidgetParts]"), await CountAsync("[fixture].[WidgetPartNotes]"), await CountAsync("[fixture].[WidgetExtras]")));
        }

        [Fact]
        public async Task A_delete_by_query_past_its_cap_or_of_another_count_is_refused_and_one_that_matches_deletes_its_rows()
        {
            _ = await CreateAsync(NewWidget("w1", "x"), NewWidget("w2", "x"), NewWidget("w3", "x"), NewWidget("w4", "y"));
            var named = FilterTree.Leaf("Name1 = 'x'");

            BatchAssertionFailedException capped = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Widget>.ByQuery(named, null, Cap: 2, ExpectedCount: 3))));
            BatchAssertionFailedException miscounted = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Widget>.ByQuery(named, null, Cap: 5, ExpectedCount: 2))));
            Assert.Equal(4, await CountAsync("[fixture].[Widgets]"));

            DeleteHandle? handle = null;
            BatchOutcome outcome = await RunAsync(batch => handle = batch.Delete(new DeleteSpec<Widget>.ByQuery(named, null, Cap: 5, ExpectedCount: 3)));

            Assert.Equal((TellmaSqlErrors.LimitExceeded, TellmaSqlErrors.DeleteCapExceededCode), (capped.Number, capped.Code));
            Assert.Equal((TellmaSqlErrors.CountMismatch, TellmaSqlErrors.DeleteCountMismatchCode), (miscounted.Number, miscounted.Code));
            Assert.Equal((1, 3), (outcome.RoundTrips, handle!.Receipt.Value.DeletedIds.Count));
            Assert.Equal(1, await CountAsync("[fixture].[Widgets]"));
        }

        [Fact]
        public async Task A_row_another_row_references_is_a_foreign_key_violation()
        {
            Node target = NewNode("target", null);
            _ = await CreateAsync(target);
            Node referrer = NewNode("referrer", null);
            referrer.Links = [new Link { OtherNodeId = target.Id }];
            _ = await CreateAsync(referrer);

            ForeignKeyViolationException violation = await Assert.ThrowsAsync<ForeignKeyViolationException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Node>.ByIds([target.Id], null, null))));

            Assert.Contains("Links", violation.ConstraintName, StringComparison.Ordinal);
            Assert.Equal(ForeignKeyConflict.StillReferenced, violation.Conflict);

            // The referrer goes with its own link.
            _ = await RunAsync(batch => batch.Delete(new DeleteSpec<Node>.ByIds([referrer.Id], null, null)));
            Assert.Equal((1, 0), (await CountAsync("[fixture].[Nodes]"), await CountAsync("[fixture].[Links]")));
        }

        [Fact]
        public async Task An_all_or_nothing_update_refuses_a_missing_row_and_a_row_outside_its_grant()
        {
            Widget first = NewWidget("w1", "a");
            Widget second = NewWidget("w2", "b");
            _ = await CreateAsync(first, second);
            Dictionary<string, object?> rename = new() { ["Name1"] = "c" };

            BatchAssertionFailedException missing = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => RunAsync(batch => batch.Update(new UpdateSpec<Widget>.ByIds([first.Id, 999_999], null, null, rename, AllOrNothing: true))));
            _ = await Assert.ThrowsAsync<RowSecurityException>(
                () => RunAsync(batch => batch.Update(new UpdateSpec<Widget>.ByIds([first.Id, second.Id], null, FilterTree.Leaf("Name1 = 'a'"), rename, AllOrNothing: true))));
            BatchAssertionFailedException capped = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => RunAsync(batch => batch.Update(new UpdateSpec<Widget>.ByQuery(FilterTree.Leaf("Name1 != 'z'"), null, rename, Cap: 1, ExpectedCount: 2))));

            Assert.Equal([999_999L], missing.MissingIds);
            Assert.Equal(TellmaSqlErrors.UpdateCapExceededCode, capped.Code);
            Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM [fixture].[Widgets] WHERE [Name1] = 'c';"));

            // --- Without all-or-nothing, the rows outside the grant are skipped ---
            BatchResult<UpdateReceipt>? receipt = null;
            _ = await RunAsync(batch => receipt = batch.Update(new UpdateSpec<Widget>.ByIds([first.Id, second.Id], null, FilterTree.Leaf("Name1 = 'a'"), rename)));
            Assert.Equal([first.Id], receipt!.Value.UpdatedIds);
        }

        [Fact]
        public async Task A_repeated_deactivation_writes_no_row_and_no_history_and_stamps_once()
        {
            Widget widget = NewWidget("w1", "widget");
            _ = await CreateAsync(widget);
            Dictionary<string, object?> deactivate = new() { ["IsActive"] = false };

            BatchResult<UpdateReceipt>? first = null;
            BatchResult<UpdateReceipt>? again = null;
            BatchOutcome outcome = await RunAsync(batch => first = batch.Update(new UpdateSpec<Widget>.ByIds([widget.Id], null, null, deactivate)));
            DateTimeOffset stamped = await StampAsync(widget.Id);
            _ = await RunAsync(batch => again = batch.Update(new UpdateSpec<Widget>.ByIds([widget.Id], null, null, deactivate)));

            Assert.Equal(1, outcome.RoundTrips);
            Assert.Equal([widget.Id], first!.Value.UpdatedIds);
            Assert.Empty(again!.Value.UpdatedIds);
            Assert.Equal(stamped, await StampAsync(widget.Id));
            Assert.NotEqual(widget.ModifiedAt, stamped);
            Assert.Equal(1, await ScalarAsync<int>(string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [fixture].[WidgetsHistory] WHERE [Id] = {widget.Id};")));
        }

        [Fact]
        public async Task A_tree_save_paths_its_rows_by_id_and_a_move_repaths_the_subtree_and_recounts_both_ancestors()
        {
            Node root = NewNode("root", null);
            Node other = NewNode("other", null);
            _ = await CreateAsync(root, other);
            Node child = NewNode("child", root.Id);
            _ = await CreateAsync(child);
            Node grandchild = NewNode("grandchild", child.Id);
            _ = await CreateAsync(grandchild);
            Assert.Equal($"/{root.Id}/{child.Id}/{grandchild.Id}/", await PathAsync(grandchild.Id));
            using Instruments instruments = new(fixture);

            child.ParentId = other.Id;
            _ = await SaveAsync(child);
            Assert.Equal(1, instruments.Recomputes());

            Assert.Equal($"/{other.Id}/{child.Id}/", await PathAsync(child.Id));
            Assert.Equal($"/{other.Id}/{child.Id}/{grandchild.Id}/", await PathAsync(grandchild.Id));
            Assert.Equal("child:2:2|grandchild:1:1|other:3:3|root:1:1", await CountsAsync());
        }

        [Fact]
        public async Task A_saved_row_under_another_moved_row_of_its_payload_is_pathed_once_under_the_new_parent()
        {
            // root > a > b > c, and other: the payload moves a under other and renames c, whose parent b is not in the payload.
            Node root = NewNode("root", null);
            Node other = NewNode("other", null);
            _ = await CreateAsync(root, other);
            Node a = NewNode("a", root.Id);
            _ = await CreateAsync(a);
            Node b = NewNode("b", a.Id);
            _ = await CreateAsync(b);
            Node c = NewNode("c", b.Id);
            _ = await CreateAsync(c);

            a.ParentId = other.Id;
            c.Name = "renamed";
            _ = await SaveAsync(a, c);

            Assert.Equal($"/{other.Id}/{a.Id}/", await PathAsync(a.Id));
            Assert.Equal($"/{other.Id}/{a.Id}/{b.Id}/", await PathAsync(b.Id));
            Assert.Equal($"/{other.Id}/{a.Id}/{b.Id}/{c.Id}/", await PathAsync(c.Id));
            Assert.Equal("renamed", await ScalarAsync<string>(string.Create(CultureInfo.InvariantCulture, $"SELECT [Name] FROM [fixture].[Nodes] WHERE [Id] = {c.Id};")));
            Assert.Equal("a:3:3|b:2:2|c:1:1|other:4:4|root:1:1", await CountsAsync());
        }

        [Fact]
        public async Task An_update_by_query_of_another_count_is_refused_and_one_that_matches_updates_its_rows()
        {
            Widget first = NewWidget("w1", "a");
            Widget second = NewWidget("w2", "b");
            Widget third = NewWidget("w3", "z");
            _ = await CreateAsync(first, second, third);
            Dictionary<string, object?> rename = new() { ["Name1"] = "c" };
            var query = FilterTree.Leaf("Name1 != 'z'");

            // --- Another count than expected, under the cap: refused, nothing written ---
            BatchAssertionFailedException mismatch = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => RunAsync(batch => batch.Update(new UpdateSpec<Widget>.ByQuery(query, null, rename, Cap: 5, ExpectedCount: 3))));
            Assert.Equal(TellmaSqlErrors.UpdateCountMismatchCode, mismatch.Code);
            Assert.Equal(0, await ScalarAsync<int>("SELECT COUNT(*) FROM [fixture].[Widgets] WHERE [Name1] = 'c';"));

            // --- The expected count, stamped: the matching rows take the value, the others keep theirs ---
            BatchResult<UpdateReceipt>? receipt = null;
            _ = await RunAsync(batch => receipt = batch.Update(new UpdateSpec<Widget>.ByQuery(query, null, rename, Cap: 2, ExpectedCount: 2)));
            Assert.Equal([first.Id, second.Id], receipt!.Value.UpdatedIds.Order());
            Assert.Equal("w1:c|w2:c|w3:z", await ScalarAsync<string>("SELECT STRING_AGG(CONCAT([Subject], ':', [Name1]), '|') WITHIN GROUP (ORDER BY [Subject]) FROM [fixture].[Widgets];"));
            Assert.NotEqual(first.ModifiedAt, await StampAsync(first.Id));
        }

        [Fact]
        public async Task A_save_that_closes_a_cycle_is_refused_by_the_fence()
        {
            Node root = NewNode("root", null);
            _ = await CreateAsync(root);
            Node child = NewNode("child", root.Id);
            _ = await CreateAsync(child);

            root.ParentId = child.Id;
            TreeCycleException cycle = await Assert.ThrowsAsync<TreeCycleException>(() => SaveAsync(root));

            Assert.Equal(typeof(Node), cycle.EntityType);
            Assert.Equal($"/{root.Id}/", await PathAsync(root.Id));
        }

        [Fact]
        public async Task A_save_under_a_node_a_concurrent_save_is_moving_paths_under_the_new_node()
        {
            // root > a > b, and other: a rival does what a save moving a under other does, the move first.
            (Node root, Node other, Node a, Node b) = await ForkAsync();
            using Instruments instruments = new(fixture);
            await using SqlConnection rival = await OpenAsync();
            int session = await ScalarInAsync(rival, transaction: null, "SET DEADLOCK_PRIORITY HIGH;\nSELECT @@SPID;");
            await using var rivalTransaction = (SqlTransaction)await rival.BeginTransactionAsync(Token);
            _ = await ScalarInAsync(rival, rivalTransaction, string.Create(
                CultureInfo.InvariantCulture, $"UPDATE [fixture].[Nodes] SET [ParentId] = {other.Id}, [Node] = hierarchyid::Parse('/{other.Id}/{a.Id}/') WHERE [Id] = {a.Id};\nSELECT 0;"));

            // --- A new row under b holds b once it read b's node, then waits to recount a ---
            Node c = NewNode("c", b.Id);
            Task<SaveReceipt> save = CreateAsync(c);
            await WaitUntilAsync(() => IsBlockedByAsync(session), save);

            // The rival's re-path of b waits for that hold: the save, the deadlock's victim, runs again after the move.
            _ = await ScalarInAsync(rival, rivalTransaction, string.Create(
                CultureInfo.InvariantCulture, $"UPDATE [fixture].[Nodes] SET [Node] = hierarchyid::Parse('/{other.Id}/{a.Id}/{b.Id}/') WHERE [Id] = {b.Id};\nSELECT 0;"));
            await rivalTransaction.CommitAsync(Token);
            _ = await save;

            Assert.Equal($"/{other.Id}/{a.Id}/{b.Id}/{c.Id}/", await PathAsync(c.Id));
            Assert.Equal([(DataMetrics.ReportedClass, "1205")], instruments.Retries());
            Assert.Equal($"/{root.Id}/", await PathAsync(root.Id));
        }

        [Fact]
        public async Task Two_concurrent_saves_that_together_close_a_cycle_serialise_and_the_second_is_refused_by_the_fence()
        {
            // root > a > b, and other: the first save moves a under other, the second other under b.
            (Node root, Node other, Node a, Node b) = await ForkAsync();
            using Instruments instruments = new(fixture);

            // --- A rival holds root, so the first save waits in its recount holding other, which the second saves ---
            await using SqlConnection rival = await OpenAsync();
            int session = await ScalarInAsync(rival, transaction: null, "SELECT @@SPID;");
            await using var rivalTransaction = (SqlTransaction)await rival.BeginTransactionAsync(Token);
            _ = await ScalarInAsync(rival, rivalTransaction, string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [fixture].[Nodes] WITH (UPDLOCK, ROWLOCK) WHERE [Id] = {root.Id};"));

            a.ParentId = other.Id;
            Task<SaveReceipt> first = SaveAsync(a);
            await WaitUntilAsync(() => IsBlockedByAsync(session), first);
            other.ParentId = b.Id;
            Task<SaveReceipt> second = SaveAsync(other);
            await WaitUntilAsync(() => IsWaitingAsync(2), second);

            // --- Released, the first commits; the second, which waited for it, sees the move and the cycle ---
            await rivalTransaction.CommitAsync(Token);
            _ = await first;
            _ = await Assert.ThrowsAsync<TreeCycleException>(() => second);

            Assert.Empty(instruments.Retries());
            Assert.Equal($"{other.Id}:-", await ParentsAsync(a, other));
        }

        [Fact]
        public async Task Two_concurrent_saves_that_together_close_a_cycle_deadlock_and_the_re_run_victim_is_refused_by_the_fence()
        {
            // root > a > b, and other: one save moves other under b, the other a under other.
            (Node root, Node other, Node a, Node b) = await ForkAsync();
            using Instruments instruments = new(fixture);

            // --- A rival holds b, so the save of other waits for b, the parent it reads, holding other ---
            await using SqlConnection rival = await OpenAsync();
            int session = await ScalarInAsync(rival, transaction: null, "SELECT @@SPID;");
            await using var rivalTransaction = (SqlTransaction)await rival.BeginTransactionAsync(Token);
            _ = await ScalarInAsync(rival, rivalTransaction, string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [fixture].[Nodes] WITH (UPDLOCK, ROWLOCK) WHERE [Id] = {b.Id};"));

            other.ParentId = b.Id;
            Task<SaveReceipt> moveOther = SaveAsync(other);
            await WaitUntilAsync(() => IsBlockedByAsync(session), moveOther);
            a.ParentId = other.Id;
            Task<SaveReceipt> moveA = SaveAsync(a);
            await WaitUntilAsync(() => IsWaitingAsync(2), moveA);

            // --- Released, the save of other recounts a, which the save of a holds while it waits for other ---
            await rivalTransaction.CommitAsync(Token);
            Exception?[] errors = await Task.WhenAll(OutcomeAsync(moveOther), OutcomeAsync(moveA));

            Assert.Single(errors, static error => error is null);
            _ = Assert.IsType<TreeCycleException>(Assert.Single(errors, static error => error is not null));
            Assert.Equal([(DataMetrics.ReportedClass, "1205")], instruments.Retries());

            // Whichever won, its move stands alone: no parent chain closes on itself.
            Assert.Contains(await ParentsAsync(a, other), (string[])[$"{other.Id}:-", $"{root.Id}:{b.Id}"]);
        }

        [Fact]
        public async Task A_chain_at_the_depth_limit_is_saved_and_one_level_deeper_is_refused()
        {
            // The fixture's tree is eight levels deep at most.
            Node[] chain = [.. Enumerable.Range(1, 9).Select(static level => NewNode(string.Create(CultureInfo.InvariantCulture, $"n{level}"), null))];
            _ = await CreateAsync(chain[0]);
            for (int level = 1; level < 8; level++)
            {
                chain[level].ParentId = chain[level - 1].Id;
                _ = await CreateAsync(chain[level]);
            }

            chain[8].ParentId = chain[7].Id;
            TreeDepthExceededException deep = await Assert.ThrowsAsync<TreeDepthExceededException>(() => CreateAsync(chain[8]));

            Assert.Equal(typeof(Node), deep.EntityType);
            Assert.Equal(8, await CountAsync("[fixture].[Nodes]"));
            Assert.Equal(8, await ScalarAsync<int>(string.Create(CultureInfo.InvariantCulture, $"SELECT [SubtreeCount] FROM [fixture].[Nodes] WHERE [Id] = {chain[0].Id};")));
        }

        [Fact]
        public async Task A_deactivation_recounts_the_active_counts_of_the_ancestors_in_one_round_trip()
        {
            (Node root, Node child, _) = await ChainAsync();
            using Instruments instruments = new(fixture);

            BatchOutcome outcome = await RunAsync(batch => batch.Update(new UpdateSpec<Node>.ByIds([child.Id], null, null, new Dictionary<string, object?> { ["IsActive"] = false })));
            Assert.Equal(1, outcome.RoundTrips);
            Assert.Equal(1, instruments.Recomputes());
            Assert.Equal("child:2:1|grandchild:1:1|root:3:2", await CountsAsync());

            _ = await RunAsync(batch => batch.Update(new UpdateSpec<Node>.ByIds([child.Id, root.Id], null, null, new Dictionary<string, object?> { ["IsActive"] = true })));
            Assert.Equal("child:2:2|grandchild:1:1|root:3:3", await CountsAsync());
        }

        [Fact]
        public async Task A_delete_with_descendants_refuses_a_hidden_root_or_a_closure_outside_its_grant_and_else_deletes_the_subtree()
        {
            (Node root, Node child, Node grandchild) = await ChainAsync();
            using Instruments instruments = new(fixture);

            BatchAssertionFailedException hidden = await Assert.ThrowsAsync<BatchAssertionFailedException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Node>.WithDescendants([child.Id], FilterTree.Leaf("Code != 'child'"), null))));
            _ = await Assert.ThrowsAsync<RowSecurityException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Node>.WithDescendants([child.Id], null, FilterTree.Leaf("Code != 'grandchild'")))));
            Assert.Equal([child.Id], hidden.MissingIds);
            Assert.Equal(3, await CountAsync("[fixture].[Nodes]"));

            DeleteHandle? handle = null;
            BatchOutcome outcome = await RunAsync(batch => handle = batch.Delete(new DeleteSpec<Node>.WithDescendants([child.Id], null, null)));

            Assert.Equal(1, outcome.RoundTrips);
            Assert.Equal([child.Id, grandchild.Id], handle!.Receipt.Value.DeletedIds.Order());
            Assert.Equal((2, 1), (instruments.Deleted(), instruments.Recomputes()));
            Assert.Equal("root:1:1", await CountsAsync());
            Assert.Equal($"/{root.Id}/", await PathAsync(root.Id));
        }

        [Fact]
        public async Task A_delete_of_a_parent_without_its_descendants_is_a_foreign_key_violation()
        {
            (Node root, _, _) = await ChainAsync();

            ForeignKeyViolationException violation = await Assert.ThrowsAsync<ForeignKeyViolationException>(
                () => RunAsync(batch => batch.Delete(new DeleteSpec<Node>.ByIds([root.Id], null, null))));

            // --- A self-reference: the message's keyword alone tells the side ---
            Assert.Equal(ForeignKeyConflict.StillReferenced, violation.Conflict);
            Assert.Equal(3, await CountAsync("[fixture].[Nodes]"));
        }

        [Fact]
        public async Task The_verify_statement_repairs_drifted_counts_once_logs_the_repair_and_then_finds_none()
        {
            (Node root, _, _) = await ChainAsync();
            using Instruments instruments = new(fixture);
            await SqlServerFixture.ExecuteAsync(
                fixture.ConnectionString,
                string.Create(CultureInfo.InvariantCulture, $"UPDATE [fixture].[Nodes] SET [SubtreeCount] = 9, [ActiveSubtreeCount] = 0 WHERE [Id] = {root.Id};"));

            int repaired = await VerifyAsync();
            int again = await VerifyAsync();

            Assert.Equal((1, 0), (repaired, again));
            Assert.Equal((2, 1), (instruments.Recomputes(), instruments.Repairs()));
            Assert.Equal("child:2:2|grandchild:1:1|root:3:3", await CountsAsync());
            FakeLogRecord record = Assert.Single(fixture.Logs.GetSnapshot(), static record => record.Id.Name == "TreeVerify.Repaired");
            Assert.Equal(LogLevel.Warning, record.Level);
        }

        /// <summary>A new widget.</summary>
        /// <param name="subject">The write-once subject, unique.</param>
        /// <param name="name">The name.</param>
        /// <param name="parts">The parts.</param>
        /// <returns>The widget.</returns>
        private static Widget NewWidget(string subject, string name, params WidgetPart[] parts)
        {
            return new Widget { Subject = subject, Name1 = name, Parts = [.. parts] };
        }

        /// <summary>A new node.</summary>
        /// <param name="code">The unique code, also its name.</param>
        /// <param name="parentId">The parent, or null for a root.</param>
        /// <returns>The node.</returns>
        private static Node NewNode(string code, int? parentId)
        {
            return new Node { Code = code, Name = code, ParentId = parentId };
        }

        /// <summary>Creates the chain root, child and grandchild, one save each.</summary>
        /// <returns>The nodes.</returns>
        private async Task<(Node Root, Node Child, Node Grandchild)> ChainAsync()
        {
            Node root = NewNode("root", null);
            _ = await CreateAsync(root);
            Node child = NewNode("child", root.Id);
            _ = await CreateAsync(child);
            Node grandchild = NewNode("grandchild", child.Id);
            _ = await CreateAsync(grandchild);
            return (root, child, grandchild);
        }

        /// <summary>Creates the fork root > a > b beside the root other, one save per level.</summary>
        /// <returns>The nodes.</returns>
        private async Task<(Node Root, Node Other, Node A, Node B)> ForkAsync()
        {
            Node root = NewNode("root", null);
            Node other = NewNode("other", null);
            _ = await CreateAsync(root, other);
            Node a = NewNode("a", root.Id);
            _ = await CreateAsync(a);
            Node b = NewNode("b", a.Id);
            _ = await CreateAsync(b);
            return (root, other, a, b);
        }

        /// <summary>The stored parents of two nodes, <c>first:second</c>, a root's as <c>-</c>.</summary>
        /// <param name="first">The first node.</param>
        /// <param name="second">The second node.</param>
        /// <returns>The parents.</returns>
        private Task<string> ParentsAsync(Node first, Node second)
        {
            return ScalarAsync<string>(string.Create(
                CultureInfo.InvariantCulture,
                $"SELECT CONCAT(ISNULL(CAST((SELECT [ParentId] FROM [fixture].[Nodes] WHERE [Id] = {first.Id}) AS varchar(20)), '-'), ':', ISNULL(CAST((SELECT [ParentId] FROM [fixture].[Nodes] WHERE [Id] = {second.Id}) AS varchar(20)), '-'));"));
        }

        /// <summary>The exception a task ends with, or null when it succeeds.</summary>
        /// <param name="work">The task.</param>
        /// <returns>The exception, or null.</returns>
        private static async Task<Exception?> OutcomeAsync(Task work)
        {
            try
            {
                await work;
                return null;
            }
            catch (Exception error)
            {
                return error;
            }
        }

        /// <summary>Reserves ids for new rows, then saves them: the reservation first, then the persist.</summary>
        /// <typeparam name="TEntity">The root entity.</typeparam>
        /// <param name="rows">The rows.</param>
        /// <returns>The receipt.</returns>
        private async Task<SaveReceipt> CreateAsync<TEntity>(params TEntity[] rows)
            where TEntity : class
        {
            await using AsyncServiceScope scope = fixture.CreateScope();
            ITenantDatabase database = scope.ServiceProvider.GetRequiredService<ITenantDatabase>();
            IIdAllocator allocator = scope.ServiceProvider.GetRequiredService<IIdAllocator>();

            IDataBatch validate = database.CreateBatch(BatchPurpose.Validate);
            using IdReservation reservation = allocator.Reserve(validate, typeof(TEntity), rows);
            if (!reservation.IsImmediate)
            {
                _ = await validate.ExecuteAsync(Token);
            }

            reservation.Assign(rows);
            IDataBatch persist = database.CreateBatch(BatchPurpose.Persist);
            SaveHandle handle = persist.Save(rows);
            _ = await persist.ExecuteAsync(Token);
            return handle.Receipt.Value;
        }

        /// <summary>Saves existing rows in a persist batch of their own.</summary>
        /// <typeparam name="TEntity">The root entity.</typeparam>
        /// <param name="rows">The rows.</param>
        /// <returns>The receipt.</returns>
        private async Task<SaveReceipt> SaveAsync<TEntity>(params TEntity[] rows)
            where TEntity : class
        {
            SaveHandle? handle = null;
            _ = await RunAsync(batch => handle = batch.Save(rows));
            return handle!.Receipt.Value;
        }

        /// <summary>Composes and runs one persist batch.</summary>
        /// <param name="compose">Appends the batch's statements.</param>
        /// <returns>The batch's outcome.</returns>
        private async Task<BatchOutcome> RunAsync(Action<IDataBatch> compose)
        {
            await using AsyncServiceScope scope = CreateScope();
            IDataBatch batch = scope.ServiceProvider.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Persist);
            compose(batch);
            return await batch.ExecuteAsync(Token);
        }

        /// <summary>
        ///     Opens a scope of the system user whose request context carries the tenant's settings,
        ///     which the update and delete statements compile their filters under.
        /// </summary>
        /// <returns>The scope.</returns>
        private AsyncServiceScope CreateScope()
        {
            AsyncServiceScope scope = fixture.CreateScope();
            IRequestContextHolder holder = scope.ServiceProvider.GetRequiredService<IRequestContextHolder>();
            holder.Set(holder.Current with
            {
                TenantSettings = new TenantSettings
                {
                    TenantId = FixtureTenant.TenantId,
                    Tag = VersionTag.New(),
                    Names = ["Fixture", null, null],
                    Languages = [new LanguageInfo("en", "English", "E", false)],
                    Shape = MultilingualShape.All,
                    Calendars = [],
                    TimeZone = TimeZoneInfo.Utc,
                    SqlServerTimeZoneName = "UTC",
                    ModifiedAt = DateTimeOffset.UnixEpoch,
                    Entries = new Dictionary<string, System.Text.Json.JsonElement>(),
                },
            });
            return scope;
        }

        /// <summary>Runs the verify statement of the node tree in a maintenance batch of its own.</summary>
        /// <returns>How many rows it repaired.</returns>
        private async Task<int> VerifyAsync()
        {
            await using AsyncServiceScope scope = CreateScope();
            var batch = (DataBatch)scope.ServiceProvider.GetRequiredService<ITenantDatabase>().CreateBatch(BatchPurpose.Maintenance);
            EntityMetadata nodes = scope.ServiceProvider.GetRequiredService<IEntityMetadataProvider>().Get(typeof(Node));
            BatchResult<int> repaired = fixture.Tenant.Services.GetRequiredService<TreeStatements>().Verify(batch, nodes);
            BatchOutcome outcome = await batch.ExecuteAsync(Token);
            Assert.Equal(1, outcome.RoundTrips);
            return repaired.Value;
        }

        /// <summary>The node path of a node.</summary>
        /// <param name="id">The node.</param>
        /// <returns>The path.</returns>
        private Task<string> PathAsync(int id)
        {
            return ScalarAsync<string>(string.Create(CultureInfo.InvariantCulture, $"SELECT [Node].ToString() FROM [fixture].[Nodes] WHERE [Id] = {id};"));
        }

        /// <summary>Every node's counts, <c>code:subtree:active</c>, in code order.</summary>
        /// <returns>The counts.</returns>
        private Task<string> CountsAsync()
        {
            return ScalarAsync<string>("SELECT STRING_AGG(CONCAT([Code], ':', [SubtreeCount], ':', [ActiveSubtreeCount]), '|') WITHIN GROUP (ORDER BY [Code]) FROM [fixture].[Nodes];");
        }

        /// <summary>The stored stamp of a widget.</summary>
        /// <param name="id">The widget.</param>
        /// <returns>The stamp.</returns>
        private Task<DateTimeOffset> StampAsync(int id)
        {
            return ScalarAsync<DateTimeOffset>(string.Create(CultureInfo.InvariantCulture, $"SELECT [ModifiedAt] FROM [fixture].[Widgets] WHERE [Id] = {id};"));
        }

        /// <summary>The rows of a table.</summary>
        /// <param name="table">The table, delimited.</param>
        /// <returns>The count.</returns>
        private Task<int> CountAsync(string table)
        {
            return ScalarAsync<int>($"SELECT COUNT(*) FROM {table};");
        }

        /// <summary>Opens a side connection to the fixture database.</summary>
        /// <returns>The open connection.</returns>
        private async Task<SqlConnection> OpenAsync()
        {
            SqlConnection connection = new(fixture.ConnectionString);
            await connection.OpenAsync(Token);
            return connection;
        }

        /// <summary>Runs text on a side connection and reads its first value as an <see cref="int" />.</summary>
        /// <param name="connection">The connection.</param>
        /// <param name="transaction">Its transaction, if any.</param>
        /// <param name="text">The text, ending in a select of one integer.</param>
        /// <returns>The value.</returns>
        private static async Task<int> ScalarInAsync(SqlConnection connection, SqlTransaction? transaction, string text)
        {
            await using SqlCommand command = connection.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = text;
            return Convert.ToInt32(await command.ExecuteScalarAsync(Token), CultureInfo.InvariantCulture);
        }

        /// <summary>Whether a request waits for a lock the session holds.</summary>
        /// <param name="session">The session id.</param>
        /// <returns>True when one does.</returns>
        private async Task<bool> IsBlockedByAsync(int session)
        {
            return await SqlServerFixture.ScalarAsync<int>(
                fixture.MasterConnectionString,
                string.Create(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM sys.dm_exec_requests WHERE [blocking_session_id] = {session};")) > 0;
        }

        /// <summary>Whether at least a number of requests on the fixture database wait for locks.</summary>
        /// <param name="count">The number.</param>
        /// <returns>True when that many do.</returns>
        private async Task<bool> IsWaitingAsync(int count)
        {
            return await SqlServerFixture.ScalarAsync<int>(
                fixture.MasterConnectionString,
                $"SELECT COUNT(*) FROM sys.dm_exec_requests WHERE [database_id] = DB_ID(N'{new SqlConnectionStringBuilder(fixture.ConnectionString).InitialCatalog}') AND [blocking_session_id] <> 0;") >= count;
        }

        /// <summary>Polls a condition until it holds, failing when the work it waits on ends first.</summary>
        /// <param name="condition">The condition.</param>
        /// <param name="running">The work that should be waiting.</param>
        /// <returns>A task that completes when the condition holds.</returns>
        /// <exception cref="TimeoutException">It did not hold within 30 seconds.</exception>
        private static async Task WaitUntilAsync(Func<Task<bool>> condition, Task running)
        {
            DateTime deadline = DateTime.UtcNow.AddSeconds(30);
            while (!await condition())
            {
                if (running.IsCompleted)
                {
                    await running;
                    Assert.Fail("The work finished without waiting for the lock it should wait for.");
                }

                if (DateTime.UtcNow > deadline)
                {
                    throw new TimeoutException("The condition did not hold within 30 seconds.");
                }

                await Task.Delay(TimeSpan.FromMilliseconds(25), Token);
            }
        }

        /// <summary>Runs a scalar query against the fixture database.</summary>
        /// <typeparam name="T">The result's type.</typeparam>
        /// <param name="sql">The query.</param>
        /// <returns>The result.</returns>
        private async Task<T> ScalarAsync<T>(string sql)
        {
            return (await SqlServerFixture.ScalarAsync<T>(fixture.ConnectionString, sql))!;
        }

        /// <summary>The delete, tree and retry instruments of the class's host, from the test's start.</summary>
        private sealed class Instruments : IDisposable
        {
            /// <summary>The deleted root rows.</summary>
            private readonly MetricCollector<long> _deleted;

            /// <summary>The tree recomputes.</summary>
            private readonly MetricCollector<long> _recomputes;

            /// <summary>The verify repairs.</summary>
            private readonly MetricCollector<long> _repairs;

            /// <summary>The re-runs.</summary>
            private readonly MetricCollector<long> _retries;

            /// <summary>Starts collecting.</summary>
            /// <param name="fixture">The class's database, whose host the instruments belong to.</param>
            public Instruments(SaveDatabase fixture)
            {
                IMeterFactory meters = fixture.Tenant.Services.GetRequiredService<IMeterFactory>();
                _deleted = new MetricCollector<long>(meters, DataTelemetryNames.MeterName, DataTelemetryNames.RowsDeleted);
                _recomputes = new MetricCollector<long>(meters, DataTelemetryNames.MeterName, DataTelemetryNames.TreeRecomputes);
                _repairs = new MetricCollector<long>(meters, DataTelemetryNames.MeterName, DataTelemetryNames.TreeRepairs);
                _retries = new MetricCollector<long>(meters, DataTelemetryNames.MeterName, DataTelemetryNames.Retries);
            }

            /// <summary>The root rows deleted so far.</summary>
            /// <returns>The sum.</returns>
            public long Deleted()
            {
                return Sum(_deleted);
            }

            /// <summary>The tree recomputes so far.</summary>
            /// <returns>The sum.</returns>
            public long Recomputes()
            {
                return Sum(_recomputes);
            }

            /// <summary>The rows the verify statement repaired so far.</summary>
            /// <returns>The sum.</returns>
            public long Repairs()
            {
                return Sum(_repairs);
            }

            /// <summary>The re-runs, in order.</summary>
            /// <returns>Each re-run's class and error tags.</returns>
            public (string Class, string Error)[] Retries()
            {
                return [.. _retries.GetMeasurementSnapshot().Select(static measurement => ((string)measurement.Tags[DataTelemetryNames.ClassTag]!, (string)measurement.Tags[DataTelemetryNames.ErrorTag]!))];
            }

            /// <inheritdoc />
            public void Dispose()
            {
                _deleted.Dispose();
                _recomputes.Dispose();
                _repairs.Dispose();
                _retries.Dispose();
            }

            /// <summary>The sum of a collector's measurements.</summary>
            /// <param name="collector">The collector.</param>
            /// <returns>The sum.</returns>
            private static long Sum(MetricCollector<long> collector)
            {
                return collector.GetMeasurementSnapshot().Sum(static measurement => measurement.Value);
            }
        }
    }
}
