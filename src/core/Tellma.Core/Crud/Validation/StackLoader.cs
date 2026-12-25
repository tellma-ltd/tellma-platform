// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Queryex;

namespace Tellma.Core.Crud.Validation
{
    // Every stack that writes in one operation, the host and each enlisted one, shares the host's
    // loader. Spec 0015 §7.4 scopes an open lookup to the property that declares it, so a load that
    // names one is checked against the entities its own stack writes: the same rule then answers the
    // same whether its stack runs alone or enlisted, and whatever else the operation carries.
    /// <summary>
    ///     The loader as one stack's validators see it: the operation's shared loader, with the stack
    ///     whose entities may declare the reference a visible load names.
    /// </summary>
    /// <param name="loader">The operation's loader.</param>
    /// <param name="metadata">The tenant model's entity metadata.</param>
    /// <param name="resource">The stack's resource, its root entity's name.</param>
    internal sealed class StackLoader(ContextLoader loader, IEntityMetadataProvider metadata, string resource) : IContextLoader
    {
        /// <inheritdoc />
        public ContextRef<IReadOnlyDictionary<TK, T>> ByIds<T, TK>(IReadOnlyList<TK> ids, string? select = null)
            where TK : notnull
        {
            return loader.ByIds<T, TK>(ids, select);
        }

        /// <inheritdoc />
        public ContextRef<IReadOnlyDictionary<TK, T>> ByKey<T, TK>(string key, IReadOnlyList<TK> values, string? select = null)
            where TK : notnull
        {
            return loader.ByKey<T, TK>(key, values, select);
        }

        /// <inheritdoc />
        public ContextRef<IReadOnlyDictionary<TK, IReadOnlyList<TChild>>> ByParentIds<TChild, TK>(IReadOnlyList<TK> parentIds, string? select = null)
            where TK : notnull
        {
            return loader.ByParentIds<TChild, TK>(parentIds, select);
        }

        /// <inheritdoc />
        public ContextRef<IReadOnlyList<T>> Query<T>(FilterTree filter, QueryArguments? arguments = null, string? select = null)
        {
            return loader.Query<T>(filter, arguments, select);
        }

        /// <inheritdoc />
        public ContextRef<IReadOnlyList<T>> Visible<T>(FilterTree filter, QueryArguments? arguments = null, string? select = null)
        {
            return loader.Visible<T>(filter, arguments, select);
        }

        /// <inheritdoc />
        public ContextRef<IReadOnlyList<T>> Visible<T, TReferring>(string reference, FilterTree filter, QueryArguments? arguments = null, string? select = null)
        {
            return loader.VisibleThrough<T>(ReferenceOf(metadata.Get(typeof(TReferring)), reference, metadata.Get(typeof(T))), filter, arguments, select);
        }

        /// <inheritdoc />
        public ContextRef<QueryRowSet> Rows(QuerySpec spec, QueryArguments? arguments = null)
        {
            return loader.Rows(spec, arguments);
        }

        /// <inheritdoc />
        public ContextRef<bool> Exists(string root, FilterTree filter, QueryArguments? arguments = null)
        {
            return loader.Exists(root, filter, arguments);
        }

        /// <inheritdoc />
        public ContextRef<int> Count(string root, FilterTree filter, int cap, QueryArguments? arguments = null)
        {
            return loader.Count(root, filter, cap, arguments);
        }

        /// <inheritdoc />
        public ContextRef<IReadOnlyDictionary<TK, IReadOnlyList<TK>>> Ancestors<T, TK>(IReadOnlyList<TK> ids)
            where TK : notnull
        {
            return loader.Ancestors<T, TK>(ids);
        }

        /// <inheritdoc />
        public ContextRef<RawResult> Sql(FormattableString sql, SqlOptions? options = null)
        {
            // The text was checked where IContextLoader.Sql was called, and is passed on unchanged.
#pragma warning disable TELLMA0003
            return loader.Sql(sql, options);
#pragma warning restore TELLMA0003
        }

        /// <inheritdoc />
        public Task LoadAsync()
        {
            return loader.LoadAsync();
        }

        /// <inheritdoc />
        public void Prime<T, TK>(T entity)
            where TK : notnull
        {
            loader.Prime<T, TK>(entity);
        }

        /// <summary>The reference a visible load names, refused unless the stack writes the entity it is on and it points to the entity loaded.</summary>
        /// <param name="referring">The entity the property is on.</param>
        /// <param name="property">The foreign-key property's name.</param>
        /// <param name="target">The entity loaded.</param>
        /// <returns>The reference.</returns>
        /// <exception cref="ArgumentException">The stack does not write the entity, or the property is no reference of it to the target.</exception>
        private ReferenceMetadata ReferenceOf(EntityMetadata referring, string property, EntityMetadata target)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(property);

            // --- The entity is the stack's root, or a child at any depth below it ---
            if (metadata.All.FirstOrDefault(entity => entity.Name == resource) is not EntityMetadata root || !Holds(root))
            {
                throw new ArgumentException(
                    $"A visible load of {target.Name} names {referring.Name}.{property}, but the stack {resource} does not write {referring.Name}. Name a reference on the stack's own rows, at any depth.",
                    nameof(property));
            }

            // --- The property refers to the entity loaded ---
            ReferenceMetadata? reference = referring.References.FirstOrDefault(candidate => string.Equals(candidate.ForeignKey.Name, property, StringComparison.OrdinalIgnoreCase));
            return reference is null
                ? throw new ArgumentException(
                    $"A visible load of {target.Name} names {referring.Name}.{property}, which is no reference. Name a foreign-key property to {target.Name}.",
                    nameof(property))
                : reference.Target.Name == target.Name
                    ? reference
                    : throw new ArgumentException(
                        $"A visible load of {target.Name} names {referring.Name}.{reference.ForeignKey.Name}, which refers to {reference.Target.Name}. Name a foreign-key property to {target.Name}.",
                        nameof(property));

            bool Holds(EntityMetadata entity)
            {
                return entity.Name == referring.Name || entity.Children.Any(collection => Holds(collection.Child));
            }
        }
    }
}
