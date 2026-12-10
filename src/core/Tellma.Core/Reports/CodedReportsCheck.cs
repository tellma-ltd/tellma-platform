// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Composition.Checks;

namespace Tellma.Core.Reports
{
    /// <summary>
    ///     <c>core.coded-reports</c>: every coded report is declared once, under a well-formed key
    ///     no route reserves, by a report action that keeps the report action's contract or by a
    ///     registration; its arguments record declares its parameters; its export action matches it;
    ///     and no API action but the reports' run answers a report result without declaring a report.
    /// </summary>
    /// <remarks>
    ///     Reads the composition alone. The registry keeps every report it refuses out of its list and
    ///     lookups, so that this check, and not a failing constructor, is where a malformed
    ///     declaration surfaces.
    /// </remarks>
    internal sealed class CodedReportsCheck : IStartupCheck
    {
        /// <inheritdoc />
        public string Name => CoreCheckNames.CodedReports;

        /// <inheritdoc />
        public bool RequiresInfrastructure => false;

        /// <inheritdoc />
        public Task<IReadOnlyList<CompositionProblem>> CheckAsync(IServiceProvider services, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            return Task.FromResult(services.GetRequiredService<CodedReportRegistry>().Problems);
        }
    }
}
