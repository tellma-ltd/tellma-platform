// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Calendars;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Calendars;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;
using Tellma.Core.Tests.Access;
using Tellma.Core.Tests.Excel;
using Tellma.Core.Tests.Infrastructure;
using Tellma.Core.Tests.Localization;
using Tellma.Testing.Entities;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     A report's sheet reads and names a multilingual text through its group: over the fixture
    ///     model as it is, and with every first slot numbered too, so no property has the group's name.
    /// </summary>
    /// <param name="composition">The fixture model with its labels, composed once for the class.</param>
    public sealed class ReportLayoutSlotsTests(FixtureLabelsComposition composition) : IClassFixture<FixtureLabelsComposition>
    {
        [Theory]
        // The first slot, over a member with both texts and one with the first alone.
        [InlineData(false, "en", "Riyadh|Main", "Jeddah|Spare")]
        [InlineData(true, "en", "Riyadh|Main", "Jeddah|Spare")]
        // The second slot, falling back to the first where it holds no text.
        [InlineData(false, "ar", "الرياض|رئيسي", "Jeddah|Spare")]
        [InlineData(true, "ar", "الرياض|رئيسي", "Jeddah|Spare")]
        public async Task A_pivots_texts_are_read_from_their_groups_slots(bool numbered, string language, string first, string second)
        {
            using ExportScope scope = new(composition.Services, language, "en", "ar");
            string slot = numbered ? "name1" : "name";
            ReportResult result = Pivot(
                [Column(ReportColumnRole.Dimension, "CreatedBy.Name", 0), Column(ReportColumnRole.Attribute, "name", 0)],
                Member(1, "Riyadh", Row((slot, "Riyadh"), ("name2", "الرياض")), Row((slot, "Main"), ("name2", "رئيسي"))),
                Member(2, "Jeddah", Row((slot, "Jeddah")), Row((slot, "Spare"))));

            Assert.All(
                await Texts(Layout(Model(numbered)), result),
                rows => Assert.Equal([first, second], rows));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public async Task A_text_through_a_siblings_navigation_is_read_from_its_group(bool numbered)
        {
            using ExportScope scope = new(composition.Services, "en", "en");
            ReportResult result = Pivot(
                [Column(ReportColumnRole.Dimension, "Extra.Note", 0), Column(ReportColumnRole.Attribute, "Extra.Note", 0)],
                Member(1, "key", Row(("note", "Fragile")), Row(("note", "Fragile"))));

            Assert.All(
                await Texts(Layout(new TextSiblingMetadata(Model(numbered))), result),
                static rows => Assert.Equal(["Fragile|Fragile"], rows));
        }

        [Theory]
        // The group's own name takes a language only while it is also its first slot's.
        [InlineData(false, "Name", "العنوان ({en})")]
        [InlineData(true, "Name", "العنوان")]
        [InlineData(true, "name", "العنوان")]
        [InlineData(false, "Name2", "العنوان ({ar})")]
        [InlineData(true, "Name1", "العنوان ({en})")]
        public void An_unlabelled_text_is_headed_by_its_groups_label(bool numbered, string path, string header)
        {
            using ExportScope scope = new(composition.Services, "ar", "en", "ar");
            ReportLayout layout = Layout(Model(numbered));

            string actual = layout.Header(Column(ReportColumnRole.Column, path, null), "fixture.Widget", layout.Culture);

            Assert.Equal(header.Replace("{ar}", scope.Symbol("ar"), StringComparison.Ordinal).Replace("{en}", scope.Symbol("en"), StringComparison.Ordinal), actual);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void An_unlabelled_text_through_a_navigation_is_headed_by_both_labels(bool numbered)
        {
            using ExportScope scope = new(composition.Services, "ar", "en", "ar");
            IEntityMetadataProvider model = Model(numbered);
            ReportLayout layout = Layout(model);
            LabelProvider labels = Labels(model);

            string header = layout.Header(Column(ReportColumnRole.Column, "CreatedBy.Name", null), "fixture.Widget", layout.Culture);

            Assert.Equal($"{labels.NavigationLabel(typeof(Widget), "CreatedBy")} / {labels.PropertyLabel(typeof(User), "Name")}", header);
            Assert.StartsWith("أنشأه / الاسم", header, StringComparison.Ordinal);
        }

        /// <summary>The fixture model, or its numbered copy.</summary>
        /// <param name="numbered">Whether the first slots are numbered.</param>
        /// <returns>The model.</returns>
        private IEntityMetadataProvider Model(bool numbered)
        {
            IEntityMetadataProvider metadata = composition.Services.GetRequiredService<IEntityMetadataProvider>();
            return numbered ? new NumberedMetadata(metadata) : metadata;
        }

        /// <summary>The labels over a model.</summary>
        /// <param name="metadata">The model.</param>
        /// <returns>The labels.</returns>
        private LabelProvider Labels(IEntityMetadataProvider metadata)
        {
            IServiceProvider services = composition.Services;
            return new LabelProvider(
                services.GetRequiredService<StringPackComposer>(),
                metadata,
                services.GetRequiredService<IValueSetRegistry>(),
                services.GetRequiredService<NamedEnums>());
        }

        /// <summary>A layout over a model, in the localization entered around it.</summary>
        /// <param name="metadata">The model.</param>
        /// <returns>The layout.</returns>
        private ReportLayout Layout(IEntityMetadataProvider metadata)
        {
            IServiceProvider services = composition.Services;
            return new ReportLayout(
                new FixedContextAccessor(RequestContext.Tenantless(new GregorianCalendarSystem(), DateTimeOffset.UnixEpoch)),
                services.GetRequiredService<IDisplayNames>(),
                Labels(metadata),
                metadata,
                services.GetRequiredService<ResourceTexts>(),
                services.GetRequiredService<NamedEnums>(),
                services.GetRequiredService<IValueSetRegistry>(),
                services.GetRequiredService<ICalendarRegistry>());
        }

        /// <summary>Each row's text cells, joined, in the compact shape and in the flat one.</summary>
        /// <param name="layout">The layout.</param>
        /// <param name="result">The pivot's result.</param>
        /// <returns>The two shapes' rows.</returns>
        private static async Task<IReadOnlyList<string[]>> Texts(ReportLayout layout, ReportResult result)
        {
            List<string[]> shapes = [];
            foreach (ReportSheetShape shape in (ReportSheetShape[])[ReportSheetShape.Compact, ReportSheetShape.Flat])
            {
                List<string> rows = [];
                await foreach (ReportSheetRow row in layout.Rows(layout.Plan(result, shape), new[] { result }.ToAsyncEnumerable()))
                {
                    rows.Add(string.Join('|', row.Cells.OfType<string>()));
                }

                shapes.Add([.. rows]);
            }

            return shapes;
        }

        /// <summary>A text column of a result.</summary>
        /// <param name="role">The column's role.</param>
        /// <param name="path">The text's path.</param>
        /// <param name="axis">A pivot column's axis, whose one dimension it belongs to; null otherwise.</param>
        /// <returns>The column.</returns>
        private static ReportColumn Column(ReportColumnRole role, string path, int? axis)
        {
            return new ReportColumn(
                role, ReportColumnKind.Text, QueryexType.QxString, Scale: null, Label: null, Label2: null, Label3: null, LabelKey: null,
                path, Expression: null, Entity: null, Display: null, Format: null, BlobKind: null, Dimension: axis is null ? null : 0, axis, Expand: null);
        }

        /// <summary>A pivot's result over widgets with one row dimension and no measure.</summary>
        /// <param name="columns">The columns.</param>
        /// <param name="members">The row members.</param>
        /// <returns>The result.</returns>
        private static ReportResult Pivot(IReadOnlyList<ReportColumn> columns, params CubeMember[] members)
        {
            // The flat shape writes a row per cell, so each member has one against the columns' total.
            CubeMember total = new(0, Parent: null, Depth: 0, CubeMemberKind.Total, Dimension: 0, Level: 0, Key: null, Display: null, Attributes: null);
            ReportCube cube = new([new CubeLevel(0, 0)], [], members, [total], [.. members.Select(static member => new CubeCell(member.Id, 0, []))]);
            return new ReportResult(
                Id: null, ReportKind.Pivot, "fixture.Widget", "Widgets", Arguments: [], columns, Table: null, cube, Chart: null, Drill: null, DateTimeOffset.UnixEpoch);
        }

        /// <summary>A member of the row dimension.</summary>
        /// <param name="id">The member's id.</param>
        /// <param name="key">Its key.</param>
        /// <param name="display">Its display row.</param>
        /// <param name="attribute">Its attribute's display row.</param>
        /// <returns>The member.</returns>
        private static CubeMember Member(int id, string key, JsonElement display, JsonElement attribute)
        {
            return new CubeMember(id, Parent: null, Depth: 1, CubeMemberKind.Member, Dimension: 0, Level: 0, JsonSerializer.SerializeToElement(key), display, [attribute]);
        }

        /// <summary>A text's display row, its absent slots left out.</summary>
        /// <param name="slots">Each slot's key and text.</param>
        /// <returns>The row.</returns>
        private static JsonElement Row(params (string Key, string Text)[] slots)
        {
            return JsonSerializer.SerializeToElement(slots.ToDictionary(static slot => slot.Key, static slot => slot.Text));
        }

        /// <summary>A model whose widgets' sibling holds its note as a multilingual text.</summary>
        /// <param name="inner">The model.</param>
        private sealed class TextSiblingMetadata(IEntityMetadataProvider inner) : IEntityMetadataProvider
        {
            /// <inheritdoc />
            public IReadOnlyList<EntityMetadata> All => [.. inner.All.Select(WithText)];

            /// <inheritdoc />
            public string StorageFingerprint => inner.StorageFingerprint;

            /// <inheritdoc />
            public EntityMetadata Get(Type entityType)
            {
                return WithText(inner.Get(entityType));
            }

            /// <summary>The entity, the sibling with a group over its note.</summary>
            /// <param name="entity">The entity.</param>
            /// <returns>The entity.</returns>
            private static EntityMetadata WithText(EntityMetadata entity)
            {
                return entity.ClrType != typeof(WidgetExtra) ? entity : NumberedMetadata.Copy(
                    entity,
                    static property => property,
                    groups: [new MultilingualGroup("Note", entity.Properties.Single(static property => property.Name == "Note"), Secondary: null, Tertiary: null)]);
            }
        }
    }
}
