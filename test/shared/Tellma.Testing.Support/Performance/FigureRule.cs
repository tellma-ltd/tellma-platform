// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Testing.Support.Performance
{
    /// <summary>What crossing a performance figure's limit means.</summary>
    public enum FigureRule
    {
        /// <summary>The test that measured the figure fails.</summary>
        Enforced = 0,

        /// <summary>The nightly run shows a warning, and no test fails.</summary>
        Warning = 1,
    }
}
