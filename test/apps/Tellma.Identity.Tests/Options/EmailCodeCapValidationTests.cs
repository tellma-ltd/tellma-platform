// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using Tellma.Identity.Options;
using Tellma.Identity.Services.EmailCodes;

namespace Tellma.Identity.Tests.Options
{
    /// <summary>
    ///     The development affordance that raises the per-address sign-in code cap: accepted in
    ///     Development at or above the default, refused elsewhere, and applied by the code service
    ///     only when set.
    /// </summary>
    public sealed class EmailCodeCapValidationTests
    {
        private static readonly TellmaIdentityOptionsValidator Production = new(new FakeEnvironment(Environments.Production));
        private static readonly TellmaIdentityOptionsValidator Development = new(new FakeEnvironment(Environments.Development));
        private static readonly TellmaIdentityOptionsValidator Eager = new();

        [Fact]
        public void An_unset_cap_keeps_the_default_in_every_environment()
        {
            TellmaIdentityOptions options = With(cap: null);

            Assert.Equal(ValidateOptionsResult.Success, Production.Validate(null, options));
            Assert.Equal(ValidateOptionsResult.Success, Development.Validate(null, options));
            Assert.Equal(EmailCodeService.MaxCodesPerIpPerHour, EmailCodeService.CodesPerAddressPerHour(options));
        }

        [Fact]
        public void A_raised_cap_is_accepted_in_development_and_applied()
        {
            TellmaIdentityOptions options = With(cap: 100);

            Assert.Equal(ValidateOptionsResult.Success, Development.Validate(null, options));
            Assert.Equal(100, EmailCodeService.CodesPerAddressPerHour(options));
        }

        [Fact]
        public void A_raised_cap_outside_development_fails_start_up()
        {
            ValidateOptionsResult result = Production.Validate(null, With(cap: 100));

            Assert.True(result.Failed);
            Assert.Contains(result.Failures!, static f => f.StartsWith("TellmaIdentity:Development:MaxEmailCodesPerAddressPerHour is only permitted in the Development environment", StringComparison.Ordinal));
        }

        [Fact]
        public void The_eager_check_without_an_environment_leaves_the_environment_rule_to_start_up()
        {
            Assert.Equal(ValidateOptionsResult.Success, Eager.Validate(null, With(cap: 100)));
        }

        [Theory]
        [InlineData(0)]
        [InlineData(-1)]
        [InlineData(EmailCodeService.MaxCodesPerIpPerHour - 1)]
        public void A_cap_below_the_default_fails_even_in_development(int cap)
        {
            ValidateOptionsResult result = Development.Validate(null, With(cap));

            Assert.True(result.Failed);
            Assert.Contains(result.Failures!, static f => f.StartsWith("TellmaIdentity:Development:MaxEmailCodesPerAddressPerHour must be at least", StringComparison.Ordinal));
        }

        /// <summary>Options that pass every other check, with the given per-address cap.</summary>
        /// <param name="cap">The raised cap; null for none.</param>
        /// <returns>The options.</returns>
        private static TellmaIdentityOptions With(int? cap)
        {
            TellmaIdentityOptions options = new()
            {
                Issuer = new Uri("https://identity.example.com"),
                ConnectionString = "Server=.;Database=Id;Trusted_Connection=True",
            };
            options.Keys.Signing.Source = TellmaIdentityCertificateSourceKind.PfxFile;
            options.Keys.Signing.PfxFiles.Add(new TellmaIdentityPfxFileOptions { Path = "/etc/tellma/signing.pfx" });
            options.Keys.Encryption.Source = TellmaIdentityCertificateSourceKind.PfxFile;
            options.Keys.Encryption.PfxFiles.Add(new TellmaIdentityPfxFileOptions { Path = "/etc/tellma/encryption.pfx" });
            options.Development.MaxEmailCodesPerAddressPerHour = cap;
            return options;
        }

        /// <summary>A host environment exposing only its name.</summary>
        /// <param name="environmentName">The environment name.</param>
        private sealed class FakeEnvironment(string environmentName) : IHostEnvironment
        {
            /// <inheritdoc />
            public string EnvironmentName { get; set; } = environmentName;

            /// <inheritdoc />
            public string ApplicationName { get; set; } = "Tellma.Identity.Tests";

            /// <inheritdoc />
            public string ContentRootPath { get; set; } = string.Empty;

            /// <inheritdoc />
            public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
        }
    }
}
