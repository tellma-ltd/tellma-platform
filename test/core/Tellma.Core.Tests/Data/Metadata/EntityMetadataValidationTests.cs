// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Data;
using Tellma.Core.Data.Metadata;
using Tellma.Core.Tests.Data.Metadata.Malformed;

namespace Tellma.Core.Tests.Data.Metadata
{
    /// <summary>
    ///     The entity contract's startup rules, each as a model that breaks it once: the metadata
    ///     reports the problem, naming the entity and the member, and builds no provider.
    /// </summary>
    public class EntityMetadataValidationTests
    {
        // --- Tables and column names ---

        [Fact]
        public void An_entity_without_a_table_declaration_is_refused()
        {
            Assert.Contains("Malformed.Untabled declares no [Table]", MetadataModels.SingleProblem(typeof(Untabled)), StringComparison.Ordinal);
        }

        [Fact]
        public void An_entity_in_the_dbo_schema_is_refused()
        {
            Assert.Contains("maps to [dbo].[Dboed]; the dbo schema holds only the platform's own tables", MetadataModels.SingleProblem(typeof(Dboed)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_leaf_that_redeclares_another_table_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build(
                [typeof(Tabled)], [], new Dictionary<Type, Type> { [typeof(Tabled)] = typeof(RetabledLeaf) }));

            Assert.Contains("RetabledLeaf re-declares [Table(\"Retabled\", Schema = \"fixture\")], but its default", problem, StringComparison.Ordinal);
        }

        [Fact]
        public void A_leaf_that_redeclares_its_defaults_table_is_sound()
        {
            EntityMetadataBuild build = MetadataModels.Build([typeof(Tabled)], [], new Dictionary<Type, Type> { [typeof(Tabled)] = typeof(SameTabledLeaf) });

            Assert.Empty(build.Problems);
            Assert.Equal("fixture.Tabled", build.Provider!.Get(typeof(Tabled)).Name);
        }

        [Fact]
        public void A_column_name_on_a_default_leafs_property_is_refused_and_a_column_type_is_allowed()
        {
            string problem = MetadataModels.SingleProblem(typeof(Renamed));

            Assert.Contains("maps Code to the column code_column", problem, StringComparison.Ordinal);
            Assert.DoesNotContain("Typed", problem, StringComparison.Ordinal);
        }

        // --- Capability columns and table types ---

        [Fact]
        public void A_capability_member_implemented_explicitly_is_refused()
        {
            Assert.Contains("ExplicitActive implements IActivatable.IsActive explicitly, so the model cannot map the column", MetadataModels.SingleProblem(typeof(ExplicitActive)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_top_level_entity_without_a_table_type_is_refused()
        {
            Assert.Contains("Malformed.Untyped has no table type", MetadataModels.SingleProblem(typeof(Untyped)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_capability_column_left_out_of_the_table_type_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(Excluding)], [typeof(ExcludingConfiguration)]));

            Assert.Contains("The table type of Tellma.Core.Tests.Data.Metadata.Malformed.Excluding leaves out ModifiedAt", problem, StringComparison.Ordinal);
        }

        [Fact]
        public void A_shadow_node_column_inside_the_table_type_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(NodeTyped)], [typeof(NodeTypedConfiguration)]));

            Assert.Contains("NodeTyped carries the column Node, which the server alone writes", problem, StringComparison.Ordinal);
        }

        // --- Trees ---

        [Theory]
        [InlineData(typeof(ShallowTree), 1)]
        [InlineData(typeof(DeepTree), 40)]
        public void A_tree_depth_outside_two_to_thirty_two_is_refused(Type tree, int depth)
        {
            Assert.Contains($"declares [Tree(MaxDepth = {depth})]; a tree's depth is between 2 and 32", MetadataModels.SingleProblem(tree), StringComparison.Ordinal);
        }

        [Fact]
        public void A_tree_without_its_unique_node_index_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(RenodedTree)], [typeof(RenodedTreeConfiguration)]));

            Assert.Contains("has no unique index UX_Renode_Node over its node column", problem, StringComparison.Ordinal);
        }

        // --- Children ---

        [Fact]
        public void A_child_with_two_parent_keys_is_refused()
        {
            Assert.Contains("TwoKeyed declares [ParentKey] on BadParentId and OtherParentId; a child has exactly one parent key", MetadataModels.SingleProblem(typeof(BadParent)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_child_without_a_parent_key_is_refused()
        {
            Assert.Contains("Keyless declares no [ParentKey]", MetadataModels.SingleProblem(typeof(Orphanage)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_parent_key_on_a_top_level_entity_is_refused()
        {
            Assert.Contains("Misparented declares [ParentKey] on TabledId, but it is not a child entity", MetadataModels.SingleProblem(typeof(Misparented), typeof(Tabled)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_not_mapped_list_of_a_non_child_class_is_refused()
        {
            Assert.Contains("declares the [NotMapped] list Others of Tabled, which is not a child entity", MetadataModels.SingleProblem(typeof(Lister)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_child_whose_aggregate_has_no_top_level_root_is_refused()
        {
            Assert.Contains("SystemChild belongs to Tellma.Core.Tests.Data.Metadata.Malformed.SystemParent, which is not a top-level entity", MetadataModels.SingleProblem(typeof(SystemParent)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_child_no_collection_carries_is_refused()
        {
            Assert.Contains("Stray is in the model, but no entity's collection carries it", MetadataModels.SingleProblem(typeof(Stray), typeof(Tabled)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_child_cap_below_one_is_refused()
        {
            Assert.Contains("Capped.Children declares [MaxChildren(0)]", MetadataModels.SingleProblem(typeof(Capped)), StringComparison.Ordinal);
        }

        [Fact]
        public void Children_that_carry_each_other_are_refused()
        {
            IReadOnlyList<CompositionProblem> problems = MetadataModels.Build(typeof(CycleA)).Problems;

            Assert.Equal(2, problems.Count);
            Assert.All(problems, static problem => Assert.Contains("is carried by a cycle of child collections", problem.Problem, StringComparison.Ordinal));
        }

        // --- Temporal ---

        [Fact]
        public void A_temporal_child_of_a_non_temporal_root_is_refused()
        {
            Assert.Contains("VersionedChild is temporal, but its aggregate's root", MetadataModels.SingleProblem(typeof(PlainRoot)), StringComparison.Ordinal);
        }

        // --- Multilingual ---

        [Fact]
        public void A_multilingual_group_missing_a_twin_is_refused()
        {
            Assert.Contains("declares the multilingual group Title, but maps no twin Title3", MetadataModels.SingleProblem(typeof(TwinLess)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_twin_of_another_length_is_refused()
        {
            Assert.Contains("maps the twin Title2 as nvarchar(50), but its anchor Title1 is nvarchar(100)", MetadataModels.SingleProblem(typeof(Mismatched)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_required_twin_is_refused()
        {
            Assert.Contains("maps the twin Title3 as nvarchar(100) NOT NULL", MetadataModels.SingleProblem(typeof(RequiredTwin)), StringComparison.Ordinal);
        }

        [Theory]
        [InlineData(typeof(Unnumbered), "declares [Multilingual] on Title, whose name is not a group's name and a 1")]
        [InlineData(typeof(DigitEnded), "declares [Multilingual] on Line21, whose name is not a group's name and a 1")]
        [InlineData(typeof(Collated), "a twin is a nullable string of its anchor's length, unicode and collation")]
        [InlineData(typeof(Spaced), "declares [PreserveWhitespace] on Title2, a slot of the multilingual group Title")]
        [InlineData(typeof(Overnamed), "has a member TITLE, but Title is the multilingual group of Title1")]
        public void A_slot_named_or_declared_against_its_group_is_refused(Type entity, string problem)
        {
            Assert.Contains(problem, MetadataModels.SingleProblem(entity), StringComparison.Ordinal);
        }

        [Fact]
        public void A_navigation_with_a_groups_name_is_refused()
        {
            EntityMetadataBuild build = MetadataModels.Build(typeof(Overnavigated), typeof(NamedTarget));

            Assert.Contains("has a member Parent, but Parent is the multilingual group of Parent1", Assert.Single(build.Problems).Problem, StringComparison.Ordinal);
        }

        // --- Display names ---

        [Fact]
        public void A_display_name_source_that_is_one_slot_of_a_group_is_refused()
        {
            Assert.Contains("declares [DisplayNameSource(\"Title1\")], one slot of the multilingual group Title", MetadataModels.SingleProblem(typeof(SlotSourced)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_display_name_source_the_entity_lacks_is_refused()
        {
            Assert.Contains("declares [DisplayNameSource(\"Missing\")], which names no mapped property", MetadataModels.SingleProblem(typeof(Unsourced)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_display_name_source_of_an_unrenderable_type_is_refused()
        {
            Assert.Contains("declares [DisplayNameSource(\"Flag\")], a bool", MetadataModels.SingleProblem(typeof(FlagNamed)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_display_name_prefix_that_is_not_a_string_or_integer_is_refused()
        {
            Assert.Contains("declares the display-name prefix Amount, a decimal", MetadataModels.SingleProblem(typeof(AmountPrefixed)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_date_source_with_an_integer_prefix_is_sound()
        {
            EntityMetadataBuild build = MetadataModels.Build(typeof(Dated));

            Assert.Empty(build.Problems);
            Assert.Equal(("On", "Serial"), (build.Provider!.Get(typeof(Dated)).DisplayName.Source.Name, build.Provider.Get(typeof(Dated)).DisplayName.Prefix!.Name));
        }

        [Fact]
        public void A_related_projection_that_drops_display_name_columns_or_the_code_is_refused()
        {
            Assert.Contains("[RelatedSelect(\"Id,Name1\")], which leaves out Name2, Name3, Code", MetadataModels.SingleProblem(typeof(Projected)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_related_projection_that_keeps_them_is_sound()
        {
            Assert.Empty(MetadataModels.Build(typeof(FullyProjected)).Problems);
        }

        [Fact]
        public void A_parent_without_a_natural_key_draws_no_warning_from_its_childrens_parent_key()
        {
            EntityMetadataBuild build = MetadataModels.Build(typeof(UnkeyedOwner), typeof(UnkeyedOwnerLine));

            Assert.Empty(build.Problems);
            Assert.Empty(build.Warnings);
            Assert.Equal(typeof(UnkeyedOwner), Assert.Single(build.Provider!.Get(typeof(UnkeyedOwnerLine)).References).Target.ClrType);
        }

        // --- Uniqueness ---

        [Fact]
        public void A_unique_json_column_is_refused()
        {
            Assert.Contains("declares [Unique] on Settings, a JSON column", MetadataModels.SingleProblem(typeof(UniqueJson)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_natural_key_of_a_type_without_a_key_list_is_refused()
        {
            Assert.Contains("declares [NaturalKey] on Rate, a decimal; a natural key is a string, int, long, Guid or DateOnly", MetadataModels.SingleProblem(typeof(DecimalKeyed)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_natural_key_on_a_binary_column_is_refused()
        {
            IReadOnlyList<CompositionProblem> problems = MetadataModels.Build(typeof(BinaryKeyed)).Problems;

            Assert.Contains(problems, static problem => problem.Problem.Contains("declares [NaturalKey] on Hash, a binary column", StringComparison.Ordinal));
        }

        [Fact]
        public void A_unique_property_without_a_unique_index_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(Ununique)], [typeof(UnuniqueConfiguration)]));

            Assert.Contains("declares [Unique] on Code, but no unique index backs it", problem, StringComparison.Ordinal);
        }

        // --- Navigations ---

        [Fact]
        public void A_navigation_named_like_a_property_is_refused()
        {
            Assert.Contains("The navigation Owner that the foreign key OwnerId gives", MetadataModels.SingleProblem(typeof(Colliding), typeof(Tabled)), StringComparison.Ordinal);
        }

        [Fact]
        public void Two_navigations_of_one_name_are_refused()
        {
            string problem = MetadataModels.SingleProblem(typeof(SiblingOwner), typeof(SiblingOwnerExtra), typeof(Tabled));

            Assert.Contains("SiblingOwner has two navigations named Extra, from the foreign key ExtraId and the sibling", problem, StringComparison.Ordinal);
        }

        [Fact]
        public void A_foreign_key_whose_name_gives_no_navigation_is_refused()
        {
            Assert.Contains("Unnavigable.OwnerRef does not end in Id", MetadataModels.SingleProblem(typeof(Unnavigable), typeof(Tabled)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_parent_key_whose_name_gives_no_navigation_is_refused_even_without_a_query_surface()
        {
            // Every child that builds can therefore name the navigation to its owner.
            Assert.Contains("HeldPart.HolderRef does not end in Id", MetadataModels.SingleProblem(typeof(Holder)), StringComparison.Ordinal);
        }

        // --- Shadow properties ---

        [Fact]
        public void A_foreign_key_a_configuration_declares_over_a_shadow_column_is_refused_once()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(ShadowKeyed)], [typeof(ShadowKeyedConfiguration)]));

            Assert.Equal(
                "The entity Tellma.Core.Tests.Data.Metadata.Malformed.ShadowKeyed maps ShadowJobId, a shadow foreign key to Tellma.Core.Tests.Data.Metadata.MdJob that a model configuration declares by name, which no property of the class carries.",
                problem);
        }

        [Fact]
        public void A_navigation_without_a_foreign_key_property_is_refused_for_its_shadow_key()
        {
            CompositionProblem problem = Assert.Single(MetadataModels.Build(typeof(Navigating), typeof(Tabled)).Problems);

            Assert.Equal(
                "The entity Tellma.Core.Tests.Data.Metadata.Malformed.Navigating maps OwnerId, a shadow foreign key to Tellma.Core.Tests.Data.Metadata.Malformed.Tabled that EF Core adds for the navigation Navigating.Owner, since no property of the class carries it.",
                problem.Problem);
            Assert.Equal(
                "Remove the navigation Navigating.Owner and declare OwnerId as a public property of Navigating, marked [References(typeof(Tabled))] or, for a child's parent, [ParentKey]: an entity carries foreign keys, never navigations.",
                problem.Fix);
        }

        [Fact]
        public void A_mapped_collection_is_refused_for_the_shadow_key_it_gives_the_collected_class()
        {
            CompositionProblem problem = Assert.Single(MetadataModels.Build(typeof(Collecting), typeof(Tabled)).Problems);

            Assert.Equal(
                "The entity Tellma.Core.Tests.Data.Metadata.Malformed.Tabled maps CollectingId, a shadow foreign key to Tellma.Core.Tests.Data.Metadata.Malformed.Collecting that EF Core adds for the navigation Collecting.Items, since no property of the class carries it.",
                problem.Problem);
            Assert.StartsWith("Mark Collecting.Items [NotMapped], as every child collection is, and declare CollectingId as a public property of Tabled", problem.Fix, StringComparison.Ordinal);
        }

        [Fact]
        public void A_many_to_many_pair_of_collections_is_refused_once_for_its_join_table()
        {
            CompositionProblem problem = Assert.Single(MetadataModels.Build(typeof(Linking), typeof(Linked)).Problems);

            Assert.Equal(
                "The model maps Linked.Linkers and Linking.Links of Tellma.Core.Tests.Data.Metadata.Malformed.Linked and Tellma.Core.Tests.Data.Metadata.Malformed.Linking as a many-to-many link, for which EF Core adds the join table LinkedLinking with columns no class carries.",
                problem.Problem);
            Assert.Equal(
                "Mark Linked.Linkers and Linking.Links [NotMapped], and store the link as a child entity with a [ParentKey] to one side and a [References] to the other: an entity carries foreign keys, never navigations.",
                problem.Fix);
        }

        [Fact]
        public void An_owned_type_is_refused_once_naming_the_navigation_that_owns_it()
        {
            CompositionProblem problem = Assert.Single(MetadataModels.Build(typeof(HomeOwner)).Problems);

            Assert.Equal(
                "The entity Tellma.Core.Tests.Data.Metadata.Malformed.HomeOwner maps Tellma.Core.Tests.Data.Metadata.Malformed.Home as an owned type through HomeOwner.Homes, whose keys no class carries; the platform maps no owned types.",
                problem.Problem);
            Assert.Equal(
                "Mark HomeOwner.Homes [NotMapped] and remove [Owned] or the OwnsOne/OwnsMany that makes Home owned; to store it, make Home a child entity with a [ParentKey] to its owner.",
                problem.Fix);
        }

        [Theory]
        [InlineData(typeof(ShadowedConfiguration), "Hidden")]
        [InlineData(typeof(ShadowedNodeConfiguration), "Node")]
        [InlineData(typeof(ShadowedPeriodConfiguration), "ValidFrom")]
        [InlineData(typeof(ShadowedMachineryConfiguration), "StateJson")]
        [InlineData(typeof(ShadowedDiscriminatorConfiguration), "Kind")]
        public void A_shadow_column_the_platform_does_not_declare_is_refused(Type configuration, string column)
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(Shadowed)], [configuration]));

            Assert.Equal($"The entity Tellma.Core.Tests.Data.Metadata.Malformed.Shadowed maps {column}, a shadow property that no property of the class carries.", problem);
        }

        [Fact]
        public void A_shadow_property_names_its_remedy()
        {
            CompositionProblem problem = Assert.Single(MetadataModels.Build([typeof(Shadowed)], [typeof(ShadowedConfiguration)]).Problems);

            Assert.Equal(
                "Declare Hidden as a public property of Shadowed, or remove the model configuration that maps it: the platform's shadow columns are the period columns of a temporal entity, the node of a tree and the model-only columns of its own job and blob tables.",
                problem.Fix);
        }

        [Fact]
        public void The_period_columns_of_a_temporal_entity_and_the_node_of_a_tree_are_the_platforms()
        {
            TellmaModelDefinition definition = MetadataModels.SoundDefinition();
            IModel model = new TellmaModelFactory(definition, MetadataModels.Deployment).BuildModel();

            // The sound model holds both kinds, on a temporal aggregate and a tree, and nothing else.
            Assert.Equal(
                ["fixture.AccountLineNotes.ValidFrom", "fixture.AccountLineNotes.ValidTo", "fixture.AccountLines.ValidFrom", "fixture.AccountLines.ValidTo", "fixture.Accounts.ValidFrom", "fixture.Accounts.ValidTo", "geo.Regions.Node"],
                model.GetEntityTypes()
                    .SelectMany(static entityType => entityType.GetDeclaredProperties()
                        .Where(static property => property.IsShadowProperty())
                        .Select(property => $"{entityType.GetSchema()}.{entityType.GetTableName()}.{property.Name}"))
                    .Order(StringComparer.Ordinal));
            Assert.Empty(EntityMetadataBuilder.Build(model, definition).Problems);
        }

        // --- Blob references ---

        [Fact]
        public void A_blob_reference_on_a_non_nullable_column_is_refused()
        {
            Assert.Contains("declares [BlobReference] on ImageId, a int; a blob reference is an int? column", MetadataModels.SingleProblem(typeof(RequiredBlob)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_blob_kind_outside_the_kind_grammar_is_refused()
        {
            Assert.Contains("declares the blob kind 'Bad Kind' on FileId, which is not a valid kind", MetadataModels.SingleProblem(typeof(BadKind)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_blob_kind_two_properties_declare_is_refused()
        {
            Assert.Contains("The blob kind 'shared-file' is declared by both", MetadataModels.SingleProblem(typeof(SharedKind)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_blob_reference_that_widens_its_preset_is_refused()
        {
            Assert.Contains("cannot make its policy", MetadataModels.SingleProblem(typeof(Widened)), StringComparison.Ordinal);
        }

        // --- Enums ---

        [Theory]
        [InlineData(typeof(NumberedPhase), typeof(NumberedPhaseConfiguration), "int")]
        [InlineData(typeof(UnicodePhase), typeof(UnicodePhaseConfiguration), "nvarchar(40)")]
        public void An_enum_not_stored_by_name_in_a_sized_varchar_is_refused(Type entity, Type configuration, string storeType)
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([entity], [configuration]));

            Assert.Contains($"stores the enum Phase as {storeType}; every enum is stored by member name in a sized varchar", problem, StringComparison.Ordinal);
        }

        // --- Ownership ---

        [Fact]
        public void Two_ownership_annotations_on_one_property_are_refused()
        {
            Assert.Contains("declares [WriteOnce], [Derived] on Code; a property has at most one ownership", MetadataModels.SingleProblem(typeof(DoublyOwned)), StringComparison.Ordinal);
        }

        [Fact]
        public void An_ownership_annotation_on_a_parent_key_is_refused()
        {
            Assert.Contains("declares [ServerOwned] on OwnedKeyParentId, which is the child's parent key", MetadataModels.SingleProblem(typeof(OwnedKeyParent)), StringComparison.Ordinal);
        }

        [Fact]
        public void An_ownership_annotation_on_a_computed_column_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(DerivedComputed)], [typeof(DerivedComputedConfiguration)]));

            Assert.Contains("declares [Derived] on Upper, which is a database-computed column", problem, StringComparison.Ordinal);
        }

        [Fact]
        public void An_ownership_annotation_against_the_derivation_is_refused()
        {
            Assert.Contains("declares [WriteOnce] on JobId, which the server owns by its base or capability interface", MetadataModels.SingleProblem(typeof(WriteOnceJob)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_defaulted_property_that_is_not_editable_is_refused()
        {
            Assert.Contains("declares [Defaulted] on Code, which is ServerOwned", MetadataModels.SingleProblem(typeof(DefaultedOwned)), StringComparison.Ordinal);
        }

        [Fact]
        public void An_open_lookup_on_a_property_that_is_not_a_reference_a_client_writes_is_refused()
        {
            Assert.Equal(
                [
                    $"The entity {typeof(OpenedInVain).FullName} declares [OpenLookup] on Count, which is not a reference a client writes, so it opens nothing.",
                    $"The entity {typeof(OpenedInVain).FullName} declares [OpenLookup] on OriginId, which is not a reference a client writes, so it opens nothing.",
                ],
                MetadataModels.Build([typeof(OpenedInVain)]).Problems.Select(static problem => problem.Problem).Order(StringComparer.Ordinal));
        }

        // --- Annotations and members ---

        [Fact]
        public void A_column_annotation_on_an_unmapped_property_is_refused()
        {
            Assert.Contains("declares [Unique] on Display, which the model does not map", MetadataModels.SingleProblem(typeof(UnmappedUnique)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_string_annotation_on_a_number_is_refused()
        {
            Assert.Contains("declares [Searchable] on Count, a int; it applies to a string property only", MetadataModels.SingleProblem(typeof(SearchedNumber)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_value_set_on_a_number_is_refused()
        {
            Assert.Contains("declares [ValueSet] on Grade, a int; it applies to a string property only", MetadataModels.SingleProblem(typeof(ValueSetNumber)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_value_set_on_an_unmapped_property_is_refused()
        {
            Assert.Contains("declares [ValueSet] on Grade, which the model does not map", MetadataModels.SingleProblem(typeof(UnmappedValueSet)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_mapped_member_that_is_not_a_public_property_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(Secretive)], [typeof(SecretiveConfiguration)]));

            Assert.Contains("maps Secret, which is not a public property of the class", problem, StringComparison.Ordinal);
        }

        // --- Leaves ---

        [Fact]
        public void A_contributed_class_that_is_not_an_entity_is_refused()
        {
            Assert.Contains("NotAnEntity does not derive from Entity<TKey>", MetadataModels.SingleProblem(typeof(NotAnEntity)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_generic_entity_class_is_refused()
        {
            Assert.Contains("is a generic class, which cannot name an entity", MetadataModels.SingleProblem(typeof(GenericEntity<int>)), StringComparison.Ordinal);
        }

        [Fact]
        public void Two_leaves_that_share_a_base_are_refused()
        {
            string problem = MetadataModels.SingleProblem(typeof(Customer), typeof(Supplier));

            Assert.Contains("Customer and Tellma.Core.Tests.Data.Metadata.Malformed.Supplier both derive from Tellma.Core.Tests.Data.Metadata.Malformed.Party", problem, StringComparison.Ordinal);
        }

        [Fact]
        public void A_model_configuration_that_names_a_replaced_default_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build(
                [typeof(Tabled)], [typeof(DefaultTabledConfiguration)], new Dictionary<Type, Type> { [typeof(Tabled)] = typeof(SameTabledLeaf) }));

            Assert.Contains("which UseEntity<Tabled, SameTabledLeaf>() replaced: a model configuration or navigation names the default", problem, StringComparison.Ordinal);
        }

        [Fact]
        public void Two_entities_that_share_an_entity_name_are_refused()
        {
            Assert.Contains("share the entity name 'fixture.Duplicate'", MetadataModels.SingleProblem(typeof(First.Duplicate), typeof(Second.Duplicate)), StringComparison.Ordinal);
        }

        [Fact]
        public void An_entity_mapped_to_a_view_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build([typeof(Viewed)], [typeof(ViewedConfiguration)]));

            Assert.Contains("Malformed.Viewed is not mapped to a table", problem, StringComparison.Ordinal);
        }

        [Fact]
        public void An_entity_mapped_as_derived_from_another_is_refused()
        {
            Assert.Contains("maps Tellma.Core.Tests.Data.Metadata.Malformed.VipCustomer as derived from Tellma.Core.Tests.Data.Metadata.Malformed.Customer", MetadataModels.SingleProblem(typeof(Customer), typeof(VipCustomer)), StringComparison.Ordinal);
        }

        [Fact]
        public void A_leaf_registered_for_two_defaults_is_refused()
        {
            string problem = MetadataModels.SingleProblem(MetadataModels.Build(
                [typeof(FirstDefault)],
                [],
                new Dictionary<Type, Type> { [typeof(FirstDefault)] = typeof(TwoDefaultsLeaf), [typeof(SecondDefault)] = typeof(TwoDefaultsLeaf) }));

            Assert.Contains("TwoDefaultsLeaf replaces Tellma.Core.Tests.Data.Metadata.Malformed.FirstDefault and Tellma.Core.Tests.Data.Metadata.Malformed.SecondDefault", problem, StringComparison.Ordinal);
        }

        [Fact]
        public void Two_leaves_on_one_table_are_refused()
        {
            Assert.Contains("The table [fixture].[Split] is mapped by", MetadataModels.SingleProblem(typeof(SplitOwner), typeof(SplitHalf)), StringComparison.Ordinal);
        }

        [Fact]
        public void An_entity_without_a_parameterless_constructor_is_refused()
        {
            Assert.Contains("Constructed has no parameterless constructor", MetadataModels.SingleProblem(typeof(Constructed)), StringComparison.Ordinal);
        }

        // --- Every problem at once ---

        [Fact]
        public void A_malformed_model_reports_every_problem_at_once_and_builds_no_provider()
        {
            EntityMetadataBuild build = MetadataModels.Build(typeof(Untabled), typeof(Untyped), typeof(ShallowTree), typeof(TwinLess), typeof(Unsourced), typeof(DoublyOwned), typeof(BadKind));

            Assert.Equal(7, build.Problems.Count);
            Assert.All(build.Problems, static problem => Assert.Equal("core.entity-metadata", problem.Source));
            Assert.Null(build.Provider);
        }
    }
}
