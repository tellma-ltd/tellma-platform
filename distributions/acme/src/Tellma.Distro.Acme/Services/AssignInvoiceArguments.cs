// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;

namespace Tellma.Distro.Acme.Services
{
    // The bounds turn input the assignments writer would refuse as a programmer error into
    // validation errors at the arguments, and the action's schema states them to the client.
    /// <summary>The arguments of the sales invoices' <c>assign</c> action.</summary>
    /// <param name="AssigneeId">The user the invoices are handed to: an active individual member; the action's dialog shows a user picker.</param>
    /// <param name="Comment">The assigner's note to the assignee, at most <see cref="Assignment.CommentLength" /> characters; null for none.</param>
    public sealed record AssignInvoiceArguments(
        [property: EntityRef("core.User")][property: Range(1, int.MaxValue)] int AssigneeId,
        [property: MaxLength(Assignment.CommentLength)] string? Comment);
}
