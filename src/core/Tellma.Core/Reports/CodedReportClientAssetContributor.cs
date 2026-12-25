// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Client;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // Spec 0033 §11.4: the base declaration a client's tmCodedReport patches with its placement and
    // its hatch code (spec 0034 §2.2). The Core chunk is on the first render's path, so an entry
    // carries string keys and never texts, keeps to spec 0024 §12's budget, and never carries the
    // export route: the client exports by key (§12.1). A route is the client API's, relative to the
    // tenant's web API, such as acme-reports/credit-exposure; the securable is the client's tuple.
    /// <summary>
    ///     Writes the <c>codedReports</c> section of the client metadata's Core chunk: every coded
    ///     report the composition declares, in the registry's order, with its parameters.
    /// </summary>
    /// <param name="registry">The coded reports this composition declares.</param>
    internal sealed class CodedReportClientAssetContributor(ICodedReportRegistry registry) : IClientAssetContributor
    {
        /// <summary>The section listing every coded report.</summary>
        public const string Section = "codedReports";

        /// <inheritdoc />
        public void Contribute(ClientAssetContext context)
        {
            ArgumentNullException.ThrowIfNull(context);

            // --- Each entry as the client reads it; an absent member is left out under the platform's JSON rules ---
            Entry[] entries = [.. registry.Reports.Select(static report => new Entry(
                report.Key,
                report.Feature,
                report.Route,
                [report.Securable.Resource, report.Securable.Action],
                report.Kind,
                report.TitleKey,
                report.DescriptionKey,
                report.Export,
                [.. report.Parameters.Select(static parameter => new Parameter(
                    parameter.Key,
                    parameter.Type,
                    parameter.Integer ? true : null,
                    parameter.Entity,
                    parameter.Required,
                    parameter.HasDefault,
                    parameter.LabelKey,
                    parameter.Display,
                    parameter.Format))]))];
            context.Section(ClientMetadataChunk.Core, Section, writer => JsonSerializer.Serialize(writer, entries, TellmaJson.Options));
        }

        /// <summary>One coded report's entry.</summary>
        /// <param name="Key">The report's key.</param>
        /// <param name="Feature">The feature that declares it.</param>
        /// <param name="Route">Its report action's route; null for a report without one.</param>
        /// <param name="Securable">Its securable's resource and action.</param>
        /// <param name="Kind">What it shows.</param>
        /// <param name="TitleKey">Its title's string key.</param>
        /// <param name="DescriptionKey">Its description's string key; null for none.</param>
        /// <param name="Export">How it exports.</param>
        /// <param name="Parameters">Its parameters, in its arguments record's order.</param>
        private sealed record Entry(
            string Key,
            string Feature,
            string? Route,
            string[] Securable,
            ReportKind Kind,
            string TitleKey,
            string? DescriptionKey,
            CodedReportExport Export,
            Parameter[] Parameters);

        /// <summary>One parameter of an entry.</summary>
        /// <param name="Key">The parameter's key.</param>
        /// <param name="Type">Its type, as a report document spells it.</param>
        /// <param name="Integer">True for a whole number; null, and so absent, otherwise.</param>
        /// <param name="Entity">The entity a numeric value is the key of; null for none.</param>
        /// <param name="Required">Whether a run needs a value.</param>
        /// <param name="HasDefault">Whether the report's method defaults an omitted value.</param>
        /// <param name="LabelKey">Its label's string key.</param>
        /// <param name="Display">How its editor displays the value; null for its type's default.</param>
        /// <param name="Format">The display's parameters; null for none.</param>
        private sealed record Parameter(
            string Key,
            string Type,
            bool? Integer,
            string? Entity,
            bool Required,
            bool HasDefault,
            string LabelKey,
            ReportDisplay? Display,
            ReportFormat? Format);
    }
}
