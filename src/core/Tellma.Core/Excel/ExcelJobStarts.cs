// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;
using Tellma.Core.Crud.ExcelRows;

namespace Tellma.Core.Excel
{
    // Spec 0019 §12.2: an export's /start route enqueues one core.export job with no entity, its row
    // inserted only by the handler once it has a file to own; import/start enlists the insert of
    // its Import row with the invoker's frame and persists it, and the imports' service enqueues the
    // row's job in that persist, so the row, the job and the row's JobId commit together. Each job is
    // requested by and runs as the caller, under the caller's negotiated localization. The job has
    // no sign-in of the caller's to step up, so each start names what its run reads and writes, and
    // one that needs a sensitive securable is refused before anything is written or queued.
    /// <summary>
    ///     The start of the background exports and imports: the refusal of one whose run would ask for
    ///     a recent sign-in, the export jobs' enqueue, and the import rows' insert. Scoped.
    /// </summary>
    /// <param name="jobs">The job queue.</param>
    /// <param name="accessor">The caller's context.</param>
    /// <param name="host">The write host of the frame the invoker opened around the action method.</param>
    /// <param name="unattended">Refuses work a job running as the caller could never finish.</param>
    /// <param name="rows">Finds what an entity export reads.</param>
    /// <param name="options">The codec's options, whose retention dates an import row.</param>
    internal sealed class ExcelJobStarts(
        IJobQueue jobs,
        IRequestContextAccessor accessor,
        IOpenWriteHost host,
        UnattendedWork unattended,
        ExcelRowsOperation rows,
        IOptions<ExcelOptions> options)
    {
        /// <summary>The codec's options.</summary>
        private readonly ExcelOptions _options = (options ?? throw new ArgumentNullException(nameof(options))).Value;

        /// <summary>The caller's negotiated localization, which a job renders in.</summary>
        public ExcelJobCulture Culture => ExcelJobCulture.Of(accessor.Current);

        /// <summary>Enqueues a background export of a resource's rows, under the caller's localization.</summary>
        /// <param name="arguments">The export's arguments, of its shape's case.</param>
        /// <param name="read">The rows the job reads, as the export's plan names them.</param>
        /// <param name="cancellationToken">Cancels the enqueue.</param>
        /// <returns>The job, with no row: the handler inserts it.</returns>
        /// <exception cref="BadRequestException">The arguments take more bytes than a job carries.</exception>
        /// <exception cref="ValidationException">The export reads a sensitive entity, which only an export that runs while the caller waits may.</exception>
        /// <exception cref="IndividualRequiredException">The same, for a service account.</exception>
        public Task<JobAccepted> ExportAsync(ExportJobArguments arguments, ExportRead read, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(arguments);
            ArgumentNullException.ThrowIfNull(read);
            IEnumerable<SecurableRef> reads = rows.ReadsOf(arguments.Resource, read.Source, read.Query).Select(static entity => new SecurableRef(entity, AccessActions.Read));
            return ExportAsync(arguments, reads, ExcelJobs.Label(ExcelJobs.ExportLabel, arguments.Resource), cancellationToken);
        }

        /// <summary>Enqueues a background export under a label of its own, under the caller's localization.</summary>
        /// <param name="arguments">The export's arguments, of its shape's case.</param>
        /// <param name="pairs">Every securable the job is known to exercise.</param>
        /// <param name="label">The job's label, such as a report's export with its title.</param>
        /// <param name="cancellationToken">Cancels the enqueue.</param>
        /// <returns>The job, with no row: the handler inserts it.</returns>
        /// <exception cref="BadRequestException">The arguments take more bytes than a job carries.</exception>
        /// <exception cref="ValidationException">A securable is sensitive, so the export runs only while the caller waits.</exception>
        /// <exception cref="IndividualRequiredException">The same, for a service account.</exception>
        public async Task<JobAccepted> ExportAsync(ExportJobArguments arguments, IEnumerable<SecurableRef> pairs, JobMessage label, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(label);
            ArgumentNullException.ThrowIfNull(arguments);
            unattended.Require(pairs);
            JsonElement stored = ExcelJobs.Stored(arguments);
            CheckSize(stored.GetRawText());

            int? caller = accessor.Current.UserId;
            JobRequest request = new(
                ExcelJobs.ExportHandlerKey,
                stored,
                DueAt: null,
                RequestedById: caller,
                RunAsUserId: caller,
                Entity: null,
                Label: label);
            IReadOnlyList<int> ids = await jobs.EnqueueAsync([request], cancellationToken).ConfigureAwait(false);
            return new JobAccepted(ids[0], ResourceId: null);
        }

        /// <summary>
        ///     Inserts the row of a background import through the frame of the action method that
        ///     starts it, whose persist enqueues the row's job.
        /// </summary>
        /// <param name="writer">The action method's class, the row's enlisted writer.</param>
        /// <param name="resource">The imported stack's resource.</param>
        /// <param name="entity">The imported stack's entity.</param>
        /// <param name="request">The import's request.</param>
        /// <param name="cancellationToken">Cancels the persist.</param>
        /// <returns>The job and the row.</returns>
        /// <exception cref="BadRequestException">The request, with the caller's localization, takes more bytes than a job carries.</exception>
        /// <exception cref="ValidationException">
        ///     The upload is not the caller's own staged import file, or the import saves or reads under
        ///     a sensitive securable, so it runs only while the caller waits.
        /// </exception>
        /// <exception cref="IndividualRequiredException">The import saves or reads under a sensitive securable, and the caller is a service account.</exception>
        public async Task<JobAccepted> ImportAsync(IEnlists<Import> writer, string resource, EntityMetadata entity, StartImportRequest request, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(writer);
            ArgumentException.ThrowIfNullOrWhiteSpace(resource);
            ArgumentNullException.ThrowIfNull(entity);
            ArgumentNullException.ThrowIfNull(request);

            // --- What the run saves and reads: the stack's rows before it updates them, and the stack's
            // read again before it looks any reference up, whatever the mode ---
            List<SecurableRef> pairs = [new(resource, AccessActions.Save)];
            if (request.Mode != ImportMode.Insert || LooksUp(entity, collection: null))
            {
                pairs.Add(new SecurableRef(resource, AccessActions.Read));
            }

            unattended.Require(pairs);

            // --- The row: the request it reruns, the upload it owns, and when retention removes it ---
            RequestContext caller = accessor.Current;
            string requestJson = JsonSerializer.Serialize(request, TellmaJson.Options);
            CheckSize(JsonSerializer.Serialize(new ImportJobArguments(resource, Culture, request), TellmaJson.Options));
            Import row = new()
            {
                Resource = resource,
                Mode = request.Mode,
                RequestJson = requestJson,
                FileId = request.FileId,
                ExpiresAt = caller.Now.AddDays(_options.ImportFileRetentionDays),
            };

            // --- The insert with the invoker's frame, whose persist enqueues the job ---
            EnlistedSave<Import> saved = await writer.EnlistSaveAsync(host, [row]).ConfigureAwait(false);
            _ = await host.PersistAsync(cancellationToken).ConfigureAwait(false);
            Import inserted = saved.Rows[0];
            int jobId = inserted.JobId ?? throw new InvalidOperationException($"The import {inserted.Id} committed without its job.");
            return new JobAccepted(jobId, inserted.Id);
        }

        /// <summary>
        ///     Whether a workbook of an entity can carry a reference, which the import looks up through
        ///     the stack's row source: a reference to another row the sheet writes, at any depth. A
        ///     child's link to its owner is matched within the workbook, so it is none.
        /// </summary>
        /// <param name="entity">The entity.</param>
        /// <param name="collection">The collection that holds the entity; null for the parent.</param>
        /// <returns>True when it can.</returns>
        private static bool LooksUp(EntityMetadata entity, ChildCollectionMetadata? collection)
        {
            return entity.References.Any(reference => ExportPlanner.IsEditable(entity, reference.ForeignKey, collection))
                || entity.Children.Any(static child => LooksUp(child.Child, child));
        }

        /// <summary>Refuses arguments a job cannot carry, before anything is written.</summary>
        /// <param name="json">The arguments, serialized.</param>
        /// <exception cref="BadRequestException">The arguments take more bytes than a job carries.</exception>
        private static void CheckSize(string json)
        {
            int bytes = Encoding.UTF8.GetByteCount(json);
            if (bytes > JobLimits.MaxHandlerArgumentsBytes)
            {
                throw new BadRequestException(
                    string.Create(CultureInfo.InvariantCulture, $"The request takes {bytes} bytes as JSON; a background export or import carries at most {JobLimits.MaxHandlerArgumentsBytes}. Name fewer ids, or select the rows by the grid's clauses."),
                    new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["bytes"] = bytes,
                        ["maxBytes"] = JobLimits.MaxHandlerArgumentsBytes,
                    });
            }
        }
    }
}
