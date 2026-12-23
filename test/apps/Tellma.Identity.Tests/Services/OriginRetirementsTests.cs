// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using OpenIddict.Abstractions;
using System.Security.Claims;
using System.Text.Json;
using Tellma.Identity.Services;
using Tellma.Identity.Services.AuthenticationPolicy;
using Tellma.Identity.Tests.Provisioning;

namespace Tellma.Identity.Tests.Services
{
    /// <summary>
    ///     The record of retired origins: a grant covers a resource only when its origin was not
    ///     retired after the grant was made and is in use now, whatever became of the origin between.
    /// </summary>
    public sealed class OriginRetirementsTests : IDisposable
    {
        private const string Moved = "https://acme.example.com";
        private const string Other = "https://globex.example.com";

        private readonly ServiceProvider _services = new ServiceCollection().AddInMemoryOpenIddict().BuildServiceProvider();

        [Fact]
        public async Task A_store_that_retired_nothing_refuses_nothing()
        {
            Assert.False((await ReadAsync()).IsRetired(Moved, 0));

            await StoreAsync([Moved]);
            OriginRetirements retirements = await ReadAsync();

            Assert.Equal(0, retirements.Current);
            Assert.Null(retirements.FindRetired([Moved, Moved + "/17/mcp", Other, "urn:tellma:identity"], 0));
        }

        [Fact]
        public async Task A_retired_origin_and_its_tenants_are_refused_to_every_grant_while_it_is_out_of_use()
        {
            await StoreAsync([Other], Moved);
            OriginRetirements retirements = await ReadAsync();

            Assert.Equal(1, retirements.Current);
            foreach (long sequence in (long[])[0, 1, 2])
            {
                Assert.True(retirements.IsRetired(Moved, sequence));
                Assert.True(retirements.IsRetired(Moved + "/17/mcp", sequence));
                Assert.Equal(Moved + "/17/mcp", retirements.FindRetired([Other, Moved + "/17/mcp"], sequence));
            }

            // Everything else stands: another origin, its tenants, a platform audience, and an
            // address that only looks like the retired one.
            Assert.Null(retirements.FindRetired([Other, Other + "/17/mcp", "urn:tellma:identity", Moved + ".evil.example"], 0));
        }

        [Fact]
        public async Task An_origin_used_again_is_granted_only_to_a_grant_made_after_its_last_retirement()
        {
            // Retired, used again, and retired and used again once more, with another between.
            await StoreAsync([Moved, Other], Moved, Other, Moved);
            OriginRetirements retirements = await ReadAsync();

            Assert.Equal(3, retirements.Current);
            Assert.True(retirements.IsRetired(Moved, 0));
            Assert.True(retirements.IsRetired(Moved, 2));
            Assert.False(retirements.IsRetired(Moved, 3));
            Assert.True(retirements.IsRetired(Other, 1));
            Assert.False(retirements.IsRetired(Other, 2));
        }

        [Fact]
        public async Task A_grant_carries_the_number_it_was_stamped_with_and_counts_as_the_oldest_without_one()
        {
            await StoreAsync([Other], Moved);
            ClaimsPrincipal principal = new(new ClaimsIdentity("test"));
            Assert.Equal(0, OriginRetirements.SequenceOf(principal));

            (await ReadAsync()).Stamp(principal);
            Assert.Equal(1, OriginRetirements.SequenceOf(principal));

            // The claim is the server's own: it goes into no token.
            Assert.Empty(TellmaClaimDestinations.Resolve(principal.FindFirst(TellmaClaims.OriginSequence)!));

            foreach (string malformed in (string[])["", "-1", "1.5", "soon"])
            {
                principal.SetClaim(TellmaClaims.OriginSequence, malformed);
                Assert.Equal(0, OriginRetirements.SequenceOf(principal));
            }
        }

        [Theory]
        [InlineData("null")]
        [InlineData("[]")]
        [InlineData(/*lang=json,strict*/ """{"https://acme.example.com":"1"}""")]
        public async Task A_malformed_record_is_an_error_and_never_read_as_nothing_retired(string record)
        {
            using var document = JsonDocument.Parse(record);
            using (IServiceScope scope = _services.CreateScope())
            {
                await scope.ServiceProvider.GetRequiredService<IOpenIddictScopeManager>().CreateAsync(
                    new OpenIddictScopeDescriptor
                    {
                        Name = TellmaIdentityConstants.ApiScope,
                        Properties = { [OriginRetirements.Property] = document.RootElement.Clone() },
                    },
                    TestContext.Current.CancellationToken);
            }

            await Assert.ThrowsAnyAsync<JsonException>(ReadAsync);
        }

        /// <inheritdoc />
        public void Dispose()
        {
            _services.Dispose();
        }

        /// <summary>Stores the distribution API scope with its active origins and the retirements recorded, in order.</summary>
        private async Task StoreAsync(string[] active, params string[] retired)
        {
            OpenIddictScopeDescriptor descriptor = new() { Name = TellmaIdentityConstants.ApiScope };
            descriptor.Resources.UnionWith(active);
            foreach (string origin in retired)
            {
                OriginRetirements.Record(descriptor.Properties, origin);
            }

            using IServiceScope scope = _services.CreateScope();
            await scope.ServiceProvider.GetRequiredService<IOpenIddictScopeManager>()
                .CreateAsync(descriptor, TestContext.Current.CancellationToken);
        }

        /// <summary>Reads the record in a scope of its own, as a request would.</summary>
        private async Task<OriginRetirements> ReadAsync()
        {
            using IServiceScope scope = _services.CreateScope();
            return await OriginRetirements.ReadAsync(
                scope.ServiceProvider.GetRequiredService<IOpenIddictScopeManager>(), TestContext.Current.CancellationToken);
        }
    }
}
