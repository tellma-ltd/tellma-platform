// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    /// <summary>What checking a report's definition document found.</summary>
    /// <param name="Document">The bound document, normalized as it is stored; null when it did not bind.</param>
    /// <param name="Problems">The problems, in document order; none when the document is valid.</param>
    /// <param name="Rewritten">The normalized document's JSON when normalizing changed it; null when the document stands as written.</param>
    /// <param name="QueryexVersion">
    ///     The Queryex version the document was checked under and is stored under: the stored one
    ///     when none of its expressions changed, else the current one.
    /// </param>
    internal sealed record ReportValidation(ReportDocument? Document, IReadOnlyList<ReportProblem> Problems, string? Rewritten, int QueryexVersion);
}
