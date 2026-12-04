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
    ///     A row of the assign statement's table-valued parameter: one assignment of one target,
    ///     numbered in request order.
    /// </summary>
    /// <remarks>
    ///     A standalone table-type shape, mapped in schema <c>dbo</c> under its class name, its columns
    ///     typed as the assignment table's. The ordinal offsets the new row's id within the id range
    ///     the statement reserves, so the new ids come back in request order.
    /// </remarks>
    [TableType]
    public class AssignmentRequestList
    {
        /// <summary>The request's position in the call, from 0, <c>int</c>; the key.</summary>
        [Key]
        public int Ordinal { get; set; }

        /// <summary>The target's entity name, <c>varchar(128)</c>.</summary>
        [Column(TypeName = "varchar(128)")]
        public string Resource { get; set; } = null!;

        /// <summary>The target row's id, <c>bigint</c>.</summary>
        public long TargetId { get; set; }

        /// <summary>The user the target is assigned to, <c>int</c>.</summary>
        public int AssigneeId { get; set; }

        /// <summary>The assigner, <c>int</c>; null for the system.</summary>
        public int? AssignedById { get; set; }

        /// <summary>The assigner's note, <c>nvarchar(1024)</c>; null for none.</summary>
        [MaxLength(1024)]
        public string? Comment { get; set; }

        /// <summary>The serialised caption, <c>nvarchar(4000)</c>; null for the default.</summary>
        [MaxLength(4000)]
        public string? CaptionJson { get; set; }
    }
}
