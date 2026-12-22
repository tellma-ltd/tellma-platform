// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Queryex;
using Tellma.Queryex.Testing.Schema;

namespace Tellma.Queryex.Testing.Corpus
{
    /// <summary>The queries that read localized fields, each compiled for a reader of every slot.</summary>
    public static partial class QueryCorpus
    {
        /// <summary>The localized fields, in every clause and for every reader.</summary>
        /// <returns>The cases.</returns>
        /// <remarks>
        ///     Read against the fixture's four items: two share a name in slot 1 and two others in slot
        ///     2, and every slot but the first is empty somewhere.
        /// </remarks>
        private static IEnumerable<QueryCase> Localized()
        {
            // Fields of three slots, of two and of one, beside the slots themselves, and through an
            // optional navigation.
            foreach (QueryCase entry in PerSlot("localized-select", new QuerySpec
            {
                Root = LedgerFixture.Item,
                Select = "Id, Name, Name1, Name2, Title, Motto, Parent.Name",
                OrderBy = "Id",
            }))
            {
                yield return entry;
            }

            // Slot 1 stays a bare column, so an index over it still seeks; a slot by its own name
            // never falls back.
            foreach (QueryCase entry in PerSlot("localized-filter", new QuerySpec
            {
                Root = LedgerFixture.Item,
                Select = "Id",
                Filter = FilterTree.Or(
                [
                    FilterTree.Leaf("Name = 'Bolt' and Title is null"),
                    FilterTree.Leaf("Title != 'Tool' and Name2 is null"),
                    FilterTree.Via("Parent", FilterTree.Leaf("Name in ('Anvil', 'Enclume')")),
                ]),
            }))
            {
                yield return entry;
            }

            // For a reader of slot 1 the second term is the first one's column, which the backend
            // refuses twice in one ordering.
            foreach (QueryCase entry in PerSlot("localized-order", new QuerySpec
            {
                Root = LedgerFixture.Item,
                Select = "Id",
                OrderBy = "Name desc, Name1, Title, Id",
            }))
            {
                yield return entry;
            }

            foreach (QueryCase entry in PerSlot("localized-order-selected", new QuerySpec
            {
                Root = LedgerFixture.Item,
                Select = "Name1, Name, Name2",
                OrderBy = "Name, Name1",
                Take = 3,
            }))
            {
                yield return entry;
            }

            // Rows group by the text the reader sees, so how many groups there are is the reader's too.
            foreach (QueryCase entry in PerSlot("localized-group", new QuerySpec
            {
                Root = LedgerFixture.Item,
                Aggregate = true,
                Select = "Name, sum(Quantity)",
                Having = FilterTree.Leaf("min(Name) != 'Clamp'"),
                OrderBy = "Name",
            }))
            {
                yield return entry;
            }

            // Two keys that are one column for a reader of slot 1, ordered by both for the page.
            foreach (QueryCase entry in PerSlot("localized-group-paged", new QuerySpec
            {
                Root = LedgerFixture.Item,
                Aggregate = true,
                Select = "Name, Name1, Title, sum(Quantity)",
                OrderBy = "sum(Quantity) desc",
                Skip = 1,
                Take = 10,
            }))
            {
                yield return entry;
            }

            foreach (QueryCase entry in PerSlot("localized-aggregate", new QuerySpec
            {
                Root = LedgerFixture.Item,
                Aggregate = true,
                Select = "min(Name), max(Title), count(Title), sum(Quantity, Name = 'Anvil')",
            }))
            {
                yield return entry;
            }

            // The criterion that may not read a localized field names a slot, and what stands beside it
            // still may read one.
            foreach (QueryCase entry in PerSlot("localized-beside-neutral", new QuerySpec
            {
                Root = LedgerFixture.Item,
                Select = "Id, Name",
                Filter = FilterTree.And(
                [
                    FilterTree.Leaf("Name != 'Bolt'"),
                    FilterTree.LanguageNeutral(FilterTree.Or([FilterTree.Leaf("Name1 = 'Anvil'"), FilterTree.Leaf("Quantity < 4")])),
                ]),
                OrderBy = "Id",
            }))
            {
                yield return entry;
            }
        }

        /// <summary>The localized fields a language-neutral criterion refuses, wherever they sit in it.</summary>
        /// <returns>The cases.</returns>
        private static IEnumerable<QueryCase> LocalizedRefusals()
        {
            yield return Refused(
                "localized-neutral-leaf",
                FilterTree.LanguageNeutral(FilterTree.Leaf("Quantity > 1 and Name = 'Anvil'")),
                "Filter",
                17);

            yield return Refused(
                "localized-neutral-via",
                FilterTree.LanguageNeutral(FilterTree.Not(FilterTree.Via("Parent", FilterTree.Leaf("contains(Name, 'v')")))),
                "Filter.Not.Via[Parent]",
                9);

            yield return Refused(
                "localized-neutral-exists",
                FilterTree.And(
                [
                    FilterTree.Leaf("Name != 'Bolt'"),
                    FilterTree.LanguageNeutral(FilterTree.Exists("Item", "Parent", FilterTree.Leaf("Name = 'Bolt'"))),
                ]),
                "Filter.And[1].Exists[Item]",
                0);

            // A field with one slot reads the same for everyone today; a second language would change
            // that without the criterion changing.
            yield return Refused(
                "localized-neutral-one-slot",
                FilterTree.LanguageNeutral(FilterTree.Leaf("Motto = 'Firm'")),
                "Filter",
                0,
                "Motto");
        }

        /// <summary>One query as a reader of each slot gets it.</summary>
        /// <param name="id">The case's name, which the slot follows.</param>
        /// <param name="spec">The query.</param>
        /// <returns>The cases.</returns>
        private static IEnumerable<QueryCase> PerSlot(string id, QuerySpec spec)
        {
            return Enumerable.Range(1, 3).Select(slot =>
                Query(id + "-slot" + slot.ToString(CultureInfo.InvariantCulture), spec) with { ContentSlot = slot });
        }

        /// <summary>One refused criterion.</summary>
        /// <param name="id">The case's name.</param>
        /// <param name="filter">The filter.</param>
        /// <param name="location">Where the localized field is reported.</param>
        /// <param name="start">Where it starts in that text.</param>
        /// <param name="field">The field.</param>
        /// <returns>The case.</returns>
        private static QueryCase Refused(string id, FilterTree filter, string location, int start, string field = "Name")
        {
            return Query(id, new QuerySpec { Root = LedgerFixture.Item, Select = "Id, Name", Filter = filter }) with
            {
                Diagnostics = ["QX3008"],
                Sites =
                [
                    new DiagnosticSite(
                        "QX3008",
                        location,
                        new QueryexSpan(start, field.Length),
                        new Dictionary<string, string> { ["name"] = field }),
                ],
            };
        }
    }
}
