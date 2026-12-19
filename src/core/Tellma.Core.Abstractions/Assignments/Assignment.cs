// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Entities;

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     A row of <c>core.Assignments</c>: one hand-off of one target row to one assignee.
    ///     System-written: only <see cref="IAssignments" /> and the delete of an assignable target
    ///     write it, never a save, and its stack serves reads alone.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The table is a hand-off log. Each assignment of a target closes the target's open row
    ///         as <see cref="AssignmentState.Handed" /> and inserts a new open one, so "assigned by
    ///         me", "returned to me" and a target's trail are plain reads. Rows are kept for the
    ///         target's life.
    ///     </para>
    ///     <para>
    ///         Every member is server-owned. The assignee, the assigner and the closer reference users;
    ///         a query reaches them through the <c>Assignee</c>, <c>AssignedBy</c> and <c>ClosedBy</c>
    ///         navigations their keys derive.
    ///     </para>
    ///     <para>
    ///         Every member reads the rows assigned to them and the rows they assigned, with no role; a
    ///         grant on the stack's read widens that. Agents read the stack and never write it.
    ///     </para>
    /// </remarks>
    [Table("Assignments", Schema = "core")]
    [TableType]
    [ApiResource(Mcp = McpExposure.ReadOnly)]
    [Stack(Operations = StackOperations.Query | StackOperations.Details, DefaultOrderBy = "AssignedAt desc, Id desc")]
    [DefaultSelect(DefaultSelectText)]
    public sealed class Assignment : Entity<int>
    {
        /// <summary>The select a query uses when the request names none: every column.</summary>
        public const string DefaultSelectText = "Id,Resource,TargetId,State,AssigneeId,AssignedById,AssignedAt,IsReturn,Comment,CaptionJson,ClosedAt,ClosedById";

        /// <summary>The longest resource, <c>varchar(128)</c>: an entity name.</summary>
        public const int ResourceLength = 128;

        /// <summary>The width of the state, <c>varchar(9)</c>, which every member's name fits.</summary>
        public const int StateLength = 9;

        /// <summary>The longest comment, <c>nvarchar(1024)</c>.</summary>
        public const int CommentLength = 1024;

        /// <summary>The longest serialised caption, <c>nvarchar(4000)</c>.</summary>
        public const int CaptionLength = 4000;

        /// <summary>The target's entity name, the resource of an assignable stack (<c>acme.SalesInvoice</c>).</summary>
        [ServerOwned]
        public string Resource { get; set; } = null!;

        /// <summary>The target row's id.</summary>
        [ServerOwned]
        public long TargetId { get; set; }

        /// <summary>Where the assignment stands.</summary>
        [ServerOwned]
        public AssignmentState State { get; set; }

        /// <summary>The user the target is assigned to: an active individual when it was assigned.</summary>
        [ServerOwned]
        public int AssigneeId { get; set; }

        /// <summary>The user who assigned the target; null when the system did.</summary>
        [ServerOwned]
        public int? AssignedById { get; set; }

        /// <summary>When the target was handed to the assignee.</summary>
        [ServerOwned]
        public DateTimeOffset AssignedAt { get; set; }

        /// <summary>Whether the assignee is the one who assigned the row this one replaced: the target came back to them.</summary>
        [ServerOwned]
        public bool IsReturn { get; set; }

        /// <summary>The assigner's note; null for none.</summary>
        [ServerOwned]
        public string? Comment { get; set; }

        /// <summary>
        ///     The language-neutral data the row is displayed by, a serialised
        ///     <see cref="AssignmentCaption" />; null for the default. The client parses it.
        /// </summary>
        [ServerOwned]
        public string? CaptionJson { get; set; }

        /// <summary>When the assignment was handed on, completed or withdrawn; null while it is open.</summary>
        [ServerOwned]
        public DateTimeOffset? ClosedAt { get; set; }

        /// <summary>Who handed it on, completed or withdrew it; null while it is open, or when the system closed it.</summary>
        [ServerOwned]
        public int? ClosedById { get; set; }
    }
}
