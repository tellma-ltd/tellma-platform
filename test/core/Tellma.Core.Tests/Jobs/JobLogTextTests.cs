// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Jobs;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Jobs
{
    /// <summary>
    ///     The English the worker logs a job's progress and error keys in: the platform's messages
    ///     choose their plural branches by English's rules, so a count of one reads in the singular
    ///     and any other count in the plural, and a key no resource holds is logged as it is.
    /// </summary>
    public sealed class JobLogTextTests : IDisposable
    {
        /// <summary>The composed root, which registers the renderer and the platform's texts.</summary>
        private readonly ServiceProvider _provider = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);

        /// <summary>The renderer under test.</summary>
        private JobLogText Text => _provider.GetRequiredService<JobLogText>();

        [Fact]
        public void A_count_of_one_reads_in_the_singular_and_every_other_count_in_the_plural()
        {
            string text = Text.Render(null, "Jobs.FileRetentionProgress", /*lang=json,strict*/ """{"exports":1,"imports":2,"supportRequests":0}""");

            Assert.Equal("Deleted 1 export, 2 imports and 0 support requests.", text);
        }

        [Fact]
        public void Each_platform_retention_progress_reads_one_row_in_the_singular()
        {
            Assert.Equal("Deleted 1 outgoing email.", Text.Render(null, "Outbox.RetentionProgress", /*lang=json,strict*/ """{"deleted":1}"""));
            Assert.Equal(
                "Deleted 1 read notification and 3 unread notifications.",
                Text.Render(null, "Notifications.RetentionProgress", /*lang=json,strict*/ """{"read":1,"unread":3}"""));
            Assert.Equal(
                "1 job stopped, 1 succeeded job and 2 failed or cancelled jobs deleted.",
                Text.Render(null, "Jobs.RetentionProgress", /*lang=json,strict*/ """{"stopped":1,"succeeded":1,"ended":2}"""));
        }

        [Fact]
        public void A_key_no_resource_holds_is_logged_as_it_is()
        {
            Assert.Equal("Acme.NoSuchProgress", Text.Render(null, "Acme.NoSuchProgress", /*lang=json,strict*/ """{"count":1}"""));
        }

        /// <inheritdoc />
        public void Dispose()
        {
            _provider.Dispose();
        }
    }
}
