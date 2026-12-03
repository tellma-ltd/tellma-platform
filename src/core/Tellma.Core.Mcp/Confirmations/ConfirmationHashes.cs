// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Buffers;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Tellma.Core.Mcp.Confirmations
{
    /// <summary>
    ///     The hashes a confirmation token binds a call's input by: the target ids in ascending order
    ///     and the input in canonical JSON, so the same call hashes alike however its arguments were
    ///     ordered or spaced, and any other call hashes otherwise.
    /// </summary>
    /// <remarks>
    ///     Canonical JSON writes an object's members in ordinal order of their names, keeps an array's
    ///     order, re-encodes every string, and keeps every number as it was written: <c>1</c> and
    ///     <c>1.0</c> hash apart, so the canonical form never judges two inputs equal that a
    ///     deserializer might read differently.
    /// </remarks>
    internal static class ConfirmationHashes
    {
        /// <summary>The hash of a call: its target ids, in ascending order, and its input.</summary>
        /// <param name="ids">The target ids; empty for a call with none.</param>
        /// <param name="input">The input; null for a call with none.</param>
        /// <returns>The hash, as lowercase hexadecimal.</returns>
        public static string Of(IEnumerable<long> ids, JsonElement? input)
        {
            ArgumentNullException.ThrowIfNull(ids);
            string sorted = string.Join(",", ids.Order().Select(static id => id.ToString(CultureInfo.InvariantCulture)));
            string text = $"ids:{sorted}\ninput:{(input is JsonElement element ? Canonical(element) : "null")}";
            return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
        }

        /// <summary>A JSON value in canonical form.</summary>
        /// <param name="value">The value.</param>
        /// <returns>The canonical JSON text.</returns>
        public static string Canonical(JsonElement value)
        {
            ArrayBufferWriter<byte> buffer = new();
            using (Utf8JsonWriter writer = new(buffer))
            {
                Write(writer, value);
            }

            return Encoding.UTF8.GetString(buffer.WrittenSpan);
        }

        /// <summary>Writes a value in canonical form.</summary>
        /// <param name="writer">The writer.</param>
        /// <param name="value">The value.</param>
        private static void Write(Utf8JsonWriter writer, JsonElement value)
        {
            switch (value.ValueKind)
            {
                // --- An object's members by name, ordinally; a name given twice keeps its order ---
                case JsonValueKind.Object:
                    writer.WriteStartObject();
                    foreach (JsonProperty member in value.EnumerateObject().OrderBy(static member => member.Name, StringComparer.Ordinal))
                    {
                        writer.WritePropertyName(member.Name);
                        Write(writer, member.Value);
                    }

                    writer.WriteEndObject();
                    break;

                case JsonValueKind.Array:
                    writer.WriteStartArray();
                    foreach (JsonElement item in value.EnumerateArray())
                    {
                        Write(writer, item);
                    }

                    writer.WriteEndArray();
                    break;

                case JsonValueKind.String:
                    writer.WriteStringValue(value.GetString());
                    break;

                // A number keeps the digits it was written with.
                case JsonValueKind.Number:
                    writer.WriteRawValue(value.GetRawText(), skipInputValidation: true);
                    break;

                case JsonValueKind.True:
                    writer.WriteBooleanValue(true);
                    break;

                case JsonValueKind.False:
                    writer.WriteBooleanValue(false);
                    break;

                case JsonValueKind.Null:
                case JsonValueKind.Undefined:
                default:
                    writer.WriteNullValue();
                    break;
            }
        }
    }
}
