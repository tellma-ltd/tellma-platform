// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Data.Batches;

namespace Tellma.Core.Jobs
{
    /// <summary>What one renewal of a tenant's leases carries: their tokens and lengths, and their buffered progress.</summary>
    internal sealed class JobRenewalRows
    {
        /// <summary>Each lease's token and length.</summary>
        private readonly List<JobLeaseList> _tokens;

        /// <summary>The tokens of the leases whose end a final renewal already wrote, which keep it.</summary>
        private readonly List<GuidList> _kept;

        /// <summary>The buffered progress rows.</summary>
        private readonly List<JobProgressList> _progress = [];

        /// <summary>The slots the progress rows were taken from, with the version and percent each was taken at.</summary>
        private readonly List<(JobSlot Slot, long Version, byte? Percent)> _carried = [];

        /// <summary>Takes the rows of a renewal sent now.</summary>
        /// <param name="leases">The leases it renews.</param>
        public JobRenewalRows(IReadOnlyList<JobLease> leases)
        {
            ArgumentNullException.ThrowIfNull(leases);
            _tokens = [.. leases.Select(static lease => new JobLeaseList { Id = lease.Token, LeaseSeconds = lease.RenewalSeconds })];
            _kept = [.. leases.Where(static lease => lease.KeepsStopEnd).Select(static lease => new GuidList { Id = lease.Token })];
            foreach (JobSlot slot in leases.SelectMany(static lease => lease.Slots))
            {
                if (slot.Buffered() is (JobProgressList row, long version))
                {
                    _progress.Add(row);
                    _carried.Add((slot, version, row.ProgressPercent));
                }
            }
        }

        /// <summary>The slots whose buffered progress the renewal carries.</summary>
        public IEnumerable<JobSlot> Carried => _carried.Select(static row => row.Slot);

        /// <summary>Sends the renewal statement as a batch's one statement, committed on its own.</summary>
        /// <param name="batch">A maintenance batch of the tenant's database, still empty.</param>
        /// <param name="cancellationToken">Cancels the round trip.</param>
        /// <returns>The rows whose lease the renewal extended.</returns>
        public async Task<IReadOnlyList<RenewedJob>> SendAsync(DataBatch batch, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(batch);
            batch.TransactionMode = TransactionMode.None;
            BatchResult<IReadOnlyList<RenewedJob>> renewed = JobStatements.Renew(batch, _tokens, _progress, _kept);
            _ = await batch.ExecuteAsync(cancellationToken).ConfigureAwait(false);
            return renewed.Value;
        }

        /// <summary>Clears the buffers of the progress the renewal carried, each only as far as the version its row was taken at.</summary>
        /// <param name="sentAt">The clock's timestamp when the renewal was sent.</param>
        public void Clear(long sentAt)
        {
            foreach ((JobSlot slot, long version, byte? percent) in _carried)
            {
                slot.Carried(version, percent, sentAt);
            }
        }
    }
}
