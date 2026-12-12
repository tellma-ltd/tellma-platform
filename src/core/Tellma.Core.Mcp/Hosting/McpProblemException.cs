// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json.Nodes;
using Tellma.Core.AspNetCore.Problems;
using Tellma.Core.Mcp.Observability;

namespace Tellma.Core.Mcp.Hosting
{
    /// <summary>
    ///     A problem a tool describes itself, rather than one the web surface's mapping derives from
    ///     an exception: an MCP-only refusal, or a mapped problem with the members only an agent
    ///     reads (a preview to confirm, a token, an instruction). The request filter renders it as it
    ///     renders every problem, its own members after the problem's.
    /// </summary>
    /// <param name="problem">The problem.</param>
    /// <param name="extras">The members the result carries after the problem's own, in order; none by default.</param>
    /// <param name="outcome">How the call counts; null classifies it by its status and code.</param>
    /// <param name="innerException">The exception the problem was mapped from, if any.</param>
    internal sealed class McpProblemException(
        ProblemDescription problem,
        IReadOnlyList<KeyValuePair<string, JsonNode?>>? extras = null,
        McpToolOutcome? outcome = null,
        Exception? innerException = null)
        : Exception(problem?.Code, innerException)
    {
        /// <summary>The problem.</summary>
        public ProblemDescription Problem { get; } = problem ?? throw new ArgumentNullException(nameof(problem));

        /// <summary>The members the result carries after the problem's own.</summary>
        public IReadOnlyList<KeyValuePair<string, JsonNode?>> Extras { get; } = extras ?? [];

        /// <summary>How the call counts; null classifies it by its status and code.</summary>
        public McpToolOutcome? Outcome { get; } = outcome;
    }
}
