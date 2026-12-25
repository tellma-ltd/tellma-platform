// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Support;
using Tellma.Testing.Support.Observability;

namespace Tellma.Core.Tests.Support
{
    /// <summary>
    ///     The alert the support counter was designed to back is checked in as a query, and this checks
    ///     the query back against the instrument and its tags. Renaming either turns a stale alert into
    ///     a failing build rather than into an alert that quietly stops firing.
    /// </summary>
    public sealed class SupportAlertQueryTests
    {
        /// <summary>The checked-in queries, copied beside the suite.</summary>
        private static IReadOnlyList<AlertQuery> Queries => AlertQueries.Load(Path.Combine(AppContext.BaseDirectory, "SupportAlertQueries"));

        /// <summary>The instruments the support requests declare: every name constant but the meter's and the tags'.</summary>
        private static HashSet<string> Instruments => AlertQueries.Constants(
            [typeof(SupportTelemetryNames)],
            static name => !name.EndsWith("Tag", StringComparison.Ordinal) && !name.EndsWith("Name", StringComparison.Ordinal));

        [Fact]
        public void The_alert_query_references_only_the_instrument_and_tags_the_support_requests_emit()
        {
            IReadOnlyList<AlertQuery> queries = Queries;
            _ = Assert.Single(queries);

            // The tags take booleans alone, so the query filters on no tag value.
            HashSet<string> tags = AlertQueries.Constants([typeof(SupportTelemetryNames)], static name => name.EndsWith("Tag", StringComparison.Ordinal));
            HashSet<string> values = [];

            Assert.Empty(AlertQueries.Unresolved(queries, Instruments, tags, values));
        }

        [Fact]
        public void The_request_counter_is_alerted_on()
        {
            HashSet<string> instruments = Instruments;
            IReadOnlyList<string> uncovered = AlertQueries.Uncovered(Queries, instruments);

            Assert.Equal([SupportTelemetryNames.Requests], instruments.Except(uncovered));
        }
    }
}
