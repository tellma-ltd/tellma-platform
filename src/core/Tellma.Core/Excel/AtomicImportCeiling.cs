// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Crud;

namespace Tellma.Core.Excel
{
    // Spec 0019 §2.3 and §12.4: an atomic background import saves every row in one transaction, so it
    // is held to its own row ceiling and to the ceilings of one save. The check of a file, the refusal
    // of one too large to import while the caller waits, and the background import itself all ask here.
    /// <summary>The ceilings an atomic background import must stay within, as one rule for every place that asks.</summary>
    internal static class AtomicImportCeiling
    {
        /// <summary>The first ceiling a file crosses: every row against the atomic one, the parent rows against one save's, then every row against one save's.</summary>
        /// <param name="total">The rows the file holds, at every depth.</param>
        /// <param name="parents">The parent rows the file holds.</param>
        /// <param name="limits">The stack's limits.</param>
        /// <param name="maxAtomicRows">The atomic import's own row ceiling.</param>
        /// <returns>The rows counted against the ceiling, and the ceiling; null when the file is within every one, so an atomic import of it is allowed.</returns>
        public static (long Rows, long MaxRows)? Crossed(long total, long parents, StackLimits limits, int maxAtomicRows)
        {
            ArgumentNullException.ThrowIfNull(limits);
            int maxParents = Math.Min(limits.MaxSaveCount, limits.MaxIds);
            return total > maxAtomicRows ? (total, maxAtomicRows)
                : parents > maxParents ? (parents, maxParents)
                : total > limits.MaxRowsPerSave ? (total, limits.MaxRowsPerSave)
                : null;
        }
    }
}
