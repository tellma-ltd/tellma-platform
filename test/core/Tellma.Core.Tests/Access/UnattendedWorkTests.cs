// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Access;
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
    ///     columns, its filters, its orderings and its child sheets without a batch.
    /// </summary>
    public sealed class UnattendedWorkTests : IAsyncDisposable
    {
        /// <summary>The query model, whose counters' and nodes' reads are sensitive.</summary>
        private readonly QueryRig _rig = new();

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
            // The caller holds no grant: what the query reads does not depend on what they may.
            await using AsyncServiceScope scope = _rig.Scope();
            ExcelRowsOperation rows = scope.ServiceProvider.GetRequiredService<ExcelRowsOperation>();
            ExportSource source = new ExportSource.ByQuery(filter is null ? null : [filter], null, null, orderBy, null, IncludeInactive: false);

            IReadOnlyList<string> reads = rows.ReadsOf(QueryModel.Tickets, source, new ExcelQuery(QueryModel.Tickets, [column], null, null, null, null, null, null));

            Assert.Equal(reaches ? [QueryModel.Tickets, QueryModel.Counters] : [QueryModel.Tickets], reads);
            Assert.Empty(_rig.Script.Batches);
        }

        [Fact]
        public async Task An_exports_child_sheets_reads_count_with_its_own()
        {
            await using AsyncServiceScope scope = _rig.Scope();
            ExcelRowsOperation rows = scope.ServiceProvider.GetRequiredService<ExcelRowsOperation>();
            ExcelQuery lines = new(QueryModel.Lines, ["Account.CreatedBy.Email"], "Id", null, null, null, null, null);
            ExcelQuery query = new(QueryModel.Accounts, ["Code"], null, null, null, null, null, [lines]);

            Assert.Contains(CoreResources.User, rows.ReadsOf(QueryModel.Accounts, new ExportSource.All(), query));
            Assert.Equal([QueryModel.Accounts], rows.ReadsOf(QueryModel.Accounts, new ExportSource.All(), query with { Dependents = null }));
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
