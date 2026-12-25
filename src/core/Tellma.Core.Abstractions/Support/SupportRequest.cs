// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Entities;

namespace Tellma.Core.Abstractions.Support
{
    /// <summary>
    ///     A row of <c>core.SupportRequests</c>: one problem a member reported from inside the app,
    ///     with the diagnostic document the client built, the page it was sent from and, optionally, a
    ///     screenshot. The tenant's administrators are told of each, and the provider's support team
    ///     reads it over the admin surface.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The stack serves reads and deletes, never a save: every row is written by the
    ///         <c>submit</c> action, which enlists its insert with its own frame. Each member reads the
    ///         requests they sent; an administrator with a stored grant reads and deletes them all.
    ///         Deleting a row releases its screenshot and withdraws its notification. Lists are newest
    ///         first by when each was sent: ids are not issued in the order
    ///         requests are sent.
    ///     </para>
    ///     <para>
    ///         The diagnostic document is a JSON column: no query, list or default projection can name
    ///         it, and the details read carries it. The stack is hidden from the agent tools, since a
    ///         document and a screenshot can hold the data of other users' pages.
    ///     </para>
    /// </remarks>
    [Table("SupportRequests", Schema = "core")]
    [TableType]
    [Stack(Operations = StackOperations.Query | StackOperations.Details | StackOperations.Delete | StackOperations.Enlist, DefaultOrderBy = "CreatedAt desc, Id desc")]
    [ApiResource(Segment = "support-requests", Mcp = McpExposure.Hidden)]
    [DetailsExpand("CreatedBy", "ModifiedBy", "Screenshot")]
    [DefaultSelect("Id,Message,UiVersion,ServerVersion,RouteTemplate,ScreenshotId,IncludesPageData,ExpiresAt,CreatedAt,CreatedById")]
    public sealed class SupportRequest : TopLevelEntity
    {
        /// <summary>The blob kind of every request's screenshot.</summary>
        public const string ScreenshotKind = "support-screenshot";

        /// <summary>The largest screenshot, in bytes: 8 MiB.</summary>
        public const long MaxScreenshotBytes = 8 * 1024 * 1024;

        /// <summary>The width of <see cref="Message" />, <c>nvarchar(2000)</c>.</summary>
        public const int MessageLength = 2000;

        /// <summary>
        ///     The width of <see cref="UiVersion" /> and <see cref="ServerVersion" />,
        ///     <c>nvarchar(128)</c>: the longest version a client may state.
        /// </summary>
        public const int VersionLength = DeploymentVersions.MaxClientVersionLength;

        /// <summary>The width of <see cref="RouteTemplate" />, <c>nvarchar(256)</c>.</summary>
        public const int RouteTemplateLength = 256;

        /// <summary>The width of <see cref="PageUrl" />, <c>nvarchar(2048)</c>.</summary>
        public const int PageUrlLength = 2048;

        /// <summary>The most trace ids a request names.</summary>
        public const int MaxTraceIds = 20;

        /// <summary>The width of <see cref="TraceIds" />, <c>nvarchar(700)</c>: twenty 32-character ids and their commas fit.</summary>
        public const int TraceIdsLength = 700;

        /// <summary>The width of <see cref="UserAgent" />, <c>nvarchar(512)</c>.</summary>
        public const int UserAgentLength = 512;

        /// <summary>The largest diagnostic document, in UTF-8 bytes: 2 MiB.</summary>
        public const int MaxDumpBytes = 2 * 1024 * 1024;

        /// <summary>What the sender wrote about the problem, <c>nvarchar(2000)</c>; null when they wrote nothing.</summary>
        [MaxLength(MessageLength)]
        [Searchable]
        public string? Message { get; set; }

        /// <summary>The version of the web client the request was sent from, <c>nvarchar(128)</c>.</summary>
        [MaxLength(VersionLength)]
        public string UiVersion { get; set; } = null!;

        /// <summary>The distribution's version on the server that stored the request, <c>nvarchar(128)</c>.</summary>
        [MaxLength(VersionLength)]
        public string ServerVersion { get; set; } = null!;

        /// <summary>The client route's template the request was sent from, such as <c>/:t/centers/:id</c>, <c>nvarchar(256)</c>.</summary>
        [MaxLength(RouteTemplateLength)]
        public string? RouteTemplate { get; set; }

        /// <summary>
        ///     The page's address, <c>nvarchar(2048)</c>: its path, with its query only when the request
        ///     includes page data and the whole address fits.
        /// </summary>
        [MaxLength(PageUrlLength)]
        public string? PageUrl { get; set; }

        /// <summary>The trace ids of the requests the sender's tab recorded, comma-separated, at most twenty, <c>nvarchar(700)</c>.</summary>
        [MaxLength(TraceIdsLength)]
        public string? TraceIds { get; set; }

        /// <summary>The <c>User-Agent</c> the request was sent with, cut to 512 characters.</summary>
        [MaxLength(UserAgentLength)]
        public string? UserAgent { get; set; }

        /// <summary>Whether the diagnostic document carries the data the page showed.</summary>
        public bool IncludesPageData { get; set; }

        /// <summary>The diagnostic document exactly as the client sent it, <c>nvarchar(max)</c>, at most 2 MiB of UTF-8.</summary>
        [JsonColumn]
        [PreserveWhitespace]
        public string DumpJson { get; set; } = null!;

        /// <summary>The screenshot, navigation <c>Screenshot</c>, which only the row's readers download; null for none.</summary>
        [BlobReference(ScreenshotKind, BlobPreset.Attachment, MaxSizeBytes = MaxScreenshotBytes, ReadAccess = BlobReadAccess.OwnerRead)]
        public int? ScreenshotId { get; set; }

        /// <summary>When the row and its screenshot expire, <c>datetimeoffset(3)</c>: the submit's time plus the support retention.</summary>
        public DateTimeOffset ExpiresAt { get; set; }
    }
}
