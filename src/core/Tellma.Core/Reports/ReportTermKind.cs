// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Reports
{
    // Spec 0033 §3.1 and spec 0029 §6.1: a term's path is a column key of one of five kinds; a term
    // with an expression is the sixth. The kind decides which displays a term takes (§3.2) and
    // where it may appear (§3.4 rule 4).
    /// <summary>What a report term reads: a column key of one of five kinds, or an expression.</summary>
    internal enum ReportTermKind
    {
        /// <summary>A scalar path, a multilingual twin included.</summary>
        Value,

        /// <summary>A multilingual group's anchor, which shows the active content slot's text.</summary>
        Text,

        /// <summary>A navigation, which shows its target's display name.</summary>
        Navigation,

        /// <summary>A navigation to a blob whose kind is an image.</summary>
        Image,

        /// <summary>A navigation to any other blob.</summary>
        File,

        /// <summary>A query language value expression.</summary>
        Expression,
    }
}
