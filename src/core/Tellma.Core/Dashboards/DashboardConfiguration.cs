// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Tellma.Core.Abstractions.Dashboards;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §3.1's table: the conventions give core.Dashboards its sequence, its positive-key
    // check, the natural key's filtered unique index and the owner's foreign key; this adds what the
    // owner's index covers, so the Mine tab seeks it without a lookup, and the refresh's range.
    /// <summary>The model configuration of <c>core.Dashboards</c>: the owner's index covers the active flag, and the refresh interval is checked.</summary>
    internal sealed class DashboardConfiguration : IEntityTypeConfiguration<Dashboard>
    {
        /// <inheritdoc />
        public void Configure(EntityTypeBuilder<Dashboard> builder)
        {
            ArgumentNullException.ThrowIfNull(builder);
            _ = builder.HasIndex(static dashboard => dashboard.OwnerId).IncludeProperties(static dashboard => dashboard.IsActive);
            _ = builder.ToTable(static table => table.HasCheckConstraint(
                "CK_Dashboards_RefreshMinutes",
                "[RefreshMinutes] BETWEEN 1 AND 1440"));
        }
    }
}
