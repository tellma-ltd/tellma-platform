// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json.Nodes;
using System.Text.Json.Schema;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Mcp.Describe;

namespace Tellma.Core.Mcp.Tests.Describe
{
    /// <summary>
    ///     A coded report action's arguments schema as an agent is told it: the exporter marks every
    ///     positional member required, and the description requires only the parameters the report
    ///     declares required without a default, by their wire names, with no list when none is.
    /// </summary>
    public sealed class CodedReportSchemaTests
    {
        [Fact]
        public void The_exporter_requires_every_member_and_the_description_only_those_required_without_a_default()
        {
            JsonNode schema = TellmaJson.Options.GetJsonSchemaAsNode(typeof(ExposureArguments), EntityDescriber.ExporterOptions);
            Assert.Equal(["asOf", "customer", "region"], Required(schema));

            EntityDescriber.RequireReportParameters(schema, Report(
                Parameter(nameof(ExposureArguments.AsOf), "Date", required: true, hasDefault: true),
                Parameter(nameof(ExposureArguments.Customer), "Numeric", required: false, hasDefault: false),
                Parameter(nameof(ExposureArguments.Region), "String", required: true, hasDefault: false)));

            Assert.Equal(["region"], Required(schema));
            Assert.NotNull(schema["properties"]?["customer"]);
        }

        [Fact]
        public void A_report_that_requires_nothing_without_a_default_has_no_required_list()
        {
            JsonNode schema = TellmaJson.Options.GetJsonSchemaAsNode(typeof(ExposureArguments), EntityDescriber.ExporterOptions);

            EntityDescriber.RequireReportParameters(schema, Report(
                Parameter(nameof(ExposureArguments.AsOf), "Date", required: true, hasDefault: true),
                Parameter(nameof(ExposureArguments.Customer), "Numeric", required: false, hasDefault: false),
                Parameter(nameof(ExposureArguments.Region), "String", required: false, hasDefault: false)));

            Assert.Null(schema["required"]);
        }

        /// <summary>A schema's required member names, in order.</summary>
        /// <param name="schema">The schema.</param>
        /// <returns>The names; empty for no list.</returns>
        private static string[] Required(JsonNode schema)
        {
            return [.. schema["required"]?.AsArray().Select(static name => name!.GetValue<string>()) ?? []];
        }

        /// <summary>A coded report over the exposure arguments.</summary>
        /// <param name="parameters">Its parameters, in the record's order.</param>
        /// <returns>The report.</returns>
        private static CodedReportDescriptor Report(params CodedReportParameter[] parameters)
        {
            return new CodedReportDescriptor(
                "test-exposure",
                "test",
                "test-reports/exposure",
                new SecurableRef("test.ExposureReport", AccessActions.Read),
                ReportKind.Summary,
                "Test_Exposure",
                null,
                parameters,
                CodedReportExport.Platform,
                null);
        }

        /// <summary>One parameter of the report.</summary>
        /// <param name="key">The member's name.</param>
        /// <param name="type">The parameter's type.</param>
        /// <param name="required">Whether a run needs a value.</param>
        /// <param name="hasDefault">Whether the report applies a default to an omitted value.</param>
        /// <returns>The parameter.</returns>
        private static CodedReportParameter Parameter(string key, string type, bool required, bool hasDefault)
        {
            return new CodedReportParameter(key, type, Integer: false, Entity: null, required, hasDefault, "Test_Exposure_" + key, Display: null, Format: null);
        }

        /// <summary>A coded report's arguments: a date defaulted by the report, an optional customer, a region.</summary>
        /// <param name="AsOf">The date.</param>
        /// <param name="Customer">The customer.</param>
        /// <param name="Region">The region.</param>
        public sealed record ExposureArguments(DateOnly? AsOf, int? Customer, string? Region);
    }
}
