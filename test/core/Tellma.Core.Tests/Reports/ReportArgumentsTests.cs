// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Data;
using System.Data.Common;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     A run's arguments sorted over a document's parameters: each sent value converted from its
    ///     wire or URL text, a null or a missing value omitted or refused, a default applied when no
    ///     value is sent, each refusal collected at its key, and the statement bound to the
    ///     parameters it references.
    /// </summary>
    public sealed class ReportArgumentsTests
    {
        /// <summary>Every parameter type, a sent text for it, and the value it binds.</summary>
        public static TheoryData<string, string, object> SentValues { get; } = new()
        {
            { "Numeric", "\"12.50\"", 12.50m },
            { "Numeric", "12.5", 12.5m },
            { "String", "\"Cash\"", "Cash" },
            { "Bool", "\"true\"", true },
            { "Bool", "false", false },
            { "Date", "\"2026-01-31\"", new DateOnly(2026, 1, 31) },
            { "DateTime", "\"2026-01-31T09:30:00\"", new DateTime(2026, 1, 31, 9, 30, 0) },
            { "DateTimeOffset", "\"2026-01-31T09:30:00+03:00\"", new DateTimeOffset(2026, 1, 31, 9, 30, 0, TimeSpan.FromHours(3)) },
            { "Guid", "\"8f0c2c1e-3d4a-4b5c-9d6e-7f8a9b0c1d2e\"", Guid.Parse("8f0c2c1e-3d4a-4b5c-9d6e-7f8a9b0c1d2e") },
        };

        [Theory]
        [MemberData(nameof(SentValues))]
        public void A_sent_value_converts_from_its_wire_or_url_text_to_its_parameters_type(string type, string json, object expected)
        {
            var sorted = ReportArguments.Sort([Parameter("p", type)], Arguments(("p", json)));

            Assert.Equal(expected, sorted.Values["p"]);
            ReportArgumentValue echo = Assert.Single(sorted.Echo());
            Assert.Equal(("p", ReportArgumentSource.Supplied), (echo.Key, echo.Source));
            Assert.Equal(JsonSerializer.Serialize(expected, expected.GetType(), TellmaJson.Options), echo.Value!.Value.GetRawText());
        }

        [Fact]
        public void Every_value_that_does_not_convert_is_refused_at_its_key_naming_its_type()
        {
            ValidationException refused = Assert.Throws<ValidationException>(
                () => ReportArguments.Sort(
                    [Parameter("From", "Date"), Parameter("Flag", "Bool"), Parameter("Amount", "Numeric")],
                    Arguments(("From", "\"31/01/2026\""), ("Flag", "\"yes\""), ("Amount", "\"1e3\""))));

            Assert.Equal(
                [("Arguments.From", "Date"), ("Arguments.Flag", "Bool"), ("Arguments.Amount", "Numeric")],
                refused.Errors.Select(static error => (error.Path.ToString(), (string)error.Arguments["type"]!)));
            Assert.All(refused.Errors, static error => Assert.Equal(ReportValidationCodes.ArgumentInvalid, error.Code));
            Assert.Equal("From", refused.Errors[0].Arguments["key"]);
        }

        [Fact]
        public void A_required_parameter_sent_null_or_not_sent_without_a_default_is_refused_and_an_optional_one_is_omitted()
        {
            ValidationException refused = Assert.Throws<ValidationException>(
                () => ReportArguments.Sort(
                    [Parameter("Sent", "Date", required: true), Parameter("Missing", "Date", required: true), Parameter("Optional", "Date")],
                    Arguments(("Sent", "null"), ("Optional", "null"))));

            Assert.Equal(["Arguments.Sent", "Arguments.Missing"], refused.Errors.Select(static error => error.Path.ToString()));
            Assert.All(refused.Errors, static error => Assert.Equal(ReportValidationCodes.ArgumentRequired, error.Code));

            var sorted = ReportArguments.Sort([Parameter("Optional", "Date"), Parameter("Absent", "Numeric")], Arguments(("Optional", "null")));
            Assert.Empty(sorted.Values);
            Assert.Equal(["Optional", "Absent"], sorted.Omitted);
            Assert.All(sorted.Echo(), static echo => Assert.Equal((null, ReportArgumentSource.Omitted), (echo.Value, echo.Source)));
        }

        [Fact]
        public void A_parameter_not_sent_takes_its_default_once_evaluated_even_when_required()
        {
            var sorted = ReportArguments.Sort(
                [Parameter("Sent", "Date"), Parameter("From", "Date", required: true, @default: "startOfYear(today())"), Parameter("Limit", "Numeric", @default: "10 * 2"), Parameter("Blank", "Numeric", @default: " ")],
                Arguments(("Sent", "\"2026-02-01\"")));

            // --- Before the evaluation: the defaults to evaluate, by position, in their parameters' types ---
            Assert.True(sorted.HasDefaults);
            Assert.Equal(
                [(1, new ConstantItem("startOfYear(today())", QueryexType.QxDate)), (2, new ConstantItem("10 * 2", QueryexType.QxNumeric))],
                sorted.Defaults);
            Assert.Equal(["Blank"], sorted.Omitted);

            // --- After: each value bound, a number as a decimal whatever width the statement computed ---
            sorted.ApplyDefaults(Row(("From", typeof(DateTime), new DateTime(2026, 1, 1)), ("Limit", typeof(long), 20L)));

            Assert.Equal(new DateOnly(2026, 1, 1), sorted.Values["from"]);
            Assert.Equal(20m, Assert.IsType<decimal>(sorted.Values["Limit"]));
            Assert.Equal(
                [ReportArgumentSource.Supplied, ReportArgumentSource.Default, ReportArgumentSource.Default, ReportArgumentSource.Omitted],
                sorted.Echo().Select(static echo => echo.Source));
            Assert.Equal("\"2026-01-01\"", sorted.Echo()[1].Value!.Value.GetRawText());
        }

        [Fact]
        public void A_default_that_evaluates_to_null_binds_null()
        {
            var sorted = ReportArguments.Sort([Parameter("From", "Date", @default: "null")], null);

            sorted.ApplyDefaults(Row(("From", typeof(DateTime), DBNull.Value)));

            Assert.True(sorted.Values.ContainsKey("From"));
            Assert.Null(sorted.Values["From"]);
            Assert.Empty(sorted.Omitted);
        }

        [Fact]
        public void The_evaluated_defaults_must_answer_one_column_per_default_in_one_row()
        {
            var sorted = ReportArguments.Sort([Parameter("From", "Date", @default: "today()")], null);

            _ = Assert.Throws<ArgumentException>(() => sorted.ApplyDefaults(Row(("From", typeof(DateTime), new DateTime(2026, 1, 1)), ("Extra", typeof(DateTime), new DateTime(2026, 1, 1)))));
        }

        [Fact]
        public void A_key_matches_its_parameter_ignoring_case_an_unknown_key_is_ignored_and_a_repeated_one_is_a_bad_request()
        {
            var sorted = ReportArguments.Sort([Parameter("From", "Date")], Arguments(("FROM", "\"2026-03-01\""), ("Unknown", "\"x\"")));

            Assert.Equal(new DateOnly(2026, 3, 1), sorted.Values["From"]);
            Assert.Equal("From", Assert.Single(sorted.Echo()).Key);

            BadRequestException repeated = Assert.Throws<BadRequestException>(
                () => ReportArguments.Sort([Parameter("From", "Date")], Arguments(("from", "\"2026-03-01\""), ("FROM", "\"2026-03-02\""))));
            Assert.Equal("From", repeated.Arguments["parameter"]);
        }

        [Fact]
        public void A_parameter_of_no_known_type_is_left_to_the_compile_and_never_declared()
        {
            var sorted = ReportArguments.Sort([Parameter("Odd", null), Parameter("Odder", "Geography"), Parameter("From", "Date")], Arguments(("Odd", "\"x\"")));

            Assert.Equal(["From"], sorted.Declarations.Select(static declaration => declaration.Name));
            Assert.Empty(sorted.Omitted.Intersect(["Odd", "Odder"]));
            Assert.Null(sorted.Bind(["Odd", "Odder"]));
        }

        [Fact]
        public void A_statement_is_bound_to_the_parameters_it_references_once_each_the_omitted_ones_as_omitted()
        {
            var sorted = ReportArguments.Sort(
                [Parameter("From", "Date"), Parameter("To", "Date"), Parameter("Unused", "String")],
                Arguments(("From", "\"2026-01-01\""), ("Unused", "\"x\"")));

            QueryArguments bound = sorted.Bind(["from", "To", "FROM", "Undeclared"])!;

            Assert.Equal(["From", "To"], bound.Declarations.Select(static declaration => declaration.Name));
            Assert.All(bound.Declarations, static declaration => Assert.False(declaration.IsNotNull));
            Assert.Equal(new DateOnly(2026, 1, 1), bound.Values["From"]);
            Assert.Equal(["To"], bound.Omitted);
            Assert.Null(sorted.Bind([]));
        }

        [Fact]
        public void No_parameters_and_no_arguments_sort_to_nothing()
        {
            var sorted = ReportArguments.Sort(null, Arguments(("Anything", "1")));

            Assert.False(sorted.HasDefaults);
            Assert.Empty(sorted.Echo());
            Assert.Empty(sorted.Declarations);
        }

        /// <summary>A parameter of the document.</summary>
        /// <param name="key">The key.</param>
        /// <param name="type">The type's spelling; null for none.</param>
        /// <param name="required">Whether a value is required.</param>
        /// <param name="default">The default; null for none.</param>
        /// <returns>The parameter.</returns>
        private static ReportParameter Parameter(string key, string? type, bool required = false, string? @default = null)
        {
            return new ReportParameter(key, null, null, null, null, required ? true : null, @default, type, null, null, null);
        }

        /// <summary>A request's arguments, each a key and its JSON text.</summary>
        /// <param name="arguments">The keys and JSON texts.</param>
        /// <returns>The arguments by key.</returns>
        private static Dictionary<string, JsonElement> Arguments(params (string Key, string Json)[] arguments)
        {
            // The request binds its arguments with an ordinal dictionary, so keys differing in case stay apart.
            Dictionary<string, JsonElement> values = new(StringComparer.Ordinal);
            foreach ((string key, string json) in arguments)
            {
                using var document = JsonDocument.Parse(json);
                values[key] = document.RootElement.Clone();
            }

            return values;
        }

        /// <summary>The defaults' statement's one row, a column per default.</summary>
        /// <param name="columns">Each column's name, the provider's field type and the value read.</param>
        /// <returns>The row.</returns>
        private static QueryRowSet Row(params (string Name, Type FieldType, object Value)[] columns)
        {
            DataTable table = new();
            foreach ((string name, Type fieldType, _) in columns)
            {
                _ = table.Columns.Add(name, fieldType);
            }

            _ = table.Rows.Add([.. columns.Select(static column => column.Value)]);
            using DbDataReader reader = table.CreateDataReader();
            QueryColumn[] shape = [.. columns.Select(static column => new QueryColumn(
                column.Name,
                column.FieldType == typeof(DateTime) ? QueryexType.QxDate : QueryexType.QxNumeric,
                null,
                null,
                Nullable: true,
                Path: null,
                GroupingKey: false))];
            QueryRowSet.Builder builder = new(shape, [.. columns.Select(static column => column.FieldType)], capacity: 1);
            while (reader.Read())
            {
                builder.AppendRow(reader);
            }

            return builder.Build();
        }
    }
}
