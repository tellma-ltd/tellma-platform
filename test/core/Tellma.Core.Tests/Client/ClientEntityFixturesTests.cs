// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Client;
using Tellma.Core.Client;
using Tellma.Core.Tests.Infrastructure;
using Tellma.Module.Gl;

namespace Tellma.Core.Tests.Client
{
    /// <summary>
    ///     The client's fixtures of the entity model, which its type tests compile against: the
    ///     Entities chunk, the Core chunk's summaries and the declarations the test model writes,
    ///     and the declarations the platform alone writes, which core's sources compile against. The
    ///     client's test metadata takes the platform's entities and enums from the test model's
    ///     fixtures, so the suite also checks that the test model writes them as the platform alone
    ///     does. The general ledger module's own fixture, in its client package's testing entry point, holds
    ///     what the platform writes for it beside the platform, for the client specs whose center is the
    ///     module's.
    /// </summary>
    /// <remarks>
    ///     A fixture that no longer matches fails with the difference. After an intended change, run
    ///     the suite once with <c>TELLMA_UPDATE_GOLDENS=1</c>: the run rewrites the fixtures and fails
    ///     on purpose, and the next run passes once the diff is reviewed.
    /// </remarks>
    public sealed class ClientEntityFixturesTests(ClientEntityModelComposition composition) : IClassFixture<ClientEntityModelComposition>
    {
        private const string UpdateVariable = "TELLMA_UPDATE_GOLDENS";

        /// <summary>The fixtures' JSON layout: indented by two spaces, line feeds, readable text.</summary>
        private static readonly JsonSerializerOptions Indented = new()
        {
            WriteIndented = true,
            NewLine = "\n",
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        };

        [Fact]
        public void The_entities_chunk_fixture_is_what_the_test_model_writes()
        {
            JsonObject chunk = new()
            {
                ["entities"] = Node(ClientMetadataChunk.Entities, EntityClientAssetContributor.EntitiesSection),
                ["enums"] = Node(ClientMetadataChunk.Entities, EntityClientAssetContributor.EnumsSection),
            };

            Golden("client/projects/core/tellma-core-testing/fixtures/entity-model/entities-chunk.json", chunk.ToJsonString(Indented) + "\n");
        }

        [Fact]
        public void The_summaries_fixture_is_what_the_test_model_writes()
        {
            JsonNode summaries = Node(ClientMetadataChunk.Core, EntityClientAssetContributor.EntitiesSection);

            Golden("client/projects/core/tellma-core-testing/fixtures/entity-model/core-entities.json", summaries.ToJsonString(Indented) + "\n");
        }

        [Fact]
        public void The_declarations_fixture_is_what_the_test_model_writes()
        {
            // Kept as text: a declaration file under the client workspace that augments @tellma/core
            // would join every program its tools build over the workspace.
            Golden("client/tools/tests/fixtures/entity-model/tellma-entities.d.ts.txt", composition.Declarations);
        }

        [Fact]
        public void The_platform_declarations_fixture_is_what_the_platform_alone_writes()
        {
            // The platform with no feature of its own: core's entities alone, the closed interfaces a
            // distribution's emitted declarations give them. The client's emitted-types typecheck
            // compiles core's sources against this text, so code that holds only while those rows
            // are open JSON objects fails in core's own gates rather than in a distribution's build.
            using ServiceProvider services = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);
            ClientAssetContext context = ClientEntityModelComposition.Contribute(services);
            string declarations = context.Files.Single(static file => file.RelativePath == EntityTypesWriter.FileName).Content;

            Golden("client/tools/typecheck/fixtures/tellma-entities.d.ts.txt", declarations);
        }

        [Fact]
        public void The_gl_fixture_is_what_the_platform_and_the_gl_module_write()
        {
            // The real general ledger module beside the platform, with no test feature: the client
            // specs of the module and of a distribution that patches its centers read the module's
            // entities and enums from this fixture, so they never lean on the test model's own tree.
            using ServiceProvider services = TestComposition.Compose(static tellma => _ = tellma.AddFeature<GlFeature>()).BuildServiceProvider(validateScopes: true);
            ClientAssetContext context = ClientEntityModelComposition.Contribute(services);
            JsonObject gl = new()
            {
                ["summaries"] = Gl(context, ClientMetadataChunk.Core, EntityClientAssetContributor.EntitiesSection),
                ["entities"] = Gl(context, ClientMetadataChunk.Entities, EntityClientAssetContributor.EntitiesSection),
                ["enums"] = Gl(context, ClientMetadataChunk.Entities, EntityClientAssetContributor.EnumsSection),
            };

            Assert.NotEmpty(gl["entities"]!.AsArray());
            Golden("client/projects/module/tellma-module-gl/testing/fixtures/gl-entities.json", gl.ToJsonString(Indented) + "\n");
        }

        [Fact]
        public void The_test_model_writes_the_platform_entities_as_the_platform_alone_writes_them()
        {
            // The client's test metadata takes its core entities and enums from the test model's
            // fixtures. They are the platform's own only while the test model's features leave
            // them as the platform alone writes them, so each section's core items must match.
            using ServiceProvider services = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);
            ClientAssetContext platform = ClientEntityModelComposition.Contribute(services);
            (ClientMetadataChunk Chunk, string Name)[] sections =
            [
                (ClientMetadataChunk.Core, EntityClientAssetContributor.EntitiesSection),
                (ClientMetadataChunk.Entities, EntityClientAssetContributor.EntitiesSection),
                (ClientMetadataChunk.Entities, EntityClientAssetContributor.EnumsSection),
            ];

            foreach ((ClientMetadataChunk chunk, string name) in sections)
            {
                JsonArray alone = JsonNode.Parse(ClientEntityModelComposition.Section(platform, chunk, name).Span)!.AsArray();
                JsonArray model = Node(chunk, name).AsArray();
                JsonArray core = [.. model.Where(static item => item!["name"]!.GetValue<string>().StartsWith("core.", StringComparison.Ordinal)).Select(static item => item!.DeepClone())];

                Assert.NotEmpty(alone);
                Assert.Equal(alone.ToJsonString(Indented), core.ToJsonString(Indented));
            }
        }

        /// <summary>A section of the test model, parsed.</summary>
        /// <param name="chunk">The section's chunk.</param>
        /// <param name="name">The section's name.</param>
        /// <returns>The section.</returns>
        private JsonNode Node(ClientMetadataChunk chunk, string name)
        {
            return JsonNode.Parse(ClientEntityModelComposition.Section(composition.Context, chunk, name).Span)!;
        }

        /// <summary>The general ledger module's items of a section a composition wrote: those named under <c>gl.</c>.</summary>
        /// <param name="context">What the entity contributor wrote.</param>
        /// <param name="chunk">The section's chunk.</param>
        /// <param name="name">The section's name.</param>
        /// <returns>The items, in the section's order.</returns>
        private static JsonArray Gl(ClientAssetContext context, ClientMetadataChunk chunk, string name)
        {
            JsonArray section = JsonNode.Parse(ClientEntityModelComposition.Section(context, chunk, name).Span)!.AsArray();
            return [.. section.Where(static item => item!["name"]!.GetValue<string>().StartsWith("gl.", StringComparison.Ordinal)).Select(static item => item!.DeepClone())];
        }

        /// <summary>Compares a rendering with its fixture, or rewrites the fixture when asked to.</summary>
        /// <param name="relativePath">The fixture's path from the repository's root.</param>
        /// <param name="rendered">The rendering.</param>
        private static void Golden(string relativePath, string rendered)
        {
            string path = Path.Combine(RepositoryRoot(), relativePath);
            if (Environment.GetEnvironmentVariable(UpdateVariable) == "1")
            {
                _ = Directory.CreateDirectory(Path.GetDirectoryName(path)!);
                File.WriteAllText(path, rendered, new UTF8Encoding(false));
                Assert.Fail("The entity model fixture " + relativePath + " was rewritten; review the diff and run again without " + UpdateVariable + " set.");
            }

            Assert.True(File.Exists(path), "No entity model fixture " + relativePath + ". Set " + UpdateVariable + " to record one.");
            Assert.Equal(File.ReadAllText(path).ReplaceLineEndings("\n"), rendered);
        }

        /// <summary>The repository's root, four directories above this source file.</summary>
        /// <param name="here">This file's path, supplied by the compiler.</param>
        /// <returns>The directory.</returns>
        private static string RepositoryRoot([CallerFilePath] string here = "")
        {
            return Path.GetFullPath(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "..", ".."));
        }
    }
}
