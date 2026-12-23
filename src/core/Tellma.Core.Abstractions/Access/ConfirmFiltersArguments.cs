// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text.Json.Serialization;
using Tellma.Core.Abstractions.Api;

namespace Tellma.Core.Abstractions.Access
{
    /// <summary>
    ///     The arguments of the roles' <c>confirm-filters</c> action: the stored filters a person
    ///     reviewed, to be affirmed under the current version of the query language with their text
    ///     unchanged.
    /// </summary>
    /// <param name="Filters">The reviewed filters, at least one, each on a permission of a target role.</param>
    public sealed record ConfirmFiltersArguments(IReadOnlyList<ReviewedFilter> Filters)
    {
        /// <summary>The reviewed filters, at least one, each on a permission of a target role.</summary>
        /// <exception cref="System.Text.Json.JsonException">The request carries no filters, or a null one.</exception>
        [MinLength(1)]
        public IReadOnlyList<ReviewedFilter> Filters { get; } =
            [.. WireMembers.Required(Filters, "filters").Select(static (filter, index) => WireMembers.Required(filter, string.Create(CultureInfo.InvariantCulture, $"filters[{index}]")))];
    }

    /// <summary>
    ///     One stored filter as the person who confirms it read it, with everything that decides what
    ///     the confirmation grants: the permission's resource and action, and whether its role is public.
    ///     The confirmation is refused when any of it differs from what is stored.
    /// </summary>
    /// <param name="PermissionId">The permission that holds the filter.</param>
    /// <param name="Resource">The permission's resource, as reviewed.</param>
    /// <param name="Action">The permission's action, as reviewed.</param>
    /// <param name="IsPublic">Whether the permission's role is public, as reviewed.</param>
    /// <param name="Filter">The text reviewed; the confirmation is refused when the stored text differs.</param>
    /// <param name="ModifiedAt">When its role was last modified, as reviewed; the confirmation is refused when the role changed since.</param>
    public sealed record ReviewedFilter(int PermissionId, string Resource, string Action, [property: JsonRequired] bool IsPublic, string Filter, DateTimeOffset ModifiedAt)
    {
        /// <summary>The permission's resource, as reviewed.</summary>
        /// <exception cref="System.Text.Json.JsonException">The request carries no resource.</exception>
        public string Resource { get; } = WireMembers.Required(Resource, "resource");

        /// <summary>The permission's action, as reviewed.</summary>
        /// <exception cref="System.Text.Json.JsonException">The request carries no action.</exception>
        public string Action { get; } = WireMembers.Required(Action, "action");

        /// <summary>The text reviewed; the confirmation is refused when the stored text differs.</summary>
        /// <exception cref="System.Text.Json.JsonException">The request carries no text.</exception>
        public string Filter { get; } = WireMembers.Required(Filter, "filter");
    }
}
