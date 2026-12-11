// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Net;
using System.Text;
using System.Text.Json;
using Tellma.Core.AspNetCore.Surfaces;
using Tellma.Testing.WebHost;

namespace Tellma.Core.AspNetCore.Tests.Surfaces
{
    /// <summary>
    ///     The SPA's hosting over a build's manifest, as <c>dotnet run</c> serves an app built beside
    ///     it: the app's files are on disk but not in the manifest, so ASP.NET Core's development
    ///     handler serves them. The shell it serves carries the same security headers as a publish's,
    ///     so a service worker that caches the shell from it keeps the content security policy.
    /// </summary>
    public sealed class SpaHostingBuildManifestTests(SpaHostingBuildManifestTests.Host fixture) : IClassFixture<SpaHostingBuildManifestTests.Host>
    {
        /// <summary>The hashed script on disk.</summary>
        private const string Script = "main-ABCD2345.js";

        [Fact]
        public async Task The_shell_fetched_as_a_file_carries_the_security_headers()
        {
            // As the service worker fetches it to cache: a plain request, not a navigation.
            using HttpRequestMessage request = new(HttpMethod.Get, "/" + SpaHosting.IndexFile);
            request.Headers.Add("Sec-Fetch-Mode", "same-origin");
            using HttpResponseMessage response = await fixture.Test.Client.SendAsync(request, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            SpaHostingTests.AssertIndex(response, await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        }

        [Fact]
        public async Task A_navigation_the_SPA_owns_gets_the_shell_with_the_security_headers()
        {
            using HttpRequestMessage request = new(HttpMethod.Get, "/1/documents/7");
            request.Headers.Add("Sec-Fetch-Mode", "navigate");
            request.Headers.Add("Accept", "text/html");
            using HttpResponseMessage response = await fixture.Test.Client.SendAsync(request, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            SpaHostingTests.AssertIndex(response, await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        }

        [Fact]
        public async Task Another_file_from_disk_carries_no_policy()
        {
            using HttpResponseMessage response = await fixture.Test.Client.GetAsync("/" + Script, TestContext.Current.CancellationToken);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("console.log(1);", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
            Assert.False(response.Headers.Contains("Content-Security-Policy"));
        }

        /// <summary>One host for the suite, over an app on disk that a build's manifest does not list.</summary>
        public sealed class Host : IAsyncLifetime
        {
            private readonly string _root = Path.Combine(Path.GetTempPath(), "tellma-spa-build-" + Guid.NewGuid().ToString("N"));
            private TellmaTestHost? _host;

            /// <summary>The started host.</summary>
            internal TellmaTestHost Test => _host ?? throw new InvalidOperationException("The host has not started.");

            /// <inheritdoc />
            public async ValueTask InitializeAsync()
            {
                // --- The app on disk: its shell and a script ---
                string webRoot = Path.Combine(_root, "wwwroot");
                _ = Directory.CreateDirectory(webRoot);
                await File.WriteAllTextAsync(Path.Combine(webRoot, SpaHosting.IndexFile), SpaHostingTests.IndexText, new UTF8Encoding(false), TestContext.Current.CancellationToken);
                await File.WriteAllTextAsync(Path.Combine(webRoot, Script), "console.log(1);", new UTF8Encoding(false), TestContext.Current.CancellationToken);

                // --- A build's manifest that lists none of them, as the web host's own build writes it ---
                string manifest = Path.Combine(_root, "spa.staticwebassets.endpoints.json");
                await File.WriteAllTextAsync(
                    manifest,
                    JsonSerializer.Serialize(new { Version = 1, ManifestType = "Build", Endpoints = Array.Empty<object>() }),
                    TestContext.Current.CancellationToken);

                _host = await TellmaTestHost.StartAsync(options =>
                {
                    options.WebRoot = webRoot;
                    options.ManifestPath = manifest;
                });
            }

            /// <inheritdoc />
            public async ValueTask DisposeAsync()
            {
                if (_host is not null)
                {
                    await _host.DisposeAsync();
                }

                Directory.Delete(_root, recursive: true);
            }
        }
    }
}
