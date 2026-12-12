// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Tellma.Core.Abstractions.Support;

namespace Tellma.Core.Support
{
    /// <summary>
    ///     The model configuration of <c>core.SupportRequests</c>: the three indexes the newest-first
    ///     lists, the sender's list and daily limit, and the file retention seek.
    /// </summary>
    /// <remarks>
    ///     The class's attributes carry the column widths. The conventions give the table its sequence
    ///     <c>core.sq_SupportRequests</c>, its positive-key check, its <c>datetimeoffset(3)</c>
    ///     timestamps, the diagnostic document as <c>nvarchar(max)</c>, the screenshot's foreign key to
    ///     <c>core.Blobs</c> with its filtered unique index <c>UX_SupportRequests_ScreenshotId</c>, the
    ///     audit foreign keys, and its table type over every column.
    /// </remarks>
    internal sealed class SupportRequestConfiguration : IEntityTypeConfiguration<SupportRequest>
    {
        /// <inheritdoc />
        public void Configure(EntityTypeBuilder<SupportRequest> builder)
        {
            ArgumentNullException.ThrowIfNull(builder);

            // --- Every request, newest first: the administrators' page and the support team's list ---
            // Ids are not in the order requests are sent (each process reserves ranges ahead, and a
            // refused submit gives its id back), so the lists order by time, the id breaking a tie.
            _ = builder.HasIndex(static request => new { request.CreatedAt, request.Id })
                .HasDatabaseName("IX_SupportRequests_CreatedAt")
                .IsDescending(true, true);

            // --- A member's requests, newest first: the self-scoped list and the daily limit's count ---
            _ = builder.HasIndex(static request => new { request.CreatedById, request.CreatedAt })
                .HasDatabaseName("IX_SupportRequests_CreatedBy")
                .IsDescending(false, true);

            // --- The expired rows the daily file retention deletes ---
            _ = builder.HasIndex(static request => request.ExpiresAt)
                .HasDatabaseName("IX_SupportRequests_ExpiresAt");
        }
    }
}
