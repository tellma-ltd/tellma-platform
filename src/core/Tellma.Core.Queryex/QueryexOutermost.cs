// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Queryex
{
    /// <summary>
    ///     The outermost form of a one-item expression, read from its syntax alone: a bare path, a
    ///     function call, or anything else. Parentheses around the item are looked through.
    /// </summary>
    /// <remarks>
    ///     Nothing is bound: a path need not resolve and a function need not exist. A host reads the
    ///     form to choose how a value displays, or to store a bare path as the path it is, and binds
    ///     the text separately when it needs the type.
    /// </remarks>
    /// <param name="Path">The segments of a bare path, without brackets; null when the item is not a path.</param>
    /// <param name="Function">The function's name as written, when the item is a call; null otherwise.</param>
    /// <param name="Arguments">
    ///     Each argument of a call, in order: the text of a string literal (looking through
    ///     parentheses), or null for any other argument. Empty unless the item is a call.
    /// </param>
    public sealed record QueryexOutermost(IReadOnlyList<string>? Path, string? Function, IReadOnlyList<string?> Arguments);
}
