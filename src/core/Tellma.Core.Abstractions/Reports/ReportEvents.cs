// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>The ids of the report engine's log events, written under <see cref="Category" />.</summary>
    /// <remarks>
    ///     An event names a report by its id, its name or its key and never carries a document's
    ///     text, an argument's value or a row; the tenant and the caller reach it through the log scope.
    /// </remarks>
    public static class ReportEvents
    {
        /// <summary>The logger category every report event is written under.</summary>
        public const string Category = "Tellma.Core.Reports";

        /// <summary>Warning: a stored report's document no longer compiles, and its run was refused; with its id and the codes.</summary>
        public const int DefinitionInvalidAtRun = 3300;

        /// <summary>Information: a run exceeded a limit, such as the page or a chart's points; with the limit and the counts.</summary>
        public const int LimitExceeded = 3301;

        /// <summary>
        ///     A measure divided by zero or overflowed: information when the document's user can fix
        ///     it, error when only a developer can; with the report, the measure's pointer and the reason.
        /// </summary>
        public const int MeasureFailed = 3302;

        /// <summary>
        ///     Warning: a coded report's method echoed a default for a parameter its arguments record
        ///     declares without one, so the client and the agents were told no default applies; with
        ///     the report's key and the parameter's.
        /// </summary>
        public const int DefaultUndeclared = 3303;

        /// <summary>
        ///     Warning: a standard report's seed publishes to a role the tenant lacks, so that grant
        ///     was skipped when the report was inserted; with the report's code and the role's.
        /// </summary>
        public const int SeedRoleMissing = 3304;

        /// <summary>
        ///     Warning: the report that holds a standard report's code has an owner, so the seed wrote
        ///     nothing and the user's report stays as it is; with the report's code and its id.
        /// </summary>
        public const int SeedCodeTaken = 3305;
    }
}
