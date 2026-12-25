// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Text;
using Tellma.Core.Abstractions.Client;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Jobs;
using Tellma.Core.Tests.Infrastructure;

namespace Tellma.Core.Tests.Jobs
{
    /// <summary>
    ///     The <c>jobHandlers</c> section of the client metadata over the job tests' feature: every
    ///     handler by key with its label key, from which the client renders a job's label, and a
    ///     fallback sent only for a handler with no label resource, so every platform handler has one.
    /// </summary>
    public sealed class JobHandlersSectionTests : IDisposable
    {
        /// <summary>The job tests' feature with one more handler, which commits in steps and leaves a row.</summary>
        private readonly ServiceProvider _provider = TestComposition.Compose(static tellma => tellma.AddFeature(new TestFeature<Tag.D>("acme", contribute: static contribution => JobTestModel
                .Contribute(contribution)
                .JobHandler<ExportHandler>())))
            .BuildServiceProvider(validateScopes: true);

        [Fact]
        public void The_section_lists_every_handler_by_key_with_a_fallback_only_where_no_resource_declares_the_label()
        {
            ClientAssetContext context = new(_provider);
            _provider.GetServices<IClientAssetContributor>().OfType<JobHandlersClientAssetContributor>().Single().Contribute(context);

            ClientMetadataSection section = Assert.Single(context.Sections);
            Assert.Equal((ClientMetadataChunk.Core, "jobHandlers"), (section.Chunk, section.Name));
            Assert.Equal(
                /*lang=json,strict*/ """[{"key":"acme.export","schedulable":false,"commitsInSteps":true,"labelKey":"JobHandler_acme_export","labelFallback":"acme.export","result":{"entity":"jobs.Shipment","via":"JobId"}},{"key":"acme.inspect","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_acme_inspect","labelFallback":"acme.inspect"},{"key":"acme.recompute-balances","schedulable":true,"commitsInSteps":false,"labelKey":"JobHandler_acme_recompute-balances"},{"key":"acme.ship","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_acme_ship","labelFallback":"acme.ship"},{"key":"core.blob-reconcile","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_blob-reconcile"},{"key":"core.blob-sweep","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_blob-sweep"},{"key":"core.export","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_export","result":{"entity":"core.Export","via":"JobId"}},{"key":"core.file-retention","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_file-retention"},{"key":"core.import","schedulable":false,"commitsInSteps":true,"labelKey":"JobHandler_core_import","result":{"entity":"core.Import","via":"JobId"}},{"key":"core.job-retention","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_job-retention"},{"key":"core.notification-delivery","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_notification-delivery"},{"key":"core.notification-retention","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_notification-retention"},{"key":"core.outgoing-email","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_outgoing-email"},{"key":"core.outgoing-email-retention","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_outgoing-email-retention"},{"key":"core.tree-verify","schedulable":false,"commitsInSteps":false,"labelKey":"JobHandler_core_tree-verify"}]""",
                Encoding.UTF8.GetString(section.Json.Span));
        }

        /// <inheritdoc />
        public void Dispose()
        {
            _provider.Dispose();
        }

        /// <summary>A handler that commits in steps and leaves a shipment for the user.</summary>
        [JobHandler("acme.export", CommitsInSteps = true, ResultEntity = "jobs.Shipment", ResultVia = nameof(Shipment.JobId))]
        public sealed class ExportHandler : IJobHandler
        {
            /// <inheritdoc />
            public Task ExecuteAsync(JobBatch<Job> batch)
            {
                return Task.CompletedTask;
            }
        }
    }
}
