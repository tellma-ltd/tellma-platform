// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using System.Text.Json.Serialization;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     Writes a <see cref="CubeCell" /> as one compact array, <c>[row, column, v0, v1, …]</c>, and
    ///     reads it back: a pivot carries up to hundreds of thousands of cells, so a cell spends no
    ///     bytes on member names.
    /// </summary>
    /// <remarks>A measure with no value is a JSON <c>null</c> on the wire and a null entry in <see cref="CubeCell.Values" />.</remarks>
    internal sealed class CubeCellJsonConverter : JsonConverter<CubeCell>
    {
        /// <inheritdoc />
        public override CubeCell Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            if (reader.TokenType != JsonTokenType.StartArray)
            {
                throw new JsonException("A pivot cell is an array: its row member, its column member, then its values.");
            }

            // --- The two member ids ---
            int row = ReadId(ref reader, "row");
            int column = ReadId(ref reader, "column");

            // --- The values, to the end of the array ---
            List<JsonElement?> values = [];
            while (reader.Read() && reader.TokenType != JsonTokenType.EndArray)
            {
                values.Add(reader.TokenType == JsonTokenType.Null ? null : JsonElement.ParseValue(ref reader));
            }

            return reader.TokenType == JsonTokenType.EndArray
                ? new CubeCell(row, column, values)
                : throw new JsonException("A pivot cell's array is not closed.");
        }

        /// <inheritdoc />
        public override void Write(Utf8JsonWriter writer, CubeCell value, JsonSerializerOptions options)
        {
            ArgumentNullException.ThrowIfNull(writer);
            ArgumentNullException.ThrowIfNull(value);

            writer.WriteStartArray();
            writer.WriteNumberValue(value.Row);
            writer.WriteNumberValue(value.Column);
            foreach (JsonElement? cell in value.Values)
            {
                // An absent value and a JSON null both mean "no value".
                if (cell is JsonElement present && present.ValueKind != JsonValueKind.Null)
                {
                    present.WriteTo(writer);
                }
                else
                {
                    writer.WriteNullValue();
                }
            }

            writer.WriteEndArray();
        }

        /// <summary>Reads one member id of a cell's array.</summary>
        /// <param name="reader">The reader, before the id.</param>
        /// <param name="name">The id's name, for the refusal.</param>
        /// <returns>The id.</returns>
        /// <exception cref="JsonException">The array ends early, or the id is not a 32-bit integer.</exception>
        private static int ReadId(ref Utf8JsonReader reader, string name)
        {
            return reader.Read() && reader.TokenType == JsonTokenType.Number && reader.TryGetInt32(out int id)
                ? id
                : throw new JsonException($"A pivot cell's {name} member is not an integer id.");
        }
    }
}
