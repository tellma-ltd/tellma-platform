// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using Tellma.Identity.Data;
using Tellma.Identity.Data.Entities;
using Tellma.Identity.IntegrationTests.Infrastructure;
using Tellma.Identity.Services.Audit;
using Tellma.Identity.Services.EmailCodes;

namespace Tellma.Identity.IntegrationTests.Api
{
    /// <summary>
    ///     The per-address cap on email codes as the code service applies it: ten codes an hour from
    ///     one address by default, and the development host's raised cap in its place when it sets
    ///     one. Against a real database, because the counters, the issued codes and the audit rows
    ///     are all the store's.
    /// </summary>
    /// <param name="fixture">The shared SQL Server.</param>
    [Collection(SqlServerCollectionDefinition.Name)]
    [Trait("Category", "Integration")]
    public sealed class EmailCodeAddressCapTests(SqlServerFixture fixture)
    {
        /// <summary>The address every request comes from.</summary>
        private const string Address = "203.0.113.7";

        /// <summary>The raised cap the development host sets.</summary>
        private const int RaisedCap = 12;

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>
        ///     With the cap raised to twelve, the eleventh and twelfth requests from one address issue
        ///     codes, and the thirteenth is suppressed and audited.
        /// </summary>
        /// <returns>A task that completes when the codes are checked.</returns>
        [Fact]
        public async Task A_raised_cap_issues_codes_past_ten_and_suppresses_the_request_past_it()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(
                fixture,
                "idcodecap",
                new Dictionary<string, string?>
                {
                    ["TellmaIdentity:Development:MaxEmailCodesPerAddressPerHour"] = RaisedCap.ToString(CultureInfo.InvariantCulture),
                });
            string[] users = await SeedUsersAsync(factory, 3);

            // --- Ten requests for addresses no user holds: each counts against the address, none issues ---
            await RequestUnknownAsync(factory, 10);

            // --- The eleventh and twelfth issue codes, which the default cap would have refused ---
            await RequestAsync(factory, users[0]);
            await RequestAsync(factory, users[1]);
            Assert.Equal(1, await CodesAsync(factory, users[0]));
            Assert.Equal(1, await CodesAsync(factory, users[1]));
            Assert.Equal(0, await SuppressionsAsync(factory));

            // --- The thirteenth is past the raised cap: no code, and the suppression is audited ---
            await RequestAsync(factory, users[2]);
            Assert.Equal(0, await CodesAsync(factory, users[2]));
            Assert.Equal(1, await SuppressionsAsync(factory));
        }

        /// <summary>
        ///     With no cap raised, the eleventh request from one address is suppressed and audited.
        /// </summary>
        /// <returns>A task that completes when the codes are checked.</returns>
        [Fact]
        public async Task Without_a_raised_cap_the_eleventh_request_from_an_address_is_suppressed()
        {
            using StandaloneFactory factory = DatabaseBackedFactory.CreateStandalone(fixture, "idcodedefault");
            string[] users = await SeedUsersAsync(factory, 1);

            await RequestUnknownAsync(factory, EmailCodeService.MaxCodesPerIpPerHour);
            await RequestAsync(factory, users[0]);

            Assert.Equal(0, await CodesAsync(factory, users[0]));
            Assert.Equal(1, await SuppressionsAsync(factory));
        }

        /// <summary>Stores active users, and returns their emails.</summary>
        /// <param name="factory">The host.</param>
        /// <param name="count">How many.</param>
        /// <returns>The users' emails.</returns>
        private static async Task<string[]> SeedUsersAsync(StandaloneFactory factory, int count)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            TellmaIdentityDbContext store = scope.ServiceProvider.GetRequiredService<TellmaIdentityDbContext>();
            string[] emails = [.. Enumerable.Range(1, count).Select(static index => string.Create(CultureInfo.InvariantCulture, $"capped{index}@example.com"))];
            foreach (string email in emails)
            {
                store.Set<TellmaIdentityUser>().Add(new TellmaIdentityUser
                {
                    Id = Guid.NewGuid().ToString("N"),
                    UserName = email,
                    NormalizedUserName = email.ToUpperInvariant(),
                    Email = email,
                    NormalizedEmail = email.ToUpperInvariant(),
                    EmailConfirmed = true,
                    LifecycleState = UserLifecycleState.Active,
                    CreatedUtc = DateTimeOffset.UtcNow,
                });
            }

            await store.SaveChangesAsync(Token);
            return emails;
        }

        /// <summary>Requests codes for addresses no user holds, from the test's address.</summary>
        /// <param name="factory">The host.</param>
        /// <param name="count">How many requests.</param>
        /// <returns>A task that completes when every request is handled.</returns>
        private static async Task RequestUnknownAsync(StandaloneFactory factory, int count)
        {
            for (int index = 0; index < count; index++)
            {
                await RequestAsync(factory, string.Create(CultureInfo.InvariantCulture, $"nobody{index}@example.com"));
            }
        }

        /// <summary>Requests a sign-in code for an email from the test's address, in a scope of its own as a request would.</summary>
        /// <param name="factory">The host.</param>
        /// <param name="email">The email.</param>
        /// <returns>A task that completes when the request is handled.</returns>
        private static async Task RequestAsync(StandaloneFactory factory, string email)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            IEmailCodeService codes = scope.ServiceProvider.GetRequiredService<IEmailCodeService>();
            await codes.RequestCodeAsync(email, SingleUseCodePurpose.SignIn, "flow-binding", Address, Token);
        }

        /// <summary>Counts the sign-in codes issued to a user.</summary>
        /// <param name="factory">The host.</param>
        /// <param name="email">The user's email.</param>
        /// <returns>The count.</returns>
        private static async Task<int> CodesAsync(StandaloneFactory factory, string email)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            TellmaIdentityDbContext store = scope.ServiceProvider.GetRequiredService<TellmaIdentityDbContext>();
            string userId = await store.Set<TellmaIdentityUser>().Where(user => user.Email == email).Select(static user => user.Id).SingleAsync(Token);
            return await store.Set<SingleUseCode>().CountAsync(code => code.UserId == userId && code.Purpose == SingleUseCodePurpose.SignIn, Token);
        }

        /// <summary>Counts the audited suppressions of the test's address.</summary>
        /// <param name="factory">The host.</param>
        /// <returns>The count.</returns>
        private static async Task<int> SuppressionsAsync(StandaloneFactory factory)
        {
            using IServiceScope scope = factory.Services.CreateScope();
            TellmaIdentityDbContext store = scope.ServiceProvider.GetRequiredService<TellmaIdentityDbContext>();
            return await store.Set<AuditEvent>().CountAsync(
                static entry => entry.Action == AuditActions.EmailCodeRateLimited && entry.IpAddress == Address,
                Token);
        }
    }
}
