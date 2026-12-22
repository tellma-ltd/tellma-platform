// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Queryex.Testing.Schema;

namespace Tellma.Core.Queryex.Tests.Emit
{
    /// <summary>
    ///     A field that stands for a text kept in several languages: what each reader gets, what
    ///     validation and discovery say about it, and where the host may not use one.
    /// </summary>
    public sealed class LocalizedFieldTests
    {
        /// <summary>The engine under test.</summary>
        private static readonly QueryexEngine Engine = new();

        /// <summary>Readers of slots 1, 2 and 1 again.</summary>
        private static readonly int[] Readers = [1, 2, 1];

        /// <summary>One text compiled for one reader after another is each time that reader's.</summary>
        [Fact]
        public void OneText_IsCompiledForEachReader()
        {
            const string First = "[T].[ItemName1] AS [c0]";
            const string Second = "COALESCE([T].[ItemName2], [T].[ItemName1]) AS [c0]";

            // The third compilation is served from the cache, and must not be the second's.
            Assert.Equal(
                [First, Second, First],
                Readers.Select(static slot => SelectOf(Compile("Name", slot))));
        }

        /// <summary>Readers of different slots compiling one text at once never get each other's column.</summary>
        [Fact]
        public void ReadersCompilingAtOnce_NeverGetEachOthersSlot()
        {
            // A small cache, so entries come and go while the readers race for them.
            QueryexEngine engine = new(new QueryexEngineOptions { MaxCachedQueryTemplates = 2, MaxCachedBoundExpressions = 2 });

            Parallel.For(0, 600, index =>
            {
                int slot = (index % 3) + 1;
                string expected = slot == 1
                    ? "[T].[ItemName1] AS [c0]"
                    : "COALESCE([T].[ItemName" + (slot == 2 ? "2" : "3") + "], [T].[ItemName1]) AS [c0]";

                Assert.Equal(expected, SelectOf(Compile("Name", slot, engine)));
            });
        }

        /// <summary>A slot no field of the schema has compiles once, with the first slot's readers.</summary>
        [Fact]
        public void ASlotTheSchemaDoesNotHave_SharesTheFirstSlotsCompilation()
        {
            QueryexSchemaBuilder builder = new();
            QueryexSchemaBuilder.EntityBuilder thing = builder.Entity("Thing", "[fx].[Things]");
            thing.Key("Id", QueryexType.QxNumeric, "Id");
            thing.Property("Name1", QueryexType.QxString, "Name1");
            thing.Localized("Name", "Name1");
            QueryexSchema schema = builder.Build();

            CompiledQuery first = Compile("Name", 1, schema: schema);
            CompiledQuery third = Compile("Name", 3, schema: schema);

            Assert.Same(first, third);
            Assert.NotSame(Compile("Name", 1), Compile("Name", 3));
        }

        /// <summary>The field answers as its first slot does, and is described by its own name.</summary>
        [Theory]
        [InlineData("Name", QueryexNullity.NotNull)]
        [InlineData("Title", QueryexNullity.Nullable)]
        public void ALocalizedField_HasItsFirstSlotsFacets(string name, QueryexNullity nullity)
        {
            PropertyDescriptor field = LedgerFixture.Item.Properties.Single(property => property.Name == name);
            PropertyDescriptor slot = LedgerFixture.Item.Properties.Single(property => property.Name == name + "1");
            QueryexColumn column = Assert.Single(Compile(name, 2).Columns);

            Assert.Equal((slot.Column, slot.StoreType, slot.IsNotNull), (field.Column, field.StoreType, field.IsNotNull));
            Assert.Equal(nullity, column.Nullity);
            Assert.Equal([name], column.Path);
            Assert.Empty(slot.SlotColumns);
        }

        /// <summary>The field is never unique, whatever its slots are: a text can be shared in one language only.</summary>
        [Fact]
        public void ALocalizedFieldOverUniqueSlots_IsNotUnique()
        {
            QueryexSchemaBuilder builder = new();
            QueryexSchemaBuilder.EntityBuilder thing = builder.Entity("Thing", "[fx].[Things]");
            thing.Key("Id", QueryexType.QxNumeric, "Id");
            thing.Property("Code1", QueryexType.QxString, "Code1", isNotNull: true, isUnique: true);
            thing.Property("Code2", QueryexType.QxString, "Code2", isUnique: true);
            thing.Localized("Code", "Code1", "Code2");

            PropertyDescriptor code = builder.Build().FindEntity("Thing")!.Properties.Single(static property => property.Name == "Code");

            Assert.False(code.IsUnique);
            Assert.Equal(["Code1", "Code2"], code.SlotColumns);
        }

        /// <summary>Validation says whether a text reads a localized field, however deep it sits.</summary>
        [Theory]
        [InlineData("Quantity > 1 and (Name1 = 'x' or contains(Parent.Name, 'y'))", true)]
        [InlineData("Quantity > 1 and (Name1 = 'x' or contains(Parent.Name2, 'y'))", false)]
        [InlineData("Motto = 'x'", true)]
        public void Validation_SaysWhetherAnythingIsLocalized(string text, bool localized)
        {
            QueryexResult<ValidatedExpression> result = Engine.Validate(text, new ValidationOptions
            {
                Schema = LedgerFixture.Schema,
                Root = LedgerFixture.Item,
                Mode = QueryexMode.Filter,
                QueryexVersion = QueryexLanguage.Version,
            });

            Assert.True(result.Succeeded);
            Assert.Equal(localized, result.Value.ContainsLocalized);
        }

        /// <summary>A compiled query says whether any of its clauses reads a localized field.</summary>
        [Theory]
        [InlineData("Id", "Name1 = 'x'", "Name2", false)]
        [InlineData("Id, Name", null, "Id", true)]
        [InlineData("Id", "contains(Parent.Name, 'y')", "Id", true)]
        [InlineData("Id", null, "Name desc", true)]
        public void ACompiledQuery_SaysWhetherAnythingIsLocalized(string select, string? filter, string orderBy, bool localized)
        {
            QueryexResult<CompiledQuery> result = Engine.CompileQuery(
                new QuerySpec { Root = LedgerFixture.Item, Select = select, Filter = filter is null ? null : FilterTree.Leaf(filter), OrderBy = orderBy },
                new QueryCompilationOptions { Schema = LedgerFixture.Schema, QueryexVersion = QueryexLanguage.Version, ContentSlot = 2 });

            Assert.True(result.Succeeded);
            Assert.Equal(localized, result.Value.ContainsLocalized);
        }

        /// <summary>A criterion validated for every reader alike is refused at each localized field, and only there.</summary>
        [Fact]
        public void Validation_ForEveryReaderAlike_RefusesEachLocalizedField()
        {
            static QueryexResult<ValidatedExpression> Neutral(string text)
            {
                return Engine.Validate(text, new ValidationOptions
                {
                    Schema = LedgerFixture.Schema,
                    Root = LedgerFixture.Item,
                    Mode = QueryexMode.Filter,
                    QueryexVersion = QueryexLanguage.Version,
                    LanguageNeutral = true,
                });
            }

            Assert.True(Neutral("Name1 = 'x' or Parent.Name2 = 'y'").Succeeded);
            Assert.Equal(
                [("QX3008", 0, 4, "Name"), ("QX3008", 29, 12, "Parent.Title")],
                Neutral("Name = 'x' or Name1 = 'z' or Parent.Title = 'y'").Diagnostics
                    .Select(static diagnostic => (diagnostic.Code, diagnostic.Span.Start, diagnostic.Span.Length, Assert.Single(diagnostic.Arguments).Value)));
        }

        /// <summary>
        ///     Discovery reports the field by the name it was written with, reads a language-neutral
        ///     criterion as the criterion inside it, and reports what that one refuses.
        /// </summary>
        [Fact]
        public void Discovery_ReportsTheFieldByItsOwnName_AndReadsThroughALanguageNeutralCriterion()
        {
            DiscoveryResult result = Engine.DiscoverQuery(
                new QueryDiscoverySpec
                {
                    Select = "Parent.Name",
                    Filter = FilterTree.And(
                    [
                        FilterTree.LanguageNeutral(FilterTree.Leaf("Name1 = 'x'")),
                        FilterTree.LanguageNeutral(FilterTree.Exists("Item", "Parent", FilterTree.Leaf("Title = 'y'"))),
                    ]),
                    Conjuncts = true,
                },
                new DiscoveryOptions { Schema = LedgerFixture.Schema, Root = LedgerFixture.Item, QueryexVersion = QueryexLanguage.Version });

            Assert.Equal(["Name1", "Parent.Name"], result.Paths.Select(static path => string.Join('.', path.Segments)));
            Assert.Equal(["Name1"], Assert.Single(result.Conjuncts!).Path);

            QueryexDiagnostic refused = Assert.Single(result.Diagnostics);
            Assert.Equal(("QX3008", "Filter.And[1].Exists[Item]"), (refused.Code, refused.Location));
        }

        /// <summary>
        ///     A localized field in a leaf that omitting a parameter folds away was never read, and is
        ///     not refused; one in what is left is.
        /// </summary>
        [Fact]
        public void ALanguageNeutralCriterion_JudgesWhatOmittedParametersLeaveOfIt()
        {
            var filter = FilterTree.LanguageNeutral(FilterTree.And([FilterTree.Leaf("Name = @q"), FilterTree.Leaf("Quantity > 1")]));

            Assert.True(CompileFilter(filter, "q").Succeeded);
            Assert.Equal("QX3008", Assert.Single(CompileFilter(filter, null).Diagnostics).Code);
        }

        /// <summary>
        ///     What an omitted parameter leaves inside a rebase or a semi-join is still held to the
        ///     language-neutral criterion around it, and one inside the node still holds what is left of it.
        /// </summary>
        [Fact]
        public void ALanguageNeutralCriterion_JudgesWhatIsLeftInsideANodeAndAroundIt()
        {
            var localized = FilterTree.Leaf("Name = 'x'");
            var omitted = FilterTree.Leaf("Name1 = @q");
            var kept = FilterTree.Leaf("Quantity > 1");
            var nodes = new Func<FilterTree, FilterTree>[]
            {
                static inner => FilterTree.Via("Parent", inner),
                static inner => FilterTree.Exists("Item", "Parent", inner),
            };

            foreach (Func<FilterTree, FilterTree> node in nodes)
            {
                // --- A localized field that is left is refused, whichever of the two is outside ---
                Assert.Equal("QX3008", Assert.Single(CompileFilter(FilterTree.LanguageNeutral(node(FilterTree.And([omitted, localized]))), "q").Diagnostics).Code);
                Assert.Equal("QX3008", Assert.Single(CompileFilter(node(FilterTree.LanguageNeutral(FilterTree.And([omitted, localized]))), "q").Diagnostics).Code);

                // --- What is left and names a slot, or none, compiles as if the parameter had never been there ---
                Assert.Equal(Sql(node(kept), null), Sql(FilterTree.LanguageNeutral(node(FilterTree.And([omitted, kept]))), "q"));
                Assert.Equal(Sql(node(kept), null), Sql(node(FilterTree.LanguageNeutral(FilterTree.And([omitted, kept]))), "q"));
            }

            static string Sql(FilterTree filter, string? omitted)
            {
                QueryexResult<CompiledQuery> result = CompileFilter(filter, omitted);
                Assert.True(result.Succeeded);
                return result.Value.Sql;
            }
        }

        /// <summary>A language-neutral criterion that folds away whole filters nothing, as it would without the node.</summary>
        [Fact]
        public void ALanguageNeutralCriterion_FoldsAsItsInnerTreeDoes()
        {
            QueryexResult<CompiledQuery> folded = CompileFilter(FilterTree.LanguageNeutral(FilterTree.Leaf("Name1 = @q")), "q");

            Assert.True(folded.Succeeded);
            Assert.DoesNotContain("WHERE", folded.Value.Sql, StringComparison.Ordinal);
        }

        /// <summary>The reader's slot is one of the three there are.</summary>
        [Theory]
        [InlineData(0)]
        [InlineData(4)]
        public void AReadersSlotOutsideTheThree_IsRefused(int slot)
        {
            Assert.Throws<ArgumentOutOfRangeException>(() => Compile("Name", slot));
        }

        /// <summary>Keys are of one column, so they cannot restrict a field that chooses one.</summary>
        [Fact]
        public void AKeySetOverALocalizedField_IsRefused()
        {
            ArgumentException refused = Assert.Throws<ArgumentException>(() => Engine.CompileQuery(
                new QuerySpec { Root = LedgerFixture.Item, Select = "Id", Restrictions = [new KeySetRestriction("Parent.Name", "@names")] },
                new QueryCompilationOptions { Schema = LedgerFixture.Schema, QueryexVersion = QueryexLanguage.Version }));

            Assert.Contains("one of its slots", refused.Message, StringComparison.Ordinal);
        }

        /// <summary>A localized field that does not fit the entity is refused when the schema is built.</summary>
        /// <param name="name">The field's name.</param>
        /// <param name="slots">Its slots, separated by commas.</param>
        /// <param name="message">Part of what the refusal says.</param>
        [Theory]
        [InlineData("Name", "", "has 0 slots")]
        [InlineData("Name", "Name1,Name2,Name3,Name4", "has 4 slots")]
        [InlineData("NAME1", "Name1", "shares its name")]
        [InlineData("Owner", "Name1", "shares its name")]
        [InlineData("Name", "Name1,Name5", "'Name5'")]
        [InlineData("Name", "Name1,name1", "'name1'")]
        [InlineData("Name", "Name1,Id", "'Id'")]
        [InlineData("Name", "Name1,Binary", "'Binary'")]
        public void AFieldThatDoesNotFitItsEntity_IsRefusedAtBuild(string name, string slots, string message)
        {
            QueryexSchemaBuilder builder = new();
            QueryexSchemaBuilder.EntityBuilder thing = builder.Entity("Thing", "[fx].[Things]");
            thing.Key("Id", QueryexType.QxNumeric, "Id");
            foreach (string slot in new[] { "Name1", "Name2", "Name3", "Name4" })
            {
                thing.Property(slot, QueryexType.QxString, slot);
            }

            thing.Property("Binary", QueryexType.QxString, "Binary", collation: "Latin1_General_100_BIN2");
            thing.Property("OwnerId", QueryexType.QxNumeric, "OwnerId");
            thing.Navigation("Owner", "Thing", "OwnerId");
            thing.Localized(name, slots.Split(',', StringSplitOptions.RemoveEmptyEntries));

            InvalidOperationException refused = Assert.Throws<InvalidOperationException>(builder.Build);

            Assert.Contains(message, refused.Message, StringComparison.Ordinal);
        }

        /// <summary>Compiles a select list over the items for one reader.</summary>
        /// <param name="select">The select list.</param>
        /// <param name="slot">The reader's slot.</param>
        /// <param name="engine">The engine, when not the shared one.</param>
        /// <param name="schema">The schema, when not the fixture's; its first entity is the root.</param>
        /// <returns>The compiled query.</returns>
        private static CompiledQuery Compile(string select, int slot, QueryexEngine? engine = null, QueryexSchema? schema = null)
        {
            QueryexResult<CompiledQuery> result = (engine ?? Engine).CompileQuery(
                new QuerySpec { Root = schema?.Entities[0] ?? LedgerFixture.Item, Select = select },
                new QueryCompilationOptions { Schema = schema ?? LedgerFixture.Schema, QueryexVersion = QueryexLanguage.Version, ContentSlot = slot });

            Assert.True(result.Succeeded);
            return result.Value;
        }

        /// <summary>Compiles a filter over one text parameter.</summary>
        /// <param name="filter">The filter.</param>
        /// <param name="omitted">The parameter's name when the compilation leaves it out; null when it does not.</param>
        /// <returns>The outcome.</returns>
        private static QueryexResult<CompiledQuery> CompileFilter(FilterTree filter, string? omitted)
        {
            return Engine.CompileQuery(
                new QuerySpec { Root = LedgerFixture.Item, Select = "Id", Filter = filter },
                new QueryCompilationOptions
                {
                    Schema = LedgerFixture.Schema,
                    QueryexVersion = QueryexLanguage.Version,
                    Parameters = [new QueryexParameterDeclaration("q", QueryexType.QxString, false)],
                    OmittedParameters = omitted is null ? [] : [omitted],
                });
        }

        /// <summary>The first select item of a compiled query.</summary>
        /// <param name="query">The query.</param>
        /// <returns>Its line, trimmed.</returns>
        private static string SelectOf(CompiledQuery query)
        {
            return query.Sql.Split('\n')[1].Trim().TrimEnd(',');
        }
    }
}
