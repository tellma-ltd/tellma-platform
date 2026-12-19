// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Entities;

namespace Tellma.Core.Abstractions.TableTypes
{
    /// <summary>
    ///     A row of the requests table-valued parameter of a notification statement: the values one
    ///     request of the statement's type writes into each of its recipients' inbox rows.
    /// </summary>
    /// <remarks>
    ///     A standalone table-type shape, mapped in schema <c>dbo</c> under its class name, its columns
    ///     typed as the notification table's. One statement carries several requests of one type; each
    ///     <see cref="NotificationRowList" /> row names its request by <see cref="RequestOrdinal" />.
    /// </remarks>
    [TableType]
    public class NotificationRequestList
    {
        /// <summary>The request's position among the statement's requests, from 0, <c>int</c>; the key.</summary>
        [Key]
        public int RequestOrdinal { get; set; }

        /// <summary>The resolved severity's name, <c>varchar(8)</c>.</summary>
        [Column(TypeName = "varchar(8)")]
        public string Severity { get; set; } = null!;

        /// <summary>The serialised arguments, <c>nvarchar(4000)</c>; null for none.</summary>
        [MaxLength(4000)]
        public string? ArgumentsJson { get; set; }

        /// <summary>The target resource, <c>varchar(128)</c>; null for none.</summary>
        [Column(TypeName = "varchar(128)")]
        public string? TargetResource { get; set; }

        /// <summary>The target row's id, <c>bigint</c>; null for none.</summary>
        public long? TargetId { get; set; }

        /// <summary>The resolved actor, <c>int</c>; null for the system.</summary>
        public int? ActorUserId { get; set; }

        /// <summary>The duplicate key, <c>nvarchar(128)</c>; null for none.</summary>
        [MaxLength(128)]
        public string? DedupKey { get; set; }
    }
}
