// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Calendars;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Assignments
{
    /// <summary>
    ///     The query the assignments trail composes: its order, which a seek on one target's index
    ///     would satisfy by accident, so only the composed query can pin it, and its one row beyond the
    ///     cap.
    /// </summary>
    public sealed class AssignmentTrailContributorTests : IAsyncDisposable
    {
        /// <summary>The time the request runs at.</summary>
        private static readonly DateTimeOffset Now = new(2026, 3, 14, 9, 30, 0, TimeSpan.Zero);

        /// <summary>The assignment model's composition.</summary>
        private readonly ServiceProvider _provider = TestComposition.Compose(AssignmentTestModel.Compose).BuildServiceProvider(validateScopes: true);

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return _provider.DisposeAsync();
        }

        [Fact]
        public void The_trail_orders_newest_first_and_by_the_higher_id_where_two_share_a_time()
        {
            QuerySpec spec = Composed();

            Assert.Equal("AssignedAt desc, Id desc", spec.OrderBy);
        }

        [Fact]
        public void The_trail_reads_one_row_beyond_the_cap_over_the_visible_ids()
        {
            int cap = _provider.GetRequiredService<IOptions<AssignmentsOptions>>().Value.TrailRowCount;

            QuerySpec spec = Composed();

            Assert.Equal(cap + 1, spec.Take);
            Assert.Equal(new KeySetRestriction("TargetId", "@ids"), Assert.Single(spec.Restrictions));
        }

        [Fact]
        public void A_read_without_the_extra_composes_nothing()
        {
            Sink sink = new();
            using IServiceScope scope = _provider.CreateScope();
            IDetailsContributor<AsTask> contributor = Assert.Single(scope.ServiceProvider.GetServices<IDetailsContributor<AsTask>>());

            contributor.Contribute(Plan(sink), new HashSet<string>(StringComparer.Ordinal));

            Assert.Null(sink.Spec);
        }

        /// <summary>The trail's query, as the task stack's contributor hands it to the planner.</summary>
        /// <returns>The query.</returns>
        private QuerySpec Composed()
        {
            Sink sink = new();
            using IServiceScope scope = _provider.CreateScope();
            IDetailsContributor<AsTask> contributor = Assert.Single(scope.ServiceProvider.GetServices<IDetailsContributor<AsTask>>());

            contributor.Contribute(Plan(sink), new HashSet<string>([AssignmentTrail.ExtraName], StringComparer.Ordinal));

            Assert.Equal(AssignmentTrail.ExtraName, sink.Name);
            return sink.Spec!;
        }

        /// <summary>A details plan over one task, under a tenant's settings.</summary>
        /// <param name="sink">The planner.</param>
        /// <returns>The plan.</returns>
        private static DetailsPlan<AsTask, int> Plan(Sink sink)
        {
            return new DetailsPlan<AsTask, int>
            {
                Request = DetailsRequest.None,
                Context = RequestContext.Tenantless(new GregorianCalendarSystem(), Now) with
                {
                    Tenant = new TenantDescriptor(1, "Acme", null, null, ["en"], TenantCategory.Live, TenantState.Active, null),
                    UserId = 7,
                    TenantSettings = new TenantSettings
                    {
                        TenantId = 1,
                        Tag = new VersionTag(Guid.Parse("5e77a000-0000-0000-0000-00000000000a")),
                        Names = ["Acme", null, null],
                        Languages = [new LanguageInfo("en", "English", "E", false)],
                        Shape = MultilingualShape.Primary,
                        Calendars = [],
                        TimeZone = TimeZoneInfo.Utc,
                        SqlServerTimeZoneName = "UTC",
                        ModifiedAt = Now,
                        Entries = new Dictionary<string, JsonElement>(),
                    },
                },
                IdsSource = new SqlIdentifier("@ids"),
                Ids = [1],
                Sink = sink,
            };
        }

        /// <summary>A planner that keeps the query of the computed extra a plan hands it, and refuses anything else.</summary>
        private sealed class Sink : IDetailsPlanSink<AsTask>
        {
            /// <summary>The name of the extra handed, or null before one is.</summary>
            public string? Name { get; private set; }

            /// <summary>The query of the extra handed, or null before one is.</summary>
            public QuerySpec? Spec { get; private set; }

            /// <inheritdoc />
            public void AddExtra(string name, FormattableString sql, SqlOptions? options)
            {
                throw new InvalidOperationException("The trail is a computed extra.");
            }

            /// <inheritdoc />
            public void AddExtra(string name, QuerySpec spec, QueryArguments? arguments)
            {
                throw new InvalidOperationException("The trail is a computed extra.");
            }

            /// <inheritdoc />
            public BatchResult<RowPage> AddRead(QuerySpec spec, QueryArguments? arguments)
            {
                throw new InvalidOperationException("The trail is a computed extra.");
            }

            /// <inheritdoc />
            public BatchResult<RawResult> AddRead(FormattableString sql, SqlOptions? options)
            {
                throw new InvalidOperationException("The trail is a computed extra.");
            }

            /// <inheritdoc />
            public void AddComputedExtra<TValue>(string name, Func<IReadOnlyList<AsTask>, TValue> compute)
            {
                throw new InvalidOperationException("The trail reads its own rows.");
            }

            /// <inheritdoc />
            public void AddComputedExtra<TRow, TValue>(string name, QuerySpec spec, QueryArguments? arguments, Func<IReadOnlyList<AsTask>, IReadOnlyList<TRow>, TValue> compute)
                where TRow : class
            {
                throw new InvalidOperationException("The trail keeps its users with itself.");
            }

            /// <inheritdoc />
            public void AddComputedExtra<TRow, TValue>(string name, QuerySpec spec, QueryArguments? arguments, Func<IReadOnlyList<AsTask>, IReadOnlyList<TRow>, RelatedEntities, TValue> compute)
                where TRow : class
            {
                Name = name;
                Spec = spec;
            }

            /// <inheritdoc />
            public void OmitExtra(string name)
            {
                throw new InvalidOperationException("The trail is never left out.");
            }

            /// <inheritdoc />
            public AccessDecision Decide(string resource, string action)
            {
                throw new InvalidOperationException("The trail decides no securable.");
            }
        }
    }
}
