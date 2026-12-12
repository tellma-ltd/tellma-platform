// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // Spec 0033 §14: a coded report's run is timed once, by the interceptor around its action. A
    // document the action runs through the engine is part of that run, so the engine, finding the
    // run ambient, opens no span and records no duration of its own: it names the run by its key
    // and records only the rows it read, which the interceptor then does not.
    /// <summary>
    ///     The coded report a report action is running, ambient in the action's asynchronous flow, so
    ///     the report engine can tell a document the action runs from a run of its own.
    /// </summary>
    internal sealed class CodedReportRun
    {
        /// <summary>The run of the current asynchronous flow.</summary>
        private static readonly AsyncLocal<CodedReportRun?> Ambient = new();

        /// <summary>Creates a run.</summary>
        /// <param name="report">The report.</param>
        /// <param name="outer">The run it is nested in; null for none.</param>
        private CodedReportRun(CodedReportDescriptor report, CodedReportRun? outer)
        {
            Report = report;
            Outer = outer;
        }

        /// <summary>The run of the current asynchronous flow; null outside a report action.</summary>
        public static CodedReportRun? Current => Ambient.Value;

        /// <summary>The report.</summary>
        public CodedReportDescriptor Report { get; }

        /// <summary>Whether the engine ran a document in it and recorded the rows it read.</summary>
        public bool RowsRecorded { get; set; }

        /// <summary>The run this one is nested in; null for none.</summary>
        private CodedReportRun? Outer { get; }

        /// <summary>Makes a report's run the current flow's, until it is left.</summary>
        /// <param name="report">The report.</param>
        /// <returns>The run, to leave once the action answers.</returns>
        public static CodedReportRun Enter(CodedReportDescriptor report)
        {
            ArgumentNullException.ThrowIfNull(report);
            CodedReportRun run = new(report, Ambient.Value);
            Ambient.Value = run;
            return run;
        }

        /// <summary>Restores the run this one was nested in as the current flow's.</summary>
        public void Leave()
        {
            Ambient.Value = Outer;
        }
    }
}
