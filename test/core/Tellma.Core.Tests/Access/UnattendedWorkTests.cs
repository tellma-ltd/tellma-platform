// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Access;
using Tellma.Core.Crud.ExcelRows;
using Tellma.Core.Tests.Crud.Query;

namespace Tellma.Core.Tests.Access
{
    /// <summary>
    ///     The refusal of background work under a sensitive securable: a user is told the work runs
    ///     only while they wait, however recent their sign-in, and a service account that it cannot
    ///     run it, while the system passes; and the entities an export's query reads, found from its
    ///     columns, its filters, its orderings and its child sheets without a batch, a path the caller
    ///     may not read refused first.
    /// </summary>
    public sealed class UnattendedWorkTests : IAsyncDisposable
    {
        /// <summary>The query model, whose counters' and nodes' reads are sensitive.</summary>
        private readonly QueryRig _rig = new();

        /// <summary>The test's cancellation token.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return _rig.DisposeAsync();
        }

        [Fact]
        public async Task A_user_with_a_fresh_step_up_is_refused_work_under_a_sensitive_pair_by_one_coded_error_that_names_it()
        {
            Assert.NotNull(_rig.Assurance);
            await using AsyncServiceScope scope = _rig.Scope();
            UnattendedWork work = scope.ServiceProvider.GetRequiredService<UnattendedWork>();

            ValidationException refused = Assert.Throws<ValidationException>(() => work.Require([Read(QueryModel.Accounts), Read(QueryModel.Counters), Read(QueryModel.Nodes)]));

            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal((JobStartCodes.InteractiveRequired, ValidationPath.Root), (error.Code, error.Path));
            Assert.Equal((QueryModel.Counters, AccessActions.Read), (error.Arguments!["resource"], error.Arguments["action"]));
        }

        [Fact]
        public async Task Work_under_no_sensitive_pair_passes()
        {
            await using AsyncServiceScope scope = _rig.Scope();
            scope.ServiceProvider.GetRequiredService<UnattendedWork>().Require([Read(QueryModel.Accounts), new SecurableRef(QueryModel.Counters, AccessActions.Save)]);
        }

        [Fact]
        public async Task A_service_account_is_refused_as_one_that_cannot_sign_in_and_the_system_passes()
        {
            _rig.Kind = PrincipalKind.ServiceAccount;
            await using (AsyncServiceScope service = _rig.Scope())
            {
                _ = Assert.Throws<IndividualRequiredException>(() => service.ServiceProvider.GetRequiredService<UnattendedWork>().Require([Read(QueryModel.Counters)]));
            }

            _rig.Kind = PrincipalKind.System;
            await using AsyncServiceScope system = _rig.Scope();
            system.ServiceProvider.GetRequiredService<UnattendedWork>().Require([Read(QueryModel.Counters)]);
        }

        [Theory]
        [InlineData("Subject", null, null, false)]
        [InlineData("Counter.Number", null, null, false)]
        [InlineData("Counter.Label", null, null, true)]
        [InlineData("Subject", "Counter.Label = 'x'", null, true)]
        [InlineData("Subject", null, "Counter.Label", true)]
        [InlineData("Subject", "Counter.Label = = 'x'", null, false)]
        public async Task An_exports_query_reads_an_entity_its_text_reaches_past_what_it_shows_as_a_related_one(string column, string? filter, string? orderBy, bool reaches)
        {
            _rig.Grant((QueryModel.Tickets, AccessActions.Read, null), (QueryModel.Counters, AccessActions.Read, null));
            await using AsyncServiceScope scope = _rig.Scope();
            ExcelRowsOperation rows = scope.ServiceProvider.GetRequiredService<ExcelRowsOperation>();
            ExportSource source = new ExportSource.ByQuery(filter is null ? null : [filter], null, null, orderBy, null, IncludeInactive: false);

            IReadOnlyList<string> reads = await rows.ReadsOfAsync(QueryModel.Tickets, source, Columns(column), Token);

            Assert.Equal(reaches ? [QueryModel.Tickets, QueryModel.Counters] : [QueryModel.Tickets], reads);
            Assert.Empty(_rig.Script.Batches);
        }

        [Theory]
        [InlineData("Counter.Label", null)]
        [InlineData("Subject", "Counter.Label = 'x'")]
        public async Task A_caller_who_may_not_read_a_path_is_refused_it_and_never_told_that_its_entity_is_sensitive(string column, string? filter)
        {
            // --- No grant on the counters, then one over some of them: a path reads every column only under an unrestricted one ---
            foreach ((string, string, string?)[] grants in new (string, string, string?)[][]
            {
                [(QueryModel.Tickets, AccessActions.Read, null)],
                [(QueryModel.Tickets, AccessActions.Read, null), (QueryModel.Counters, AccessActions.Read, "Number = 1")],
            })
            {
                _rig.Grant(grants);
                await using AsyncServiceScope scope = _rig.Scope();
                ExcelRowsOperation rows = scope.ServiceProvider.GetRequiredService<ExcelRowsOperation>();
                ExportSource source = new ExportSource.ByQuery(filter is null ? null : [filter], null, null, null, null, IncludeInactive: false);

                ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => rows.ReadsOfAsync(QueryModel.Tickets, source, Columns(column), Token));

                Assert.Equal((QueryModel.Counters, AccessActions.Read, ForbiddenReason.RestrictedPath, "Counter.Label"), (refused.Resource, refused.Action, refused.Reason, refused.Path));
            }
        }

        [Fact]
        public async Task A_path_refused_from_a_stale_set_is_checked_again_once_against_the_callers_fresh_grants()
        {
            _rig.Grant((QueryModel.Tickets, AccessActions.Read, null));
            _rig.GrantOnRecheck((QueryModel.Tickets, AccessActions.Read, null), (QueryModel.Counters, AccessActions.Read, null));
            _rig.Clock.Advance(TimeSpan.FromMinutes(1));
            await using AsyncServiceScope scope = _rig.Scope();
            ExcelRowsOperation rows = scope.ServiceProvider.GetRequiredService<ExcelRowsOperation>();

            IReadOnlyList<string> reads = await rows.ReadsOfAsync(QueryModel.Tickets, new ExportSource.All(), Columns("Counter.Label"), Token);

            Assert.Equal([QueryModel.Tickets, QueryModel.Counters], reads);
            Assert.Equal(1, _rig.Revalidations);
        }

        [Fact]
        public async Task An_export_of_no_row_reads_nothing_beyond_its_root()
        {
            _rig.Grant((QueryModel.Tickets, AccessActions.Read, null), (QueryModel.Counters, AccessActions.Read, null));
            await using AsyncServiceScope scope = _rig.Scope();
            ExcelRowsOperation rows = scope.ServiceProvider.GetRequiredService<ExcelRowsOperation>();

            Assert.Equal([QueryModel.Tickets], await rows.ReadsOfAsync(QueryModel.Tickets, new ExportSource.ByIds([], null), Columns("Counter.Label"), Token));
            Assert.Equal([QueryModel.Tickets, QueryModel.Counters], await rows.ReadsOfAsync(QueryModel.Tickets, new ExportSource.ByIds([1], null), Columns("Counter.Label"), Token));
        }

        [Fact]
        public async Task A_start_requires_the_callers_grant_and_leaves_a_sensitive_one_to_the_refusal_without_asking_for_a_sign_in()
        {
            // --- An old sign-in: a denial is still the ordinary one, and a held grant asks for no step-up ---
            _rig.Assurance = null;
            _rig.Grant((QueryModel.Tickets, AccessActions.Read, null));
            await using (AsyncServiceScope denied = _rig.Scope())
            {
                UnattendedWork work = denied.ServiceProvider.GetRequiredService<UnattendedWork>();
                await work.RequireGrantAsync(Read(QueryModel.Tickets), Token);
                ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => work.RequireGrantAsync(Read(QueryModel.Counters), Token));
                Assert.Equal((QueryModel.Counters, ForbiddenReason.NoGrant), (refused.Resource, refused.Reason));
            }

            _rig.Grant((QueryModel.Counters, AccessActions.Read, null));
            await using AsyncServiceScope held = _rig.Scope();
            UnattendedWork granted = held.ServiceProvider.GetRequiredService<UnattendedWork>();
            await granted.RequireGrantAsync(Read(QueryModel.Counters), Token);
            _ = Assert.Throws<ValidationException>(() => granted.Require([Read(QueryModel.Counters)]));
        }

        [Fact]
        public async Task Lookups_are_refused_ahead_of_their_run_for_a_sensitive_target_the_caller_may_read()
        {
            IEntityMetadataProvider metadata = _rig.Services.GetRequiredService<IEntityMetadataProvider>();
            LookupReads counters = new(LooksUp: true, [(metadata.Get(typeof(QmCounter)), false)]);
            _rig.Assurance = null;

            // --- One who may not read the counters finds none, which asks for no sign-in ---
            _rig.Grant((QueryModel.Tickets, AccessActions.Read, null));
            await using (AsyncServiceScope denied = _rig.Scope())
            {
                await denied.ServiceProvider.GetRequiredService<ExcelRowsOperation>().RequireLookupsAsync(QueryModel.Tickets, counters, Token);
            }

            // --- One who may is refused for it, as a start is ---
            _rig.Grant((QueryModel.Tickets, AccessActions.Read, null), (QueryModel.Counters, AccessActions.Read, null));
            await using (AsyncServiceScope old = _rig.Scope())
            {
                ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => old.ServiceProvider.GetRequiredService<ExcelRowsOperation>().RequireLookupsAsync(QueryModel.Tickets, counters, Token));
                Assert.Equal((JobStartCodes.InteractiveRequired, QueryModel.Counters), (Assert.Single(refused.Errors).Code, refused.Errors[0].Arguments!["resource"]));
            }

            // --- The root's own read is asked for by any lookup, and by none when nothing is looked up ---
            _rig.Grant((QueryModel.Counters, AccessActions.Read, null));
            await using AsyncServiceScope root = _rig.Scope();
            ExcelRowsOperation rows = root.ServiceProvider.GetRequiredService<ExcelRowsOperation>();
            _ = await Assert.ThrowsAsync<ValidationException>(() => rows.RequireLookupsAsync(QueryModel.Counters, new LookupReads(LooksUp: true, []), Token));
            await rows.RequireLookupsAsync(QueryModel.Counters, new LookupReads(LooksUp: false, []), Token);
            Assert.Empty(_rig.Script.Batches);
        }

        [Fact]
        public async Task An_exports_child_sheets_reads_count_with_its_own()
        {
            _rig.Grant((QueryModel.Accounts, AccessActions.Read, null), (CoreResources.User, AccessActions.Read, null));
            await using AsyncServiceScope scope = _rig.Scope();
            ExcelRowsOperation rows = scope.ServiceProvider.GetRequiredService<ExcelRowsOperation>();
            ExcelQuery lines = new(QueryModel.Lines, ["Account.CreatedBy.Email"], "Id", null, null, null, null, null);
            ExcelQuery query = new(QueryModel.Accounts, ["Code"], null, null, null, null, null, [lines]);

            Assert.Contains(CoreResources.User, await rows.ReadsOfAsync(QueryModel.Accounts, new ExportSource.All(), query, Token));
            Assert.Equal([QueryModel.Accounts], await rows.ReadsOfAsync(QueryModel.Accounts, new ExportSource.All(), query with { Dependents = null }, Token));
        }

        /// <summary>A query of the tickets that shows one column.</summary>
        /// <param name="column">The column.</param>
        /// <returns>The query.</returns>
        private static ExcelQuery Columns(string column)
        {
            return new ExcelQuery(QueryModel.Tickets, [column], null, null, null, null, null, null);
        }

        /// <summary>The read of a resource.</summary>
        /// <param name="resource">The resource.</param>
        /// <returns>The pair.</returns>
        private static SecurableRef Read(string resource)
        {
            return new SecurableRef(resource, AccessActions.Read);
        }
    }
}
