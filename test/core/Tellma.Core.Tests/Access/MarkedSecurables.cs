// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;

namespace Tellma.Core.Tests.Access
{
    /// <summary>The composed securables, the reads and the saves of the resources a test names marked sensitive as a distribution marks them.</summary>
    /// <param name="composed">The composed registry.</param>
    /// <param name="sensitiveReads">The resources whose read is marked.</param>
    /// <param name="sensitiveSaves">The resources whose save is marked; none when null.</param>
    internal sealed class MarkedSecurables(ISecurableRegistry composed, HashSet<string> sensitiveReads, HashSet<string>? sensitiveSaves = null) : ISecurableRegistry
    {
        /// <inheritdoc />
        public IReadOnlyList<SecurableDescriptor> All => [.. composed.All.Select(Marked)];

        /// <inheritdoc />
        public IReadOnlyList<string> Resources => composed.Resources;

        /// <inheritdoc />
        public string Fingerprint => composed.Fingerprint;

        /// <inheritdoc />
        public SecurableDescriptor? Find(string resource, string action)
        {
            return composed.Find(resource, action) is SecurableDescriptor securable ? Marked(securable) : null;
        }

        /// <inheritdoc />
        public string? FindResource(string resource)
        {
            return composed.FindResource(resource);
        }

        /// <inheritdoc />
        public IReadOnlyList<SecurableDescriptor> ForResource(string resource)
        {
            return [.. composed.ForResource(resource).Select(Marked)];
        }

        /// <summary>A securable, marked when it is a read or a save the test names.</summary>
        /// <param name="securable">The securable as composed.</param>
        /// <returns>The securable.</returns>
        private SecurableDescriptor Marked(SecurableDescriptor securable)
        {
            HashSet<string>? marked = securable.Action switch
            {
                AccessActions.Read => sensitiveReads,
                AccessActions.Save => sensitiveSaves,
                _ => null,
            };
            return marked?.Contains(securable.Resource) == true ? securable with { IsSensitive = true } : securable;
        }
    }
}
