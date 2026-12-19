// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Data.Batches;

namespace Tellma.Core.Jobs
{
    /// <summary>The tables whose expired rows the file retention deletes, in the order it deletes them.</summary>
    internal enum FileRetentionTarget
    {
        /// <summary>The exports, <c>core.Exports</c>, each owning its workbook.</summary>
        Exports,

        /// <summary>The imports, <c>core.Imports</c>, each owning its upload; one whose job may still run is kept.</summary>
        Imports,

        /// <summary>The support requests, <c>core.SupportRequests</c>, each owning its screenshot.</summary>
        SupportRequests,
    }

    /// <summary>Reads and deletes the pages of expired rows the file retention removes.</summary>
    internal interface IFileRetentionPages
    {
        /// <summary>Reads one page of the ids of a table's expired rows, in one read round trip.</summary>
        /// <param name="target">The table.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The ids, at most a page of them.</returns>
        Task<IReadOnlyList<int>> ReadAsync(FileRetentionTarget target, CancellationToken cancellationToken);

        /// <summary>Deletes the rows of one page through the table's stack, so its delete rules and effects run.</summary>
        /// <param name="target">The table.</param>
        /// <param name="ids">The page's ids; at least one.</param>
        /// <param name="cancellationToken">Cancels the delete's rounds.</param>
        /// <returns>How many rows were deleted.</returns>
        /// <exception cref="ValidationException">The stack refuses a row, which changed since the page was read.</exception>
        /// <exception cref="NotFoundException">A row was deleted since the page was read.</exception>
        Task<int> DeleteAsync(FileRetentionTarget target, IReadOnlyList<int> ids, CancellationToken cancellationToken);
    }

    // Spec 0020 §14.4: each page is read on the database clock behind the connect prologue and
    // deleted through its stack's DeleteByIdsAsync, as the job scope's system user, so the stack's
    // own delete rules run (an import whose job may still run is refused) and its effects ride the
    // delete's transaction: the blob capture releases the row's file for the sweep, and a support
    // request's delete withdraws its notices. Nothing is deleted after the commit.
    /// <summary>Reads each page through the guarded runner and deletes it through the table's stack.</summary>
    /// <param name="runner">Runs each page's read behind the connect prologue.</param>
    /// <param name="exports">The exports' stack.</param>
    /// <param name="imports">The imports' stack.</param>
    /// <param name="supportRequests">The support requests' stack.</param>
    internal sealed class FileRetentionPages(
        IGuardedBatchRunner runner,
        EntityService<Export, int> exports,
        EntityService<Import, int> imports,
        EntityService<SupportRequest, int> supportRequests) : IFileRetentionPages
    {
        /// <inheritdoc />
        public Task<IReadOnlyList<int>> ReadAsync(FileRetentionTarget target, CancellationToken cancellationToken)
        {
            BatchResult<IReadOnlyList<int>>? page = null;
            return runner.RunAsync(
                BatchPurpose.Read,
                (_, data) =>
                {
                    page = JobStatements.FileRetentionPage((DataBatch)data, target);
                    return ValueTask.CompletedTask;
                },
                (_, _) => page!.Value,
                cancellationToken);
        }

        /// <inheritdoc />
        public async Task<int> DeleteAsync(FileRetentionTarget target, IReadOnlyList<int> ids, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(ids);
            AffectedResult deleted = target switch
            {
                FileRetentionTarget.Exports => await exports.DeleteByIdsAsync(ids, cancellationToken: cancellationToken).ConfigureAwait(false),
                FileRetentionTarget.Imports => await imports.DeleteByIdsAsync(ids, cancellationToken: cancellationToken).ConfigureAwait(false),
                FileRetentionTarget.SupportRequests => await supportRequests.DeleteByIdsAsync(ids, cancellationToken: cancellationToken).ConfigureAwait(false),
                _ => throw new ArgumentOutOfRangeException(nameof(target), target, "The file retention deletes the exports, the imports and the support requests."),
            };
            return deleted.Count;
        }
    }
}
