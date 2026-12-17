// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Composition;
using Tellma.Core.Crud;
using Tellma.Core.Data;

namespace Tellma.Core.Assignments
{
    // Spec 0028 §3.4: the [Assignable] realizer's components. The capability itself is the stack
    // descriptor's, read from the same attribute, and the startup check is AssignmentsCheck.
    /// <summary>
    ///     Adds <see cref="AssignmentTrailContributor{TEntity}" /> and <see cref="AssignableDeleteEffect{TEntity}" />,
    ///     each closed over the leaf and attached by <c>core</c>, after every other component of each
    ///     stack whose leaf carries an <see cref="AssignableAttribute" />: a details read of its rows can
    ///     include their trail, and a delete of its rows deletes their assignments.
    /// </summary>
    internal static class AssignableComponents
    {
        /// <summary>Whether an entity class is assignable: it, or a class it derives from, carries <see cref="AssignableAttribute" />.</summary>
        /// <param name="type">The entity class.</param>
        /// <returns>True when it is.</returns>
        public static bool IsAssignable(Type type)
        {
            ArgumentNullException.ThrowIfNull(type);
            return EntityShapes.GetAttribute<AssignableAttribute>(type) is not null;
        }

        /// <summary>Appends the trail contributor and the delete effect to the components of every assignable stack.</summary>
        /// <param name="stacks">The settled stacks, their components attached.</param>
        /// <param name="record">The realised composition: its features.</param>
        public static void Attach(IReadOnlyList<ComposedStack> stacks, TellmaCompositionRecord record)
        {
            ArgumentNullException.ThrowIfNull(stacks);
            ArgumentNullException.ThrowIfNull(record);

            foreach (ComposedStack stack in stacks)
            {
                if (stack.ServiceType is null || !IsAssignable(stack.Leaf))
                {
                    continue;
                }

                // The platform's own feature attaches the components; a composition without it is a
                // test's, and the stack's own feature stands in.
                ITellmaFeature owner = record.Features.FirstOrDefault(static feature => feature is CoreFeature) ?? stack.Owner;
                stack.Components.Add(new ComposedComponent(ComponentKind.DetailsContributor, typeof(AssignmentTrailContributor<>).MakeGenericType(stack.Leaf), owner));
                stack.Components.Add(new ComposedComponent(ComponentKind.PersistEffect, typeof(AssignableDeleteEffect<>).MakeGenericType(stack.Leaf), owner));
            }
        }
    }
}
