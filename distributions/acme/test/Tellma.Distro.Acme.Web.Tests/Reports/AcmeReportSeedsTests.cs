// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using Tellma.Distro.Acme.Reports;

namespace Tellma.Distro.Acme.Web.Tests.Reports
{
    /// <summary>
    ///     Acme's standard report seeds against their embedded documents: the label keys the
    ///     sales-by-center seed spells in C#, which the resource audit counts as used, are exactly
    ///     those its document names.
    /// </summary>
    public sealed class AcmeReportSeedsTests
    {
        /// <summary>The sales-by-center seed's label keys are exactly the label keys of its embedded document, in document order.</summary>
        [Fact]
        public void The_sales_by_center_label_keys_are_exactly_those_its_document_names()
        {
            Assert.Equal(AcmeReportSeeds.SalesByCenterDocument, AcmeReportSeeds.SalesByCenter.DocumentResource);
            using Stream stream = typeof(AcmeReportSeeds).Assembly.GetManifestResourceStream(AcmeReportSeeds.SalesByCenterDocument)
                ?? throw new InvalidOperationException($"The Acme assembly embeds no '{AcmeReportSeeds.SalesByCenterDocument}'.");
            using var document = JsonDocument.Parse(stream);

            List<string> named = [];
            Collect(document.RootElement, named);

            Assert.Equal(AcmeReportSeeds.SalesByCenterLabelKeys, named);
        }

        /// <summary>Adds every <c>labelKey</c> string under an element, depth first in document order.</summary>
        /// <param name="element">The element.</param>
        /// <param name="keys">The keys found so far.</param>
        private static void Collect(JsonElement element, List<string> keys)
        {
            if (element.ValueKind == JsonValueKind.Object)
            {
                foreach (JsonProperty property in element.EnumerateObject())
                {
                    if (property.NameEquals("labelKey") && property.Value.ValueKind == JsonValueKind.String)
                    {
                        keys.Add(property.Value.GetString()!);
                    }
                    else
                    {
                        Collect(property.Value, keys);
                    }
                }
            }
            else if (element.ValueKind == JsonValueKind.Array)
            {
                foreach (JsonElement item in element.EnumerateArray())
                {
                    Collect(item, keys);
                }
            }
        }
    }
}
