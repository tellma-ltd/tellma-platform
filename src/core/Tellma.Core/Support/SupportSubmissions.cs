// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Buffers;
using System.Text;
using System.Text.Json;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Access;

namespace Tellma.Core.Support
{
    // Spec 0026 §12.3: what submit checks and derives before it enlists its insert. The shape checks
    // need no round trip, so they refuse a malformed body before the administrator lookup; the daily
    // limit and the screenshot's attach rule run in the enlisted save's validation round.
    /// <summary>The pure rules of a support request's submit: the body's shape checks and the values the server derives.</summary>
    internal static class SupportSubmissions
    {
        /// <summary>The <c>format</c> every diagnostic document declares.</summary>
        public const string DumpFormat = "tellma-support-dump";

        /// <summary>The length of a trace id: 32 lowercase hexadecimal characters.</summary>
        public const int TraceIdLength = 32;

        /// <summary>The document's member naming its format.</summary>
        private const string FormatMember = "format";

        /// <summary>The document's member stating whether it carries page data.</summary>
        private const string IncludesPageDataMember = "includesPageData";

        /// <summary>The characters of a trace id: the lowercase hexadecimal digits.</summary>
        private static readonly SearchValues<char> LowercaseHex = SearchValues.Create("0123456789abcdef");

        /// <summary>
        ///     The errors of a body's own shape: each trace id that is not 32 lowercase hexadecimal
        ///     characters, the first id beyond twenty, and a diagnostic document that is not an object
        ///     of the dump format, is over its limit, or disagrees with the body on page data.
        /// </summary>
        /// <param name="submission">The body.</param>
        /// <returns>The errors, in path order; empty for a sound body.</returns>
        public static List<ValidationError> Check(SupportRequestSubmission submission)
        {
            ArgumentNullException.ThrowIfNull(submission);
            List<ValidationError> errors = [];

            // --- The trace ids: each well formed, and no more than the row holds ---
            IReadOnlyList<string> traceIds = submission.TraceIds ?? [];
            ValidationPath traceIdsPath = ValidationPath.Root.Property(nameof(SupportRequestSubmission.TraceIds));
            for (int index = 0; index < traceIds.Count; index++)
            {
                if (index == SupportRequest.MaxTraceIds)
                {
                    errors.Add(new ValidationError(traceIdsPath.Index(index), SupportRequestCodes.TraceId, AccessRefusals.Arguments(("max", SupportRequest.MaxTraceIds))));
                    break;
                }

                if (!IsTraceId(traceIds[index]))
                {
                    errors.Add(new ValidationError(traceIdsPath.Index(index), SupportRequestCodes.TraceId, AccessRefusals.Arguments(("max", SupportRequest.MaxTraceIds))));
                }
            }

            // --- The document: an object, within its limit, of the dump format and agreeing on page data ---
            ValidationPath dumpPath = ValidationPath.Root.Property(nameof(SupportRequestSubmission.Dump));
            JsonElement dump = submission.Dump;
            if (dump.ValueKind != JsonValueKind.Object)
            {
                errors.Add(new ValidationError(dumpPath, SupportRequestCodes.DumpInvalid, AccessRefusals.Arguments()));
            }
            else if (Encoding.UTF8.GetByteCount(dump.GetRawText()) > SupportRequest.MaxDumpBytes)
            {
                errors.Add(new ValidationError(dumpPath, SupportRequestCodes.DumpTooLarge, AccessRefusals.Arguments(("maxBytes", SupportRequest.MaxDumpBytes))));
            }
            else if (!dump.TryGetProperty(FormatMember, out JsonElement format)
                || format.ValueKind != JsonValueKind.String
                || !format.ValueEquals(DumpFormat)
                || !dump.TryGetProperty(IncludesPageDataMember, out JsonElement includesPageData)
                || includesPageData.ValueKind is not (JsonValueKind.True or JsonValueKind.False)
                || includesPageData.GetBoolean() != submission.IncludesPageData)
            {
                errors.Add(new ValidationError(dumpPath, SupportRequestCodes.DumpInvalid, AccessRefusals.Arguments()));
            }

            return errors;
        }

        /// <summary>Whether a value is a trace id: 32 lowercase hexadecimal characters.</summary>
        /// <param name="value">The value.</param>
        /// <returns>True for a trace id.</returns>
        public static bool IsTraceId(string? value)
        {
            return value is { Length: TraceIdLength } && !value.AsSpan().ContainsAnyExcept(LowercaseHex);
        }

        /// <summary>
        ///     The page address a row stores: the address as sent while it carries page data and fits;
        ///     otherwise the path alone, without its query or fragment; then cut to the column.
        /// </summary>
        /// <param name="pageUrl">The address the body names; null for none.</param>
        /// <param name="includesPageData">Whether the request includes page data.</param>
        /// <returns>The address to store; null for none.</returns>
        public static string? PageUrl(string? pageUrl, bool includesPageData)
        {
            if (string.IsNullOrEmpty(pageUrl))
            {
                return null;
            }

            // The query is the page's data (a search, a filter), so only a request that includes page
            // data keeps it, and only when the whole address fits; spec 0026 §10.2 calls the rest "the
            // path alone", so a fragment goes with the query.
            if (!includesPageData || pageUrl.Length > SupportRequest.PageUrlLength)
            {
                int end = pageUrl.AsSpan().IndexOfAny('?', '#');
                pageUrl = end < 0 ? pageUrl : pageUrl[..end];
            }

            return Cut(pageUrl, SupportRequest.PageUrlLength);
        }

        /// <summary>A text cut to at most a length, never between the two halves of a surrogate pair.</summary>
        /// <param name="value">The text; null for none.</param>
        /// <param name="maxLength">The most UTF-16 code units kept.</param>
        /// <returns>The text, cut; null for none or an empty text.</returns>
        public static string? Cut(string? value, int maxLength)
        {
            ArgumentOutOfRangeException.ThrowIfLessThan(maxLength, 1);
            if (string.IsNullOrEmpty(value))
            {
                return null;
            }

            if (value.Length <= maxLength)
            {
                return value;
            }

            // A cut that would keep a pair's high half alone drops it too.
            int length = char.IsHighSurrogate(value[maxLength - 1]) ? maxLength - 1 : maxLength;
            return value[..length];
        }

        /// <summary>The instant a day starts in a zone: its first valid local time, the earlier one where midnight repeats.</summary>
        /// <param name="day">The day.</param>
        /// <param name="zone">The zone.</param>
        /// <returns>The instant.</returns>
        public static DateTimeOffset StartOfDay(DateOnly day, TimeZoneInfo zone)
        {
            ArgumentNullException.ThrowIfNull(zone);
            var midnight = day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);

            // A zone whose clocks jump forward at midnight has no 00:00: the day starts at the jump,
            // which midnight at the offset before the jump names. A zone whose clocks fall back across
            // midnight has two: the day starts at the first, the larger offset.
            if (zone.IsAmbiguousTime(midnight))
            {
                return new DateTimeOffset(midnight, zone.GetAmbiguousTimeOffsets(midnight).Max());
            }

            TimeSpan offset = zone.IsInvalidTime(midnight) ? zone.GetUtcOffset(midnight.AddTicks(-1)) : zone.GetUtcOffset(midnight);
            return new DateTimeOffset(midnight, offset);
        }

        /// <summary>
        ///     Maps a path of the enlisted row to the body's: the save's one row is the body itself, so
        ///     its index drops; the stored document lands at <c>Dump</c>; a column the body does not
        ///     send, which the server fills, lands at the root.
        /// </summary>
        /// <param name="path">The row's path.</param>
        /// <returns>The body's path.</returns>
        public static ValidationPath ToSubmission(ValidationPath path)
        {
            ArgumentNullException.ThrowIfNull(path);
            IReadOnlyList<PathSegment> segments = path.Segments.Count > 0 && path.Segments[0] is IndexSegment ? [.. path.Segments.Skip(1)] : path.Segments;
            if (segments.Count == 0 || segments[0] is not PropertySegment first)
            {
                return ValidationPath.Root;
            }

            string? member = first.Name switch
            {
                nameof(SupportRequest.DumpJson) => nameof(SupportRequestSubmission.Dump),
                nameof(SupportRequest.Message) or nameof(SupportRequest.UiVersion) or nameof(SupportRequest.RouteTemplate) or nameof(SupportRequest.PageUrl)
                    or nameof(SupportRequest.TraceIds) or nameof(SupportRequest.IncludesPageData) or nameof(SupportRequest.ScreenshotId) => first.Name,
                _ => null,
            };
            return member is null ? ValidationPath.Root : new ValidationPath([new PropertySegment(member), .. segments.Skip(1)]);
        }
    }
}
