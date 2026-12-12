// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Core.Composition;

namespace Tellma.Core.Reports
{
    // Spec 0033 §13: the realiser of a seed adds one provisioning step per seed, after every pack's
    // and distribution's steps, and refuses a code outside its feature's prefix. What the realiser can
    // judge from the seed and its feature's assembly alone it judges here: the code, the version, the
    // grants and the document's presence and shape. Whether the document compiles against the model
    // and whether its keys are declared is the seeds' startup check's to judge, once the model exists.
    /// <summary>
    ///     Realises <see cref="ReportSeedContributionItem" />s: each seed is checked, its document read
    ///     from its feature's assembly, recorded for the seeds' startup check, and registered as a
    ///     provisioning step of its feature.
    /// </summary>
    internal sealed class ReportSeedContributionRealizer : IContributionRealizer<ReportSeedContributionItem>
    {
        /// <summary>The most characters a report's code holds.</summary>
        internal const int MaxCodeLength = 50;

        /// <inheritdoc />
        public void Realize(ReportSeedContributionItem item, ITellmaFeature owner, RealizationContext context)
        {
            // --- The seed's fields: each problem is reported, and a seed with any is not registered ---
            if (item.Seed is not ReportSeed seed)
            {
                Report(context, $"Feature '{owner.Name}' contributes a report seed that is null.", "Contribute a report seed with contribution.ReportSeed(seed).");
                return;
            }

            int reported = context.Problems.Count;
            CheckCode(seed, owner, context);
            CheckFields(seed, owner, context);
            CheckGrants(seed, owner, context);
            string? document = ReadDocument(seed, owner, context);
            if (context.Problems.Count > reported || document is null)
            {
                return;
            }

            // --- A code another seed took, compared as the codes' column compares them ---
            ContributedReportSeed? earlier = context.Record.ReportSeeds.Find(existing => string.Equals(existing.Seed.Code, seed.Code, StringComparison.OrdinalIgnoreCase));
            if (earlier is not null)
            {
                Report(
                    context,
                    $"Feature '{owner.Name}' contributes the report seed '{seed.Code}', whose code feature '{earlier.Owner.Name}' seeds already.",
                    "Give each report seed a code of its own.");
                return;
            }

            // --- Recorded, and run as a step of its feature's ---
            ContributedReportSeed contributed = new(seed, document, owner);
            context.Record.ReportSeeds.Add(contributed);
            context.Record.ProvisioningSteps.Add(new ProvisioningStepRegistration(
                typeof(ReportSeedProvisioningStep),
                owner,
                _ => new ReportSeedProvisioningStep(contributed)));
        }

        /// <summary>Refuses a code that does not start with the feature's name and a dot, or that a report cannot hold.</summary>
        /// <param name="seed">The seed.</param>
        /// <param name="owner">The feature that contributes it.</param>
        /// <param name="context">The realisation context.</param>
        private static void CheckCode(ReportSeed seed, ITellmaFeature owner, RealizationContext context)
        {
            string prefix = owner.Name + ".";
            string? code = seed.Code;
            if (code is null || code.Length <= prefix.Length || !code.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                Report(
                    context,
                    $"Feature '{owner.Name}' contributes the report seed '{code}', whose code does not start with '{prefix}' followed by a name of the feature's own.",
                    $"Prefix the code with the feature's name and a dot, such as '{prefix}sales-by-center'.");
                return;
            }

            if (code.Length > MaxCodeLength || code.Any(static character => char.IsWhiteSpace(character) || char.IsControl(character)))
            {
                Report(
                    context,
                    string.Create(CultureInfo.InvariantCulture, $"Feature '{owner.Name}' contributes the report seed '{code}', whose code is longer than {MaxCodeLength} characters or holds white space or a control character."),
                    "Give the seed a code a report can hold: at most 50 characters, without white space.");
            }
        }

        /// <summary>Refuses a seed without its root, kind, document resource, title key or a version of at least 1.</summary>
        /// <param name="seed">The seed.</param>
        /// <param name="owner">The feature that contributes it.</param>
        /// <param name="context">The realisation context.</param>
        private static void CheckFields(ReportSeed seed, ITellmaFeature owner, RealizationContext context)
        {
            if (string.IsNullOrWhiteSpace(seed.Root) || string.IsNullOrWhiteSpace(seed.DocumentResource) || string.IsNullOrWhiteSpace(seed.TitleKey)
                || (seed.DescriptionKey is not null && string.IsNullOrWhiteSpace(seed.DescriptionKey)))
            {
                Report(
                    context,
                    $"Feature '{owner.Name}' contributes the report seed '{seed.Code}' without its root, document resource or title key, or with a blank description key.",
                    "Give the seed the root entity's name, the name of the embedded resource that holds its document, a title key, and a description key or null.");
            }

            if (!Enum.IsDefined(seed.Kind))
            {
                Report(
                    context,
                    $"Feature '{owner.Name}' contributes the report seed '{seed.Code}' with the kind {(int)seed.Kind}, which is not a report kind.",
                    "Give the seed the kind its document shows.");
            }

            if (seed.Version < 1)
            {
                Report(
                    context,
                    string.Create(CultureInfo.InvariantCulture, $"Feature '{owner.Name}' contributes the report seed '{seed.Code}' with the version {seed.Version}, which is below 1."),
                    "Start a seed's version at 1 and raise it whenever its document or titles change.");
            }
        }

        /// <summary>Refuses grants that name no role, a role twice, an access that is not one, or more roles than a row holds.</summary>
        /// <param name="seed">The seed.</param>
        /// <param name="owner">The feature that contributes it.</param>
        /// <param name="context">The realisation context.</param>
        private static void CheckGrants(ReportSeed seed, ITellmaFeature owner, RealizationContext context)
        {
            if (seed.PublishTo is null)
            {
                Report(
                    context,
                    $"Feature '{owner.Name}' contributes the report seed '{seed.Code}' without its grants.",
                    "Give the seed the roles it is published to, or an empty list.");
                return;
            }

            if (seed.PublishTo.Count > ShareableNames.MaxRoleGrants)
            {
                Report(
                    context,
                    string.Create(CultureInfo.InvariantCulture, $"Feature '{owner.Name}' contributes the report seed '{seed.Code}' with {seed.PublishTo.Count} role grants; a report holds at most {ShareableNames.MaxRoleGrants}."),
                    "Publish the seed to fewer roles.");
            }

            HashSet<string> roles = new(StringComparer.OrdinalIgnoreCase);
            foreach ((string roleCode, ShareAccess access) in seed.PublishTo)
            {
                if (string.IsNullOrWhiteSpace(roleCode) || !roles.Add(roleCode) || !Enum.IsDefined(access))
                {
                    Report(
                        context,
                        $"Feature '{owner.Name}' contributes the report seed '{seed.Code}' with the grant ('{roleCode}', {access}), which names no role, names a role twice or gives an access that is not one.",
                        "Grant each role once, by its code, with View or Edit.");
                }
            }
        }

        /// <summary>Reads the seed's document from its feature's assembly, and refuses one that is absent or not a definition document.</summary>
        /// <param name="seed">The seed.</param>
        /// <param name="owner">The feature that contributes it.</param>
        /// <param name="context">The realisation context.</param>
        /// <returns>The document's text; null when it is absent or unreadable, which was reported.</returns>
        private static string? ReadDocument(ReportSeed seed, ITellmaFeature owner, RealizationContext context)
        {
            if (string.IsNullOrWhiteSpace(seed.DocumentResource))
            {
                return null;
            }

            // --- The resource, by its exact manifest name, in the assembly of the feature's class ---
            using Stream? stream = owner.GetType().Assembly.GetManifestResourceStream(seed.DocumentResource);
            if (stream is null)
            {
                Report(
                    context,
                    $"Feature '{owner.Name}' contributes the report seed '{seed.Code}', whose document resource '{seed.DocumentResource}' its assembly {owner.GetType().Assembly.GetName().Name} does not embed.",
                    "Embed the document as an EmbeddedResource of the feature's project, and name it by its manifest name (set a LogicalName to fix it).");
                return null;
            }

            using StreamReader reader = new(stream, Encoding.UTF8, detectEncodingFromByteOrderMarks: true);
            string text = reader.ReadToEnd();

            // --- The document's shape: the validator judges it against the model once the model exists ---
            if (!ReportDocuments.TryParse(text, out _, out ReportProblem? problem))
            {
                Report(
                    context,
                    $"Feature '{owner.Name}' contributes the report seed '{seed.Code}', whose document resource '{seed.DocumentResource}' is not a definition document: {problem?.Code} at '{problem?.Pointer}'.",
                    "Fix the document so it binds as a report definition.");
                return null;
            }

            return text;
        }

        /// <summary>Reports a problem of the composition.</summary>
        /// <param name="context">The realisation context.</param>
        /// <param name="problem">What is wrong.</param>
        /// <param name="fix">How to fix it.</param>
        private static void Report(RealizationContext context, string problem, string fix)
        {
            context.Report(new CompositionProblem(CompositionNames.Source, problem, fix));
        }
    }
}
