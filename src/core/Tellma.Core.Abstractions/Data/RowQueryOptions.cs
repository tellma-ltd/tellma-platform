// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Queryex;

namespace Tellma.Core.Abstractions.Data
{
    /// <summary>
    ///     What a <see cref="IDataBatch.Rows" /> statement returns besides its page of rows, and the
    ///     Queryex version it compiles under.
    /// </summary>
    public sealed class RowQueryOptions
    {
        /// <summary>
        ///     The Queryex version every clause of the statement compiles under: the version a stored
        ///     definition was validated under, so its select, ordering and measures read as they did
        ///     when it was saved; null, the default, for the version this engine writes. A filter leaf
        ///     that carries its own version keeps it.
        /// </summary>
        /// <exception cref="ArgumentOutOfRangeException">Set to a version this engine does not compile.</exception>
        public int? QueryexVersion
        {
            get;
            set
            {
                if (value is int version && !QueryexLanguage.IsSupported(version))
                {
                    throw new ArgumentOutOfRangeException(nameof(value), version, "This engine does not compile that Queryex version.");
                }

                field = value;
            }
        }

        /// <summary>
        ///     When set, the page also carries the grand total, counted up to this cap: a total of
        ///     cap + 1 means "more than the cap".
        /// </summary>
        public int? CountCap { get; set; }

        /// <summary>For a tree's roots only: also return the ancestor rows of the page's rows.</summary>
        public bool IncludeAncestors { get; set; }

        /// <summary>
        ///     The access filter alone, applied to the ancestor rows; null when the caller's access is
        ///     unrestricted.
        /// </summary>
        public FilterTree? AncestorsFilter { get; set; }

        /// <summary>
        ///     Also write the page's ids into the statement's batch-local keys table, for later
        ///     statements to restrict on.
        /// </summary>
        public bool CaptureKeys { get; set; }
    }
}
