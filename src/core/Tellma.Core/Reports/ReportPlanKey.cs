// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Security.Cryptography;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;

namespace Tellma.Core.Reports
{
    // Spec 0033 §8.10: a plan is keyed by the tenant first, because report ids repeat across
    // tenants; then by the stored report's (Id, ModifiedAt), which every save stamps, or by an
    // inline or coded document's (Root, Kind, SHA-256 of the parsed document re-serialized), so
    // whitespace and member order never split the cache; then by the tenant's multilingual shape
    // and the request's content slot, which choose the admitted twins and the active one.
    /// <summary>The key of a planned report in the plan cache.</summary>
    internal sealed record ReportPlanKey
    {
        /// <summary>Creates a key; use <see cref="Stored" /> or <see cref="Document" />.</summary>
        /// <param name="tenantId">The tenant's id.</param>
        /// <param name="id">A stored report's id; null for a document.</param>
        /// <param name="modifiedAt">A stored report's last save; null for a document.</param>
        /// <param name="root">A document's root; null for a stored report.</param>
        /// <param name="kind">A document's kind; null for a stored report.</param>
        /// <param name="hash">A document's hash; null for a stored report.</param>
        /// <param name="shape">The tenant's multilingual shape.</param>
        /// <param name="contentSlot">The request's content slot, 1 to 3.</param>
        private ReportPlanKey(int tenantId, int? id, DateTimeOffset? modifiedAt, string? root, ReportKind? kind, string? hash, MultilingualShape shape, int contentSlot)
        {
            ArgumentOutOfRangeException.ThrowIfLessThan(contentSlot, 1);
            ArgumentOutOfRangeException.ThrowIfGreaterThan(contentSlot, 3);
            TenantId = tenantId;
            Id = id;
            ModifiedAt = modifiedAt;
            Root = root;
            Kind = kind;
            Hash = hash;
            Shape = shape;
            ContentSlot = contentSlot;
        }

        /// <summary>The tenant's id.</summary>
        public int TenantId { get; }

        /// <summary>A stored report's id; null for a document.</summary>
        public int? Id { get; }

        /// <summary>A stored report's last save, which every save stamps; null for a document.</summary>
        public DateTimeOffset? ModifiedAt { get; }

        /// <summary>A document's root, as the request names it; null for a stored report.</summary>
        public string? Root { get; }

        /// <summary>A document's kind; null for a stored report.</summary>
        public ReportKind? Kind { get; }

        /// <summary>A document's hash: the SHA-256 of its parsed form re-serialized, in upper-case hexadecimal; null for a stored report.</summary>
        public string? Hash { get; }

        /// <summary>The tenant's multilingual shape, which admits a text's twins.</summary>
        public MultilingualShape Shape { get; }

        /// <summary>The request's content slot, which a text or a navigation orders by.</summary>
        public int ContentSlot { get; }

        /// <summary>The key of a stored report.</summary>
        /// <param name="tenantId">The tenant's id.</param>
        /// <param name="id">The report's id.</param>
        /// <param name="modifiedAt">The report's last save.</param>
        /// <param name="shape">The tenant's multilingual shape.</param>
        /// <param name="contentSlot">The request's content slot, 1 to 3.</param>
        /// <returns>The key.</returns>
        /// <exception cref="ArgumentOutOfRangeException">The content slot is not 1, 2 or 3.</exception>
        public static ReportPlanKey Stored(int tenantId, int id, DateTimeOffset modifiedAt, MultilingualShape shape, int contentSlot)
        {
            return new ReportPlanKey(tenantId, id, modifiedAt, root: null, kind: null, hash: null, shape, contentSlot);
        }

        /// <summary>The key of an inline or a coded document.</summary>
        /// <param name="tenantId">The tenant's id.</param>
        /// <param name="root">The document's root.</param>
        /// <param name="kind">The document's kind.</param>
        /// <param name="document">The parsed document.</param>
        /// <param name="shape">The tenant's multilingual shape.</param>
        /// <param name="contentSlot">The request's content slot, 1 to 3.</param>
        /// <returns>The key.</returns>
        /// <exception cref="ArgumentOutOfRangeException">The content slot is not 1, 2 or 3.</exception>
        public static ReportPlanKey Document(int tenantId, string root, ReportKind kind, ReportDocument document, MultilingualShape shape, int contentSlot)
        {
            ArgumentNullException.ThrowIfNull(root);
            ArgumentNullException.ThrowIfNull(document);
            return new ReportPlanKey(tenantId, id: null, modifiedAt: null, root, kind, HashOf(document), shape, contentSlot);
        }

        /// <summary>The hash of a parsed document: the SHA-256 of its platform serialization.</summary>
        /// <param name="document">The document.</param>
        /// <returns>The hash, in upper-case hexadecimal.</returns>
        internal static string HashOf(ReportDocument document)
        {
            ArgumentNullException.ThrowIfNull(document);

            // The parsed form re-serialized writes its members in one order with no whitespace.
            byte[] canonical = JsonSerializer.SerializeToUtf8Bytes(document, TellmaJson.Options);
            return Convert.ToHexString(SHA256.HashData(canonical));
        }
    }
}
