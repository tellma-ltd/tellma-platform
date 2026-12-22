// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Reflection;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;

namespace Tellma.Core.Crud.Validation
{
    /// <summary>
    ///     The name a refusal's <c>property</c> argument carries. A slot of a multilingual group is named
    ///     by the group, so a message says "Name" whichever language's text it refuses; the error's path
    ///     says which slot.
    /// </summary>
    internal static class PropertyArguments
    {
        /// <summary>The name of an entity's property.</summary>
        /// <param name="property">The property.</param>
        /// <returns>Its multilingual group's name, or its own when it belongs to none.</returns>
        public static string NameOf(PropertyMetadata property)
        {
            ArgumentNullException.ThrowIfNull(property);
            return property.MultilingualGroup ?? property.Name;
        }

        /// <summary>The name of a request body's member, whose group its class declares.</summary>
        /// <param name="member">The member.</param>
        /// <returns>Its multilingual group's name, or its own when it belongs to none.</returns>
        public static string NameOf(PropertyInfo member)
        {
            ArgumentNullException.ThrowIfNull(member);

            // --- A slot is the group's name and one digit, beside a first slot that carries the attribute ---
            string group = member.Name[..^1];
            return group.Length > 0
                && MultilingualSlots.NamesOf(group).Contains(member.Name)
                && member.ReflectedType?.GetProperty(MultilingualSlots.NameOf(group, 1)) is PropertyInfo anchor
                && anchor.GetCustomAttribute<MultilingualAttribute>(inherit: true) is not null
                    ? group
                    : member.Name;
        }
    }
}
