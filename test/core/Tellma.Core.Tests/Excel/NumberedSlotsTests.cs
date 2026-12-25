// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Data.Queries;
using Tellma.Core.Excel;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;
using Tellma.Core.Tests.Infrastructure;
using Tellma.Core.Tests.Localization;
using Tellma.Testing.Entities;

namespace Tellma.Core.Tests.Excel
{
    /// <summary>
    ///     A multilingual group is read by its own name, never by its first slot's property: the group
    ///     <c>Name</c> holds <c>Name1</c>, <c>Name2</c> and <c>Name3</c> and no property is called
    ///     <c>Name</c>, yet the labels, the import's paths and headers, the exports and a report's
    ///     paths name the group.
    /// </summary>
    /// <param name="composition">The fixture model with its labels, composed once for the class.</param>
    public sealed class NumberedSlotsTests(FixtureLabelsComposition composition) : IClassFixture<FixtureLabelsComposition>
    {
        /// <summary>The fixture model's metadata.</summary>
        private readonly IEntityMetadataProvider _metadata = composition.Services.GetRequiredService<IEntityMetadataProvider>();

        [Fact]
        public void A_slots_label_is_its_groups_with_its_languages_symbol()
        {
            using ExportScope scope = new(composition.Services, "en", "en", "ar");
            ILabelProvider labels = Labels();

            Assert.Equal($"Title ({scope.Symbol("en")})", labels.PropertyLabel(typeof(Widget), "Name1"));
            Assert.Equal($"Title ({scope.Symbol("ar")})", labels.PropertyLabel(typeof(Widget), "Name2"));
            Assert.Equal("Title", labels.PropertyLabel(typeof(Widget), "Name"));
            Assert.All(["Name", "Name1", "Name2", "Name3"], name => Assert.Equal("Fixture_Widget_Name", labels.PropertyLabelKey(typeof(Widget), name)));
        }

        [Theory]
        [InlineData("Name", null, "Name1", "ar")]
        [InlineData("Name", "en", "Name2", "en")]
        [InlineData("Name1", null, "Name1", "ar")]
        [InlineData("Name1", "en", "Name2", "en")]
        [InlineData("Name2", null, "Name2", "en")]
        [InlineData("Name2", "ar", "Name1", "ar")]
        [InlineData("CreatedBy.Name", null, "CreatedBy.Name1", "ar")]
        [InlineData("CreatedBy.Name", "en", "CreatedBy.Name2", "en")]
        [InlineData("CreatedBy.Name1", null, "CreatedBy.Name1", "ar")]
        [InlineData("CreatedBy.Name1", "en", "CreatedBy.Name2", "en")]
        public void An_import_path_names_a_language_when_it_has_one_and_else_the_groups_first_slot_or_its_own(string path, string? language, string text, string slotLanguage)
        {
            ImportPath? resolved = ImportPaths.Resolve(_metadata.Get(typeof(Widget)), collection: null, path, language, ["ar", "en"]).Path;

            Assert.Equal((text, slotLanguage), (resolved?.Text, resolved?.Language));
        }

        [Fact]
        public void A_groups_header_names_the_group()
        {
            using ExportScope scope = new(composition.Services, "en", "en");

            IReadOnlyList<HeaderCandidate> candidates = HeaderCandidates.Of(_metadata.Get(typeof(Widget)), collection: null, Labels(), scope.Context.Catalog.All);

            Assert.Equal("Name", Target("Title").Path);
            Assert.Equal(("Name", "ar"), (Target($"Title ({scope.Symbol("ar")})").Path, Target($"Title ({scope.Symbol("ar")})").Language));
            Assert.Equal("Name1", Target("Name1").Path);
            Assert.Equal("Name", Target("Name").Path);
            Assert.Equal("CreatedBy.Name", Target("CreatedBy.Name").Path);
            Assert.Equal("CreatedBy.Name", Target($"{Labels().NavigationLabel(typeof(Widget), "CreatedBy")} / Name").Path);

            HeaderTarget Target(string header)
            {
                return candidates.First(candidate => candidate.Key == HeaderIndex.Normalize(header)).Target;
            }
        }

        [Fact]
        public void An_editable_export_writes_each_slot_by_its_own_name_and_accepts_the_groups()
        {
            using ExportScope scope = new(composition.Services, "en", "en", "ar");

            ExcelSheetPlan whole = Plan<Widget>(scope, new ExportForImportRequest { Columns = ["Name"], Children = [] }).Sheets[0];
            ExcelSheetPlan first = Plan<Widget>(scope, new ExportForImportRequest { Columns = ["Name1"], Children = [] }).Sheets[0];

            Assert.Equal(["Id", "Stamp", "Code", "Name1", "Name2"], whole.Columns.Select(static column => column.PathText));
            Assert.Equal(["Id", "ModifiedAt", "Code", "Name1", "Name2"], whole.Query.SelectPaths);
            Assert.Equal(["Id", "ModifiedAt", "Code", "Name1"], first.Query.SelectPaths);
            Assert.Equal([$"Title ({scope.Symbol("en")})", $"Title ({scope.Symbol("ar")})"], whole.Columns.Skip(3).Select(static column => column.Header));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("Name")]
        [InlineData("Name1")]
        public void A_reference_in_a_multilingual_key_is_written_in_its_slot(string? requested)
        {
            using ExportScope scope = new(composition.Services, "en", "en", "ar");
            Dictionary<string, string>? keys = requested is null ? null : new() { ["RoleId"] = requested };

            ExcelSheetPlan sheet = Plan<User>(scope, new ExportForImportRequest { Children = [new ExportCollection(nameof(User.RoleMemberships), Columns: null, keys, Children: null)] }).Sheets[1];

            ExcelColumnSpec role = Assert.Single(sheet.Columns, static column => column.Role == ExcelColumnRole.Reference);
            Assert.Equal(("Role.Name1", "en"), (role.PathText, role.Language));
            Assert.Contains("Role.Name1", sheet.Query.SelectPaths);
        }

        [Fact]
        public void A_multilingual_natural_key_keeps_every_slot_in_a_columns_subset()
        {
            using ExportScope scope = new(composition.Services, "en", "en", "ar");
            EntityMetadata widget = _metadata.Get(typeof(Widget));
            PropertyMetadata name = widget.MultilingualGroups[0].Primary;
            EntityMetadata keyed = EntityMetadataCopies.Copy(widget, static property => property, [new NaturalKeyMetadata(name, IsDeclared: true, Order: 0)]);

            ExcelSheetPlan sheet = Planner().PlanEditable(keyed, new ExportForImportRequest { Columns = ["Price"], Children = [] }, 100, scope.Context with { Labels = Labels() }).Sheets[0];

            Assert.Equal(["Id", "ModifiedAt", "Name1", "Name2", "Price"], sheet.Query.SelectPaths);
        }

        [Fact]
        public void A_display_export_shows_the_group_by_its_name()
        {
            using ExportScope scope = new(composition.Services, "ar", "en", "ar");

            var columns = DisplayColumns.Expand(
                _metadata.Get(typeof(Widget)),
                [new ExportColumn("Name", Header: null), new ExportColumn("CreatedBy.Name", Header: null)],
                scope.Context with { Labels = Labels() },
                LocalizationScope.Current!.ContentLanguageIndex,
                new QueryexEngine(),
                Schema(MultilingualShape.PrimaryAndSecondary).Schema,
                composition.Services.GetRequiredService<IDisplayNames>());

            Assert.Equal(["Name", "CreatedBy.Name"], columns.SelectPaths);
            Assert.Equal("العنوان", columns.Specs[0].Header);
        }

        [Theory]
        [InlineData("Name", ReportTermKind.Text, "Name", "Name1", "Name1,Name2")]
        [InlineData("name", ReportTermKind.Text, "Name", "Name1", "Name1,Name2")]
        [InlineData("CreatedBy.Name", ReportTermKind.Text, "CreatedBy.Name", "Name1", "Name1,Name2")]
        [InlineData("Name1", ReportTermKind.Value, "Name1", "Name1", "")]
        [InlineData("Name2", ReportTermKind.Value, "Name2", "Name2", "")]
        internal void A_reports_path_names_the_group_by_its_name_and_a_slot_by_its_own(string path, ReportTermKind kind, string canonical, string property, string twins)
        {
            QueryexSchemaMap map = Schema(MultilingualShape.PrimaryAndSecondary);

            var resolved = ReportPath.Resolve(map, map.Descriptor(_metadata.Get(typeof(Widget))), path, composition.Services.GetRequiredService<NamedEnums>());

            Assert.NotNull(resolved);
            Assert.Equal((kind, canonical, property), (resolved.Kind, resolved.Canonical, resolved.Property?.Name));
            Assert.Equal(twins, string.Join(',', resolved.Twins));
        }

        /// <summary>The query schema of a shape over the model.</summary>
        /// <param name="shape">The tenant's shape.</param>
        /// <returns>The schema with its metadata.</returns>
        private QueryexSchemaMap Schema(MultilingualShape shape)
        {
            return composition.Services.GetRequiredService<QueryexSchemaProvider>().Map(shape);
        }

        /// <summary>The model's labels.</summary>
        /// <returns>The provider.</returns>
        private ILabelProvider Labels()
        {
            return composition.Services.GetRequiredService<ILabelProvider>();
        }

        /// <summary>A planner over the composition's value sets.</summary>
        /// <returns>The planner.</returns>
        private ExportPlanner Planner()
        {
            return new ExportPlanner(composition.Services.GetRequiredService<IValueSetRegistry>(), "1.2.3");
        }

        /// <summary>Plans an editable export of an entity.</summary>
        /// <typeparam name="TEntity">The entity.</typeparam>
        /// <param name="scope">The reader's scope.</param>
        /// <param name="request">The request.</param>
        /// <returns>The plan.</returns>
        private ExcelWorkbookPlan Plan<TEntity>(ExportScope scope, ExportForImportRequest request)
        {
            return Planner().PlanEditable(_metadata.Get(typeof(TEntity)), request, 100, scope.Context with { Labels = Labels() });
        }
    }
}
