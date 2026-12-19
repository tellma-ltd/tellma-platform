// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     The hand-off history of the rows a details read of an assignable stack returned, which the
    ///     read answers under the extra <see cref="ExtraName" />: the newest assignments of those rows
    ///     in every state, and the users they name.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The trail is read under the read's own decision: whoever reads a row reads its trail,
    ///         comments included. Each row's caption is left out, since it describes the row the
    ///         reader is already on.
    ///     </para>
    ///     <para>
    ///         The rows are capped at <see cref="AssignmentsOptions.TrailRowCount" /> across every row
    ///         the read returned, so a read of several rows shares one cap.
    ///     </para>
    /// </remarks>
    /// <param name="Rows">
    ///     The newest assignments of the rows read, at most <see cref="AssignmentsOptions.TrailRowCount" />,
    ///     newest first, and by id where two share a time; <see cref="Assignment.CaptionJson" /> is null.
    /// </param>
    /// <param name="Related">The users the rows name, as their related projection shows them: the assignees, the assigners and the closers.</param>
    /// <param name="HasMore">Whether older assignments exist beyond <see cref="Rows" />.</param>
    public sealed record AssignmentTrail(IReadOnlyList<Assignment> Rows, RelatedEntities Related, bool HasMore)
    {
        /// <summary>The name of the details extra that answers the trail, on every assignable stack.</summary>
        public const string ExtraName = "assignments";
    }
}
