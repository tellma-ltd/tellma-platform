// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Support;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Support;

namespace Tellma.Core.Tests.Support
{
    /// <summary>
    ///     The pure rules of a support request's submit: the body's shape checks, the page address and
    ///     texts the row stores, the start of the day the daily limit counts from, and the mapping of the
    ///     enlisted row's error paths back to the body.
    /// </summary>
    public sealed class SupportSubmissionsTests
    {
        /// <summary>A well-formed trace id.</summary>
        private const string TraceId = "0af7651916cd43dd8448eb211c80319c";

        // --- The body's shape ---

        [Fact]
        public void A_sound_body_has_no_errors()
        {
            Assert.Empty(SupportSubmissions.Check(Body()));
        }

        [Fact]
        public void A_body_without_trace_ids_has_no_errors()
        {
            Assert.Empty(SupportSubmissions.Check(Body() with { TraceIds = [] }));
        }

        [Theory]
        [InlineData("0AF7651916CD43DD8448EB211C80319C")]
        [InlineData("0af7651916cd43dd8448eb211c80319")]
        [InlineData("0af7651916cd43dd8448eb211c80319cc")]
        [InlineData("0af7651916cd43dd8448eb211c80319g")]
        [InlineData("")]
        public void A_malformed_trace_id_is_refused_at_its_index(string traceId)
        {
            ValidationError error = Assert.Single(SupportSubmissions.Check(Body() with { TraceIds = [TraceId, traceId] }));

            Assert.Equal(ValidationPath.Root.Property(nameof(SupportRequestSubmission.TraceIds)).Index(1), error.Path);
            Assert.Equal(SupportRequestCodes.TraceId, error.Code);
            Assert.Equal(SupportRequest.MaxTraceIds, error.Arguments["max"]);
        }

        [Fact]
        public void The_first_trace_id_beyond_the_most_is_refused_once()
        {
            string[] traceIds = [.. Enumerable.Repeat(TraceId, SupportRequest.MaxTraceIds + 3)];

            ValidationError error = Assert.Single(SupportSubmissions.Check(Body() with { TraceIds = traceIds }));

            Assert.Equal(ValidationPath.Root.Property(nameof(SupportRequestSubmission.TraceIds)).Index(SupportRequest.MaxTraceIds), error.Path);
            Assert.Equal(SupportRequestCodes.TraceId, error.Code);
        }

        [Fact]
        public void The_most_trace_ids_are_accepted()
        {
            string[] traceIds = [.. Enumerable.Repeat(TraceId, SupportRequest.MaxTraceIds)];

            Assert.Empty(SupportSubmissions.Check(Body() with { TraceIds = traceIds }));
        }

        [Theory]
        [InlineData("[]")]
        [InlineData("\"tellma-support-dump\"")]
        [InlineData("null")]
        [InlineData("{}")]
        [InlineData(/*lang=json,strict*/ """{"format":"other","includesPageData":false}""")]
        [InlineData(/*lang=json,strict*/ """{"format":1,"includesPageData":false}""")]
        [InlineData(/*lang=json,strict*/ """{"format":"tellma-support-dump"}""")]
        [InlineData(/*lang=json,strict*/ """{"format":"tellma-support-dump","includesPageData":"false"}""")]
        [InlineData(/*lang=json,strict*/ """{"format":"tellma-support-dump","includesPageData":true}""")]
        public void A_document_that_is_not_a_dump_agreeing_with_the_body_is_invalid(string json)
        {
            ValidationError error = Assert.Single(SupportSubmissions.Check(Body() with { Dump = Json(json) }));

            Assert.Equal(ValidationPath.Root.Property(nameof(SupportRequestSubmission.Dump)), error.Path);
            Assert.Equal(SupportRequestCodes.DumpInvalid, error.Code);
        }

        [Fact]
        public void A_document_that_agrees_on_page_data_is_accepted_either_way()
        {
            SupportRequestSubmission body = Body() with { IncludesPageData = true, Dump = Dump(includesPageData: true) };

            Assert.Empty(SupportSubmissions.Check(body));
        }

        [Fact]
        public void A_document_over_its_limit_is_too_large()
        {
            // The limit counts UTF-8 bytes, so a filler of two-byte characters crosses it at half the length.
            string filler = new('é', (SupportRequest.MaxDumpBytes / 2) + 1);
            JsonElement dump = Json(JsonSerializer.Serialize(new { format = SupportSubmissions.DumpFormat, includesPageData = false, filler }));

            ValidationError error = Assert.Single(SupportSubmissions.Check(Body() with { Dump = dump }));

            Assert.Equal(ValidationPath.Root.Property(nameof(SupportRequestSubmission.Dump)), error.Path);
            Assert.Equal(SupportRequestCodes.DumpTooLarge, error.Code);
            Assert.Equal(SupportRequest.MaxDumpBytes, error.Arguments["maxBytes"]);
        }

        [Fact]
        public void A_document_at_its_limit_is_accepted()
        {
            string prefix = $$"""{"format":"{{SupportSubmissions.DumpFormat}}","includesPageData":false,"filler":""";
            string filler = new('x', SupportRequest.MaxDumpBytes - prefix.Length - 3);
            JsonElement dump = Json(prefix + "\"" + filler + "\"}");

            Assert.Empty(SupportSubmissions.Check(Body() with { Dump = dump }));
        }

        // --- The page address ---

        [Fact]
        public void A_request_with_page_data_keeps_the_whole_address()
        {
            Assert.Equal("https://acme.example/app/1/orders?filter=x#top", SupportSubmissions.PageUrl("https://acme.example/app/1/orders?filter=x#top", includesPageData: true));
        }

        [Theory]
        [InlineData("https://acme.example/app/1/orders?filter=x#top")]
        [InlineData("https://acme.example/app/1/orders#top")]
        [InlineData("https://acme.example/app/1/orders?filter=x")]
        public void A_request_without_page_data_keeps_the_path_alone(string pageUrl)
        {
            Assert.Equal("https://acme.example/app/1/orders", SupportSubmissions.PageUrl(pageUrl, includesPageData: false));
        }

        [Fact]
        public void An_address_too_long_to_store_loses_its_query_even_with_page_data()
        {
            string pageUrl = "https://acme.example/app/1/orders?filter=" + new string('x', SupportRequest.PageUrlLength);

            Assert.Equal("https://acme.example/app/1/orders", SupportSubmissions.PageUrl(pageUrl, includesPageData: true));
        }

        [Fact]
        public void A_path_too_long_to_store_is_cut()
        {
            string pageUrl = "https://acme.example/" + new string('x', SupportRequest.PageUrlLength);

            Assert.Equal(pageUrl[..SupportRequest.PageUrlLength], SupportSubmissions.PageUrl(pageUrl, includesPageData: false));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("?filter=x")]
        public void An_absent_or_empty_address_stores_none(string? pageUrl)
        {
            Assert.Null(SupportSubmissions.PageUrl(pageUrl, includesPageData: false));
        }

        // --- Cutting a text ---

        [Fact]
        public void A_text_within_its_length_is_kept()
        {
            Assert.Equal("abc", SupportSubmissions.Cut("abc", 3));
        }

        [Fact]
        public void A_text_beyond_its_length_is_cut()
        {
            Assert.Equal("ab", SupportSubmissions.Cut("abc", 2));
        }

        [Fact]
        public void A_cut_never_splits_a_surrogate_pair()
        {
            // U+1F600 is two UTF-16 code units; a cut after its first drops it whole.
            Assert.Equal("ab", SupportSubmissions.Cut("ab\U0001F600", 3));
            Assert.Equal("ab\U0001F600", SupportSubmissions.Cut("ab\U0001F600c", 4));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        public void An_absent_or_empty_text_is_none(string? value)
        {
            Assert.Null(SupportSubmissions.Cut(value, 10));
        }

        // --- The start of the day ---

        [Fact]
        public void A_day_starts_at_its_midnight()
        {
            DateTimeOffset start = SupportSubmissions.StartOfDay(new DateOnly(2025, 6, 1), MidnightZone());

            Assert.Equal(new DateTimeOffset(2025, 6, 1, 0, 0, 0, TimeSpan.FromHours(-4)), start);
        }

        [Fact]
        public void A_day_whose_midnight_is_skipped_starts_at_the_jump()
        {
            // The clocks jump from 00:00 to 01:00 standard time, so the day's first instant is 05:00 UTC.
            DateTimeOffset start = SupportSubmissions.StartOfDay(new DateOnly(2025, 3, 9), MidnightZone());

            Assert.Equal(new DateTimeOffset(2025, 3, 9, 5, 0, 0, TimeSpan.Zero), start.ToUniversalTime());
        }

        [Fact]
        public void A_day_whose_midnight_repeats_starts_at_the_first()
        {
            // The clocks fall back from 01:00 to 00:00, so midnight happens at 04:00 and 05:00 UTC.
            DateTimeOffset start = SupportSubmissions.StartOfDay(new DateOnly(2025, 11, 2), MidnightZone());

            Assert.Equal(new DateTimeOffset(2025, 11, 2, 4, 0, 0, TimeSpan.Zero), start.ToUniversalTime());
        }

        // --- Mapping the row's paths to the body's ---

        [Theory]
        [InlineData(nameof(SupportRequest.Message))]
        [InlineData(nameof(SupportRequest.UiVersion))]
        [InlineData(nameof(SupportRequest.RouteTemplate))]
        [InlineData(nameof(SupportRequest.PageUrl))]
        [InlineData(nameof(SupportRequest.TraceIds))]
        [InlineData(nameof(SupportRequest.IncludesPageData))]
        [InlineData(nameof(SupportRequest.ScreenshotId))]
        public void A_member_the_body_sends_keeps_its_name(string member)
        {
            ValidationPath path = SupportSubmissions.ToSubmission(ValidationPath.Root.Index(0).Property(member));

            Assert.Equal(ValidationPath.Root.Property(member), path);
        }

        [Fact]
        public void The_stored_document_maps_to_the_body_document()
        {
            ValidationPath path = SupportSubmissions.ToSubmission(ValidationPath.Root.Index(0).Property(nameof(SupportRequest.DumpJson)));

            Assert.Equal(ValidationPath.Root.Property(nameof(SupportRequestSubmission.Dump)), path);
        }

        [Fact]
        public void A_path_below_a_member_keeps_its_tail()
        {
            ValidationPath path = SupportSubmissions.ToSubmission(ValidationPath.Root.Index(0).Property(nameof(SupportRequest.TraceIds)).Index(2));

            Assert.Equal(ValidationPath.Root.Property(nameof(SupportRequestSubmission.TraceIds)).Index(2), path);
        }

        [Theory]
        [InlineData(nameof(SupportRequest.ServerVersion))]
        [InlineData(nameof(SupportRequest.UserAgent))]
        [InlineData(nameof(SupportRequest.ExpiresAt))]
        public void A_member_the_server_fills_maps_to_the_root(string member)
        {
            Assert.Equal(ValidationPath.Root, SupportSubmissions.ToSubmission(ValidationPath.Root.Index(0).Property(member)));
        }

        [Fact]
        public void The_row_itself_maps_to_the_root()
        {
            Assert.Equal(ValidationPath.Root, SupportSubmissions.ToSubmission(ValidationPath.Root.Index(0)));
            Assert.Equal(ValidationPath.Root, SupportSubmissions.ToSubmission(ValidationPath.Root));
        }

        // --- Helpers ---

        /// <summary>A sound body without page data.</summary>
        /// <returns>The body.</returns>
        private static SupportRequestSubmission Body()
        {
            return new SupportRequestSubmission("It broke.", "1.2.3", "/app/:tenantId/orders", "https://acme.example/app/1/orders", [TraceId], false, Dump(includesPageData: false), null);
        }

        /// <summary>A diagnostic document of the dump format.</summary>
        /// <param name="includesPageData">Whether it declares page data.</param>
        /// <returns>The document.</returns>
        private static JsonElement Dump(bool includesPageData)
        {
            return Json(JsonSerializer.Serialize(new { format = SupportSubmissions.DumpFormat, includesPageData }));
        }

        /// <summary>A JSON text's root, detached from its document.</summary>
        /// <param name="json">The text.</param>
        /// <returns>The root.</returns>
        private static JsonElement Json(string json)
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.Clone();
        }

        /// <summary>
        ///     A zone five hours behind UTC whose clocks jump forward at midnight on 9 March 2025 and fall
        ///     back across midnight on 2 November 2025, built in place so the suite needs no zone data.
        /// </summary>
        /// <returns>The zone.</returns>
        private static TimeZoneInfo MidnightZone()
        {
            var start = TimeZoneInfo.TransitionTime.CreateFixedDateRule(new DateTime(1, 1, 1, 0, 0, 0, DateTimeKind.Unspecified), 3, 9);
            var end = TimeZoneInfo.TransitionTime.CreateFixedDateRule(new DateTime(1, 1, 1, 1, 0, 0, DateTimeKind.Unspecified), 11, 2);
            var rule = TimeZoneInfo.AdjustmentRule.CreateAdjustmentRule(new DateTime(2025, 1, 1, 0, 0, 0, DateTimeKind.Unspecified), new DateTime(2025, 12, 31, 0, 0, 0, DateTimeKind.Unspecified), TimeSpan.FromHours(1), start, end);
            return TimeZoneInfo.CreateCustomTimeZone("Test/Midnight", TimeSpan.FromHours(-5), "Midnight", "Midnight", "Midnight Daylight", [rule]);
        }
    }
}
