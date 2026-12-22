// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Crud.Query;
using Tellma.Core.Tests.Infrastructure;
using Tellma.Core.Tests.Localization;
using Tellma.Testing.Entities;

namespace Tellma.Core.Tests.Crud.Query
{
    /// <summary>
    ///     What an entity with no searchable column is searched by: the slots of its multilingual group
    ///     <c>Name</c>, whatever they are called, and never an ordinary column a slot could be named.
    /// </summary>
    /// <param name="composition">The fixture model, composed once for the class.</param>
    public sealed class SearchConventionTests(FixtureLabelsComposition composition) : IClassFixture<FixtureLabelsComposition>
    {
        /// <summary>The fixture model's metadata.</summary>
        private readonly IEntityMetadataProvider _metadata = composition.Services.GetRequiredService<IEntityMetadataProvider>();

        [Fact]
        public void The_name_groups_slots_and_the_code_are_searched()
        {
            Assert.Equal(["Name", "Name2", "Name3", "Code"], Searched(_metadata.Get(typeof(Widget))));
        }

        [Fact]
        public void A_first_slot_with_a_number_is_searched_by_its_own_name()
        {
            Assert.Equal(["Name1", "Name2", "Name3", "Code"], Searched(new NumberedMetadata(_metadata).Get(typeof(Widget))));
        }

        [Fact]
        public void An_ordinary_column_named_like_a_slot_is_not_searched()
        {
            EntityMetadata ungrouped = NumberedMetadata.Copy(_metadata.Get(typeof(Widget)), static property => property, groups: []);

            Assert.Equal(["Name", "Code"], Searched(ungrouped));
        }

        /// <summary>The columns the convention searches, each of which it matches anywhere.</summary>
        /// <param name="entity">The entity.</param>
        /// <returns>Their names, in order.</returns>
        private static IEnumerable<string> Searched(EntityMetadata entity)
        {
            List<(string Property, SearchKind Kind)> columns = QuerySurfaces.Convention(entity);

            Assert.All(columns, static column => Assert.Equal(SearchKind.Contains, column.Kind));
            return columns.Select(static column => column.Property);
        }
    }
}
