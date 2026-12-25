// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text.Json;

namespace Tellma.Identity.Services.Provisioning
{
    /// <summary>
    ///     Tellma-defined keys stored in an OpenIddict application's properties bag, plus helpers
    ///     for reading/writing them (the bag holds raw JSON elements).
    /// </summary>
    public static class TellmaClientProperties
    {
        /// <summary>
        ///     The browser origin of a distribution's clients — and, on a service account, the
        ///     owning distribution's origin. Drives audience derivation and the ownership scope of
        ///     service-account reads and deletes.
        /// </summary>
        public const string Origin = "tellma:origin";

        /// <summary>The client's OIDC back-channel logout endpoint.</summary>
        public const string BackchannelLogoutUri = "tellma:backchannel_logout_uri";

        /// <summary>Marks first-party clients (consent is implicit for them).</summary>
        public const string FirstParty = "tellma:first_party";

        /// <summary>
        ///     Marks clients allowed to name per-distribution API audiences via the <c>resource</c>
        ///     parameter (the CLI and native apps). Set at seed time so provisioning grants a new
        ///     distribution's audience only to these clients, never to the control plane, whose sole
        ///     audience is the control-plane surface.
        /// </summary>
        public const string CallsDistributionApis = "tellma:calls_distribution_apis";

        /// <summary>
        ///     Marks a document client: a client whose id is the URL of its own metadata document.
        ///     Such a client stores no resource permission; it is granted the distribution-origin
        ///     list, and the per-tenant resources under each origin, at request time.
        /// </summary>
        public const string DocumentClient = "tellma:document_client";

        /// <summary>Marks runtime-provisioned service accounts.</summary>
        public const string ServiceAccount = "tellma:service_account";

        /// <summary>
        ///     On a service account, the id of the tenant its owning distribution created it for, as
        ///     an invariant decimal. Beside <see cref="Origin" /> it scopes who may read and delete
        ///     the account, and nothing else: no membership is ever resolved from it. An account
        ///     without one is reachable by the control plane alone.
        /// </summary>
        public const string TenantId = "tellma:tenant_id";

        /// <summary>When the client registration was created (ISO 8601).</summary>
        public const string CreatedUtc = "tellma:created_utc";

        /// <summary>
        ///     When the document a document client's row was last written from was fetched
        ///     (ISO 8601). A copy fetched earlier never rewrites the row, so instances holding
        ///     different copies cannot flip it back and forth.
        /// </summary>
        public const string FetchedUtc = "tellma:fetched_utc";

        /// <summary>Writes a string property value.</summary>
        /// <param name="properties">The descriptor's properties bag.</param>
        /// <param name="key">The property key.</param>
        /// <param name="value">The value; nothing is written when null.</param>
        public static void Set(IDictionary<string, JsonElement> properties, string key, string? value)
        {
            ArgumentNullException.ThrowIfNull(properties);

            if (value is not null)
            {
                properties[key] = JsonSerializer.SerializeToElement(value);
            }
        }

        /// <summary>Reads a string property value.</summary>
        /// <param name="properties">The application's properties bag.</param>
        /// <param name="key">The property key.</param>
        /// <returns>The value, or null when absent or not a string.</returns>
        public static string? Get(IReadOnlyDictionary<string, JsonElement> properties, string key)
        {
            ArgumentNullException.ThrowIfNull(properties);

            return properties.TryGetValue(key, out JsonElement value) && value.ValueKind == JsonValueKind.String
                ? value.GetString()
                : null;
        }

        /// <summary>Reads the tenant a service account was created for (see <see cref="TenantId" />).</summary>
        /// <param name="properties">The application's properties bag.</param>
        /// <returns>The tenant id, or null when none is recorded or the recorded value is not a positive integer.</returns>
        public static int? GetTenantId(IReadOnlyDictionary<string, JsonElement> properties)
        {
            return int.TryParse(
                Get(properties, TenantId), NumberStyles.None, CultureInfo.InvariantCulture, out int tenantId) && tenantId > 0
                    ? tenantId
                    : null;
        }

        /// <summary>Checks a boolean-ish marker property (stored as the string "true").</summary>
        /// <param name="properties">The application's properties bag.</param>
        /// <param name="key">The property key.</param>
        /// <returns>Whether the marker is present and set.</returns>
        public static bool IsSet(IReadOnlyDictionary<string, JsonElement> properties, string key)
        {
            return string.Equals(Get(properties, key), "true", StringComparison.OrdinalIgnoreCase);
        }
    }
}
