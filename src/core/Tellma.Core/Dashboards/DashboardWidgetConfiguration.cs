// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Tellma.Core.Abstractions.Dashboards;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §3.1's table: the conventions give core.DashboardWidgets its sequence, its
    // positive-key check, the parent's foreign key and index, and the stored report's foreign key
    // with no cascade, so a report a widget shows cannot be deleted (spec 0033 §5.6). This narrows
    // the report's index to the widgets that show one and covers the dashboard, so a report's
    // delete finds its dashboards by a seek, and adds the subject and grid checks the save rules
    // enforce first.
    /// <summary>The model configuration of <c>core.DashboardWidgets</c>: the report's filtered covering index and the row checks.</summary>
    internal sealed class DashboardWidgetConfiguration : IEntityTypeConfiguration<DashboardWidget>
    {
        /// <inheritdoc />
        public void Configure(EntityTypeBuilder<DashboardWidget> builder)
        {
            ArgumentNullException.ThrowIfNull(builder);
            _ = builder.HasIndex(static widget => widget.ReportId)
                .IncludeProperties(static widget => widget.DashboardId)
                .HasFilter("[ReportId] IS NOT NULL");

            // --- The row checks: the refresh's range, one report at most, and a cell within the grid ---
            _ = builder.ToTable(static table =>
            {
                _ = table.HasCheckConstraint(
                    "CK_DashboardWidgets_RefreshMinutes",
                    "[RefreshMinutes] BETWEEN 1 AND 1440");
                _ = table.HasCheckConstraint("CK_DashboardWidgets_OneReport", "[ReportId] IS NULL OR [ReportKey] IS NULL");
                _ = table.HasCheckConstraint(
                    "CK_DashboardWidgets_Grid",
                    "[X] >= 0 AND [W] BETWEEN 1 AND 12 AND [X] + [W] <= 12 AND [Y] BETWEEN 0 AND 1000 AND [H] BETWEEN 1 AND 24");
            });
        }
    }
}
