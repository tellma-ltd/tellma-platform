// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Entities;

namespace Tellma.Core.Abstractions.Tests.Entities
{
    /// <summary>The names of a multilingual group's slots, which the model, the wire and the queries share.</summary>
    public sealed class MultilingualSlotsTests
    {
        [Fact]
        public void A_groups_slots_are_named_in_order()
        {
            string[] names = MultilingualSlots.NamesOf("Title");

            Assert.Equal(["Title1", "Title2", "Title3"], names);
            Assert.Equal(names, Enumerable.Range(1, MultilingualSlots.Count).Select(static slot => MultilingualSlots.NameOf("Title", slot)));
        }

        [Fact]
        public void The_first_slots_property_gives_its_group_back()
        {
            Assert.Equal("Title", MultilingualSlots.GroupOf(MultilingualSlots.NameOf("Title", 1)));
        }

        [Theory]
        [InlineData("Title1", true)]
        [InlineData("Title", false)]
        [InlineData("Title2", false)]
        [InlineData("1", false)]
        [InlineData("Line11", false)]
        public void A_first_slots_name_is_a_groups_name_and_a_one(string name, bool expected)
        {
            Assert.Equal(expected, MultilingualSlots.IsAnchor(name));
        }

        [Theory]
        [InlineData(0)]
        [InlineData(4)]
        public void A_slot_out_of_range_is_refused(int slot)
        {
            _ = Assert.Throws<ArgumentOutOfRangeException>(nameof(slot), () => MultilingualSlots.NameOf("Title", slot));
        }
    }
}
