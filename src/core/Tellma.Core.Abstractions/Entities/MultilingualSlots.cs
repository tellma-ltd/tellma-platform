// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Entities
{
    /// <summary>
    ///     How the members of a multilingual text group are named. Every name built from a group and a
    ///     slot, or read back from an anchor, goes through here, so the rule is stated once.
    /// </summary>
    internal static class MultilingualSlots
    {
        /// <summary>The number of slots of a group: one for each content language a tenant may have.</summary>
        public const int Count = 3;

        /// <summary>The name of the property that holds a group's text in one slot.</summary>
        /// <param name="group">The group's name, such as <c>Name</c>.</param>
        /// <param name="slot">The slot, from 1 to 3.</param>
        /// <returns>The property's name, such as <c>Name2</c>.</returns>
        /// <exception cref="ArgumentOutOfRangeException"><paramref name="slot" /> is not 1, 2 or 3.</exception>
        public static string NameOf(string group, int slot)
        {
            ArgumentException.ThrowIfNullOrEmpty(group);
            return slot switch
            {
                1 => group,
                2 => group + MultilingualAttribute.SecondarySuffix,
                3 => group + MultilingualAttribute.TertiarySuffix,
                _ => throw new ArgumentOutOfRangeException(nameof(slot), slot, "A content slot is 1, 2 or 3."),
            };
        }

        /// <summary>The names of a group's three properties, in slot order.</summary>
        /// <param name="group">The group's name.</param>
        /// <returns>The names.</returns>
        public static string[] NamesOf(string group)
        {
            return [NameOf(group, 1), NameOf(group, 2), NameOf(group, 3)];
        }

        /// <summary>The name of the group an anchor declares: the property that carries <see cref="MultilingualAttribute" />.</summary>
        /// <param name="anchor">The anchor's property name.</param>
        /// <returns>The group's name.</returns>
        public static string GroupOf(string anchor)
        {
            ArgumentException.ThrowIfNullOrEmpty(anchor);
            return anchor;
        }
    }
}
