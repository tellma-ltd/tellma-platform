// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Blobs;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Excel;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Tests.Infrastructure;
using Tellma.Testing.Resources;

namespace Tellma.Core.Tests.Excel
{
    /// <summary>
    ///     The refusals a background export's job or a background import's row records: each under a
    ///     code whose message Core's shared resources declare in English and in Arabic, since the
    ///     job's pages and the import's result render a code by its key alone; the denied resource
    ///     and action also as labels; and every other failure left to the worker.
    /// </summary>
    public sealed class ExcelJobRefusalsTests
    {
        /// <summary>Core's shared resources, whose messages the browser application reads.</summary>
        private static readonly string Neutral = RepositoryRoot.Combine("src", "core", "Tellma.Core", "Resources", "Strings.resx");

        /// <summary>No arguments.</summary>
        private static readonly Dictionary<string, object?> None = new(StringComparer.Ordinal);

        /// <summary>Every refusal a background export or import may meet, as the pipeline raises it.</summary>
        private static readonly Exception[] Refusals =
        [
            new ForbiddenException("forbidden", CoreResources.Role, AccessActions.Save, ForbiddenReason.NoGrant),
            new ForbiddenException("forbidden", CoreResources.Role, action: null, ForbiddenReason.NoGrant),
            new StepUpRequiredException("urn:tellma:acr:aal2", TimeSpan.FromMinutes(15)),
            new IndividualRequiredException(),
            new BadRequestException("The column is unknown.", new Dictionary<string, object?>(StringComparer.Ordinal) { ["path"] = "Nope" }),
        ];

        [Fact]
        public async Task Every_code_an_export_job_fails_with_has_its_message_in_english_and_in_arabic()
        {
            await using ServiceProvider provider = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);
            ResourceTexts texts = provider.GetRequiredService<ResourceTexts>();

            // --- Every arm the handler records, a report's own among them ---
            Exception[] failures =
            [
                .. Refusals,
                new InvalidQueryException([new QueryexDiagnostic("QX1001", new QueryexSpan(0, 1), "Filter", [])]),
                new LimitExceededException(LimitNames.MaxIds, 2, 1),
                new LimitExceededException(ExcelErrorCodes.ExportRowLimitExceeded, 11, 10),
                new LimitExceededException(ExcelErrorCodes.ExportCellTooLong, 40_000, 32_767),
                new BlobRejectedException(BlobRejectedException.TooLarge, None),
                new ValidationException([new ValidationError(ValidationPath.Root, ValidationCodes.QueryArithmeticFailed, None)]),
            ];
            List<string> codes = [.. failures.Select(failure => Recorded(ExcelJobRefusals.Export(failure, report: false, texts)))];
            codes.Add(Recorded(ExcelJobRefusals.Export(new NotFoundException("core.Report", ["7"]), report: true, texts)));

            // --- The codes: the codec's own for the problems, the limits without a message, a query diagnostic ---
            Assert.Equal(
                [
                    ExcelErrorCodes.ExportForbidden,
                    ExcelErrorCodes.ExportForbidden,
                    ExcelErrorCodes.ExportStepUpRequired,
                    ExcelErrorCodes.ExportIndividualRequired,
                    ExcelErrorCodes.ExportRefused,
                    ExcelErrorCodes.ExportInvalidQuery,
                    ExcelErrorCodes.ExportLimitExceeded,
                    ExcelErrorCodes.ExportRowLimitExceeded,
                    ExcelErrorCodes.ExportCellTooLong,
                    BlobRejectedException.TooLarge,
                    ValidationCodes.QueryArithmeticFailed,
                    ExcelErrorCodes.ExportReportNotFound,
                ],
                codes);
            AssertDeclared(codes);
        }

        [Fact]
        public async Task Every_code_an_import_records_for_a_refusal_has_its_message_in_english_and_in_arabic()
        {
            await using ServiceProvider provider = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);
            ResourceTexts texts = provider.GetRequiredService<ResourceTexts>();

            ImportError[] errors = [.. Refusals.Select(failure => ExcelJobRefusals.Import(failure, texts) ?? throw new InvalidOperationException($"{failure.GetType().Name} was not recorded."))];

            // --- One error per refusal, placed nowhere in the workbook ---
            Assert.Equal(
                [ExcelErrorCodes.ImportForbidden, ExcelErrorCodes.ImportForbidden, ExcelErrorCodes.ImportStepUpRequired, ExcelErrorCodes.ImportIndividualRequired, ExcelErrorCodes.ImportRefused],
                errors.Select(static error => error.Code));
            Assert.All(errors, static error => Assert.True(error is { Sheet: null, Row: null, Column: null, Header: null, Property: null }));
            AssertDeclared([.. errors.Select(static error => error.Code)]);
        }

        [Fact]
        public async Task A_denial_carries_its_resource_and_action_as_labels_and_selects_the_general_sentence_without_an_action()
        {
            await using ServiceProvider provider = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);
            ResourceTexts texts = provider.GetRequiredService<ResourceTexts>();

            // --- A grant-shaped denial: the raw pair, its reason, and both labels ---
            JobError named = ExcelJobRefusals.Export(Refusals[0], report: false, texts)!;
            Assert.Equal(
                (CoreResources.Role, AccessActions.Save, "no-grant", "noGrant"),
                ((string?)named.Arguments["resource"], (string?)named.Arguments["action"], (string?)named.Arguments["reason"], (string?)named.Arguments["refusal"]));
            Assert.Equal(texts.ResourceLabel(CoreResources.Role), named.Arguments["resourceLabel"]);
            Assert.Equal(texts.ActionLabel(CoreResources.Role, AccessActions.Save), named.Arguments["actionLabel"]);
            Assert.NotEqual(CoreResources.Role, named.Arguments["resourceLabel"]);

            // --- A denial naming no action reads as the general sentence ---
            ImportError general = ExcelJobRefusals.Import(Refusals[1], texts)!;
            Assert.Equal(("no-grant", "other", null), ((string?)general.Arguments["reason"], (string?)general.Arguments["refusal"], general.Arguments["actionLabel"]));
        }

        [Fact]
        public async Task A_query_diagnostic_carries_its_code_and_its_message()
        {
            await using ServiceProvider provider = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);
            ResourceTexts texts = provider.GetRequiredService<ResourceTexts>();

            JobError error = ExcelJobRefusals.Export(new InvalidQueryException([new QueryexDiagnostic("QX1001", new QueryexSpan(0, 1), "Filter", [])]), report: false, texts)!;

            Assert.Equal(("QX1001", "Filter"), ((string?)error.Arguments["code"], (string?)error.Arguments["location"]));
            Assert.Equal(texts.Render("Queryex_QX1001"), error.Arguments["detail"]);
        }

        [Fact]
        public async Task Any_other_failure_is_left_to_the_worker()
        {
            await using ServiceProvider provider = TestComposition.Compose(static _ => { }).BuildServiceProvider(validateScopes: true);
            ResourceTexts texts = provider.GetRequiredService<ResourceTexts>();

            InvalidOperationException crash = new("The host crashed.");
            NotFoundException missing = new("acme.Customer", ["7"]);

            Assert.Null(ExcelJobRefusals.Export(crash, report: false, texts));
            Assert.Null(ExcelJobRefusals.Export(missing, report: false, texts));
            Assert.Null(ExcelJobRefusals.Import(crash, texts));
            Assert.Null(ExcelJobRefusals.Import(missing, texts));
        }

        /// <summary>The code a refusal was recorded under; fails when it was not recorded.</summary>
        /// <param name="error">The recorded error.</param>
        /// <returns>The code.</returns>
        private static string Recorded(JobError? error)
        {
            Assert.NotNull(error);
            return error.Code;
        }

        /// <summary>Asserts Core's neutral and Arabic resources declare each code's message key.</summary>
        /// <param name="codes">The codes.</param>
        private static void AssertDeclared(IReadOnlyList<string> codes)
        {
            string arabic = ResxFile.Satellites(Neutral).Single(static satellite => satellite.Culture == "ar").Path;
            IReadOnlyDictionary<string, string> english = ResxFile.Read(Neutral);
            IReadOnlyDictionary<string, string> translated = ResxFile.Read(arabic);
            string[] keys = [.. codes.Select(static code => code.Replace('.', '_')).Distinct(StringComparer.Ordinal)];
            string[] missing =
            [
                .. keys.Where(key => !english.ContainsKey(key)).Select(static key => "Strings.resx: " + key),
                .. keys.Where(key => !translated.ContainsKey(key)).Select(static key => "Strings.ar.resx: " + key),
            ];

            Assert.True(missing.Length == 0, "Messages missing:" + Environment.NewLine + string.Join(Environment.NewLine, missing));
        }
    }
}
