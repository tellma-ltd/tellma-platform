// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Entities
{
    /// <summary>
    ///     Lets a reference name any row of a target that no permission guards. A target no securable
    ///     guards, and whose owner none guards either, is otherwise denied to every caller, and a
    ///     reference to it that a client writes fails startup.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The declaration holds for the property it is on and opens the target to nothing else: not
    ///         to another reference to the same target, and not to a query. It covers the check of the
    ///         property's value on a save, the lookup of its column in an Excel import, and a visible
    ///         load that names the property
    ///         (<see cref="Validation.IContextLoader.Visible{T, TReferring}" />). A visible load that
    ///         names no property finds no row of the target.
    ///     </para>
    ///     <para>
    ///         It never widens a permission: a target that a securable or an owner guards is read under
    ///         that decision, with or without the declaration, so a distribution that adds a stack over
    ///         the target closes the lookup.
    ///     </para>
    ///     <para>
    ///         Whoever may save the referring row learns through it which rows of the target exist, by id
    ///         and by natural key. Declare it only for a target whose rows any member may know of.
    ///     </para>
    /// </remarks>
    [AttributeUsage(AttributeTargets.Property, AllowMultiple = false, Inherited = true)]
    public sealed class OpenLookupAttribute : Attribute;
}
