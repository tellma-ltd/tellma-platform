// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Concurrent;
using System.Collections.Frozen;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Entities;

namespace Tellma.Core.Api
{
    // The wire carries a multilingual group's slots: name1, name2, name3. The group's own name stands
    // for the text in the reader's language, which nothing writes. A body that names it would lose the
    // text it holds, since the wire skips a member it does not know, so the member is refused instead.

    /// <summary>The members no request body may name: the names of a type's multilingual groups.</summary>
    internal static class LocalizedMembers
    {
        /// <summary>The group names by type, read once per type.</summary>
        private static readonly ConcurrentDictionary<Type, FrozenSet<string>> Names = new();

        /// <summary>
        ///     The platform's JSON options for a payload that a caller sends outside the HTTP pipeline: as
        ///     <see cref="TellmaJson.Options" />, and a group's own name is refused with a
        ///     <see cref="LocalizedMemberException" />.
        /// </summary>
        public static JsonSerializerOptions PayloadOptions { get; } = CreatePayloadOptions();

        /// <summary>The names of the multilingual groups a type's slots declare.</summary>
        /// <param name="type">The type: an entity, or a request's record.</param>
        /// <returns>The names, compared without case as the wire's members are; empty for a type with no group.</returns>
        public static FrozenSet<string> Of(Type type)
        {
            ArgumentNullException.ThrowIfNull(type);
            return Names.GetOrAdd(type, static type => type.GetProperties(BindingFlags.Public | BindingFlags.Instance)
                .Where(static property => MultilingualSlots.IsAnchor(property.Name) && property.GetCustomAttribute<MultilingualAttribute>(inherit: true) is not null)
                .Select(static property => MultilingualSlots.GroupOf(property.Name))
                .ToFrozenSet(StringComparer.OrdinalIgnoreCase));
        }

        /// <summary>Creates <see cref="PayloadOptions" />.</summary>
        /// <returns>The options, read-only.</returns>
        private static JsonSerializerOptions CreatePayloadOptions()
        {
            JsonSerializerOptions options = new(TellmaJson.Options);
            IJsonTypeInfoResolver resolver = options.TypeInfoResolver
                ?? throw new InvalidOperationException("The platform's JSON options have no type resolver to refuse a group's name with.");
            options.TypeInfoResolver = resolver.WithAddedModifier(Refuse);
            options.MakeReadOnly();
            return options;
        }

        /// <summary>Makes an object contract refuse the names of the groups it declares.</summary>
        /// <param name="info">The contract.</param>
        private static void Refuse(JsonTypeInfo info)
        {
            if (Of(info.Type) is { Count: > 0 } groups && UnknownMemberSink.Takes(info))
            {
                UnknownMemberSink.AddTo(info, member => LocalizedMemberException.ThrowIfGroup(groups, member));
            }
        }
    }
}
