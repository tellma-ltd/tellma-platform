// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using OpenIddict.Abstractions;
using System.Collections.Immutable;
using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using Tellma.Identity.Services.AuthenticationPolicy;

namespace Tellma.Identity.Services
{
    /// <summary>
    ///     The distribution origins that were retired, and in which order: one reading of the
    ///     distribution API scope, which holds both the active origins (its resources) and the
    ///     retired ones (a property of it). A grant records the last retirement it was made after,
    ///     so whether it is older than an origin's retirement is decided by comparing two numbers.
    /// </summary>
    /// <remarks>
    ///     The record is a count of retirements rather than a time, so servers whose clocks disagree
    ///     decide alike. It shares the row the active origins live in, so an origin leaves the list
    ///     and is recorded as retired in one write, and no reading can see the one without the other.
    ///     An entry is never removed: the origin may be used again, and a grant older than its
    ///     retirement stays refused then too.
    /// </remarks>
    public sealed class OriginRetirements
    {
        /// <summary>
        ///     The property of the distribution API scope that records the retired origins, as a JSON
        ///     object from each origin to the number of its last retirement, counted from 1 over all
        ///     origins.
        /// </summary>
        public const string Property = "tellma:retired_origins";

        private readonly ImmutableHashSet<string> _active;
        private readonly Dictionary<string, long> _retired;

        /// <summary>Creates a reading.</summary>
        /// <param name="active">The active origins.</param>
        /// <param name="retired">The retired origins, each with the number of its last retirement.</param>
        private OriginRetirements(ImmutableHashSet<string> active, Dictionary<string, long> retired)
        {
            _active = active;
            _retired = retired;
            Current = Last(retired);
        }

        /// <summary>The number of the last retirement of any origin; zero when none was ever retired.</summary>
        public long Current { get; }

        /// <summary>
        ///     Reads the active and the retired origins from the store. The scope manager caches the
        ///     scope for the rest of its service scope, so one request reads it once at most.
        /// </summary>
        /// <param name="scopeManager">The scope manager.</param>
        /// <param name="cancellationToken">Aborts the operation.</param>
        /// <returns>The reading.</returns>
        /// <exception cref="JsonException">The stored record is malformed; nothing is granted on a guess.</exception>
        public static async Task<OriginRetirements> ReadAsync(
            IOpenIddictScopeManager scopeManager, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(scopeManager);

            object? scope = await scopeManager.FindByNameAsync(TellmaIdentityConstants.ApiScope, cancellationToken);
            return scope is null
                ? new OriginRetirements([], [])
                : new OriginRetirements(
                    [.. await scopeManager.GetResourcesAsync(scope, cancellationToken)],
                    Parse(await scopeManager.GetPropertiesAsync(scope, cancellationToken)));
        }

        /// <summary>
        ///     Records in the distribution API scope's properties that an origin is retired now, as
        ///     the last retirement of all.
        /// </summary>
        /// <param name="properties">The scope descriptor's properties bag.</param>
        /// <param name="origin">The retired origin.</param>
        public static void Record(IDictionary<string, JsonElement> properties, string origin)
        {
            ArgumentNullException.ThrowIfNull(properties);
            ArgumentException.ThrowIfNullOrEmpty(origin);

            Dictionary<string, long> retired = Parse(properties);
            retired[origin] = Last(retired) + 1;
            properties[Property] = JsonSerializer.SerializeToElement(retired);
        }

        /// <summary>Whether an origin was ever recorded as retired.</summary>
        /// <param name="properties">The distribution API scope's properties bag.</param>
        /// <param name="origin">The origin.</param>
        /// <returns>True when the record names the origin.</returns>
        public static bool IsRecorded(IDictionary<string, JsonElement> properties, string origin)
        {
            return Parse(properties).ContainsKey(origin);
        }

        /// <summary>
        ///     The number a stored grant carries: the last retirement it was made after. A grant
        ///     without one, or with one that does not parse, was made before every retirement.
        /// </summary>
        /// <param name="principal">The grant's principal.</param>
        /// <returns>The number; zero when the grant carries none.</returns>
        public static long SequenceOf(ClaimsPrincipal principal)
        {
            return long.TryParse(
                principal.GetClaim(TellmaClaims.OriginSequence), NumberStyles.None, CultureInfo.InvariantCulture, out long sequence)
                ? sequence
                : 0;
        }

        /// <summary>
        ///     Records on a grant's principal the retirements it was made after. The claim has no
        ///     destination: it stays in the grant, is copied to every token the grant is rotated
        ///     into, and reaches neither the client nor a resource server.
        /// </summary>
        /// <param name="principal">The grant's principal.</param>
        public void Stamp(ClaimsPrincipal principal)
        {
            principal.SetClaim(TellmaClaims.OriginSequence, Current.ToString(CultureInfo.InvariantCulture));
        }

        /// <summary>
        ///     Finds the first resource whose origin was retired after a grant was made, or is
        ///     retired still. The origin of a tenant's resource is the one it sits under.
        /// </summary>
        /// <param name="resources">The grant's resources.</param>
        /// <param name="sequence">The last retirement the grant was made after.</param>
        /// <returns>The resource, or null when every one of them is still granted.</returns>
        public string? FindRetired(IEnumerable<string> resources, long sequence)
        {
            ArgumentNullException.ThrowIfNull(resources);

            return resources.FirstOrDefault(resource => IsRetired(resource, sequence));
        }

        /// <summary>Whether a resource's origin was retired after a grant was made, or is retired still.</summary>
        /// <param name="resource">The resource.</param>
        /// <param name="sequence">The last retirement the grant was made after.</param>
        /// <returns>True when the grant no longer covers the resource.</returns>
        public bool IsRetired(string resource, long sequence)
        {
            string origin = ResourceGrantEvaluator.TryParseTenantResource(resource, out string parent, out _) ? parent : resource;

            // Being off the list alone retires nothing: a resource that never was a distribution's
            // origin, such as a platform audience, is not on it either.
            return _retired.TryGetValue(origin, out long retirement)
                && (retirement > sequence || !_active.Contains(origin));
        }

        /// <summary>Reads the record from a scope's properties; a scope without one retired nothing.</summary>
        private static Dictionary<string, long> Parse(IEnumerable<KeyValuePair<string, JsonElement>> properties)
        {
            // The first match is the only one: both callers pass a dictionary.
            JsonElement record = properties
                .FirstOrDefault(static pair => string.Equals(pair.Key, Property, StringComparison.Ordinal)).Value;
            return record.ValueKind is JsonValueKind.Undefined
                ? new Dictionary<string, long>(StringComparer.Ordinal)
                : record.Deserialize<Dictionary<string, long>>()
                    ?? throw new JsonException($"The '{Property}' property is null.");
        }

        /// <summary>The number of the last retirement a record holds.</summary>
        private static long Last(Dictionary<string, long> retired)
        {
            return retired.Count == 0 ? 0 : retired.Values.Max();
        }
    }
}
