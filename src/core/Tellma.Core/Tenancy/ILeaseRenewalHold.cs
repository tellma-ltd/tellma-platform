// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Tenancy
{
    // Spec 0011 §3.4: a transition takes effect immediately on the instance that received it. The
    // refresh after the write brings that about; when the catalog goes out of reach first, the snapshot
    // still shows the tenant as it was, and for the lease renewal alone it would go on doing so past
    // the staleness bound. So the write itself closes that door, whatever becomes of the refresh.
    /// <summary>
    ///     Tells the tenant registry of a write this instance made to a tenant's state or location, so
    ///     that no job lease is renewed from what the snapshot knew before it.
    /// </summary>
    internal interface ILeaseRenewalHold
    {
        /// <summary>
        ///     Withholds a tenant from the lease renewals until a reload that began after this call is
        ///     published. Called once the write committed, or may have.
        /// </summary>
        /// <param name="tenantId">The tenant written.</param>
        void Withhold(int tenantId);
    }
}
