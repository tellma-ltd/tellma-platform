// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Options;
using System.Buffers;
using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;

namespace Tellma.Core.Mcp.Confirmations
{
    /// <summary>What a confirmation token binds: the caller, the tenant, and the one call it confirms.</summary>
    /// <param name="Subject">The caller's subject.</param>
    /// <param name="TenantId">The tenant.</param>
    /// <param name="Tool">The tool the call goes to.</param>
    /// <param name="Entity">The entity, as its stack names it.</param>
    /// <param name="Action">The action, as its descriptor names it; null for a tool that runs none.</param>
    /// <param name="Hash">The hash of the call's input, from <see cref="ConfirmationHashes" />.</param>
    /// <param name="WithDescendants">Whether the call deletes the records' descendants too.</param>
    internal sealed record ConfirmationBinding(string Subject, int TenantId, string Tool, string Entity, string? Action, string Hash, bool WithDescendants);

    /// <summary>How a presented confirmation token was judged.</summary>
    internal enum ConfirmationVerdict
    {
        /// <summary>The token is genuine, unexpired, unused here, and binds this very call.</summary>
        Valid,

        /// <summary>The token is not one this deployment issued, or it was altered.</summary>
        Malformed,

        /// <summary>The token was issued for another caller, tenant, tool, entity, action or input.</summary>
        Mismatch,

        /// <summary>The token's lifetime ended.</summary>
        Expired,

        /// <summary>The token was used already on this instance.</summary>
        Replayed,

        /// <summary>This instance holds as many used tokens as it can remember, so it accepts none until they expire.</summary>
        Exhausted,
    }

    /// <summary>The judgement of a presented token.</summary>
    /// <param name="Verdict">How it was judged.</param>
    /// <param name="Keys">The warning keys a valid token confirms; empty otherwise.</param>
    internal sealed record ConfirmationCheck(ConfirmationVerdict Verdict, IReadOnlyList<string> Keys)
    {
        /// <summary>Whether the token confirms the call.</summary>
        public bool IsValid => Verdict == ConfirmationVerdict.Valid;

        /// <summary>The verdict as the tools report a refused token: a kebab-case word.</summary>
        public string Reason => Verdict switch
        {
            ConfirmationVerdict.Valid => "valid",
            ConfirmationVerdict.Malformed => "malformed",
            ConfirmationVerdict.Mismatch => "mismatch",
            ConfirmationVerdict.Expired => "expired",
            ConfirmationVerdict.Replayed => "used",
            ConfirmationVerdict.Exhausted => "unavailable",
            _ => "malformed",
        };
    }

    /// <summary>A token issued for a call.</summary>
    /// <param name="Token">The token, which the caller sends back as the call's <c>confirmation</c>.</param>
    /// <param name="ExpiresAt">When the token stops confirming.</param>
    internal sealed record IssuedConfirmation(string Token, DateTimeOffset ExpiresAt);

    // Spec 0016 §11.6: the token is the data protector's work over the key ring every instance of the
    // deployment shares, so any instance accepts it; single use is per process, a bounded set of the
    // nonces this instance consumed, so a replay on another instance within the lifetime is accepted.
    /// <summary>
    ///     Issues and judges the confirmation tokens of the write tools: a destructive call's preview
    ///     token and a warned call's token, each bound to the caller, the tenant and the call's input,
    ///     expiring after <see cref="McpOptions.ConfirmationLifetime" />, and used once per instance.
    ///     Singleton.
    /// </summary>
    /// <remarks>
    ///     The server registers it over the host's <see cref="TimeProvider" />, the system clock when
    ///     the host registers none, so a host that replaces its clock moves token expiry with it. A
    ///     test that moves token expiry alone replaces this singleton with one over its own clock,
    ///     leaving every other timer of the host on the host's.
    /// </remarks>
    internal sealed class McpConfirmations
    {
        /// <summary>The data protector's purpose: no other purpose's protector reads these tokens.</summary>
        public const string Purpose = "Tellma.Mcp.Confirmation";

        /// <summary>The most used tokens an instance remembers by default.</summary>
        public const int DefaultCapacity = 100_000;

        /// <summary>The payload's version, which a token of another layout fails.</summary>
        private const int PayloadVersion = 1;

        /// <summary>The protector of the tokens.</summary>
        private readonly IDataProtector _protector;

        /// <summary>The clock expiry is read from.</summary>
        private readonly TimeProvider _time;

        /// <summary>The server's options, which give the tokens' lifetime.</summary>
        private readonly IOptions<McpOptions> _options;

        /// <summary>The most used tokens remembered.</summary>
        private readonly int _capacity;

        /// <summary>The nonces of the tokens used on this instance, with each token's expiry.</summary>
        private readonly ConcurrentDictionary<string, DateTimeOffset> _used = new(StringComparer.Ordinal);

        /// <summary>Builds the service over the host's data protection and clock.</summary>
        /// <param name="protection">The host's data protection, whose key ring the deployment's instances share.</param>
        /// <param name="time">The clock expiry is read from.</param>
        /// <param name="options">The server's options.</param>
        public McpConfirmations(IDataProtectionProvider protection, TimeProvider time, IOptions<McpOptions> options)
            : this(protection, time, options, DefaultCapacity)
        {
        }

        /// <summary>Builds the service with a bound on the used tokens it remembers.</summary>
        /// <param name="protection">The host's data protection.</param>
        /// <param name="time">The clock expiry is read from.</param>
        /// <param name="options">The server's options.</param>
        /// <param name="capacity">The most used tokens remembered; past it, every token is refused until some expire.</param>
        internal McpConfirmations(IDataProtectionProvider protection, TimeProvider time, IOptions<McpOptions> options, int capacity)
        {
            ArgumentNullException.ThrowIfNull(protection);
            ArgumentOutOfRangeException.ThrowIfLessThan(capacity, 1);
            _protector = protection.CreateProtector(Purpose);
            _time = time ?? throw new ArgumentNullException(nameof(time));
            _options = options ?? throw new ArgumentNullException(nameof(options));
            _capacity = capacity;
        }

        /// <summary>Issues a token for a call.</summary>
        /// <param name="binding">The call the token confirms.</param>
        /// <param name="keys">The warning keys the token confirms; none for a preview's token.</param>
        /// <returns>The token and its expiry.</returns>
        public IssuedConfirmation Issue(ConfirmationBinding binding, IReadOnlyCollection<string> keys)
        {
            ArgumentNullException.ThrowIfNull(binding);
            ArgumentNullException.ThrowIfNull(keys);
            DateTimeOffset expiresAt = _time.GetUtcNow() + _options.Value.ConfirmationLifetime;

            // --- The payload: the binding, the keys, the expiry, and a nonce that makes the token unique ---
            ArrayBufferWriter<byte> buffer = new();
            using (Utf8JsonWriter writer = new(buffer))
            {
                writer.WriteStartObject();
                writer.WriteNumber("v", PayloadVersion);
                writer.WriteString("sub", binding.Subject);
                writer.WriteNumber("tenant", binding.TenantId);
                writer.WriteString("tool", binding.Tool);
                writer.WriteString("entity", binding.Entity);
                if (binding.Action is string action)
                {
                    writer.WriteString("action", action);
                }

                writer.WriteString("hash", binding.Hash);
                writer.WriteBoolean("descendants", binding.WithDescendants);
                writer.WriteStartArray("keys");
                foreach (string key in keys.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal))
                {
                    writer.WriteStringValue(key);
                }

                writer.WriteEndArray();
                writer.WriteNumber("exp", expiresAt.ToUnixTimeMilliseconds());
                writer.WriteString("nonce", WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(16)));
                writer.WriteEndObject();
            }

            byte[] protectedBytes = _protector.Protect(buffer.WrittenSpan.ToArray());
            return new IssuedConfirmation(WebEncoders.Base64UrlEncode(protectedBytes), expiresAt);
        }

        /// <summary>Judges a presented token against the call it came with, and uses it when it is valid.</summary>
        /// <param name="token">The token.</param>
        /// <param name="binding">The call it came with.</param>
        /// <returns>The judgement; a valid token is used by it, so the same token is refused here afterwards.</returns>
        public ConfirmationCheck Check(string token, ConfirmationBinding binding)
        {
            ArgumentNullException.ThrowIfNull(token);
            ArgumentNullException.ThrowIfNull(binding);
            if (Read(token) is not Payload payload)
            {
                return Refused(ConfirmationVerdict.Malformed);
            }

            // --- The binding, then the lifetime ---
            if (!payload.Binds(binding))
            {
                return Refused(ConfirmationVerdict.Mismatch);
            }

            DateTimeOffset now = _time.GetUtcNow();
            if (payload.ExpiresAt <= now)
            {
                return Refused(ConfirmationVerdict.Expired);
            }

            // --- Once per instance: room made by forgetting expired tokens, refused when none can be made ---
            if (_used.Count >= _capacity)
            {
                Forget(now);
                if (_used.Count >= _capacity)
                {
                    return Refused(ConfirmationVerdict.Exhausted);
                }
            }

            return _used.TryAdd(payload.Nonce, payload.ExpiresAt)
                ? new ConfirmationCheck(ConfirmationVerdict.Valid, payload.Keys)
                : Refused(ConfirmationVerdict.Replayed);
        }

        /// <summary>A refusal.</summary>
        /// <param name="verdict">Why.</param>
        /// <returns>The judgement.</returns>
        private static ConfirmationCheck Refused(ConfirmationVerdict verdict)
        {
            return new ConfirmationCheck(verdict, []);
        }

        /// <summary>Forgets the used tokens that expired, which no instance accepts any more.</summary>
        /// <param name="now">The time now.</param>
        private void Forget(DateTimeOffset now)
        {
            foreach (KeyValuePair<string, DateTimeOffset> used in _used)
            {
                if (used.Value <= now)
                {
                    _ = _used.TryRemove(used);
                }
            }
        }

        /// <summary>Reads a token's payload.</summary>
        /// <param name="token">The token.</param>
        /// <returns>The payload, or null when the token is not this deployment's or not of this layout.</returns>
        private Payload? Read(string token)
        {
            // --- Unprotected: a token another key ring, purpose or hand made fails here ---
            byte[] bytes;
            try
            {
                bytes = _protector.Unprotect(WebEncoders.Base64UrlDecode(token));
            }
            catch (Exception exception) when (exception is CryptographicException or FormatException)
            {
                return null;
            }

            // --- Parsed: every member present and of its type ---
            try
            {
                using var document = JsonDocument.Parse(bytes);
                JsonElement root = document.RootElement;
                return root.GetProperty("v").GetInt32() != PayloadVersion
                    ? null
                    : new Payload(
                        new ConfirmationBinding(
                            root.GetProperty("sub").GetString()!,
                            root.GetProperty("tenant").GetInt32(),
                            root.GetProperty("tool").GetString()!,
                            root.GetProperty("entity").GetString()!,
                            root.TryGetProperty("action", out JsonElement action) ? action.GetString() : null,
                            root.GetProperty("hash").GetString()!,
                            root.GetProperty("descendants").GetBoolean()),
                        [.. root.GetProperty("keys").EnumerateArray().Select(static key => key.GetString()!)],
                        DateTimeOffset.FromUnixTimeMilliseconds(root.GetProperty("exp").GetInt64()),
                        root.GetProperty("nonce").GetString()!);
            }
            catch (Exception exception) when (exception is JsonException or KeyNotFoundException or InvalidOperationException or FormatException or ArgumentOutOfRangeException)
            {
                return null;
            }
        }

        /// <summary>A token's payload.</summary>
        /// <param name="Binding">The call it confirms.</param>
        /// <param name="Keys">The warning keys it confirms.</param>
        /// <param name="ExpiresAt">When it stops confirming.</param>
        /// <param name="Nonce">What makes it unique, by which its use is remembered.</param>
        private sealed record Payload(ConfirmationBinding Binding, IReadOnlyList<string> Keys, DateTimeOffset ExpiresAt, string Nonce)
        {
            /// <summary>Whether the token binds a call: every member compared exactly.</summary>
            /// <param name="call">The call.</param>
            /// <returns>True when it does.</returns>
            public bool Binds(ConfirmationBinding call)
            {
                return string.Equals(Binding.Subject, call.Subject, StringComparison.Ordinal)
                    && Binding.TenantId == call.TenantId
                    && string.Equals(Binding.Tool, call.Tool, StringComparison.Ordinal)
                    && string.Equals(Binding.Entity, call.Entity, StringComparison.Ordinal)
                    && string.Equals(Binding.Action, call.Action, StringComparison.Ordinal)
                    && string.Equals(Binding.Hash, call.Hash, StringComparison.Ordinal)
                    && Binding.WithDescendants == call.WithDescendants;
            }
        }
    }
}
