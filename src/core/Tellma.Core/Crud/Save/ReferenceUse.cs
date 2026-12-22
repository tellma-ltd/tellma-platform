// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Crud.Save
{
    /// <summary>
    ///     What a save's references read of one target: the target, and whether the referring property
    ///     declares an open lookup, so the declaration of one property never admits a value of another.
    /// </summary>
    /// <param name="Target">The referenced entity, one instance per model.</param>
    /// <param name="Open">Whether the referring property declares an open lookup.</param>
    internal readonly record struct ReferenceUse(EntityMetadata Target, bool Open)
    {
        /// <summary>The use a reference makes of its target.</summary>
        /// <param name="reference">The reference.</param>
        /// <returns>The use.</returns>
        public static ReferenceUse Of(ReferenceMetadata reference)
        {
            ArgumentNullException.ThrowIfNull(reference);
            return new ReferenceUse(reference.Target, reference.IsOpenLookup);
        }
    }
}
