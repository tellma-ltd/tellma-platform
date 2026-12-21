// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Localization;
using Tellma.Core.Abstractions.Localization;

namespace Tellma.Core.Tests.Excel
{
    /// <summary>
    ///     Localizers whose server-only resources word a boolean as each language of a table gives it,
    ///     read by the language of the localization scope the words are rendered in.
    /// </summary>
    /// <param name="words">Each language's Yes and No.</param>
    internal sealed class FakeBooleanLocalizers(IReadOnlyDictionary<string, (string Yes, string No)> words) : IStringLocalizerFactory
    {
        /// <inheritdoc />
        public IStringLocalizer Create(Type resourceSource)
        {
            return new Localizer(words);
        }

        /// <inheritdoc />
        public IStringLocalizer Create(string baseName, string location)
        {
            return new Localizer(words);
        }

        /// <summary>The localizer: Yes and No in the scope's language, every other key as itself.</summary>
        /// <param name="words">Each language's Yes and No.</param>
        private sealed class Localizer(IReadOnlyDictionary<string, (string Yes, string No)> words) : IStringLocalizer
        {
            /// <inheritdoc />
            public LocalizedString this[string name]
            {
                get
                {
                    (string yes, string no) = words[LocalizationScope.Current?.Language ?? "en"];
                    string value = name switch
                    {
                        "Boolean_Yes" => yes,
                        "Boolean_No" => no,
                        _ => name,
                    };
                    return new LocalizedString(name, value);
                }
            }

            /// <inheritdoc />
            public LocalizedString this[string name, params object[] arguments] => this[name];

            /// <inheritdoc />
            public IEnumerable<LocalizedString> GetAllStrings(bool includeParentCultures)
            {
                return [];
            }
        }
    }
}
