// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Abstractions.Tests.Reports
{
    /// <summary>A pivot cell's compact wire form: one array of its row id, its column id, then its values.</summary>
    public sealed class CubeCellJsonTests
    {
        [Fact]
        public void A_cell_writes_as_one_array_with_its_ids_first_and_a_null_for_a_missing_value()
        {
            CubeCell cell = new(3, 0, [Element("\"52000.0000\""), null, Element("true"), Element("null")]);

            string written = JsonSerializer.Serialize(cell, TellmaJson.Options);

            Assert.Equal("""[3,0,"52000.0000",null,true,null]""", written);
        }

        [Fact]
        public void A_cell_reads_back_from_its_array_with_a_null_as_no_value()
        {
            CubeCell? cell = JsonSerializer.Deserialize<CubeCell>("""[ 4, 2, "0.259615", null, "Riyadh" ]""", TellmaJson.Options);

            Assert.NotNull(cell);
            Assert.Equal(4, cell.Row);
            Assert.Equal(2, cell.Column);
            Assert.Equal(3, cell.Values.Count);
            Assert.Equal("0.259615", cell.Values[0]!.Value.GetString());
            Assert.Null(cell.Values[1]);
            Assert.Equal("Riyadh", cell.Values[2]!.Value.GetString());
        }

        [Fact]
        public void A_cube_writes_its_cells_compactly_among_its_members()
        {
            ReportCube cube = new(
                [new CubeLevel(0, 1)],
                [],
                [new CubeMember(0, null, 0, CubeMemberKind.Total, 0, 0, null, null, null), new CubeMember(1, 0, 1, CubeMemberKind.Member, 0, 1, Element("10"), null, null)],
                [new CubeMember(0, null, 0, CubeMemberKind.Total, 0, 0, null, null, null)],
                [new CubeCell(0, 0, [Element("\"7\"")]), new CubeCell(1, 0, [Element("\"7\"")])]);

            using var written = JsonDocument.Parse(JsonSerializer.Serialize(cube, TellmaJson.Options));

            Assert.Equal("""[[0,0,"7"],[1,0,"7"]]""", written.RootElement.GetProperty("cells").GetRawText());
            Assert.Equal("Member", written.RootElement.GetProperty("rowMembers")[1].GetProperty("kind").GetString());
        }

        [Theory]
        [InlineData(/*lang=json,strict*/ """{ "row": 1, "column": 2 }""")]
        [InlineData("[1]")]
        [InlineData("""[1, "2", 3]""")]
        [InlineData("[1.5, 2]")]
        public void A_cell_that_is_not_an_array_of_two_ids_and_values_is_refused(string json)
        {
            _ = Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<CubeCell>(json, TellmaJson.Options));
        }

        /// <summary>A JSON value.</summary>
        /// <param name="json">The value's text.</param>
        /// <returns>The value.</returns>
        private static JsonElement Element(string json)
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.Clone();
        }
    }
}
