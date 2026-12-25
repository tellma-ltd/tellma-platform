// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text;
using Tellma.Core.Mcp.Hosting;

namespace Tellma.Core.Mcp.Tests.Hosting
{
    /// <summary>What counts as a tool call by the head of its body: the message's own method alone, and nothing in doubt.</summary>
    public sealed class McpMessagesTests
    {
        [Theory]
        [InlineData(/*lang=json,strict*/ """{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"x"}}""", true)]
        [InlineData(/*lang=json,strict*/ """{"params":{"method":"initialize"},"method":"tools/call"}""", true)]
        [InlineData(/*lang=json,strict*/ """{"method":"tools/list"}""", false)]
        [InlineData(/*lang=json,strict*/ """{"params":{"method":"tools/call"},"method":"tools/list"}""", false)]
        [InlineData(/*lang=json,strict*/ """{"method":["tools/call"]}""", false)]
        [InlineData(/*lang=json,strict*/ """[{"method":"tools/call"}]""", false)]
        [InlineData(/*lang=json,strict*/ """{"jsonrpc":"2.0","id":1}""", false)]
        [InlineData("{\"method\":", false)]
        [InlineData("tools/call", false)]
        [InlineData("", false)]
        public void A_whole_body_is_a_tool_call_by_its_own_method_alone(string body, bool expected)
        {
            Assert.Equal(expected, McpMessages.IsToolCall(Encoding.UTF8.GetBytes(body), whole: true));
        }

        [Theory]
        [InlineData("{\"method\":\"tools/call\",\"params\":{\"na", true)]
        [InlineData("{\"params\":{\"name\":\"x\",\"argu", false)]
        [InlineData("{\"method\":\"tools/ca", false)]
        [InlineData("{\"meth", false)]
        public void A_head_that_does_not_reach_the_method_is_no_tool_call(string head, bool expected)
        {
            Assert.Equal(expected, McpMessages.IsToolCall(Encoding.UTF8.GetBytes(head), whole: false));
        }
    }
}
