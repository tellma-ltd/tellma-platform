// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Crud.Enlistment
{
    /// <summary>
    ///     The platform's own statements of an open frame's work: raw, declared-write statements the
    ///     frame's persist batch carries after every enlisted group, under the caller's authority, as
    ///     a front-door save carries its caller's <c>OnPersist</c>. Only the platform's own work, such
    ///     as the report seeds' step, writes through it.
    /// </summary>
    internal interface IOpenWriteStatements
    {
        /// <summary>
        ///     Adds statements to the frame's persist batch: the callback is called once, on the
        ///     batch's first composition, and what it appended is replayed on a re-entry.
        /// </summary>
        /// <param name="append">Appends the statements; each declares the tables it writes.</param>
        /// <exception cref="ArgumentNullException"><paramref name="append" /> is null.</exception>
        /// <exception cref="InvalidOperationException">The frame persisted already, or the call comes from inside a frame nested in it.</exception>
        void OnPersist(Action<IDataBatch> append);
    }
}
