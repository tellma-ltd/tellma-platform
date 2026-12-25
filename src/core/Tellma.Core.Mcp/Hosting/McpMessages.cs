// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using System.Buffers;
using System.Text.Json;
using Tellma.Core.AspNetCore.Hosting;

namespace Tellma.Core.Mcp.Hosting
{
    /// <summary>
    ///     Tells a tool call from every other message before the SDK reads the request, by the method
    ///     at the head of the body. The body is left for the SDK to read from its start.
    /// </summary>
    /// <remarks>
    ///     The answer only decides when a membership is confirmed: now, or by the call itself. So
    ///     whatever is not plainly a tool call is answered as none, a body the SDK will refuse
    ///     included, and costs that request one round trip.
    /// </remarks>
    internal static class McpMessages
    {
        /// <summary>How much of a body is read to find its method, which clients write ahead of the parameters.</summary>
        internal const int Window = 4096;

        /// <summary>The method of a tool call.</summary>
        private const string ToolCall = "tools/call";

        /// <summary>The message's member that names its method.</summary>
        private const string MethodMember = "method";

        /// <summary>Whether a request's message is a tool call.</summary>
        /// <param name="request">The request, whose body is read again from its start after this.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>True when the message's method, found at the head of the body, is a tool call's.</returns>
        public static async Task<bool> IsToolCallAsync(HttpRequest request, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(request);

            // --- Kept in memory whatever its size, under the body limit: a tenant's data is never spooled to disk ---
            long limit = request.HttpContext.RequestServices.GetRequiredService<IOptions<ApiOptions>>().Value.MaxJsonBodyBytes;
            request.EnableBuffering(bufferThreshold: (int)Math.Min(limit, int.MaxValue));
            byte[] head = ArrayPool<byte>.Shared.Rent(Window);
            try
            {
                int read = await request.Body.ReadAtLeastAsync(head.AsMemory(0, Window), Window, throwOnEndOfStream: false, cancellationToken).ConfigureAwait(false);
                return IsToolCall(head.AsSpan(0, read), whole: read < Window);
            }
            finally
            {
                request.Body.Position = 0;
                ArrayPool<byte>.Shared.Return(head, clearArray: true);
            }
        }

        /// <summary>Whether the head of a message names a tool call as its method.</summary>
        /// <param name="head">The first bytes of the body.</param>
        /// <param name="whole">Whether they are all of it.</param>
        /// <returns>True when they do; false for another method, for none in these bytes, and for what is no JSON object.</returns>
        internal static bool IsToolCall(ReadOnlySpan<byte> head, bool whole)
        {
            Utf8JsonReader reader = new(head, isFinalBlock: whole, state: default);
            try
            {
                while (reader.Read())
                {
                    // The message's own member alone: a parameter may bear the same name.
                    if (reader.TokenType == JsonTokenType.PropertyName && reader.CurrentDepth == 1 && reader.ValueTextEquals(MethodMember))
                    {
                        return reader.Read() && reader.TokenType == JsonTokenType.String && reader.ValueTextEquals(ToolCall);
                    }
                }
            }
            catch (JsonException)
            {
                // No JSON: the SDK's to refuse.
            }

            return false;
        }
    }
}
