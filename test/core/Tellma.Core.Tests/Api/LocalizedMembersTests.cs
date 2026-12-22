// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using System.Text.Json.Serialization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Api;

namespace Tellma.Core.Tests.Api
{
    /// <summary>
    ///     A payload that names a multilingual group is refused, wherever in it the group's type
    ///     stands; one that names the group's slots is read as ever.
    /// </summary>
    public sealed class LocalizedMembersTests
    {
        [Theory]
        [InlineData(/*lang=json,strict*/ """{"name":"Board","code":"B-1"}""", "name")]
        [InlineData(/*lang=json,strict*/ """{"Name":"Board"}""", "Name")]
        [InlineData(/*lang=json,strict*/ """{"name":null}""", "name")]
        [InlineData(/*lang=json,strict*/ """{"name1":"Board","name":{"en":"Board"}}""", "name")]
        [InlineData(/*lang=json,strict*/ """{"name1":"Board","parts":[{"title1":"Leg"},{"title":"Top"}]}""", "title", "parts[1].title")]
        public void A_groups_own_name_is_refused_at_its_path(string json, string member, string? path = null)
        {
            LocalizedMemberException refused = Assert.Throws<LocalizedMemberException>(() => JsonSerializer.Deserialize<Board>(json, LocalizedMembers.PayloadOptions));

            Assert.Contains($"'{member}1', '{member}2' and '{member}3'", refused.Message, StringComparison.Ordinal);
            Assert.Equal((member, path ?? member), (refused.Member, refused.MemberPath));
        }

        [Theory]
        [InlineData(typeof(TenantSettingsPatch))]
        [InlineData(typeof(MeSaveRequest))]
        public void A_request_made_by_its_constructor_refuses_the_groups_own_name_beside_its_slots(Type request)
        {
            LocalizedMemberException refused = Assert.Throws<LocalizedMemberException>(
                () => JsonSerializer.Deserialize("""{"fields":["Name2"],"name1":"x","name2":"x","name":"y"}""", request, LocalizedMembers.PayloadOptions));

            Assert.Equal("name", refused.MemberPath);
        }

        [Fact]
        public void A_refusal_read_outside_the_web_hosts_binding_names_the_reason_and_the_path_under_its_payload()
        {
            LocalizedMemberException refused = Assert.Throws<LocalizedMemberException>(
                () => JsonSerializer.Deserialize<Board>("""{"parts":[{"title":"Top"}]}""", LocalizedMembers.PayloadOptions));

            BadRequestException problem = refused.ToBadRequest("arguments");

            Assert.Equal(("localized-member", "arguments.parts[0].title"), (problem.Arguments["reason"], problem.Arguments["path"]));
        }

        [Fact]
        public void The_slots_and_the_members_no_group_has_are_read_and_an_unknown_one_is_skipped()
        {
            Board board = JsonSerializer.Deserialize<Board>(
                """{"name1":"Board","name2":"لوحة","code":"B-1","label":"L","nothing":1,"parts":[{"title1":"Leg","name":"n"}]}""",
                LocalizedMembers.PayloadOptions)!;

            Assert.Equal(("Board", "لوحة", null, "B-1", "L"), (board.Name1, board.Name2, board.Name3, board.Code, board.Label));
            Assert.Equal("Leg", Assert.Single(board.Parts!).Title1);
        }

        [Fact]
        public void A_type_that_refuses_unknown_members_itself_keeps_its_own_refusal()
        {
            JsonException refused = Assert.ThrowsAny<JsonException>(() => JsonSerializer.Deserialize<StrictBoard>("""{"name":"Board"}""", LocalizedMembers.PayloadOptions));

            Assert.IsNotType<LocalizedMemberException>(refused);
        }

        [Fact]
        public void The_groups_of_a_type_are_named_without_case_and_only_by_their_first_slot()
        {
            Assert.Equal(["Name"], LocalizedMembers.Of(typeof(Board)));
            Assert.Contains("NAME", (IReadOnlySet<string>)LocalizedMembers.Of(typeof(Board)));
            Assert.Empty(LocalizedMembers.Of(typeof(Plain)));
        }

        /// <summary>A payload with a group, an ordinary text and a list.</summary>
        private class Board
        {
            /// <summary>The name in the first language.</summary>
            [Multilingual]
            public string? Name1 { get; set; }

            /// <summary>The name in the second language.</summary>
            public string? Name2 { get; set; }

            /// <summary>The name in the third language.</summary>
            public string? Name3 { get; set; }

            /// <summary>A code.</summary>
            public string? Code { get; set; }

            /// <summary>A text of one language.</summary>
            public string? Label { get; set; }

            /// <summary>The parts.</summary>
            public IReadOnlyList<Part>? Parts { get; set; }
        }

        /// <summary>A nested payload with another group.</summary>
        private sealed class Part
        {
            /// <summary>The title in the first language.</summary>
            [Multilingual]
            public string? Title1 { get; set; }
        }

        /// <summary>A payload that refuses every member it does not declare.</summary>
        [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
        private sealed class StrictBoard : Board;

        /// <summary>A payload with no group.</summary>
        private sealed class Plain
        {
            /// <summary>The name.</summary>
            public string? Name { get; set; }
        }
    }
}
