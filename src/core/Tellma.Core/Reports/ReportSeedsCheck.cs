// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Composition;
using Tellma.Core.Composition.Checks;
using Tellma.Core.Localization;

namespace Tellma.Core.Reports
{
    // Spec 0033 §13 leaves a seed's document to its step's save, whose validator would refuse a bad
    // one in every tenant at the migrator's run. The gate judges it first, once the model exists:
    // the document is validated against the schema of every multilingual shape a tenant can have, and
    // every key the seed and its document name is declared by a composed string resource, so a seed
    // that would fail its step, or show a raw key, fails startup instead.
    /// <summary>
    ///     <c>core.report-seeds</c>: every standard report's document validates over its root and kind
    ///     in every multilingual shape, and its title key, description key and documents' label keys
    ///     are declared string resources.
    /// </summary>
    /// <param name="record">The realised composition, which lists the seeds.</param>
    internal sealed class ReportSeedsCheck(TellmaCompositionRecord record) : IStartupCheck
    {
        /// <summary>The property of a definition document that names a string resource key.</summary>
        private const string LabelKeyProperty = "labelKey";

        /// <inheritdoc />
        public string Name => CoreCheckNames.ReportSeeds;

        /// <inheritdoc />
        public bool RequiresInfrastructure => false;

        /// <inheritdoc />
        public Task<IReadOnlyList<CompositionProblem>> CheckAsync(IServiceProvider services, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            List<CompositionProblem> problems = [];
            if (record.ReportSeeds.Count == 0)
            {
                return Task.FromResult<IReadOnlyList<CompositionProblem>>(problems);
            }

            ReportValidator validator = services.GetRequiredService<ReportServiceDependencies>().Validator;
            ResourceTexts texts = services.GetRequiredService<ResourceTexts>();
            foreach (ContributedReportSeed contributed in record.ReportSeeds)
            {
                string label = $"The report seed '{contributed.Seed.Code}' of feature '{contributed.Owner.Name}'";

                // --- The document, in every shape a tenant's languages give the schema ---
                foreach (MultilingualShape shape in Enum.GetValues<MultilingualShape>())
                {
                    ReportValidation validation = validator.Validate(contributed.Seed.Root, contributed.Seed.Kind, contributed.Document, shape);
                    if (validation.Problems.Count > 0)
                    {
                        string found = string.Join("; ", validation.Problems.Select(static problem => $"{problem.Code} at '{problem.Pointer}'"));
                        problems.Add(new CompositionProblem(
                            Name,
                            $"{label} has a document that does not validate over {contributed.Seed.Root} as a {contributed.Seed.Kind} report for a tenant of {shape}: {found}.",
                            "Fix the seed's document, root or kind so its report saves, then raise the seed's version."));
                        break;
                    }
                }

                // --- The keys: the seed's title and description, and the document's labels ---
                IEnumerable<string> keys = [contributed.Seed.TitleKey, .. contributed.Seed.DescriptionKey is string description ? [description] : Array.Empty<string>(), .. LabelKeys(contributed.Document)];
                foreach (string key in keys.Distinct(StringComparer.Ordinal).Where(key => !texts.Declares(key)))
                {
                    problems.Add(new CompositionProblem(
                        Name,
                        $"{label} names the string resource key '{key}', which no composed resource declares.",
                        "Declare the key in the feature's string resources, in every language it ships."));
                }
            }

            return Task.FromResult<IReadOnlyList<CompositionProblem>>(problems);
        }

        /// <summary>Every string resource key a definition document names, wherever it names one.</summary>
        /// <param name="document">The document's text.</param>
        /// <returns>The keys, in document order.</returns>
        internal static List<string> LabelKeys(string document)
        {
            ArgumentNullException.ThrowIfNull(document);
            List<string> keys = [];
            using var parsed = JsonDocument.Parse(document);
            Collect(parsed.RootElement, keys);
            return keys;
        }

        /// <summary>Collects the string resource keys under one element.</summary>
        /// <param name="element">The element.</param>
        /// <param name="keys">Receives the keys.</param>
        private static void Collect(JsonElement element, List<string> keys)
        {
            // Objects and arrays are walked; a scalar names no key.
            if (element.ValueKind == JsonValueKind.Object)
            {
                foreach (JsonProperty property in element.EnumerateObject())
                {
                    if (property.NameEquals(LabelKeyProperty) && property.Value.ValueKind == JsonValueKind.String)
                    {
                        keys.Add(property.Value.GetString()!);
                    }
                    else
                    {
                        Collect(property.Value, keys);
                    }
                }
            }
            else if (element.ValueKind == JsonValueKind.Array)
            {
                foreach (JsonElement item in element.EnumerateArray())
                {
                    Collect(item, keys);
                }
            }
        }
    }
}
