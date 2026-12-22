// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Calendars;
using Tellma.Core.Localization;

namespace Tellma.Core.Tests.Localization
{
    /// <summary>The slot work reads and renders in: the flow's localization scope's, else the request's, which is 1 without a reader.</summary>
    public class ContentSlotsTests
    {
        [Fact]
        public void The_flows_scope_wins_over_the_request_and_work_without_a_reader_uses_the_first_slot()
        {
            var nobody = RequestContext.Tenantless(new GregorianCalendarSystem(), DateTimeOffset.UnixEpoch);
            RequestContext reader = nobody with { ContentLanguageIndex = 2 };

            Assert.Equal(1, ContentSlots.Of(nobody));
            Assert.Equal(2, ContentSlots.Of(reader));
            using (LocalizationScope.Enter(new LocalizationContext(NegotiatedCultures.Get("ar", "SA"), new GregorianCalendarSystem(), TimeZoneInfo.Utc, 3, [], "ar", "ar-SA")))
            {
                Assert.Equal(3, ContentSlots.Of(reader));
            }

            Assert.Equal(2, ContentSlots.Of(reader));
        }
    }
}
