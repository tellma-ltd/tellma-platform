// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Testing.Support.Performance
{
    /// <summary>The line a performance figure is read against.</summary>
    /// <param name="Value">The line, in the figure's unit.</param>
    /// <param name="Rule">What crossing it means.</param>
    public sealed record FigureLimit(double Value, FigureRule Rule);
}
