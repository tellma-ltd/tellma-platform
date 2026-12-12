// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // Spec 0033 §11.3 and §12.1: a coded report's custom export action writes its workbook through
    // IReportResults.ExportAsync, whose result may carry no title. The interceptor makes the report
    // ambient around the export action, so the workbook's sheet and file take the report's title.
    /// <summary>
    ///     The coded report a custom export action is exporting, ambient in the action's asynchronous
    ///     flow, so a result without a title is exported under the report's.
    /// </summary>
    internal sealed class CodedReportExporting
    {
        /// <summary>The export of the current asynchronous flow.</summary>
        private static readonly AsyncLocal<CodedReportExporting?> Ambient = new();

        /// <summary>Creates an export.</summary>
        /// <param name="report">The report.</param>
        /// <param name="outer">The export it is nested in; null for none.</param>
        private CodedReportExporting(CodedReportDescriptor report, CodedReportExporting? outer)
        {
            Report = report;
            Outer = outer;
        }

        /// <summary>The export of the current asynchronous flow; null outside a custom export action.</summary>
        public static CodedReportExporting? Current => Ambient.Value;

        /// <summary>The report.</summary>
        public CodedReportDescriptor Report { get; }

        /// <summary>The export this one is nested in; null for none.</summary>
        private CodedReportExporting? Outer { get; }

        /// <summary>Makes a report's export the current flow's, until it is left.</summary>
        /// <param name="report">The report.</param>
        /// <returns>The export, to leave once the action answers.</returns>
        public static CodedReportExporting Enter(CodedReportDescriptor report)
        {
            ArgumentNullException.ThrowIfNull(report);
            CodedReportExporting export = new(report, Ambient.Value);
            Ambient.Value = export;
            return export;
        }

        /// <summary>Restores the export this one was nested in as the current flow's.</summary>
        public void Leave()
        {
            Ambient.Value = Outer;
        }
    }
}
