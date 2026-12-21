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
using Tellma.Core.Excel;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Localization;
using Tellma.Testing.Entities;

namespace Tellma.Core.Tests.Excel
{
    /// <summary>
    ///     A multilingual group is read by its own name, never by its first slot's property: over the
    ///     fixture model with every first slot numbered too, so the group <c>Name</c> holds
    ///     <c>Name1</c>, <c>Name2</c> and <c>Name3</c> and no property is called <c>Name</c>, the
    ///     labels, the import's paths and headers, and the exports still name the group.
    /// </summary>
    /// <param name="composition">The fixture model with its labels, composed once for the class.</param>
    public sealed class NumberedSlotsTests(FixtureLabelsComposition composition) : IClassFixture<FixtureLabelsComposition>
    {
        /// <summary>The fixture model with its first slots numbered.</summary>
        private readonly NumberedMetadata _metadata = new(composition.Services.GetRequiredService<IEntityMetadataProvider>());

        [Fact]
        public void A_slots_label_is_its_groups_with_its_languages_symbol()
        {
            using ExportScope scope = new(composition.Services, "en", "en", "ar");
            LabelProvider labels = Labels();

            Assert.Equal($"Title ({scope.Symbol("en")})", labels.PropertyLabel(typeof(Widget), "Name1"));
            Assert.Equal($"Title ({scope.Symbol("ar")})", labels.PropertyLabel(typeof(Widget), "Name2"));
            Assert.Equal("Title", labels.PropertyLabel(typeof(Widget), "Name"));
            Assert.All(["Name", "Name1", "Name2", "Name3"], name => Assert.Equal("Fixture_Widget_Name", labels.PropertyLabelKey(typeof(Widget), name)));
        }

        [Theory]
        [InlineData("Name", null, "Name1", "ar")]
        [InlineData("Name", "en", "Name2", "en")]
        [InlineData("Name1", null, "Name1", "ar")]
        [InlineData("Name1", "en", "Name1", "ar")]
        [InlineData("Name2", "ar", "Name2", "en")]
        [InlineData("CreatedBy.Name", null, "CreatedBy.Name1", "ar")]
        [InlineData("CreatedBy.Name", "en", "CreatedBy.Name2", "en")]
        [InlineData("CreatedBy.Name1", "en", "CreatedBy.Name1", "ar")]
        public void An_import_path_names_the_group_by_its_name_and_a_slot_by_its_own(string path, string? language, string text, string slotLanguage)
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

            HeaderTarget Target(string header)
            {
                return candidates.First(candidate => candidate.Key == HeaderIndex.Normalize(header)).Target;
            }
        }

        [Fact]
        public void An_editable_export_writes_each_slot_under_the_groups_name_and_accepts_both()
        {
            using ExportScope scope = new(composition.Services, "en", "en", "ar");

            ExcelSheetPlan whole = Plan<Widget>(scope, new ExportForImportRequest { Columns = ["Name"], Children = [] }).Sheets[0];
            ExcelSheetPlan first = Plan<Widget>(scope, new ExportForImportRequest { Columns = ["Name1"], Children = [] }).Sheets[0];

            Assert.Equal(["Id", "Stamp", "Code", "Name", "Name"], whole.Columns.Select(static column => column.PathText));
            Assert.Equal(["Id", "ModifiedAt", "Code", "Name1", "Name2"], whole.Query.SelectPaths);
            Assert.Equal(["Id", "ModifiedAt", "Code", "Name1"], first.Query.SelectPaths);
            Assert.Equal([$"Title ({scope.Symbol("en")})", $"Title ({scope.Symbol("ar")})"], whole.Columns.Skip(3).Select(static column => column.Header));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("Name")]
        [InlineData("Name1")]
        public void A_reference_in_a_multilingual_key_is_written_under_the_groups_name(string? requested)
        {
            using ExportScope scope = new(composition.Services, "en", "en", "ar");
            Dictionary<string, string>? keys = requested is null ? null : new() { ["RoleId"] = requested };

            ExcelSheetPlan sheet = Plan<User>(scope, new ExportForImportRequest { Children = [new ExportCollection(nameof(User.RoleMemberships), Columns: null, keys, Children: null)] }).Sheets[1];

            ExcelColumnSpec role = Assert.Single(sheet.Columns, static column => column.Role == ExcelColumnRole.Reference);
            Assert.Equal(("Role.Name", "en"), (role.PathText, role.Language));
            Assert.Contains("Role.Name1", sheet.Query.SelectPaths);
        }

        [Fact]
        public void A_multilingual_natural_key_keeps_every_slot_in_a_columns_subset()
        {
            using ExportScope scope = new(composition.Services, "en", "en", "ar");
            EntityMetadata widget = _metadata.Get(typeof(Widget));
            PropertyMetadata name = widget.MultilingualGroups[0].Primary;
            EntityMetadata keyed = NumberedMetadata.Copy(widget, static property => property, [new NaturalKeyMetadata(name, IsDeclared: true, Order: 0)]);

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
                new QueryexEngine(),
                composition.Services.GetRequiredService<IQueryexSchemaProvider>().GetSchema(MultilingualShape.PrimaryAndSecondary),
                composition.Services.GetRequiredService<IDisplayNames>());

            Assert.Equal(["Name2", "Name1", "CreatedBy.Name2", "CreatedBy.Name1"], columns.SelectPaths);
            Assert.Equal("العنوان", columns.Specs[0].Header);
        }

        /// <summary>The labels over the numbered model.</summary>
        /// <returns>The provider.</returns>
        private LabelProvider Labels()
        {
            IServiceProvider services = composition.Services;
            return new LabelProvider(
                services.GetRequiredService<StringPackComposer>(),
                _metadata,
                services.GetRequiredService<IValueSetRegistry>(),
                services.GetRequiredService<NamedEnums>());
        }

        /// <summary>A planner over the composition's value sets.</summary>
        /// <returns>The planner.</returns>
        private ExportPlanner Planner()
        {
            return new ExportPlanner(composition.Services.GetRequiredService<IValueSetRegistry>(), "1.2.3");
        }

        /// <summary>Plans an editable export of a numbered entity.</summary>
        /// <typeparam name="TEntity">The entity.</typeparam>
        /// <param name="scope">The reader's scope.</param>
        /// <param name="request">The request.</param>
        /// <returns>The plan.</returns>
        private ExcelWorkbookPlan Plan<TEntity>(ExportScope scope, ExportForImportRequest request)
        {
            return Planner().PlanEditable(_metadata.Get(typeof(TEntity)), request, 100, scope.Context with { Labels = Labels() });
        }

        /// <summary>A model's metadata with every multilingual group's first slot numbered.</summary>
        /// <param name="inner">The model's own metadata.</param>
        private sealed class NumberedMetadata(IEntityMetadataProvider inner) : IEntityMetadataProvider
        {
            /// <summary>The numbered entities, each copied once, by the entity it copies.</summary>
            private readonly Dictionary<EntityMetadata, EntityMetadata> _copies = [];

            /// <inheritdoc />
            public IReadOnlyList<EntityMetadata> All => [.. inner.All.Select(Numbered)];

            /// <inheritdoc />
            public string StorageFingerprint => inner.StorageFingerprint;

            /// <inheritdoc />
            public EntityMetadata Get(Type entityType)
            {
                return Numbered(inner.Get(entityType));
            }

            /// <summary>Copies an entity's own parts, each property replaced; it has no children, references, blobs or tree.</summary>
            /// <param name="entity">The entity.</param>
            /// <param name="map">Gives a property's replacement, the same one each time.</param>
            /// <param name="naturalKeys">The copy's natural keys; the entity's own, replaced, when null.</param>
            /// <param name="children">The copy's children; none when null.</param>
            /// <param name="references">The copy's references; none when null.</param>
            /// <returns>The copy.</returns>
            public static EntityMetadata Copy(
                EntityMetadata entity,
                Func<PropertyMetadata, PropertyMetadata> map,
                IReadOnlyList<NaturalKeyMetadata>? naturalKeys = null,
                Func<EntityMetadata, IReadOnlyList<ChildCollectionMetadata>>? children = null,
                Func<EntityMetadata, IReadOnlyList<ReferenceMetadata>>? references = null)
            {
                MultilingualGroup[] groups = [.. entity.MultilingualGroups.Select(group => group with
                {
                    Primary = map(group.Primary),
                    Secondary = group.Secondary is null ? null : map(group.Secondary),
                    Tertiary = group.Tertiary is null ? null : map(group.Tertiary),
                })];
                DisplayNameMetadata display = entity.DisplayName;
                return new EntityMetadata(
                    entity.ClrType,
                    entity.Name,
                    entity.Table,
                    entity.TableTypePhysicalName,
                    map(entity.Key),
                    [.. entity.Properties.Select(map)],
                    naturalKeys ?? [.. entity.NaturalKeys.Select(key => key with { Property = map(key.Property) })],
                    groups,
                    uniqueIndexes: [],
                    entity.IsTopLevel,
                    entity.IsTemporal,
                    entity.IsActivatable,
                    entity.IsJobEntity,
                    entity.IsCacheable,
                    tree: null,
                    blobReferences: [],
                    new DisplayNameMetadata(
                        map(display.Source),
                        groups.FirstOrDefault(group => group.Name == display.Group?.Name),
                        display.Prefix is null ? null : map(display.Prefix)),
                    () => Activator.CreateInstance(entity.ClrType)!,
                    children ?? (static _ => []),
                    references ?? (static _ => []),
                    static entity => entity.Name);
            }

            /// <summary>An entity with its first slots numbered, and its children's and references' entities too.</summary>
            /// <param name="entity">The entity.</param>
            /// <returns>The numbered copy.</returns>
            private EntityMetadata Numbered(EntityMetadata entity)
            {
                if (_copies.TryGetValue(entity, out EntityMetadata? copy))
                {
                    return copy;
                }

                // --- Each property once, so the parts that share a property share its copy ---
                var renamed = entity.Properties.ToDictionary(
                    static property => property,
                    property => entity.MultilingualGroups.Any(group => ReferenceEquals(group.Primary, property)) ? property with { Name = property.Name + "1" } : property);

                // The children's and references' entities are read on first use, so a cycle of entities ends.
                copy = Copy(
                    entity,
                    property => renamed[property],
                    children: _ => [.. entity.Children.Select(child => child with { Child = Numbered(child.Child) })],
                    references: _ => [.. entity.References.Select(reference => reference with { ForeignKey = renamed[reference.ForeignKey], Target = Numbered(reference.Target) })]);
                _copies.Add(entity, copy);
                return copy;
            }
        }
    }
}
