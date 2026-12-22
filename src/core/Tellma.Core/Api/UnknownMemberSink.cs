// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections;
using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;

namespace Tellma.Core.Api
{
    /// <summary>
    ///     The dictionary a payload's unknown member is handed: it tells its owner the member's name and
    ///     keeps nothing, so it is always empty and every member is new to it.
    /// </summary>
    /// <param name="received">Told the name of each unknown member; it may refuse the payload by throwing.</param>
    [SuppressMessage(
        "Naming",
        "CA1710:Identifiers should have correct suffix",
        Justification = "A sink, not a collection anyone reads: it is handed members and keeps none.")]
    internal sealed class UnknownMemberSink(Action<string> received) : IDictionary<string, JsonElement>
    {
        /// <summary>The name of the member that holds the sink, which no wire member can take.</summary>
        private const string MemberName = "$tellma.unknownMembers";

        /// <inheritdoc />
        public ICollection<string> Keys => [];

        /// <inheritdoc />
        public ICollection<JsonElement> Values => [];

        /// <inheritdoc />
        public int Count => 0;

        /// <inheritdoc />
        public bool IsReadOnly => false;

        /// <inheritdoc />
        public JsonElement this[string key]
        {
            get => throw new KeyNotFoundException($"The unknown member '{key}' is not kept.");
            set => Add(key, value);
        }

        /// <summary>Whether a contract would skip an unknown member, and has nowhere of its own to put it.</summary>
        /// <param name="info">The contract.</param>
        /// <returns>True when a sink can receive its unknown members.</returns>
        public static bool Takes(JsonTypeInfo info)
        {
            ArgumentNullException.ThrowIfNull(info);
            return info.Kind == JsonTypeInfoKind.Object
                && info.UnmappedMemberHandling != JsonUnmappedMemberHandling.Disallow
                && !info.Properties.Any(static property => property.IsExtensionData);
        }

        /// <summary>Adds a sink to a contract: a member read as the sink, never set and never written.</summary>
        /// <param name="info">The contract, one <see cref="Takes" /> accepts.</param>
        /// <param name="received">Told the name of each unknown member.</param>
        public static void AddTo(JsonTypeInfo info, Action<string> received)
        {
            ArgumentNullException.ThrowIfNull(info);
            UnknownMemberSink sink = new(received);
            JsonPropertyInfo member = info.CreateJsonPropertyInfo(typeof(UnknownMemberSink), MemberName);
            member.Get = _ => sink;
            member.Set = static (_, _) => { };
            member.ShouldSerialize = static (_, _) => false;
            member.IsExtensionData = true;
            info.Properties.Add(member);
        }

        /// <inheritdoc />
        public void Add(string key, JsonElement value)
        {
            received(key);
        }

        /// <inheritdoc />
        public void Add(KeyValuePair<string, JsonElement> item)
        {
            Add(item.Key, item.Value);
        }

        /// <inheritdoc />
        public void Clear()
        {
        }

        /// <inheritdoc />
        public bool Contains(KeyValuePair<string, JsonElement> item)
        {
            return false;
        }

        /// <inheritdoc />
        public bool ContainsKey(string key)
        {
            return false;
        }

        /// <inheritdoc />
        public void CopyTo(KeyValuePair<string, JsonElement>[] array, int arrayIndex)
        {
        }

        /// <inheritdoc />
        public IEnumerator<KeyValuePair<string, JsonElement>> GetEnumerator()
        {
            return Enumerable.Empty<KeyValuePair<string, JsonElement>>().GetEnumerator();
        }

        /// <inheritdoc />
        public bool Remove(string key)
        {
            return false;
        }

        /// <inheritdoc />
        public bool Remove(KeyValuePair<string, JsonElement> item)
        {
            return false;
        }

        /// <inheritdoc />
        public bool TryGetValue(string key, out JsonElement value)
        {
            value = default;
            return false;
        }

        /// <inheritdoc />
        IEnumerator IEnumerable.GetEnumerator()
        {
            return GetEnumerator();
        }
    }
}
