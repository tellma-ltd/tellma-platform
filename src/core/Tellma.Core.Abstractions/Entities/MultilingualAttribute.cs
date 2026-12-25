// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Entities
{
    /// <summary>
    ///     Declares a multilingual text group <c>P</c> on its first slot, a string property named
    ///     <c>P1</c>: its twins <c>P2</c> and <c>P3</c>, found by name, hold the same text in the tenant's
    ///     second and third content languages.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The twins must exist as nullable strings with the anchor's maximum length, unicode and
    ///         collation; the platform's conventions give a twin that declares neither length nor unicode
    ///         the anchor's. The query schema declares a twin only when the tenant has that many content
    ///         languages, and the wire omits an absent twin.
    ///     </para>
    ///     <para>
    ///         The group's own name is reserved: no member of the type may be called <c>P</c>, which stands
    ///         for the text in the reader's language.
    ///     </para>
    ///     <para>
    ///         Numbered columns without the attribute are ordinary: <c>Address1</c> and <c>Address2</c> are
    ///         never mistaken for translations.
    ///     </para>
    /// </remarks>
    [AttributeUsage(AttributeTargets.Property, AllowMultiple = false, Inherited = true)]
    public sealed class MultilingualAttribute : Attribute
    {
        /// <summary>The suffix of the first slot, the property that carries the attribute.</summary>
        public const string PrimarySuffix = "1";

        /// <summary>The suffix of the second-language twin.</summary>
        public const string SecondarySuffix = "2";

        /// <summary>The suffix of the third-language twin.</summary>
        public const string TertiarySuffix = "3";
    }
}
