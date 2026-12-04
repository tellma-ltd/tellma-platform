// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;

namespace Tellma.Core.Abstractions.Support
{
    /// <summary>The body of the support requests' <c>submit</c>: what the support dialog sends.</summary>
    /// <param name="Message">What the sender wrote about the problem; null when they wrote nothing.</param>
    /// <param name="UiVersion">The version of the web client the request is sent from.</param>
    /// <param name="RouteTemplate">The client route's template the request is sent from; null when there is none.</param>
    /// <param name="PageUrl">
    ///     The page's address, its query included when the request includes page data; null when
    ///     there is none.
    /// </param>
    /// <param name="TraceIds">
    ///     The trace ids of the requests the sender's tab recorded, each 32 lowercase hexadecimal
    ///     characters, at most twenty, the reported request's first.
    /// </param>
    /// <param name="IncludesPageData">Whether the diagnostic document carries the data the page showed.</param>
    /// <param name="Dump">The diagnostic document: an object of the support dump format, at most 2 MiB of UTF-8.</param>
    /// <param name="ScreenshotId">A screenshot the sender staged as a <c>support-screenshot</c> blob; null for none.</param>
    public sealed record SupportRequestSubmission(
        string? Message,
        string UiVersion,
        string? RouteTemplate,
        string? PageUrl,
        IReadOnlyList<string> TraceIds,
        bool IncludesPageData,
        JsonElement Dump,
        int? ScreenshotId);
}
