// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Reports
{
    // Spec 0033 §3.4: every failure of a definition document is a code with the RFC 6901 pointer of
    // the member at fault, plus the rule's own arguments; the save reports it at [i].DefinitionJson.
    /// <summary>One problem a report's definition document has: its code, the pointer of the member at fault and its arguments.</summary>
    /// <param name="Code">The validation code, a resource key the client renders with the arguments.</param>
    /// <param name="Pointer">The RFC 6901 pointer of the member at fault; empty for the document itself.</param>
    /// <param name="Arguments">The arguments, <c>pointer</c> first, then the rule's own.</param>
    internal sealed record ReportProblem(string Code, string Pointer, IReadOnlyDictionary<string, object?> Arguments)
    {
        /// <summary>A problem whose arguments are its pointer and the rule's own.</summary>
        /// <param name="code">The validation code.</param>
        /// <param name="pointer">The pointer of the member at fault.</param>
        /// <param name="arguments">The rule's own arguments' names and values.</param>
        /// <returns>The problem.</returns>
        public static ReportProblem Of(string code, string pointer, params (string Name, object? Value)[] arguments)
        {
            ArgumentNullException.ThrowIfNull(code);
            ArgumentNullException.ThrowIfNull(pointer);
            ArgumentNullException.ThrowIfNull(arguments);
            Dictionary<string, object?> all = new(StringComparer.Ordinal) { ["pointer"] = pointer };
            foreach ((string name, object? value) in arguments)
            {
                all[name] = value;
            }

            return new ReportProblem(code, pointer, all);
        }
    }
}
