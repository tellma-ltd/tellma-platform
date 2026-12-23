// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using OpenIddict.Abstractions;
using System.Text.Json;
using Tellma.Identity.Services;
using Tellma.Identity.Services.AuthenticationPolicy;
using Tellma.Identity.Tests.Provisioning;

namespace Tellma.Identity.Tests.PolicyEngine
{
    /// <summary>
    ///     The resources a permanent authorization covers: a grant is covered only when every
    ///     resource it names was recorded, compared ordinally, so remembered consent for one place
    ///     never answers for another, and a malformed record covers nothing.
    /// </summary>
    public sealed class AuthorizationResourcesTests : IAsyncLifetime
    {
        private const string Origin = "https://acme.example.com";
        private const string Tenant17 = Origin + "/17/mcp";
        private const string Tenant18 = Origin + "/18/mcp";

        /// <summary>The reading of a store that never retired an origin.</summary>
        private OriginRetirements _none = null!;

        [Fact]
        public void A_recorded_set_covers_its_own_resources_and_any_subset()
        {
            Dictionary<string, JsonElement> properties = Recorded(Tenant17, Origin);

            Assert.True(AuthorizationResources.Covers(properties, [Tenant17], _none));
            Assert.True(AuthorizationResources.Covers(properties, [Origin, Tenant17], _none));
            Assert.True(AuthorizationResources.Covers(properties, [], _none));
        }

        [Theory]
        [InlineData(Tenant18)]
        [InlineData("https://globex.example.com")]
        [InlineData("https://ACME.example.com/17/mcp")]
        [InlineData(Tenant17 + "/")]
        public void A_recorded_set_covers_no_other_place(string resource)
        {
            Assert.False(AuthorizationResources.Covers(Recorded(Tenant17), [resource], _none));
            Assert.False(AuthorizationResources.Covers(Recorded(Tenant17), [Tenant17, resource], _none));
        }

        [Fact]
        public void An_authorization_without_a_record_covers_only_a_grant_that_names_nothing()
        {
            Dictionary<string, JsonElement> properties = [];

            Assert.True(AuthorizationResources.Covers(properties, [], _none));
            Assert.False(AuthorizationResources.Covers(properties, [Origin], _none));
        }

        [Fact]
        public void A_malformed_record_covers_nothing_it_does_not_spell_out()
        {
            Dictionary<string, JsonElement> notAnArray = new()
            {
                [AuthorizationResources.Property] = JsonSerializer.SerializeToElement(Origin),
            };
            Dictionary<string, JsonElement> mixed = new()
            {
                [AuthorizationResources.Property] = JsonSerializer.SerializeToElement<object?[]>([Tenant17, 17, null, ""]),
            };

            Assert.False(AuthorizationResources.Covers(notAnArray, [Origin], _none));
            Assert.Equal([Tenant17], AuthorizationResources.Read(mixed));
        }

        [Fact]
        public void The_record_is_written_distinct_and_in_ordinal_order()
        {
            Dictionary<string, JsonElement> properties = [];
            AuthorizationResources.Write(properties, [Tenant18, Origin, Tenant18, Tenant17], _none);

            Assert.Equal(
                JsonSerializer.Serialize<string[]>([Origin, Tenant17, Tenant18]),
                properties[AuthorizationResources.Property].GetRawText());
        }

        [Fact]
        public async Task Consent_given_before_an_origin_was_retired_does_not_come_back_with_the_origin()
        {
            const string Globex = "https://globex.example.com";
            Dictionary<string, JsonElement> before = [];
            AuthorizationResources.Write(before, [Origin, Tenant17, Globex], await RetirementsAsync([Origin, Globex]));

            // --- Out of use: the origin and its tenant are not covered, the other origin is ---
            OriginRetirements retired = await RetirementsAsync([Globex], Origin);
            Assert.Equal([Globex], AuthorizationResources.Read(before, retired));
            Assert.True(AuthorizationResources.Covers(before, [Globex], retired));
            Assert.False(AuthorizationResources.Covers(before, [Tenant17], retired));

            // --- Used again: still not, until consent is recorded anew ---
            OriginRetirements usedAgain = await RetirementsAsync([Origin, Globex], Origin);
            Assert.False(AuthorizationResources.Covers(before, [Origin], usedAgain));
            Dictionary<string, JsonElement> after = [];
            AuthorizationResources.Write(after, [Origin], usedAgain);
            Assert.True(AuthorizationResources.Covers(after, [Origin], usedAgain));

            // --- A record that carries no number is older than every retirement ---
            Assert.True(after.Remove(AuthorizationResources.SequenceProperty));
            Assert.False(AuthorizationResources.Covers(after, [Origin], usedAgain));
        }

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            _none = await RetirementsAsync([]);
        }

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return ValueTask.CompletedTask;
        }

        /// <summary>A store's reading with these active origins and these retirements, in order.</summary>
        private static async Task<OriginRetirements> RetirementsAsync(string[] active, params string[] retired)
        {
            using ServiceProvider services = new ServiceCollection().AddInMemoryOpenIddict().BuildServiceProvider();
            using IServiceScope scope = services.CreateScope();
            IOpenIddictScopeManager scopes = scope.ServiceProvider.GetRequiredService<IOpenIddictScopeManager>();
            OpenIddictScopeDescriptor descriptor = new() { Name = TellmaIdentityConstants.ApiScope };
            descriptor.Resources.UnionWith(active);
            foreach (string origin in retired)
            {
                OriginRetirements.Record(descriptor.Properties, origin);
            }

            await scopes.CreateAsync(descriptor, TestContext.Current.CancellationToken);
            return await OriginRetirements.ReadAsync(scopes, TestContext.Current.CancellationToken);
        }

        /// <summary>A properties bag recording the given resources.</summary>
        private Dictionary<string, JsonElement> Recorded(params string[] resources)
        {
            Dictionary<string, JsonElement> properties = [];
            AuthorizationResources.Write(properties, resources, _none);
            return properties;
        }
    }
}
