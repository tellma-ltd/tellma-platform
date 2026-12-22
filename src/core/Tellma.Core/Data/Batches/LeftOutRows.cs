// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Data.Batches
{
    /// <summary>
    ///     Why a batch may have left out some of the root rows it declared: a row is left out exactly
    ///     when the row it references is gone. The commit probe reads from it whether at least one of
    ///     the declared rows cannot have been left out.
    /// </summary>
    /// <param name="Target">The referenced table.</param>
    /// <param name="Ids">The ids the declared rows reference, those that reference none left out.</param>
    /// <param name="IsLong">Whether the referenced table's key is a <c>bigint</c>.</param>
    /// <param name="AnyUnconditional">Whether a declared row references no row, so it is always written.</param>
    internal sealed record LeftOutRows(TableName Target, IReadOnlyList<long> Ids, bool IsLong, bool AnyUnconditional);
}
