// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using System.Collections.Frozen;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Tellma.Core.Api;
using Tellma.Core.Composition;

namespace Tellma.Core.AspNetCore.Api
{
    // Spec 0016 §3.1: the wire tolerates every member on the way in, so a details payload
    // round-trips into a save unchanged, and every member it skips is counted on
    // tellma.api.unknown_members{type}. System.Text.Json skips an unknown member silently, so each
    // object contract of the host's HTTP options gets an extension-data member whose dictionary
    // counts what it is handed and keeps nothing: the member is skipped exactly as before, and
    // never written. The one exception is the name of a multilingual group: a body that carries it
    // means a slot, and skipping it would lose the text, so it is refused.

    /// <summary>Counts the request body members no property of their type declares.</summary>
    internal static class UnknownMembers
    {
        /// <summary>Adds the counting member to every object contract of the host's HTTP JSON options.</summary>
        /// <param name="services">The host's services.</param>
        public static void Register(IServiceCollection services)
        {
            ArgumentNullException.ThrowIfNull(services);

            // After the platform's rules, so the modifier wraps the resolver chain they set.
            _ = services.AddOptions<JsonOptions>().Configure<ApiMetrics>(static (options, metrics) => Apply(options.SerializerOptions, metrics));
        }

        /// <summary>Wraps options' resolver so each object contract counts its unknown members and refuses a multilingual group's name.</summary>
        /// <param name="options">The options, not yet read-only.</param>
        /// <param name="metrics">The instruments the count goes to.</param>
        internal static void Apply(JsonSerializerOptions options, ApiMetrics metrics)
        {
            ArgumentNullException.ThrowIfNull(options);
            ArgumentNullException.ThrowIfNull(metrics);
            IJsonTypeInfoResolver resolver = options.TypeInfoResolver
                ?? throw new InvalidOperationException("The host's JSON options have no type resolver to count unknown members with.");
            options.TypeInfoResolver = resolver.WithAddedModifier(info => Modify(info, metrics));
        }

        /// <summary>Counts the unknown members of an object contract, and refuses the name of a multilingual group it declares.</summary>
        /// <param name="info">The contract.</param>
        /// <param name="metrics">The instruments the count goes to.</param>
        private static void Modify(JsonTypeInfo info, ApiMetrics metrics)
        {
            if (!UnknownMemberSink.Takes(info))
            {
                return;
            }

            string type = TypeDisplay.Short(info.Type);
            FrozenSet<string> groups = LocalizedMembers.Of(info.Type);
            UnknownMemberSink.AddTo(info, member =>
            {
                LocalizedMemberException.ThrowIfGroup(groups, member);
                metrics.RecordUnknownMember(type);
            });
        }
    }
}
