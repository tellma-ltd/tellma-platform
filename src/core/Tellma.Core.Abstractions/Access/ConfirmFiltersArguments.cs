// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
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
        /// <exception cref="System.Text.Json.JsonException">The request carries no filters.</exception>
        [MinLength(1)]
        public IReadOnlyList<ReviewedFilter> Filters { get; } = WireMembers.Required(Filters, "filters");
    }

    /// <summary>One stored filter as the person who confirms it read it.</summary>
    /// <param name="PermissionId">The permission that holds the filter.</param>
    /// <param name="Filter">The text reviewed; the confirmation is refused when the stored text differs.</param>
    /// <param name="ModifiedAt">When its role was last modified, as reviewed; the confirmation is refused when the role changed since.</param>
    public sealed record ReviewedFilter(int PermissionId, string Filter, DateTimeOffset ModifiedAt)
    {
        /// <summary>The text reviewed; the confirmation is refused when the stored text differs.</summary>
        /// <exception cref="System.Text.Json.JsonException">The request carries no text.</exception>
        public string Filter { get; } = WireMembers.Required(Filter, "filter");
    }
}
