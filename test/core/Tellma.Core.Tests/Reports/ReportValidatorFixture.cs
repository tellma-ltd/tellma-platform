// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Reports;
using Tellma.Testing.Entities;

namespace Tellma.Core.Tests.Reports
{
    /// <summary>
    ///     The platform composed with the fixture feature and the GL module, whose entities a report
    ///     document is checked against: widgets with an enum, a decimal, a date, a multilingual name
    ///     and an image; their parts with a drawing; a tree of nodes; blob owners; and centers.
    /// </summary>
    public sealed class ReportValidatorFixture : IDisposable
    {
        /// <summary>The composed services.</summary>
        private readonly ServiceProvider _services;

        /// <summary>Composes the platform with the fixtures.</summary>
        public ReportValidatorFixture()
        {
            ServiceCollection services = [];
            _ = FixtureComposition.Compose(services);
            _services = services.BuildServiceProvider(validateScopes: true);
            Validator = _services.GetRequiredService<ReportServiceDependencies>().Validator;
        }

        /// <summary>The validator under test.</summary>
        internal ReportValidator Validator { get; }

        /// <inheritdoc />
        public void Dispose()
        {
            _services.Dispose();
        }

        /// <summary>Checks a document and lists its problems by pointer and code.</summary>
        /// <param name="root">The report's root.</param>
        /// <param name="kind">The report's kind.</param>
        /// <param name="json">The document.</param>
        /// <param name="shape">The tenant's shape; every language when null.</param>
        /// <returns>The problems, in the order found.</returns>
        public IReadOnlyList<(string Pointer, string Code)> Problems(string root, ReportKind kind, string json, MultilingualShape shape = MultilingualShape.All)
        {
            return [.. Check(root, kind, json, shape).Problems.Select(static problem => (problem.Pointer, problem.Code))];
        }

        /// <summary>Checks a document.</summary>
        /// <param name="root">The report's root.</param>
        /// <param name="kind">The report's kind.</param>
        /// <param name="json">The document.</param>
        /// <param name="shape">The tenant's shape; every language when null.</param>
        /// <returns>What the check found.</returns>
        internal ReportValidation Check(string root, ReportKind kind, string json, MultilingualShape shape = MultilingualShape.All)
        {
            return Validator.Validate(root, kind, json, shape);
        }
    }
}
