// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;

namespace Tellma.Core.Crud
{
    // Spec 0015 §8: the modifier's name in the reader's content language, falling back to the primary
    // name when that twin is empty. A conflict is rare, so its names cost a round trip of their own
    // rather than a join on every update's images; a conflict the persist finds brings them in its own
    // rows. Unlike the spec, the name is given to every caller, whatever they may read of users: who may
    // read a row may read the display fields of what it references, its last modifier among them.
    /// <summary>
    ///     Reads the names of the users who last modified conflicting rows, for a save that compared the
    ///     stamps itself before its persist.
    /// </summary>
    internal static class ModifierNames
    {
        /// <summary>A user's name columns, in language order.</summary>
        private static readonly string[] NameColumns = MultilingualSlots.NamesOf("Name");

        /// <summary>Loads the names of users.</summary>
        /// <param name="runner">The runner the read goes through.</param>
        /// <param name="accessor">The scope's request context, whose content language the names are in.</param>
        /// <param name="map">The tenant schema's map.</param>
        /// <param name="userIds">The users' ids.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>
        ///     Each user's name in the reader's language; empty when the tenant's schema holds no users,
        ///     or when the read fails.
        /// </returns>
        public static async Task<IReadOnlyDictionary<int, string?>> ReadAsync(
            IGuardedBatchRunner runner, IRequestContextAccessor accessor, QueryexSchemaMap map, int[] userIds, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(runner);
            ArgumentNullException.ThrowIfNull(accessor);
            ArgumentNullException.ThrowIfNull(map);
            ArgumentNullException.ThrowIfNull(userIds);

            // --- The name columns the tenant's schema declares ---
            if (map.Schema.FindEntity(CoreResources.User) is not EntityDescriptor users)
            {
                return new Dictionary<int, string?>();
            }

            string[] columns = [.. NameColumns.Where(name => users.Properties.Any(property => property.Name == name))];
            if (columns.Length == 0)
            {
                return new Dictionary<int, string?>();
            }

            // --- One read of the users' display names alone, which no filter on users narrows ---
            BatchResult<RowPage>? page = null;
            QueryRowSet rows;
            try
            {
                rows = await runner.RunAsync(
                    BatchPurpose.Validate,
                    (_, batch) =>
                    {
                        batch.Limits = QueryexProfiles.PipelineLimits;
                        string key = users.Key.Name;
                        page = batch.Rows(
                            new QuerySpec
                            {
                                Root = users,
                                Select = $"{key},{string.Join(',', columns)}",
                                Restrictions = [new KeySetRestriction(key, KeyTables.Bind(batch, userIds).Name)],
                            },
                            arguments: null,
                            options: null);
                        return ValueTask.CompletedTask;
                    },
                    (_, _) => page!.Value.Rows,
                    cancellationToken).ConfigureAwait(false);
            }
            catch (Exception failure) when (failure is not (OperationCanceledException or TenantNotFoundException))
            {
                // The names are display data: the conflict is the answer, with the ids alone. Only a
                // caller who is no longer a member is told nothing more.
                return new Dictionary<int, string?>();
            }

            RequestContext current = accessor.Current;
            current.ApplyCultures();
            int language = current.ContentLanguageIndex;

            // --- Each user's name in the reader's language, else the primary one ---
            Dictionary<int, string?> names = new(rows.RowCount);
            Array ids = rows.GetBuffer(0);
            for (int row = 0; row < rows.RowCount; row++)
            {
                string? primary = Text(rows, 1, row);
                int twin = Array.IndexOf(columns, MultilingualSlots.NameOf("Name", language));
                string? localized = twin > 0 ? Text(rows, twin + 1, row) : null;
                names[Convert.ToInt32(ids.GetValue(row), CultureInfo.InvariantCulture)] = string.IsNullOrEmpty(localized) ? primary : localized;
            }

            return names;
        }

        /// <summary>A text cell of a loaded row set.</summary>
        /// <param name="rows">The rows.</param>
        /// <param name="column">The column.</param>
        /// <param name="row">The row.</param>
        /// <returns>The text, or null.</returns>
        private static string? Text(QueryRowSet rows, int column, int row)
        {
            return rows.IsNull(column, row) ? null : (string?)rows.GetBuffer(column).GetValue(row);
        }
    }
}
