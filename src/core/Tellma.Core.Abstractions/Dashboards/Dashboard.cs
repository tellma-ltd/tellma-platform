// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Sharing;

namespace Tellma.Core.Abstractions.Dashboards
{
    /// <summary>
    ///     A stored dashboard: a grid of widgets, each showing a stored report, a coded report or a
    ///     built-in list, with the parameters its report widgets take, owned by the user who created it
    ///     and shared through its grants beside it.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         Its viewers run the stored reports its widgets show without a report grant of their own,
    ///         and only those: the dashboard never widens what its viewers read otherwise. A coded
    ///         report's widget always needs the report's own securable.
    ///     </para>
    ///     <para>
    ///         An inactive dashboard still opens by its id; the dashboards page hides it unless a query
    ///         includes inactive rows.
    ///     </para>
    /// </remarks>
    [Table("Dashboards", Schema = "core")]
    [TableType]
    [Temporal]
    [ApiResource(Segment = "dashboards", Description = "Stored dashboards")]
    [Stack(Operations = StackOperations.Query | StackOperations.Details | StackOperations.Save | StackOperations.Delete)]
    [DisplayNameSource(nameof(Title))]
    public class Dashboard : TopLevelEntity, IActivatable, IShareable
    {
        /// <summary>The most widgets a dashboard holds.</summary>
        public const int MaxWidgets = 24;

        /// <summary>The natural key seeds find the dashboard by, <c>nvarchar(50)</c>, unique when present.</summary>
        [MaxLength(50)]
        [NaturalKey]
        public string? Code { get; set; }

        /// <summary>The title in the tenant's primary language, <c>nvarchar(255)</c>; a save that leaves it empty takes the default title.</summary>
        [MaxLength(255)]
        [Multilingual]
        [Searchable]
        [Defaulted]
        public string Title { get; set; } = null!;

        /// <summary>The title in the tenant's secondary language.</summary>
        public string? Title2 { get; set; }

        /// <summary>The title in the tenant's tertiary language.</summary>
        public string? Title3 { get; set; }

        /// <summary>How often, in minutes, the dashboard's widgets refresh on their own, from the configured minimum to 1,440; null for never.</summary>
        public int? RefreshMinutes { get; set; }

        /// <summary>The parameters the dashboard's bar shows, camelCase JSON read into a list of <see cref="DashboardParameter" />, at most 32 KB; null for none.</summary>
        [JsonColumn]
        public string? ParametersJson { get; set; }

        /// <summary>The user who owns the dashboard; stamped by the service on insert, kept by every update, changed only by a transfer; null for a standard dashboard.</summary>
        [ServerOwned]
        [References(typeof(User))]
        public int? OwnerId { get; set; }

        /// <summary>The dashboard a "save as" copied, set on insert only; lineage, with no foreign key, since the source may be deleted later.</summary>
        [WriteOnce]
        public int? BasedOnId { get; set; }

        /// <summary>Whether the dashboard shows on the dashboards page by default; server-owned, changed by the activate and deactivate actions.</summary>
        [ServerOwned]
        public bool IsActive { get; set; } = true;

        /// <summary>
        ///     The dashboard's widgets, saved with it: null leaves them untouched, an empty list
        ///     deletes them all, and a list replaces them.
        /// </summary>
        [NotMapped]
        [MaxChildren(MaxWidgets)]
        public IReadOnlyList<DashboardWidget>? Widgets { get; set; }
    }
}
