// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Abstractions.Dashboards
{
    /// <summary>
    ///     One tile of a dashboard: a registered widget type placed on the dashboard's twelve-column
    ///     grid, with the report it shows when its type shows one, and the type's settings.
    /// </summary>
    /// <remarks>
    ///     A report widget names exactly one of a stored report and a coded report's key; every other
    ///     type names neither. A stored report a widget shows cannot be deleted while the widget
    ///     shows it.
    /// </remarks>
    [Table("DashboardWidgets", Schema = "core")]
    [TableType]
    [Temporal]
    public class DashboardWidget : ChildEntity
    {
        /// <summary>The number of columns of the grid.</summary>
        public const int Columns = 12;

        /// <summary>The most rows a widget spans.</summary>
        public const int MaxHeight = 24;

        /// <summary>The last row a widget may start on.</summary>
        public const int MaxRow = 1_000;

        /// <summary>The dashboard the widget belongs to.</summary>
        [ParentKey]
        public int DashboardId { get; set; }

        /// <summary>The widget's registered type, such as <c>core.report</c>, <c>varchar(64)</c>.</summary>
        [MaxLength(64)]
        [Column(TypeName = "varchar(64)")]
        public string Type { get; set; } = null!;

        /// <summary>The stored report a report widget shows; null for a coded report's widget and for every other type.</summary>
        [References(typeof(Report))]
        public int? ReportId { get; set; }

        /// <summary>The key of the coded report a report widget shows, such as <c>acme-credit-exposure</c>, <c>varchar(64)</c>; null otherwise.</summary>
        [MaxLength(64)]
        [Column(TypeName = "varchar(64)")]
        public string? ReportKey { get; set; }

        /// <summary>The title in the tenant's primary language, <c>nvarchar(255)</c>; null for the report's or the type's.</summary>
        [MaxLength(255)]
        [Multilingual]
        public string? Title1 { get; set; }

        /// <summary>The title in the tenant's secondary language.</summary>
        public string? Title2 { get; set; }

        /// <summary>The title in the tenant's tertiary language.</summary>
        public string? Title3 { get; set; }

        /// <summary>The description in the tenant's primary language, <c>nvarchar(1024)</c>; null for none.</summary>
        [MaxLength(1024)]
        [Multilingual]
        public string? Description1 { get; set; }

        /// <summary>The description in the tenant's secondary language.</summary>
        public string? Description2 { get; set; }

        /// <summary>The description in the tenant's tertiary language.</summary>
        public string? Description3 { get; set; }

        /// <summary>The first column the widget spans, counted from zero at the inline start.</summary>
        public int X { get; set; }

        /// <summary>The first row the widget spans, counted from zero, at most 1,000.</summary>
        public int Y { get; set; }

        /// <summary>The number of columns the widget spans, from 1 to 12.</summary>
        public int W { get; set; }

        /// <summary>The number of rows the widget spans, from 1 to 24.</summary>
        public int H { get; set; }

        /// <summary>How often, in minutes, the widget refreshes on its own, from the configured minimum to 1,440; null for the dashboard's interval.</summary>
        public int? RefreshMinutes { get; set; }

        /// <summary>The type's settings, camelCase JSON, at most 8 KB; null for none.</summary>
        [JsonColumn]
        public string? SettingsJson { get; set; }
    }
}
