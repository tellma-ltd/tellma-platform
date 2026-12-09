// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     The limits of assignments, bound from <c>Tellma:Assignments</c> and validated by the startup
    ///     gate. A distribution changes a limit in configuration, never in code.
    /// </summary>
    /// <remarks>
    ///     Every count is at least 1. Each upper bound is the width of what the limit governs: the
    ///     comment and caption columns, the summary's lists and the trail's rows.
    ///     <see cref="SummaryCountCap" /> is at least 100 because the tray badge reads "99+" from 100.
    /// </remarks>
    public sealed class AssignmentsOptions
    {
        /// <summary>The configuration section the options bind from.</summary>
        public const string SectionPath = "Tellma:Assignments";

        /// <summary>
        ///     The most requests, or target ids, one call may carry; 10,000 by default. A call beyond
        ///     it is a programming error, never split automatically.
        /// </summary>
        [Range(1, int.MaxValue)]
        public int MaxRequestsPerCall { get; set; } = 10000;

        /// <summary>The most characters an assigner's comment may take; 1,024 by default, which is also the most allowed.</summary>
        [Range(1, Assignment.CommentLength)]
        public int MaxCommentChars { get; set; } = Assignment.CommentLength;

        /// <summary>The most characters a serialised caption may take; 4,000 by default, which is also the most allowed.</summary>
        [Range(1, Assignment.CaptionLength)]
        public int MaxCaptionChars { get; set; } = Assignment.CaptionLength;

        /// <summary>Where the assignments summary stops counting; 100 by default, from 100 to 1,000.</summary>
        [Range(100, 1000)]
        public int SummaryCountCap { get; set; } = 100;

        /// <summary>How many rows each list of the assignments summary carries; 10 by default, at most 50.</summary>
        [Range(1, 50)]
        public int SummaryLatestCount { get; set; } = 10;

        /// <summary>How many of a target's latest assignments its details trail carries; 200 by default, at most 1,000.</summary>
        [Range(1, 1000)]
        public int TrailRowCount { get; set; } = 200;
    }
}
