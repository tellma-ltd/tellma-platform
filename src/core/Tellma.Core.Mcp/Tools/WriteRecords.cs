// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using System.Text.Json.Nodes;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Mcp.Hosting;

namespace Tellma.Core.Mcp.Tools
{
    // Spec 0016 §11.4: a write's result names its records by their display names in the caller's
    // content language, even though its messages are in the server's message language.
    /// <summary>
    ///     The records a write names in its answer: each record's id and display name, read from the
    ///     records a write answered with, or queried for a preview before it runs.
    /// </summary>
    internal static class WriteRecords
    {
        /// <summary>The largest integer a JSON reader holds exactly; an id above it is written as a string.</summary>
        private const long SafeInteger = 9_007_199_254_740_991;

        /// <summary>The records a write answered with, as <c>{ id, name }</c> items.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="stack">The stack.</param>
        /// <param name="written">The records.</param>
        /// <returns>The items, in the order the write answered the ids; an id whose record was not read back carries its id alone.</returns>
        public static JsonArray Named(IServiceProvider services, StackDescriptor stack, WrittenRecords written)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(stack);
            ArgumentNullException.ThrowIfNull(written);
            Renderer renderer = Renderer.Of(services, stack);

            // --- Each record's display-name values, read off the record by the columns' properties ---
            EntityMetadata metadata = services.GetRequiredService<IEntityMetadataProvider>().Get(stack.EntityType);
            Func<object, object?>[] getters = [.. renderer.Columns.Select(column => Getter(metadata, column))];
            Dictionary<long, string> names = [];
            foreach (object entity in written.Entities)
            {
                object?[] values = [.. getters.Select(getter => getter(entity))];
                if (values[0] is { } id)
                {
                    names[Convert.ToInt64(id, CultureInfo.InvariantCulture)] = renderer.Render(values);
                }
            }

            return Items(written.Ids, names);
        }

        /// <summary>Reads the display names of records by id, inactive records included, under the caller's read.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="stack">The stack.</param>
        /// <param name="ids">The ids.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The items, in the order of <paramref name="ids" />.</returns>
        /// <exception cref="NotFoundException">An id names no record the caller may read.</exception>
        public static async Task<JsonArray> ReadAsync(IServiceProvider services, StackDescriptor stack, IReadOnlyList<long> ids, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(stack);
            ArgumentNullException.ThrowIfNull(ids);
            Renderer renderer = Renderer.Of(services, stack);
            QueryRequest request = new()
            {
                Select = string.Join(", ", renderer.Columns),
                Filters = [$"Id in ({List(ids)})"],
                Take = ids.Count,
                IncludeInactive = true,
            };
            RowPage page = await StackInvoker.For(stack).QueryAsync(services, request, cancellationToken).ConfigureAwait(false);
            services.GetRequiredService<McpRequestAccess>().ApplyCultures();

            // --- The rows, each named; an id no row answered is absent, or hidden from the caller ---
            QueryRowSet rows = page.Rows;
            Dictionary<long, string> names = [];
            for (int row = 0; row < rows.RowCount; row++)
            {
                object?[] values = new object?[rows.Columns.Count];
                for (int column = 0; column < values.Length; column++)
                {
                    values[column] = rows.IsNull(column, row) ? null : rows.GetBuffer(column).GetValue(row);
                }

                names[Convert.ToInt64(values[0], CultureInfo.InvariantCulture)] = renderer.Render(values);
            }

            string[] absent = [.. ids.Where(id => !names.ContainsKey(id)).Distinct().Select(static id => id.ToString(CultureInfo.InvariantCulture))];
            return absent.Length > 0 ? throw new NotFoundException(stack.Resource, absent) : Items(ids, names);
        }

        /// <summary>Counts the descendants of tree records the caller may read, the records themselves left out.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="stack">The stack, a tree's.</param>
        /// <param name="ids">The records' ids.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>The count.</returns>
        public static async Task<long> DescendantsAsync(IServiceProvider services, StackDescriptor stack, IReadOnlyList<long> ids, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(stack);
            ArgumentNullException.ThrowIfNull(ids);

            // descendantOf is inclusive, and a record below another named one is counted once.
            QueryRequest request = new()
            {
                Select = "count()",
                Filters = [$"descendantOf(Id, {List(ids)}) and not (Id in ({List(ids)}))"],
                IncludeInactive = true,
                Aggregate = true,
            };
            RowPage page = await StackInvoker.For(stack).QueryAsync(services, request, cancellationToken).ConfigureAwait(false);
            services.GetRequiredService<McpRequestAccess>().ApplyCultures();
            return page.Rows.RowCount == 0 || page.Rows.IsNull(0, 0)
                ? 0
                : Convert.ToInt64(page.Rows.GetBuffer(0).GetValue(0), CultureInfo.InvariantCulture);
        }

        /// <summary>An id as the wire writes it: a number, or a long's digits when a JSON reader would round it.</summary>
        /// <param name="id">The id.</param>
        /// <returns>The JSON value.</returns>
        public static JsonNode Id(long id)
        {
            return id is > SafeInteger or < -SafeInteger
                ? JsonValue.Create(id.ToString(CultureInfo.InvariantCulture))
                : JsonValue.Create(id);
        }

        /// <summary>A list of ids as Queryex writes it.</summary>
        /// <param name="ids">The ids.</param>
        /// <returns>The ids, comma separated.</returns>
        private static string List(IReadOnlyList<long> ids)
        {
            return string.Join(", ", ids.Distinct().Select(static id => id.ToString(CultureInfo.InvariantCulture)));
        }

        /// <summary>The items of ids, each with its name when one was read.</summary>
        /// <param name="ids">The ids, in order.</param>
        /// <param name="names">The names read, by id.</param>
        /// <returns>The items.</returns>
        private static JsonArray Items(IReadOnlyList<long> ids, Dictionary<long, string> names)
        {
            JsonArray items = [];
            foreach (long id in ids)
            {
                JsonObject item = new() { ["id"] = Id(id) };
                if (names.TryGetValue(id, out string? name))
                {
                    item["name"] = name;
                }

                items.Add(item);
            }

            return items;
        }

        /// <summary>Reads a display-name column off a record: its property's getter, else the property by reflection.</summary>
        /// <param name="metadata">The entity's metadata.</param>
        /// <param name="column">The column, a property of the entity.</param>
        /// <returns>The getter.</returns>
        private static Func<object, object?> Getter(EntityMetadata metadata, string column)
        {
            return metadata.Properties.FirstOrDefault(property => string.Equals(property.Name, column, StringComparison.Ordinal))?.Getter
                ?? (entity => entity.GetType().GetProperty(column)?.GetValue(entity));
        }

        /// <summary>Renders the display names of one stack's records for the caller.</summary>
        /// <param name="Names">The renderer.</param>
        /// <param name="Entity">The entity's name.</param>
        /// <param name="Columns">The display-name columns the tenant's languages admit, <c>Id</c> first.</param>
        /// <param name="Context">The request's context: the caller's content language, culture and calendar.</param>
        private sealed record Renderer(IDisplayNames Names, string Entity, IReadOnlyList<string> Columns, RequestContext Context)
        {
            /// <summary>The renderer of a stack's records for the request's caller.</summary>
            /// <param name="services">The request's services.</param>
            /// <param name="stack">The stack.</param>
            /// <returns>The renderer.</returns>
            public static Renderer Of(IServiceProvider services, StackDescriptor stack)
            {
                RequestContext context = services.GetRequiredService<IRequestContextAccessor>().Current;
                MultilingualShape shape = context.TenantSettings?.Shape
                    ?? throw new InvalidOperationException("The request's context carries no tenant settings after its front door admitted it.");
                IDisplayNames names = services.GetRequiredService<IDisplayNames>();
                return new Renderer(names, stack.Resource, names.Columns(stack.Resource, shape), context);
            }

            /// <summary>Renders one record's name.</summary>
            /// <param name="values">Its display-name values, in the order of <see cref="Columns" />.</param>
            /// <returns>The name.</returns>
            public string Render(IReadOnlyList<object?> values)
            {
                return Names.Render(Entity, values, Context.ContentLanguageIndex, Context.CultureInfo, Context.CalendarSystem);
            }
        }
    }
}
