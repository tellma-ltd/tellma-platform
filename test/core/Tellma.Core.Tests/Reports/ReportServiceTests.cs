// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;
using Tellma.Core.Tests.Access;
using Tellma.Core.Tests.Sharing;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The reports' service hooks: default titles per slot in each slot's tenant language, derived
    ///     again under a changed root or kind; the document's binding, its structural check and its
    ///     normalized storage; the query language version; the seeds' reserved codes; and the
    ///     dashboards that block a delete.
    /// </summary>
    public sealed class ReportServiceTests : IDisposable
    {
        /// <summary>The service.</summary>
        private readonly SharingKit _kit = new();

        /// <inheritdoc />
        public void Dispose()
        {
            _kit.Dispose();
        }

        [Fact]
        public async Task An_empty_title_fills_every_empty_configured_slot_in_its_tenant_language()
        {
            Report row = SharingKit.Row(title: "");

            await _kit.Hooks.PreprocessAsync(_kit.Save(system: false, (row, null)));

            Assert.Equal("Users – list", row.Title1);
            Assert.Equal("المستخدمون – قائمة", row.Title2);
            Assert.Null(row.Title3);
        }

        [Theory]
        [InlineData(ReportKind.List, "Roles – list", "الأدوار – قائمة")]
        [InlineData(ReportKind.Summary, "Roles – summary", "الأدوار – ملخص")]
        [InlineData(ReportKind.Pivot, "Roles – pivot", "الأدوار – جدول محوري")]
        [InlineData(ReportKind.Chart, "Roles – chart", "الأدوار – مخطط")]
        public async Task The_default_title_names_the_roots_plural_label_and_the_kind(ReportKind kind, string english, string arabic)
        {
            Report row = SharingKit.Row(title: " ");
            row.Root = "core.Role";
            row.Kind = kind;

            await _kit.Hooks.PreprocessAsync(_kit.Save(system: false, (row, null)));

            Assert.Equal((english, arabic), (row.Title1, row.Title2));
        }

        [Fact]
        public async Task A_typed_slot_keeps_its_text_and_a_typed_title_fills_nothing()
        {
            Report untitled = SharingKit.Row(title: "");
            untitled.Title2 = "مبيعات";
            Report titled = SharingKit.Row(title: "Sales");

            await _kit.Hooks.PreprocessAsync(_kit.Save(system: false, (untitled, null), (titled, null)));

            Assert.Equal(("Users – list", "مبيعات"), (untitled.Title1, untitled.Title2));
            Assert.Equal("Sales", titled.Title1);
            Assert.Null(titled.Title2);
        }

        [Fact]
        public async Task A_root_the_model_does_not_name_renders_as_its_name()
        {
            Report row = SharingKit.Row(title: "");
            row.Root = "fx.Unknown";

            await _kit.Hooks.PreprocessAsync(_kit.Save(system: false, (row, null)));

            Assert.Equal("fx.Unknown – list", row.Title1);
        }

        [Fact]
        public void The_default_title_is_cut_to_255_characters_never_inside_a_surrogate_pair()
        {
            string plain = new('a', 300);
            string paired = new string('a', 254) + "\U0001F600" + "b";

            Assert.Equal(new string('a', 255), ReportTitles.Cut(plain));
            Assert.Equal(new string('a', 254), ReportTitles.Cut(paired));
            Assert.Equal("short", ReportTitles.Cut("short"));
        }

        [Fact]
        public async Task A_changed_root_derives_again_each_slot_that_still_holds_the_old_default()
        {
            Report before = SharingKit.Row(id: 5, title: "Users – list");
            before.Title2 = "المستخدمون – قائمة";
            Report row = SharingKit.Row(id: 5, title: "Users – list");
            row.Title2 = "مستخدمون";
            row.Root = "core.Role";
            row.Kind = ReportKind.Chart;
            SaveContext<Report> context = _kit.Save(system: false, (row, before));

            await _kit.Hooks.PreprocessAsync(context);
            await _kit.Hooks.ValidateAsync(context);

            Assert.Equal(("Roles – chart", "مستخدمون"), (row.Title1, row.Title2));
        }

        [Fact]
        public async Task An_unchanged_root_and_kind_keep_a_title_that_equals_the_default()
        {
            Report before = SharingKit.Row(id: 5, title: "Users – list");
            Report row = SharingKit.Row(id: 5, title: "Users – list");
            row.Description1 = "changed";
            SaveContext<Report> context = _kit.Save(system: false, (row, before));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Equal("Users – list", row.Title1);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name", "running": true } ] } }""", "/list/columns/0/running")]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "lst": { } }""", "/lst")]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "chart": { "type": "radar", "dimensions": [], "measure": { "path": "Id" } } }""", "/chart/type")]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": "one" }""", "/formatVersion")]
        [InlineData("""null""", "")]
        public async Task A_document_that_fails_to_bind_is_refused_with_the_members_pointer(string json, string pointer)
        {
            Report row = SharingKit.Row();
            row.DefinitionJson = json;
            SaveContext<Report> context = _kit.Save(system: false, (row, null));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Equal([("[0].DefinitionJson", ReportValidationCodes.UnknownMember)], AccessRulesHarness.Errors(context.Errors));
            Assert.Equal(pointer, Assert.Single(context.Errors.Items).Arguments["pointer"]);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "chart": { "type": "heatmap", "dimensions": [], "measure": { "path": "Id" } } }""", "/chart/type", ReportValidationCodes.ChartTypeUnsupported)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name", "display": "currency" } ] } }""", "/list/columns/0/display", ReportValidationCodes.DisplayIncompatible)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name" } ], "having": "count() > 1" } }""", "/list/having", ReportValidationCodes.HavingNotAllowed)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { } }""", "/list/columns", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "list": { "columns": [ { "path": "Name" } ] } }""", "/formatVersion", ReportValidationCodes.UnknownMember)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ] } }""", "/formatVersion", ReportValidationCodes.FormatUnsupported)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Nope" } ] } }""", "/list/columns/0/path", ReportValidationCodes.UnknownPath)]
        public async Task A_structural_violation_is_refused_with_its_code_at_the_members_pointer(string json, string pointer, string code)
        {
            Report row = SharingKit.Row();
            row.DefinitionJson = json;
            SaveContext<Report> context = _kit.Save(system: false, (row, null));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Equal([("[0].DefinitionJson", code)], AccessRulesHarness.Errors(context.Errors));
            Assert.Equal(pointer, Assert.Single(context.Errors.Items).Arguments["pointer"]);
        }

        [Fact]
        public async Task A_document_over_256_KiB_is_refused_before_it_is_read()
        {
            Report row = SharingKit.Row();
            row.DefinitionJson = $$"""{ "formatVersion": 1, "list": { "columns": [ { "path": "Name", "label1": "{{new string('a', 256 * 1024)}}" } ] } }""";
            SaveContext<Report> context = _kit.Save(system: false, (row, null));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Equal([("[0].DefinitionJson", ReportValidationCodes.TooLarge)], AccessRulesHarness.Errors(context.Errors));
            Assert.Equal(string.Empty, Assert.Single(context.Errors.Items).Arguments["pointer"]);
        }

        [Fact]
        public async Task A_root_without_a_query_surface_is_refused()
        {
            Report row = SharingKit.Row();
            row.Root = "core.Nope";
            SaveContext<Report> context = _kit.Save(system: false, (row, null));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Contains(("[0].DefinitionJson", ReportValidationCodes.UnknownRoot), AccessRulesHarness.Errors(context.Errors));
        }

        [Fact]
        public async Task Save_stores_a_bare_path_expression_as_its_path()
        {
            Report row = SharingKit.Row();
            row.DefinitionJson = /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "expr": "Email", "label1": "Who" } ] } }""";
            SaveContext<Report> context = _kit.Save(system: false, (row, null));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Empty(AccessRulesHarness.Errors(context.Errors));
            ReportTerm column = Assert.Single(JsonSerializer.Deserialize<ReportDocument>(row.DefinitionJson, TellmaJson.Options)!.List!.Columns);
            Assert.Equal(("Email", null, "Who"), (column.Path, column.Expr, column.Label1));
        }

        [Fact]
        public async Task Save_stores_each_referenced_parameter_with_its_inferred_type_and_entity()
        {
            Report row = SharingKit.Row();
            row.DefinitionJson = /*lang=json,strict*/ """{ "formatVersion": 1, "parameters": [ { "key": "Unused", "type": "String" } ], "filter": "Id = @Who and Name1 = @Name", "list": { "columns": [ { "path": "Name" } ] } }""";
            SaveContext<Report> context = _kit.Save(system: false, (row, null));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Empty(AccessRulesHarness.Errors(context.Errors));
            ReportDocument stored = JsonSerializer.Deserialize<ReportDocument>(row.DefinitionJson, TellmaJson.Options)!;
            Assert.Equal(
                [("Who", "Numeric", "core.User"), ("Name", "String", null)],
                stored.Parameters!.Select(static parameter => (parameter.Key, parameter.Type, parameter.Entity)));
        }

        [Fact]
        public async Task Save_refuses_a_document_whose_statement_does_not_compile()
        {
            Report row = SharingKit.Row();
            row.DefinitionJson = /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "expr": "count()" } ] } }""";
            SaveContext<Report> context = _kit.Save(system: false, (row, null));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Equal([("[0].DefinitionJson", ReportValidationCodes.InvalidExpression)], AccessRulesHarness.Errors(context.Errors));
        }

        [Fact]
        public async Task A_bound_document_saves_and_a_new_row_takes_the_current_query_language_version()
        {
            Report row = SharingKit.Row();
            row.QueryexVersion = 99;
            SaveContext<Report> context = _kit.Save(system: false, (row, null));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Empty(AccessRulesHarness.Errors(context.Errors));
            Assert.Equal(QueryexLanguage.Version, row.QueryexVersion);
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "filter": "Id > 1", "list": { "columns": [ { "path": "Name", "label1": "Renamed" } ] } }""", false)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "filter": "Id > 2", "list": { "columns": [ { "path": "Name" } ] } }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "filter": "Id > 1", "list": { "columns": [ { "expr": "Id * 1" } ] } }""", true)]
        [InlineData(/*lang=json,strict*/ """{ "formatVersion": 1, "filter": "Id > 1", "list": { "columns": [ { "expr": "Email" } ] } }""", false)]
        public async Task An_update_keeps_its_stored_version_unless_an_expression_changed(string json, bool changed)
        {
            const string Stored = /*lang=json,strict*/ """{ "formatVersion": 1, "filter": "Id > 1", "list": { "columns": [ { "path": "Name" } ] } }""";
            Report before = SharingKit.Row(id: 5);
            before.DefinitionJson = Stored;
            before.QueryexVersion = QueryexLanguage.Version;
            Report row = SharingKit.Row(id: 5);
            row.DefinitionJson = json;
            SaveContext<Report> context = _kit.Save(system: false, (row, before));

            await _kit.Hooks.ValidateAsync(context);

            // The engine compiles one version, so whether the stored one is kept shows in the stored form's expressions.
            Assert.Empty(AccessRulesHarness.Errors(context.Errors));
            Assert.True(ReportDocuments.TryParse(Stored, out ReportDocument? stored, out _));
            Assert.True(ReportDocuments.TryParse(row.DefinitionJson!, out ReportDocument? saved, out _));
            Assert.Equal(!changed, ReportValidator.SameExpressions(stored!, saved!));
            Assert.Equal(QueryexLanguage.Version, row.QueryexVersion);
        }

        [Theory]
        [InlineData(QueryexLanguage.Minimum - 1)]
        [InlineData(QueryexLanguage.Version + 1)]
        public async Task An_unchanged_save_under_a_stored_version_the_engine_does_not_compile_is_refused_and_keeps_the_version(int version)
        {
            Report before = SharingKit.Row(id: 5);
            before.QueryexVersion = version;
            Report row = SharingKit.Row(id: 5);
            SaveContext<Report> context = _kit.Save(system: false, (row, before));

            await _kit.Hooks.ValidateAsync(context);

            // An older engine after a rollback, or a newer one past a dropped version: the text keeps the meaning it was stored with.
            Assert.Equal([("[0].DefinitionJson", ReportValidationCodes.QueryexVersionUnsupported)], AccessRulesHarness.Errors(context.Errors));
            Assert.Equal(version, context.Errors.Items.Single().Arguments["version"]);
            Assert.Equal(version, row.QueryexVersion);
        }

        [Fact]
        public async Task A_save_that_changes_an_expression_takes_the_current_version_over_a_stored_one_the_engine_does_not_compile()
        {
            Report before = SharingKit.Row(id: 5);
            before.DefinitionJson = /*lang=json,strict*/ """{ "formatVersion": 1, "filter": "Id > 1", "list": { "columns": [ { "path": "Name" } ] } }""";
            before.QueryexVersion = QueryexLanguage.Version + 1;
            Report row = SharingKit.Row(id: 5);
            row.DefinitionJson = /*lang=json,strict*/ """{ "formatVersion": 1, "filter": "Id > 2", "list": { "columns": [ { "path": "Name" } ] } }""";
            SaveContext<Report> context = _kit.Save(system: false, (row, before));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Empty(AccessRulesHarness.Errors(context.Errors));
            Assert.Equal(QueryexLanguage.Version, row.QueryexVersion);
        }

        [Theory]
        [InlineData(null, true, 2)]
        [InlineData(1, true, 1)]
        [InlineData(2, true, 2)]
        [InlineData(1, false, 2)]
        [InlineData(0, true, null)]
        [InlineData(3, true, null)]
        [InlineData(0, false, 2)]
        [InlineData(3, false, 2)]
        public void A_save_keeps_the_stored_version_unless_an_expression_changed_and_never_stamps_an_unsupported_one_anew(int? stored, bool same, int? expected)
        {
            // An engine that writes version 2 and still compiles version 1: kept, current, or refused.
            Assert.Equal(expected, ReportValidator.KeptVersion(stored, same, current: 2, static version => version is >= 1 and <= 2));
        }

        [Fact]
        public void The_expressions_are_the_filter_havings_term_exprs_order_exprs_and_parameter_defaults()
        {
            Assert.True(ReportDocuments.TryParse(
                /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "From", "default": "startOfYear(today())" }, { "key": "To" } ],
                  "filter": "Date >= @From",
                  "pivot": {
                    "rows": [ { "path": "Center", "attributes": [ { "expr": "Center.Code" } ] } ],
                    "columns": [ { "expr": "year(Date)" } ],
                    "measures": [ { "expr": "sum(Amount)" }, { "path": "Id" } ],
                    "having": "sum(Amount) > 0"
                  },
                  "drillColumns": [ "Name" ]
                }
                """,
                out ReportDocument? document,
                out _));

            Assert.Equal(
                ["startOfYear(today())", "Date >= @From", "Center.Code", "year(Date)", "sum(Amount)", "sum(Amount) > 0"],
                ReportDocuments.Expressions(document!));
        }

        [Theory]
        [InlineData(null, "")]
        [InlineData("$", "")]
        [InlineData("$.list.columns[0].running", "/list/columns/0/running")]
        [InlineData("$['a/b'].c", "/a~1b/c")]
        [InlineData("$['it\\'s'][2]", "/it's/2")]
        [InlineData("$.x~y", "/x~0y")]
        public void A_json_path_converts_to_its_pointer(string? path, string pointer)
        {
            Assert.Equal(pointer, ReportDocuments.Pointer(path));
        }

        [Theory]
        [InlineData("core.sales", "core.")]
        [InlineData("CORE.Sales", "core.")]
        [InlineData("acme.sales-by-center", null)]
        [InlineData("my-report", null)]
        [InlineData("corex.sales", null)]
        public async Task A_code_starting_with_a_features_name_and_a_dot_is_reserved_outside_a_system_scope(string code, string? prefix)
        {
            Report row = SharingKit.Row();
            row.Code = code;
            SaveContext<Report> user = _kit.Save(system: false, (row, null));
            SaveContext<Report> system = _kit.Save(system: true, (SharingKit.Row(owner: null), null));
            system.Entities[0].Code = code;

            await _kit.Hooks.ValidateAsync(user);
            await _kit.Hooks.ValidateAsync(system);

            Assert.Equal(prefix is null ? [] : [("[0].Code", ReportValidationCodes.CodeReserved)], AccessRulesHarness.Errors(user.Errors));
            Assert.Equal(prefix, user.Errors.Items.SingleOrDefault()?.Arguments["prefix"]);
            Assert.Empty(AccessRulesHarness.Errors(system.Errors));
        }

        [Fact]
        public async Task An_unchanged_reserved_code_is_not_refused()
        {
            Report before = SharingKit.Row(id: 5);
            before.Code = "core.sales";
            Report row = SharingKit.Row(id: 5);
            row.Code = "core.sales";
            SaveContext<Report> context = _kit.Save(system: false, (row, before));

            await _kit.Hooks.ValidateAsync(context);

            Assert.Empty(AccessRulesHarness.Errors(context.Errors));
        }

        [Fact]
        public async Task A_report_a_dashboard_shows_refuses_its_delete_naming_up_to_five_readable_dashboards()
        {
            _kit.Dashboards.Entries.AddRange(
            [
                (3, 1, "One"), (3, 2, "Two"), (3, 3, null), (3, 4, "Four"), (3, 5, "Five"), (3, 6, "Six"), (3, 7, "Seven"),
                (5, 8, null),
                (9, 9, "Elsewhere"),
            ]);
            DeleteContext<Report, int> context = _kit.Delete(system: false, [3, 4, 5], SharingKit.Row(id: 3), SharingKit.Row(id: 4), SharingKit.Row(id: 5));

            await _kit.Hooks.ValidateDeleteAsync(context);

            Assert.Equal([("Ids[0]", ReportValidationCodes.InUse), ("Ids[2]", ReportValidationCodes.InUse)], AccessRulesHarness.Errors(context.Errors));
            Assert.Equal([3, 4, 5], Assert.Single(_kit.Dashboards.Asked));
            IReadOnlyDictionary<string, object?> first = context.Errors.Items[0].Arguments;
            Assert.Equal(("One, Two, Four, Five, Six", 2, 5), (first["dashboards"], first["others"], first["named"]));
            IReadOnlyDictionary<string, object?> third = context.Errors.Items[1].Arguments;
            Assert.Equal((string.Empty, 1, 0), (third["dashboards"], third["others"], third["named"]));
        }

        // --- The run: the request's shape, then the engine ---

        [Fact]
        public async Task A_stored_run_hands_the_engine_its_id_dashboard_arguments_and_page_the_take_defaulted()
        {
            using var values = JsonDocument.Parse("""{ "From": "2026-01-01" }""");
            Dictionary<string, JsonElement> arguments = new(StringComparer.Ordinal) { ["From"] = values.RootElement.GetProperty("From") };

            _ = await _kit.Service.RunReportAsync(new ReportRunRequest(7, null, arguments, DashboardId: 3, Skip: 20, IncludeCount: true));

            (ReportSource source, IReadOnlyDictionary<string, JsonElement>? sent, ReportPage? page) = Assert.Single(_kit.Engine.Runs);
            Assert.Equal(new ReportSource.Stored(7, 3), source);
            Assert.Same(arguments, sent);
            Assert.Equal(new ReportPage(20, 200, IncludeCount: true), page);
        }

        [Fact]
        public async Task An_inline_run_binds_its_document_and_ignores_a_dashboard()
        {
            using var document = JsonDocument.Parse(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name" } ] } }""");
            ReportInline inline = new("core.User", ReportKind.List, document.RootElement, "users-page", "Users");

            _ = await _kit.Service.RunReportAsync(new ReportRunRequest(null, inline, null, DashboardId: 3, Take: 50));

            (ReportSource source, _, ReportPage? page) = Assert.Single(_kit.Engine.Runs);
            ReportSource.Inline run = Assert.IsType<ReportSource.Inline>(source);
            Assert.Equal(("core.User", ReportKind.List, "users-page", "Users"), (run.Root, run.Kind, run.Name, run.Title));
            Assert.Equal("Name", Assert.Single(run.Document.List!.Columns).Path);
            Assert.Equal(new ReportPage(0, 50, IncludeCount: false), page);
        }

        [Theory]
        [InlineData(true, true)]
        [InlineData(false, false)]
        public async Task A_run_names_exactly_one_of_a_stored_and_an_inline_report(bool stored, bool inline)
        {
            using var document = JsonDocument.Parse(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name" } ] } }""");
            ReportRunRequest request = new(stored ? 7 : null, inline ? new ReportInline("core.User", ReportKind.List, document.RootElement, null, null) : null, null);

            _ = await Assert.ThrowsAsync<BadRequestException>(() => _kit.Service.RunReportAsync(request));

            Assert.Empty(_kit.Engine.Runs);
        }

        [Theory]
        [InlineData(-1, null)]
        [InlineData(0, 0)]
        [InlineData(0, -5)]
        public async Task A_run_refuses_a_negative_skip_or_a_take_below_one(int skip, int? take)
        {
            BadRequestException refused = await Assert.ThrowsAsync<BadRequestException>(() => _kit.Service.RunReportAsync(new ReportRunRequest(7, null, null, Skip: skip, Take: take)));

            Assert.Equal((skip, take), (refused.Arguments["skip"], refused.Arguments["take"]));
            Assert.Empty(_kit.Engine.Runs);
        }

        [Fact]
        public async Task An_inline_document_that_does_not_bind_is_its_problem_at_the_document()
        {
            using var document = JsonDocument.Parse(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name", "colour": "red" } ] } }""");
            ReportRunRequest request = new(null, new ReportInline("core.User", ReportKind.List, document.RootElement, null, null), null);

            ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => _kit.Service.RunReportAsync(request));

            ValidationError error = Assert.Single(refused.Errors);
            Assert.Equal("Inline.Document", error.Path.ToString());
            Assert.Equal("/list/columns/0/colour", error.Arguments["pointer"]);
            Assert.Empty(_kit.Engine.Runs);
        }

        [Fact]
        public async Task An_inline_report_without_a_root_or_a_known_kind_is_a_bad_request()
        {
            using var document = JsonDocument.Parse(/*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name" } ] } }""");

            _ = await Assert.ThrowsAsync<BadRequestException>(() => _kit.Service.RunReportAsync(new ReportRunRequest(null, new ReportInline(null!, ReportKind.List, document.RootElement, null, null), null)));
            _ = await Assert.ThrowsAsync<BadRequestException>(() => _kit.Service.RunReportAsync(new ReportRunRequest(null, new ReportInline("core.User", (ReportKind)42, document.RootElement, null, null), null)));
            Assert.Empty(_kit.Engine.Runs);
        }
    }
}
