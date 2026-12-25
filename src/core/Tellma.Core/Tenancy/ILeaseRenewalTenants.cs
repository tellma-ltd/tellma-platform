// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Tenancy
{
    // Spec 0011 §3.4: beyond the staleness bound the snapshot serves nothing, but for the renewal of
    // a job lease this instance already holds, and the record on it that its job ended, for a further bounded period counted from the last
    // confirmation. Without it a longer catalog outage would lapse the lease of a job that is still
    // running, and another instance would start it a second time once the catalog answered; the same
    // would follow a job that ended and could not say so. The door is
    // internal, answers one caller (the stale-lease renewal), asks for the location the lease was
    // claimed in, and lets a known suspension or relocation win: one the snapshot shows, and one this
    // instance wrote itself, whether or not the refresh after the write succeeded.
    /// <summary>
    ///     The tenant registry's last-known entries, for the renewal of job leases this instance already
    ///     holds, and the record that their jobs ended, while the snapshot is too stale to serve
    ///     anything else.
    /// </summary>
    internal interface ILeaseRenewalTenants
    {
        /// <summary>
        ///     The last-known entry of a tenant whose job lease is to be renewed, or null when it may
        ///     not be used: no snapshot was ever loaded, the snapshot was last confirmed longer ago than
        ///     the staleness bound and the lease-renewal grace together, the snapshot does not hold the
        ///     tenant, the tenant is withheld, or <see cref="Admits" /> refuses the entry.
        /// </summary>
        /// <param name="tenantId">The tenant.</param>
        /// <param name="claimedIn">Where the tenant's database lived when the lease was claimed.</param>
        /// <returns>The entry, or null.</returns>
        TenantInfo? FindForLeaseRenewal(int tenantId, TenantLocation claimedIn);

        /// <summary>
        ///     Whether this instance wrote the tenant's state or location and no reload that began after
        ///     the write is published yet. No lease of the tenant is renewed until one is, however fresh
        ///     the snapshot is, since it may show the tenant as it was before the write.
        /// </summary>
        /// <param name="tenantId">The tenant.</param>
        /// <returns>True while it is withheld.</returns>
        bool IsWithheld(int tenantId);

        /// <summary>
        ///     Whether a last-known entry may renew a lease: its tenant is active or read-only, and its
        ///     location is the one the lease was claimed in.
        /// </summary>
        /// <param name="tenant">The entry.</param>
        /// <param name="claimedIn">Where the tenant's database lived when the lease was claimed.</param>
        /// <returns>True when it may.</returns>
        static bool Admits(TenantInfo tenant, TenantLocation claimedIn)
        {
            ArgumentNullException.ThrowIfNull(tenant);
            ArgumentNullException.ThrowIfNull(claimedIn);
            return tenant.Descriptor.State is TenantState.Active or TenantState.ReadOnly && tenant.Location == claimedIn;
        }
    }
}
