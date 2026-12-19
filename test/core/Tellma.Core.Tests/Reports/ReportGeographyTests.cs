// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;
using Tellma.Core.Tests.Infrastructure;
using Tellma.Testing.Entities;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     A term that reads a geography value: no page can carry one, so a list's column is refused
    ///     as a query's select item is, and a summary's key or a chart's dimension as a grouping key
    ///     the engine cannot compare. A stored report's run answers the same problem as the query
    ///     diagnostic a query's select would.
    /// </summary>
    public sealed class ReportGeographyTests : IDisposable
    {
        /// <summary>The root that holds a geography column.</summary>
        private const string Sites = "geo.Site";

        /// <summary>The platform composed with the fixtures and the site's feature.</summary>
        private readonly ServiceProvider _services;

        /// <summary>Composes the platform with the fixtures and a feature whose one entity has a geography column.</summary>
        public ReportGeographyTests()
        {
            ServiceCollection services = [];
            _ = FixtureComposition.Compose(services, compose: static tellma => tellma.AddFeature(new TestFeature<Tag.A>("geo", contribute: static contribution => contribution.Entity<Site>())));
            _services = services.BuildServiceProvider(validateScopes: true);
        }

        /// <summary>The validator under test.</summary>
        private ReportValidator Validator => _services.GetRequiredService<ReportServiceDependencies>().Validator;

        /// <summary>The report compiler, which plans a run's statement.</summary>
        private ReportCompiler Compiler => _services.GetRequiredService<ReportCompiler>();

        /// <summary>The query language engine, which compiles a run's statement.</summary>
        private QueryexEngine Engine => _services.GetRequiredService<QueryexEngine>();

        /// <summary>The query schemas, one per multilingual shape.</summary>
        private QueryexSchemaProvider Schemas => _services.GetRequiredService<QueryexSchemaProvider>();

        /// <inheritdoc />
        public void Dispose()
        {
            _services.Dispose();
        }

        [Theory]
        [InlineData(ReportKind.List, /*lang=json,strict*/ """{ "list": { "columns": [ { "path": "Name" }, { "path": "Location" } ] } }""", "/list/columns/1/path", ValidationCodes.QueryGeographyNotSelectable)]
        [InlineData(ReportKind.Summary, /*lang=json,strict*/ """{ "summary": { "columns": [ { "path": "Location" }, { "expr": "count()" } ] } }""", "/summary/columns/0/path", "QX3201")]
        [InlineData(ReportKind.Chart, /*lang=json,strict*/ """{ "chart": { "type": "column", "dimensions": [ { "path": "Location" } ], "measure": { "expr": "count()" } } }""", "/chart/dimensions/0/path", "QX3201")]
        public void A_geography_term_is_refused_at_its_member_where_it_would_be_selected_or_grouped(ReportKind kind, string block, string pointer, string code)
        {
            string json = "{ \"formatVersion\": 1, " + block[1..];

            ReportProblem problem = Assert.Single(Validator.Validate(Sites, kind, json, MultilingualShape.All).Problems);

            Assert.Equal(
                (pointer, ReportValidationCodes.InvalidExpression, code, 0, "Location".Length),
                (problem.Pointer, problem.Code, problem.Arguments["code"], problem.Arguments["start"], problem.Arguments["length"]));
        }

        [Fact]
        public void A_stored_lists_run_refuses_its_geography_column_with_the_querys_diagnostic_at_the_column()
        {
            const string Json = /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name" }, { "path": "Location" } ] } }""";

            // --- Planned and compiled as a run plans and compiles a stored document, which it does not validate again ---
            Assert.True(ReportDocuments.TryParse(Json, out ReportDocument? document, out _));
            ReportPlanning planning = Compiler.Plan(new ReportPlanRequest(Sites, ReportKind.List, document!, MultilingualShape.All, ContentSlot: 1, QueryexLanguage.Version));
            Assert.Empty(planning.Problems);
            ReportStatement statement = planning.Plan!.Statement()!;
            QueryexResult<CompiledQuery> compiled = Engine.CompileQuery(statement.Spec, new QueryCompilationOptions
            {
                Schema = Schemas.GetSchema(MultilingualShape.All),
                QueryexVersion = QueryexLanguage.Version,
                Limits = QueryexProfiles.ReportLimits,
            });

            // --- The column is refused as a query refuses its select item, at the column's member ---
            QueryexDiagnostic diagnostic = ReportEngine.Diagnostic(Assert.Single(ReportCompiler.Unselectable(statement, compiled.Value!)));
            Assert.Equal(
                (ValidationCodes.QueryGeographyNotSelectable, new QueryexSpan(0, "Location".Length), "/list/columns/1/path"),
                (diagnostic.Code, diagnostic.Span, diagnostic.Location));
        }
    }

    /// <summary>A site: a top-level entity whose location is a geography column.</summary>
    [Table("Sites", Schema = "geo")]
    [TableType]
    [Stack(Operations = StackOperations.Query)]
    public class Site : TopLevelEntity
    {
        /// <summary>The name.</summary>
        [MaxLength(255)]
        public string Name { get; set; } = null!;

        /// <summary>The location, a <c>geography</c> column the query language reads as a geography value.</summary>
        [Column(TypeName = "geography")]
        public byte[]? Location { get; set; }
    }
}
