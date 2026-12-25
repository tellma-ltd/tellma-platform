// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Reflection;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Crud;
using Tellma.Core.Reports;

namespace Tellma.Core.AspNetCore.Limits
{
    /// <summary>
    ///     The rate policies an action's work is under, whichever surface runs it: its web endpoint
    ///     carries them, and an agent's call of the action takes them.
    /// </summary>
    internal static class ActionRatePolicies
    {
        /// <summary>The policies an action declares.</summary>
        /// <param name="action">The action, the stack registry's own descriptor.</param>
        /// <param name="stacks">The stack registry, which names the method behind the action.</param>
        /// <param name="coded">The coded reports, whose custom export actions take the reports' policy; null when they did not compose.</param>
        /// <returns>The policies; empty for a built-in action and for one that declares none.</returns>
        public static IReadOnlyList<IRatePolicyMetadata> Of(ActionDescriptor action, StackRegistry stacks, CodedReportRegistry? coded)
        {
            ArgumentNullException.ThrowIfNull(action);
            ArgumentNullException.ThrowIfNull(stacks);
            if (stacks.MethodOf(action)?.Method is not MethodInfo method)
            {
                return [];
            }

            // Read from the method's attributes, so any attribute that names a policy (an export's, a
            // coded report's) reaches every surface with no change here.
            IRatePolicyMetadata[] declared = [.. method.GetCustomAttributes(inherit: true).OfType<IRatePolicyMetadata>()];

            // A coded report's custom export runs the report, so it shares the reports' policy
            // (spec 0033 §12.1) unless its method names one of its own.
            return declared.Length == 0 && action is ApiActionDescriptor api && coded?.ExportOf(api) is not null
                ? [new RatePolicyAttribute(TellmaRatePolicies.Reports)]
                : declared;
        }
    }
}
