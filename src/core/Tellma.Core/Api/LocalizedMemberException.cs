// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Frozen;
using System.Text.Json;
using Tellma.Core.Abstractions.Errors;

namespace Tellma.Core.Api
{
    /// <summary>
    ///     A payload names a multilingual group where only its slots may be written: <c>name</c> instead
    ///     of <c>name1</c>. The serializer adds where it stands.
    /// </summary>
    internal sealed class LocalizedMemberException : JsonException
    {
        /// <summary>
        ///     The <c>arguments.reason</c> of the refused request; <c>arguments.path</c> says where the
        ///     member stands.
        /// </summary>
        public const string Reason = "localized-member";

        /// <summary>Creates the exception without a member.</summary>
        public LocalizedMemberException()
        {
        }

        /// <summary>Creates the exception with a message.</summary>
        /// <param name="message">The message.</param>
        public LocalizedMemberException(string message)
            : base(message)
        {
        }

        /// <summary>Creates the exception with a message and a cause.</summary>
        /// <param name="message">The message.</param>
        /// <param name="innerException">The cause.</param>
        public LocalizedMemberException(string message, Exception innerException)
            : base(message, innerException)
        {
        }

        /// <summary>The member, as the payload spells it.</summary>
        public string Member { get; private init; } = string.Empty;

        /// <summary>The member's path from the payload's root, such as <c>entities[3].name</c>.</summary>
        public string MemberPath
        {
            get
            {
                // The serializer's own path starts at the root, "$". It ends at the member, but at the
                // object that names it where the object is made by its constructor.
                string path = Path?.TrimStart('$').TrimStart('.') ?? string.Empty;
                return path.Length == 0 ? Member
                    : path == Member || path.EndsWith($".{Member}", StringComparison.Ordinal) ? path
                    : $"{path}.{Member}";
            }
        }

        /// <summary>The refusal of a request whose payload is read on its own, outside the web host's body binding.</summary>
        /// <param name="payload">The request's member that holds the payload, such as <c>arguments</c>.</param>
        /// <returns>The exception to throw, with the reason and the member's path from the request's root.</returns>
        public BadRequestException ToBadRequest(string payload)
        {
            ArgumentException.ThrowIfNullOrEmpty(payload);
            return new BadRequestException(Message, new Dictionary<string, object?>(StringComparer.Ordinal)
            {
                ["reason"] = Reason,
                ["path"] = $"{payload}.{MemberPath}",
            });
        }

        /// <summary>Refuses a member that has the name of a multilingual group.</summary>
        /// <param name="groups">The names of the groups the payload's type declares.</param>
        /// <param name="member">The member, as the payload spells it.</param>
        /// <exception cref="LocalizedMemberException">The member is a group's name.</exception>
        public static void ThrowIfGroup(FrozenSet<string> groups, string member)
        {
            ArgumentNullException.ThrowIfNull(groups);
            if (groups.Contains(member))
            {
                throw new LocalizedMemberException(
                    $"'{member}' is the text in the reader's language, which is not written. Send the text of each language: '{member}1', '{member}2' and '{member}3'.")
                {
                    Member = member,
                };
            }
        }
    }
}
