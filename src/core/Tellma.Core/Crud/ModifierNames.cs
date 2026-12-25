// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;
using Tellma.Core.Users;

namespace Tellma.Core.Crud
{
    // Spec 0015 §8: the modifier's name in the reader's content language, falling back to the primary
    // name when that twin is empty. A conflict is rare, so its names cost a round trip of their own
    // rather than a join on every update's images. A name is display data the conflict may leave out, so
    // a caller who may not read every user is told their own name and those their filter admits, as a
    // details read tells them, and one below the assurance that read asks for (spec 0014 §4.3) their
    // own name alone, rather than refused.
    /// <summary>
    ///     Reads the names of the users who last modified conflicting rows, those the caller may be told
    ///     of, whether the save compared the stamps itself or its persist found the conflict.
    /// </summary>
    internal static class ModifierNames
    {
        /// <summary>A user's name columns, in language order.</summary>
        private static readonly string[] NameColumns = MultilingualSlots.NamesOf("Name");

        /// <summary>Loads the names of users.</summary>
        /// <param name="runner">The runner the read goes through.</param>
        /// <param name="accessor">The scope's request context, whose content language the names are in.</param>
        /// <param name="named">Whom the caller may be named.</param>
        /// <param name="map">The tenant schema's map.</param>
        /// <param name="userIds">The users' ids.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>
        ///     The name, in the reader's language, of each user the caller may be told of; empty when the
        ///     tenant's schema holds no users.
        /// </returns>
        public static async Task<IReadOnlyDictionary<int, string?>> ReadAsync(
            IGuardedBatchRunner runner, IRequestContextAccessor accessor, NamedModifiers named, QueryexSchemaMap map, int[] userIds, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(runner);
            ArgumentNullException.ThrowIfNull(accessor);
            ArgumentNullException.ThrowIfNull(map);
            ArgumentNullException.ThrowIfNull(userIds);

            // --- Without a filter whom to name is known here, and nobody to name is nothing to read ---
            int[] told = named.Filter is null ? [.. userIds.Where(id => named.Include(id))] : userIds;
            if (told.Length == 0)
            {
                return new Dictionary<int, string?>();
            }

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

            // --- One read of the users: unfiltered when the caller may be told every name it asks for,
            // else of the caller and whoever their filter admits ---
            FilterTree? admitted = named.Filter is FilterTree filter ? FilterTree.Or([FilterTree.Leaf(UserAccessCriteria.OwnRowFilter), filter]) : null;
            BatchResult<RowPage>? page = null;
            QueryRowSet rows = await runner.RunAsync(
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
                            Filter = admitted,
                            Restrictions = [new KeySetRestriction(key, KeyTables.Bind(batch, told).Name)],
                        },
                        arguments: null,
                        options: null);
                    return ValueTask.CompletedTask;
                },
                (_, _) => page!.Value.Rows,
                cancellationToken).ConfigureAwait(false);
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

        /// <summary>
        ///     Adds to a conflict a persist found the names the caller's filter on users admits. The
        ///     persist's failure names whoever the caller may be told of without a query; a read of the
        ///     users decides the others.
        /// </summary>
        /// <param name="failure">What the persist's failure was translated to.</param>
        /// <param name="runner">The runner the read goes through.</param>
        /// <param name="accessor">The scope's request context.</param>
        /// <param name="named">Whom the caller may be named.</param>
        /// <param name="map">The tenant schema's map.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The conflict with the names; the failure itself when it is no conflict or no name is missing that the filter may admit.</returns>
        public static async Task<Exception> CompleteAsync(
            Exception failure, IGuardedBatchRunner runner, IRequestContextAccessor accessor, NamedModifiers named, QueryexSchemaMap map, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(failure);
            if (named.Filter is null || failure is not ConcurrencyException conflict)
            {
                return failure;
            }

            int[] unnamed = [.. conflict.Conflicts
                .Where(static row => row is { IsMissing: false, ModifiedByName: null })
                .Select(static row => row.ModifiedById)
                .OfType<int>()
                .Distinct()];
            if (unnamed.Length == 0)
            {
                return failure;
            }

            IReadOnlyDictionary<int, string?> names;
            try
            {
                names = await ReadAsync(runner, accessor, named, map, unnamed, cancellationToken).ConfigureAwait(false);
            }
            catch (DataAccessException)
            {
                // The names are display data: the conflict is the answer, with the ids alone.
                return failure;
            }

            return new ConcurrencyException(
                conflict.Code,
                [.. conflict.Conflicts.Select(row => row is { IsMissing: false, ModifiedByName: null, ModifiedById: int id } ? row with { ModifiedByName = names.GetValueOrDefault(id) } : row)]);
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
