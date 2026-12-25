// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using System.Text.Json;
using Tellma.Core.Mcp.Confirmations;

namespace Tellma.Core.Mcp.Tests.Confirmations
{
    /// <summary>
    ///     The confirmation tokens: bound to every member of the call they confirm, refused once
    ///     expired, honoured once per instance while another instance over the same key ring honours
    ///     them once more, refused when hand made or from another ring, and carrying the warning keys
    ///     they were issued for.
    /// </summary>
    public sealed class McpConfirmationsTests
    {
        /// <summary>The call every case confirms, unless it changes one member.</summary>
        private static readonly ConfirmationBinding Call = new(
            "sub-1",
            1,
            McpToolNames.Delete,
            "gl.Center",
            null,
            ConfirmationHashes.Of([3, 1, 2], null),
            false);

        /// <summary>The clock the tokens are issued and checked under.</summary>
        private readonly FakeTimeProvider _time = new(new DateTimeOffset(2026, 12, 1, 9, 0, 0, TimeSpan.Zero));

        /// <summary>The key ring the instances share.</summary>
        private readonly EphemeralDataProtectionProvider _ring = new();

        [Fact]
        public void A_token_confirms_the_call_it_was_issued_for_once()
        {
            McpConfirmations confirmations = Instance();
            IssuedConfirmation issued = confirmations.Issue(Call, []);

            Assert.Equal(_time.GetUtcNow() + TimeSpan.FromMinutes(5), issued.ExpiresAt);
            Assert.Equal(ConfirmationVerdict.Valid, confirmations.Check(issued.Token, Call).Verdict);

            // --- The same token again, on the same instance ---
            ConfirmationCheck replayed = confirmations.Check(issued.Token, Call);
            Assert.Equal(ConfirmationVerdict.Replayed, replayed.Verdict);
            Assert.Equal("used", replayed.Reason);
        }

        [Fact]
        public void A_token_is_refused_for_a_call_that_differs_in_any_member()
        {
            McpConfirmations confirmations = Instance();
            ConfirmationBinding[] others =
            [
                Call with { Subject = "sub-2" },
                Call with { TenantId = 2 },
                Call with { Tool = McpToolNames.Action },
                Call with { Entity = "gl.Unit" },
                Call with { Action = "deactivate" },
                Call with { Hash = ConfirmationHashes.Of([1, 2], null) },
                Call with { WithDescendants = true },
            ];

            foreach (ConfirmationBinding other in others)
            {
                IssuedConfirmation issued = confirmations.Issue(Call, []);
                ConfirmationCheck check = confirmations.Check(issued.Token, other);

                Assert.Equal(ConfirmationVerdict.Mismatch, check.Verdict);
                Assert.Equal("mismatch", check.Reason);

                // A refused token is not spent: the call it was issued for still takes it.
                Assert.True(confirmations.Check(issued.Token, Call).IsValid);
            }
        }

        [Fact]
        public void A_token_expires_with_its_lifetime()
        {
            McpConfirmations confirmations = Instance();
            IssuedConfirmation early = confirmations.Issue(Call, []);
            IssuedConfirmation late = confirmations.Issue(Call, []);

            _time.Advance(TimeSpan.FromMinutes(5) - TimeSpan.FromSeconds(1));
            Assert.True(confirmations.Check(early.Token, Call).IsValid);

            _time.Advance(TimeSpan.FromSeconds(1));
            ConfirmationCheck expired = confirmations.Check(late.Token, Call);
            Assert.Equal(ConfirmationVerdict.Expired, expired.Verdict);
            Assert.Equal("expired", expired.Reason);
        }

        [Fact]
        public void A_token_of_another_call_is_a_mismatch_even_once_expired_or_used()
        {
            // A call that needs no preview is refused for a mismatch alone, so a changed call must not
            // pass for one whose token merely expired or was used.
            McpConfirmations confirmations = Instance();
            ConfirmationBinding changed = Call with { Hash = ConfirmationHashes.Of([1, 2], null) };
            IssuedConfirmation used = confirmations.Issue(Call, []);
            IssuedConfirmation expired = confirmations.Issue(Call, []);

            // --- Used by its own call ---
            Assert.True(confirmations.Check(used.Token, Call).IsValid);
            Assert.Equal(ConfirmationVerdict.Mismatch, confirmations.Check(used.Token, changed).Verdict);

            // --- Past its lifetime ---
            _time.Advance(TimeSpan.FromMinutes(5));
            Assert.Equal(ConfirmationVerdict.Mismatch, confirmations.Check(expired.Token, changed).Verdict);
            Assert.Equal(ConfirmationVerdict.Expired, confirmations.Check(expired.Token, Call).Verdict);
        }

        [Fact]
        public void Another_instance_over_the_same_ring_honours_a_token_once_more()
        {
            McpConfirmations first = Instance();
            McpConfirmations second = Instance();
            IssuedConfirmation issued = first.Issue(Call, []);

            Assert.True(first.Check(issued.Token, Call).IsValid);
            Assert.True(second.Check(issued.Token, Call).IsValid);
            Assert.Equal(ConfirmationVerdict.Replayed, second.Check(issued.Token, Call).Verdict);
        }

        [Theory]
        [InlineData("")]
        [InlineData("not-a-token")]
        [InlineData("eyJ2IjoxfQ")]
        public void A_hand_made_token_is_malformed(string token)
        {
            ConfirmationCheck check = Instance().Check(token, Call);

            Assert.Equal(ConfirmationVerdict.Malformed, check.Verdict);
            Assert.Equal("malformed", check.Reason);
        }

        [Fact]
        public void A_token_from_another_key_ring_is_malformed()
        {
            McpConfirmations foreign = new(new EphemeralDataProtectionProvider(), _time, Options.Create(new McpOptions()));
            IssuedConfirmation issued = foreign.Issue(Call, []);

            Assert.Equal(ConfirmationVerdict.Malformed, Instance().Check(issued.Token, Call).Verdict);
        }

        [Fact]
        public void A_full_registry_forgets_expired_tokens_and_refuses_when_none_expired()
        {
            McpConfirmations confirmations = new(_ring, _time, Options.Create(new McpOptions()), capacity: 1);
            Assert.True(confirmations.Check(confirmations.Issue(Call, []).Token, Call).IsValid);

            // --- Full of a live token: refused, without spending the new one ---
            IssuedConfirmation waiting = confirmations.Issue(Call, []);
            ConfirmationCheck exhausted = confirmations.Check(waiting.Token, Call);
            Assert.Equal(ConfirmationVerdict.Exhausted, exhausted.Verdict);
            Assert.Equal("unavailable", exhausted.Reason);

            // --- Once the first has expired, its room is made again ---
            _time.Advance(TimeSpan.FromMinutes(5));
            IssuedConfirmation fresh = confirmations.Issue(Call, []);
            Assert.True(confirmations.Check(fresh.Token, Call).IsValid);
        }

        [Fact]
        public void A_valid_token_carries_the_warning_keys_it_was_issued_for_once_each_in_order()
        {
            McpConfirmations confirmations = Instance();
            IssuedConfirmation issued = confirmations.Issue(Call, ["Zeta_Warning", "Alpha_Warning", "Zeta_Warning"]);

            ConfirmationCheck check = confirmations.Check(issued.Token, Call);

            Assert.Equal(["Alpha_Warning", "Zeta_Warning"], check.Keys);
            Assert.Empty(confirmations.Check(issued.Token, Call).Keys);
        }

        [Fact]
        public void The_hash_ignores_the_order_of_ids_and_members_but_not_their_values()
        {
            using var first = JsonDocument.Parse("""{"b":[1,2],"a":{"y":"x","x":1.50}}""");
            using var reordered = JsonDocument.Parse("""{"a":{"x":1.50,"y":"x"},"b":[1,2]}""");
            using var changed = JsonDocument.Parse("""{"a":{"x":1.5,"y":"x"},"b":[1,2]}""");
            using var swapped = JsonDocument.Parse("""{"a":{"x":1.50,"y":"x"},"b":[2,1]}""");

            Assert.Equal(ConfirmationHashes.Of([3, 1, 2], first.RootElement), ConfirmationHashes.Of([1, 2, 3], reordered.RootElement));
            Assert.NotEqual(ConfirmationHashes.Of([1, 2, 3], first.RootElement), ConfirmationHashes.Of([1, 2, 3], changed.RootElement));
            Assert.NotEqual(ConfirmationHashes.Of([1, 2, 3], first.RootElement), ConfirmationHashes.Of([1, 2, 3], swapped.RootElement));
            Assert.NotEqual(ConfirmationHashes.Of([1, 2, 3], first.RootElement), ConfirmationHashes.Of([1, 2, 3], null));
            Assert.NotEqual(ConfirmationHashes.Of([1, 2], null), ConfirmationHashes.Of([1, 2, 3], null));
            Assert.Equal(/*lang=json,strict*/ """{"a":{"x":1.50,"y":"x"},"b":[1,2]}""", ConfirmationHashes.Canonical(first.RootElement));
        }

        /// <summary>An instance over the shared ring and clock, with the default lifetime.</summary>
        /// <returns>The instance.</returns>
        private McpConfirmations Instance()
        {
            return new McpConfirmations(_ring, _time, Options.Create(new McpOptions()));
        }
    }
}
