// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     Makes an entity's rows assignable to users: its stack gains the capability
    ///     <c>assignable</c>, and a delete of its rows deletes their assignments in every state.
    /// </summary>
    /// <remarks>
    ///     The entity's stack must serve queries and details, so an assignment links to its target,
    ///     and its key must be an <see cref="int" /> or a <see cref="long" />, which an assignment's
    ///     target id holds; a startup check refuses any other entity. The module that owns the rows
    ///     writes their assignments through <see cref="IAssignments" /> or its context's
    ///     <see cref="BatchAssignments" />.
    /// </remarks>
    [AttributeUsage(AttributeTargets.Class, AllowMultiple = false, Inherited = true)]
    public sealed class AssignableAttribute : Attribute;
}
