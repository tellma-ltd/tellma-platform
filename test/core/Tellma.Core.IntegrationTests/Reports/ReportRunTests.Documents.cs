// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Testing;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.Queryex;

namespace Tellma.Core.IntegrationTests.Reports
{
    /// <summary>The runs of documents that fail at run, each refused as its source answers it, with its log.</summary>
    public sealed partial class ReportRunTests
    {
        /// <summary>A list whose filter reads a property the widgets do not have.</summary>
        private const string UnknownFilter = /*lang=json,strict*/ """
            { "formatVersion": 1, "filter": "Nonesuch > 1", "list": { "columns": [ { "path": "Code" } ] } }
            """;

        /// <summary>A list whose column is a path the widgets do not have.</summary>
        private const string UnknownColumn = /*lang=json,strict*/ """
            { "formatVersion": 1, "list": { "columns": [ { "path": "Nonesuch" } ] } }
            """;

        // --- Documents that fail at run (spec 0033 §8.3 steps 1 and 5) ---

        [Fact]
        public async Task A_stored_report_that_no_longer_compiles_is_a_query_problem_at_its_member_logged_at_warning_whatever_its_owner()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(static services => services.AddFakeLogging());
            (_, string subject) = await fixture.SeedCallerAsync("No longer compiles", ReadWidgets);
            int owned = await fixture.SaveAsync(subject, ReportKind.List, Codes);
            await BreakAsync(owned, UnknownFilter);
            int standard = await fixture.NextReportIdAsync();
            await fixture.SeedStandardAsync(ConnectDatabase.TenantA, standard, ReportKind.List, UnknownFilter);

            // --- Owned or standard: a query problem at the filter's pointer, never a validation or a server error ---
            foreach (int id in new[] { owned, standard })
            {
                InvalidQueryException refused = await Assert.ThrowsAsync<InvalidQueryException>(() => fixture.RunAsync(subject, new ReportRunRequest(id, null, null), services: instance));
                QueryexDiagnostic diagnostic = Assert.Single(refused.Diagnostics);
                Assert.Equal("/filter", diagnostic.Location);
            }

            Assert.Equal([LogLevel.Warning, LogLevel.Warning], DefinitionsInvalid(instance).Select(static record => record.Level));
        }

        [Fact]
        public async Task An_inline_report_that_breaks_a_rule_is_a_validation_problem_at_its_document_naming_the_member_and_unlogged()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(static services => services.AddFakeLogging());
            (_, string subject) = await fixture.SeedCallerAsync("Inline rule", ReadWidgets);

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => fixture.RunAsync(subject, Inline(ReportKind.List, UnknownColumn), services: instance));

            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal(("Inline.Document", ReportValidationCodes.UnknownPath), (error.Path.ToString(), error.Code));
            Assert.Equal("/list/columns/0/path", error.Arguments["pointer"]);
            Assert.Empty(DefinitionsInvalid(instance));
        }

        [Fact]
        public async Task A_document_built_in_code_that_breaks_a_rule_is_a_500_logged_at_error()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(static services => services.AddFakeLogging());
            (_, string subject) = await fixture.SeedCallerAsync("Coded rule", ReadWidgets);
            ReportDocument document = JsonSerializer.Deserialize<ReportDocument>(UnknownColumn, TellmaJson.Options)!;

            await using (AsyncServiceScope scope = await fixture.Connect.ScopeAsync(subject, services: instance))
            {
                InvalidOperationException refused = await Assert.ThrowsAsync<InvalidOperationException>(
                    () => scope.ServiceProvider.GetRequiredService<IReportEngine>().RunAsync(new ReportSource.Code(Widgets, ReportKind.List, document), null, null, Token));
                Assert.Contains($"{ReportValidationCodes.UnknownPath} at '/list/columns/0/path'", refused.Message, StringComparison.Ordinal);
            }

            Assert.Equal([LogLevel.Error], DefinitionsInvalid(instance).Select(static record => record.Level));
        }

        [Fact]
        public async Task A_stored_default_that_no_longer_compiles_is_a_query_problem_at_that_default()
        {
            await using ServiceProvider instance = fixture.Connect.CreateInstance(static services => services.AddFakeLogging());
            (_, string subject) = await fixture.SeedCallerAsync("Default no longer compiles", ReadWidgets);
            const string Valid = /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "Least", "type": "Numeric", "default": "5" }, { "key": "Since", "type": "Date", "default": "today()" } ],
                  "filter": "Price >= @Least and DueOn >= @Since",
                  "list": { "columns": [ { "path": "Code" } ] }
                }
                """;
            int id = await fixture.SaveAsync(subject, ReportKind.List, Valid);
            await BreakAsync(id, Valid.Replace("today()", "nonesuch()", StringComparison.Ordinal));

            // --- The second default no longer compiles: the problem is at its member, not at the parameters ---
            InvalidQueryException refused = await Assert.ThrowsAsync<InvalidQueryException>(() => fixture.RunAsync(subject, new ReportRunRequest(id, null, null), services: instance));
            QueryexDiagnostic diagnostic = Assert.Single(refused.Diagnostics);
            Assert.Equal("/parameters/1/default", diagnostic.Location);
            Assert.Equal([LogLevel.Warning], DefinitionsInvalid(instance).Select(static record => record.Level));

            // --- Sent, the parameter needs no default, so the run returns: priced 5 and up, due since March ---
            ReportResult sent = await fixture.RunAsync(subject, new ReportRunRequest(id, null, Arguments(("Since", "\"2026-03-01\""))), services: instance);
            Assert.Equal(["W3"], Strings(sent, 0));
        }

        /// <summary>Overwrites a stored report's document behind the save's back, moving its stamp so no cached plan answers for it.</summary>
        /// <param name="id">The report.</param>
        /// <param name="document">The document.</param>
        /// <returns>A task that completes when the row is written.</returns>
        private Task BreakAsync(int id, string document)
        {
            string definition = document.Replace("'", "''", StringComparison.Ordinal);
            return fixture.Connect.ExecuteAsync(
                ConnectDatabase.TenantA,
                string.Create(CultureInfo.InvariantCulture, $"UPDATE [core].[Reports] SET [DefinitionJson] = N'{definition}', [ModifiedAt] = SYSDATETIMEOFFSET() WHERE [Id] = {id};"));
        }

        /// <summary>The documents an instance logged as failing at run, in order.</summary>
        /// <param name="instance">The instance.</param>
        /// <returns>The records.</returns>
        private static FakeLogRecord[] DefinitionsInvalid(IServiceProvider instance)
        {
            return [.. instance.GetFakeLogCollector().GetSnapshot().Where(static record => record.Id.Id == ReportEvents.DefinitionInvalidAtRun)];
        }
    }
}
