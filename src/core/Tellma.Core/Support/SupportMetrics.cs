// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics;
using System.Diagnostics.Metrics;
using Tellma.Core.Abstractions.Support;

namespace Tellma.Core.Support
{
    /// <summary>
    ///     The support requests' instrument on the platform meter: <c>tellma.support.requests</c>, one
    ///     per committed submit, tagged by whether it carries a screenshot and page data. Never tagged
    ///     by tenant or user. The provider's alert fires on any increase.
    /// </summary>
    internal sealed class SupportMetrics
    {
        /// <summary>The unit of a request count.</summary>
        private const string RequestUnit = "{request}";

        /// <summary>The support requests stored.</summary>
        private readonly Counter<long> _requests;

        /// <summary>Creates the instrument on the platform meter.</summary>
        /// <param name="meterFactory">The host's meter factory, which owns the meter's lifetime.</param>
        public SupportMetrics(IMeterFactory meterFactory)
        {
            ArgumentNullException.ThrowIfNull(meterFactory);

            // The meter stays a local: the factory owns and disposes it.
            Meter meter = meterFactory.Create(SupportTelemetryNames.MeterName);
            _requests = meter.CreateCounter<long>(SupportTelemetryNames.Requests, RequestUnit, "Support requests stored, one per committed submit.");
        }

        /// <summary>Records a committed submit.</summary>
        /// <param name="screenshot">Whether the request carries a screenshot.</param>
        /// <param name="pageData">Whether its diagnostic document carries page data.</param>
        public void Submitted(bool screenshot, bool pageData)
        {
            TagList tags = new()
            {
                { SupportTelemetryNames.ScreenshotTag, screenshot },
                { SupportTelemetryNames.PageDataTag, pageData },
            };
            _requests.Add(1, tags);
        }
    }
}
