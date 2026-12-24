// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Testing.Support.Performance
{
    /// <summary>One thing a performance probe measured, with every sample it took.</summary>
    /// <param name="Name">What was measured, such as <c>Cold run</c>.</param>
    /// <param name="Unit">The samples' unit, such as <c>ms</c> or <c>MB</c>.</param>
    /// <param name="Samples">The samples, in the order they were taken.</param>
    /// <param name="Limit">The line the figure is read against, when it has one.</param>
    public sealed record PerformanceFigure(string Name, string Unit, IReadOnlyList<double> Samples, FigureLimit? Limit = null);
}
