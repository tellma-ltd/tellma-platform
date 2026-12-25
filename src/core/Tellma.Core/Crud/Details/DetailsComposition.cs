// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Numerics;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;

namespace Tellma.Core.Crud.Details
{
    // The plan is spec 0015 §5.3: the statements it appends, the extras' name rules, the record
    // permissions read after the batch, and the result in request order.
    /// <summary>
    ///     One composition of a details plan on one batch: the handles of its statements, the extras
    ///     its producers added, and the reads behind the record permissions. After the batch it
    ///     assembles the result: the visible rows in request order, what they point at, and each
    ///     requested extra serialised.
    /// </summary>
    /// <typeparam name="TEntity">The stack's entity type.</typeparam>
    /// <typeparam name="TKey">The stack's key type.</typeparam>
    internal sealed class DetailsComposition<TEntity, TKey>
        where TEntity : Entity<TKey>
        where TKey : struct, IBinaryInteger<TKey>
    {
        /// <summary>The batch the plan composes on.</summary>
        private readonly IDataBatch _batch;

        /// <summary>The service's hooks, which judge each row's abilities.</summary>
        private readonly IEntityBehavior<TEntity, TKey> _behavior;

        /// <summary>The request.</summary>
        private readonly DetailsRequest _request;

        /// <summary>The extras the request includes, by name.</summary>
        private readonly HashSet<string> _requested;

        /// <summary>The ids in request order, distinct; null when every row is read.</summary>
        private readonly IReadOnlyList<TKey>? _ids;

        /// <summary>The handle of the main-ids statement, whose rows are the visible ids; null on a read over given ids.</summary>
        private readonly BatchResult<RowPage>? _main;

        /// <summary>The handle of the entity query.</summary>
        private readonly BatchResult<EntityQueryResult<TEntity>> _entities;

        /// <summary>The grouped reads of what each collection level points at.</summary>
        private readonly List<(DetailsTargets Targets, BatchResult<RowPage> Rows)> _targets = [];

        /// <summary>
        ///     The producers' reads of other entities whose rows a computed extra receives, and whose
        ///     related columns join the read's related entities or fill the extra's own.
        /// </summary>
        private readonly List<EntityRowsRead> _rowReads = [];

        /// <summary>The extras the producers added, by name, each producing its value after the batch; null for one omitted on purpose.</summary>
        private readonly Dictionary<string, Func<IReadOnlyList<TEntity>, JsonElement>?> _extras = new(StringComparer.Ordinal);

        /// <summary>Decides a securable from the permission set the batch is composed under.</summary>
        private readonly Func<string, string, AccessDecision> _decide;

        /// <summary>What turns rows read into related entities.</summary>
        private readonly DetailsMaterials _materials;

        /// <summary>The root's references to users the caller may not all be named; empty when the rows name everyone.</summary>
        private readonly IReadOnlyList<ReferenceMetadata> _audited;

        /// <summary>The record permissions' abilities and their reads; null when the extra is not requested.</summary>
        private List<(RecordAbility Ability, BatchResult<RowPage>? Reach)>? _abilities;

        /// <summary>Creates a composition and appends the rows' statements: the main ids, the entity query, and each collection level's targets.</summary>
        /// <param name="batch">The batch.</param>
        /// <param name="behavior">The service's hooks.</param>
        /// <param name="request">The request.</param>
        /// <param name="ids">The ids in request order, distinct; null when every row is read.</param>
        /// <param name="root">The stack's schema entity.</param>
        /// <param name="readFilter">The caller's row filter on the stack's read; null when unrestricted.</param>
        /// <param name="idsSource">The table of the ids already visible, as a save's read-back passes; null to read them under the filter.</param>
        /// <param name="projection">What the read selects.</param>
        /// <param name="audited">The root's references to users whom the result lists as unnamed when no read of the plan names them.</param>
        /// <param name="materials">What turns rows read into related entities.</param>
        /// <param name="decide">Decides a securable from the permission set the batch is composed under, for the producers.</param>
        public DetailsComposition(
            IDataBatch batch,
            IEntityBehavior<TEntity, TKey> behavior,
            DetailsRequest request,
            IReadOnlyList<TKey>? ids,
            EntityDescriptor root,
            FilterTree? readFilter,
            SqlIdentifier? idsSource,
            DetailsProjection projection,
            IReadOnlyList<ReferenceMetadata> audited,
            DetailsMaterials materials,
            Func<string, string, AccessDecision> decide)
        {
            _batch = batch;
            _decide = decide;
            _behavior = behavior;
            _request = request;
            _requested = new HashSet<string>(request.Include, StringComparer.Ordinal);
            _ids = ids;
            _audited = audited;
            _materials = materials;
            string key = root.Key.Name;

            // --- 1. The main ids: row-level security decides visibility here and nowhere else ---
            if (idsSource is null)
            {
                IReadOnlyList<KeySetRestriction> restrictions = ids is null ? [] : [new KeySetRestriction(key, KeyTables.Bind(batch, ids).Name)];
                _main = batch.Rows(
                    new QuerySpec { Root = root, Select = key, Filter = readFilter, OrderBy = ids is null ? key : null, Restrictions = restrictions },
                    arguments: null,
                    new RowQueryOptions { CaptureKeys = true });
                idsSource = KeyTables.Of(batch).KeysOf(_main)
                    ?? throw new InvalidOperationException("The main-ids statement captured no keys, so the details plan has no visible ids to restrict on.");
            }

            IdsSource = idsSource;

            // --- 2. The rows, every collection, and the related projection along the expansion ---
            _entities = batch.Query(new EntityQuery<TEntity>
            {
                Select = projection.RootSelect,
                AllProperties = true,
                Restrictions = [new KeySetRestriction(key, IdsSource.Name)],
                Children = projection.Children,
            });
            foreach (DetailsTargets targets in projection.Targets)
            {
                BatchResult<RowPage> rows = batch.Rows(
                    new QuerySpec { Root = targets.Root, Select = targets.Select, Aggregate = true, Filter = targets.Filter, Restrictions = [new KeySetRestriction(targets.KeyPath, IdsSource.Name)] },
                    arguments: null,
                    options: null);
                _targets.Add((targets, rows));
            }
        }

        /// <summary>The table of the visible ids, which every extra joins.</summary>
        public SqlIdentifier IdsSource { get; }

        /// <summary>Whether an extra is already added, or omitted on purpose, under a name.</summary>
        /// <param name="name">The name.</param>
        /// <returns>True when added or omitted.</returns>
        public bool Has(string name)
        {
            return _extras.ContainsKey(name);
        }

        /// <summary>A producer's sink: the plan's statements, held to the names the producer declares.</summary>
        /// <param name="producer">The producer's class, for the refusals.</param>
        /// <param name="declared">The extras the producer declares.</param>
        /// <returns>The sink.</returns>
        public IDetailsPlanSink<TEntity> SinkFor(Type producer, IReadOnlySet<string> declared)
        {
            return new ProducerSink(this, producer, declared);
        }

        /// <summary>
        ///     Appends the reads of the record permissions: one per ability whose grant is filtered,
        ///     over the visible ids under the grant's filter.
        /// </summary>
        /// <param name="abilities">Each ability the caller is granted, with its decision's row filter when the grant is filtered.</param>
        public void AddPermissions(IReadOnlyList<(RecordAbility Ability, FilterTree? Filter)> abilities)
        {
            ArgumentNullException.ThrowIfNull(abilities);
            _abilities = [];
            foreach ((RecordAbility ability, FilterTree? filter) in abilities)
            {
                BatchResult<RowPage>? reach = filter is null
                    ? null
                    : _batch.Rows(
                        new QuerySpec { Root = RootOf(), Select = KeyName(), Filter = filter, Restrictions = [new KeySetRestriction(KeyName(), IdsSource.Name)] },
                        arguments: null,
                        options: null);
                _abilities.Add((ability, reach));
            }
        }

        /// <summary>
        ///     Assembles the result after the batch: the visible rows in request order, what they and
        ///     their collections point at, and each requested extra in request order.
        /// </summary>
        /// <returns>The result.</returns>
        public EntitiesResult<TEntity> Complete()
        {
            // --- The visible rows, in request order ---
            EntityQueryResult<TEntity> loaded = _entities.Value;
            Dictionary<TKey, TEntity> byId = [];
            foreach (TEntity entity in loaded.Entities)
            {
                byId[entity.Id] = entity;
            }

            // The requested ids keep their order; with none, the main ids' key order, else the rows'.
            // An id the main ids did not admit has no row: the entity query reads the visible ids only.
            IEnumerable<TKey> order = _ids
                ?? (_main is not null ? Keys(_main.Value.Rows) : loaded.Entities.Select(static entity => entity.Id));
            List<TEntity> visible = [];
            foreach (TKey id in order)
            {
                if (byId.TryGetValue(id, out TEntity? entity))
                {
                    visible.Add(entity);
                }
            }

            // --- What the rows point at, and what their collections point at, each entity once ---
            RelatedEntities related = Related(loaded.Related);

            // --- The extras, in request order ---
            OrderedDictionary<string, JsonElement> extras = new(StringComparer.Ordinal);
            foreach (string name in _request.Include.Distinct(StringComparer.Ordinal))
            {
                if (string.Equals(name, StackDescriptorBuilder.PermissionsExtra, StringComparison.Ordinal))
                {
                    extras[name] = Serialize(Permissions(visible));
                }
                else if (_extras.TryGetValue(name, out Func<IReadOnlyList<TEntity>, JsonElement>? produce) && produce is not null)
                {
                    // An extra omitted on purpose has no producer and is absent.
                    extras[name] = produce(visible);
                }
            }

            return new EntitiesResult<TEntity>
            {
                Ids = [.. visible.Select(static entity => long.CreateChecked(entity.Id))],
                Entities = visible,
                Related = related,
                UnnamedUsers = Unnamed(visible, related),
                Extras = _request.Include.Count == 0 ? null : extras,
            };
        }

        /// <summary>The users the visible rows' audit columns hold whom the related entities do not name.</summary>
        /// <param name="visible">The visible rows.</param>
        /// <param name="related">The related entities.</param>
        /// <returns>The users' ids, ascending; null when there is none.</returns>
        private int[]? Unnamed(List<TEntity> visible, RelatedEntities related)
        {
            SortedSet<int> unnamed = [];
            foreach (ReferenceMetadata reference in _audited)
            {
                HashSet<object> held = related.Sets.TryGetValue(reference.Target.Name, out RelatedEntitySet? set)
                    ? [.. set.Entities.Select(user => reference.Target.Key.Getter(user)!)]
                    : [];
                foreach (TEntity row in visible)
                {
                    if (reference.ForeignKey.Getter(row) is int id && !held.Contains(id))
                    {
                        _ = unnamed.Add(id);
                    }
                }
            }

            return unnamed.Count == 0 ? null : [.. unnamed];
        }

        /// <summary>The keys of a row set's first column.</summary>
        /// <param name="rows">The rows.</param>
        /// <returns>The keys, in row order.</returns>
        private static List<TKey> Keys(QueryRowSet rows)
        {
            List<TKey> keys = new(rows.RowCount);
            Array buffer = rows.GetBuffer(0);
            for (int row = 0; row < rows.RowCount; row++)
            {
                if (!rows.IsNull(0, row))
                {
                    keys.Add(buffer switch
                    {
                        int[] ints => TKey.CreateChecked(ints[row]),
                        long[] longs => TKey.CreateChecked(longs[row]),
                        _ => TKey.CreateChecked(Convert.ToInt64(buffer.GetValue(row), CultureInfo.InvariantCulture)),
                    });
                }
            }

            return keys;
        }

        /// <summary>Serialises an extra's value as the wire writes it.</summary>
        /// <typeparam name="TValue">The value's type.</typeparam>
        /// <param name="value">The value.</param>
        /// <returns>The JSON.</returns>
        private static JsonElement Serialize<TValue>(TValue value)
        {
            return JsonSerializer.SerializeToElement(value, TellmaJson.Options);
        }

        /// <summary>
        ///     The related entities of the rows and of their collections, each entity once with the
        ///     columns all its sources carried; on the way, fills the rows of every producer's read, and
        ///     the related entities of each read that keeps them to its extra.
        /// </summary>
        /// <param name="rows">The related entities the entity query gathered from the rows.</param>
        /// <returns>The related entities.</returns>
        private RelatedEntities Related(RelatedEntities rows)
        {
            // --- The producers' reads that keep what their rows point at to their extra: each its own collector ---
            foreach (EntityRowsRead read in _rowReads.Where(static read => read.OwnsRelated))
            {
                RelatedCollector own = new();
                read.Rows = _materials.Materializer.Read(_materials.Map, read.Entity, read.Read.Value.Rows, own).Instances;
                read.Related = _materials.Materializer.Build(own);
            }

            if (_targets.Count == 0 && !_rowReads.Exists(static read => !read.OwnsRelated))
            {
                return rows;
            }

            RelatedCollector collector = new();
            foreach (RelatedEntitySet set in rows.Sets.Values)
            {
                EntityMaterializer.AddWhole(collector, _materials.Metadata.Get(set.EntityType), set.Entities, set.Projection);
            }

            foreach ((DetailsTargets targets, BatchResult<RowPage> read) in _targets)
            {
                // The level's own instances are empty shells: every column of the grouped read is a related one.
                _ = _materials.Materializer.Read(_materials.Map, targets.Child, read.Value.Rows, collector);
            }

            // --- The producers' reads of other entities: their own columns fill the rows a computed
            // extra receives, and their related columns join the related entities ---
            foreach (EntityRowsRead read in _rowReads.Where(static read => !read.OwnsRelated))
            {
                read.Rows = _materials.Materializer.Read(_materials.Map, read.Entity, read.Read.Value.Rows, collector).Instances;
            }

            return _materials.Materializer.Build(collector);
        }

        /// <summary>
        ///     The record permissions of the visible rows: per row, each granted ability its filter
        ///     does not reach, then each remaining ability the service's rule refuses.
        /// </summary>
        /// <param name="visible">The visible rows, in request order.</param>
        /// <returns>One entry per visible row, in request order.</returns>
        private List<RecordPermissions<TKey>> Permissions(List<TEntity> visible)
        {
            // --- Which visible rows each filtered grant reaches ---
            List<(RecordAbility Ability, HashSet<TKey>? Reached)> abilities = [];
            foreach ((RecordAbility ability, BatchResult<RowPage>? reach) in _abilities ?? [])
            {
                abilities.Add((ability, reach is null ? null : [.. Keys(reach.Value.Rows)]));
            }

            // --- Per row: outside the filter first, then the rule ---
            List<RecordPermissions<TKey>> permissions = new(visible.Count);
            foreach (TEntity row in visible)
            {
                Dictionary<string, string> refused = new(StringComparer.Ordinal);
                foreach ((RecordAbility ability, HashSet<TKey>? reached) in abilities)
                {
                    if (reached is not null && !reached.Contains(row.Id))
                    {
                        refused[ability.Name] = RecordAbilities.OutsideFilter;
                    }
                    else if (_behavior.RefuseOnRecord(row, ability.Name) is string reason)
                    {
                        refused[ability.Name] = reason;
                    }
                }

                permissions.Add(new RecordPermissions<TKey>(row.Id, refused));
            }

            return permissions;
        }

        /// <summary>The stack's schema entity, which every keyed read of the plan is rooted at.</summary>
        /// <returns>The entity.</returns>
        private EntityDescriptor RootOf()
        {
            return _materials.Root;
        }

        /// <summary>The stack's key name.</summary>
        /// <returns>The name.</returns>
        private string KeyName()
        {
            return _materials.Root.Key.Name;
        }

        /// <summary>Records an extra under a name, or its omission, by the name rules every producer is held to.</summary>
        /// <param name="producer">The producer's class.</param>
        /// <param name="declared">The extras it declares.</param>
        /// <param name="name">The extra's name.</param>
        /// <param name="produce">Produces the value after the batch; null for an extra omitted on purpose.</param>
        /// <exception cref="InvalidOperationException">The name is not requested, not declared by the producer, or already added or omitted.</exception>
        private void Add(Type producer, IReadOnlySet<string> declared, string name, Func<IReadOnlyList<TEntity>, JsonElement>? produce)
        {
            string verb = produce is null ? "omits" : "adds";
            if (!declared.Contains(name))
            {
                throw new InvalidOperationException(
                    $"{producer.Name} {verb} the details extra '{name}', which its [DetailsExtras] does not declare. Declare every extra a class adds or omits.");
            }

            if (!_requested.Contains(name))
            {
                throw new InvalidOperationException(
                    $"{producer.Name} {verb} the details extra '{name}', which the request does not include. Add or omit only the extras the plan's request includes.");
            }

            if (!_extras.TryAdd(name, produce))
            {
                throw new InvalidOperationException($"{producer.Name} adds or omits the details extra '{name}' a second time. Add or omit each extra once.");
            }
        }

        /// <summary>Refuses raw text that declares a write: every statement of a details plan is a read.</summary>
        /// <param name="producer">The producer's class.</param>
        /// <param name="options">The statement's options.</param>
        /// <exception cref="InvalidOperationException">The statement declares a write.</exception>
        private static void RequireRead(Type producer, SqlOptions options)
        {
            if (options.Writes.Count > 0)
            {
                throw new InvalidOperationException(
                    $"{producer.Name} appends raw text that declares writes to a details plan. A details plan reads only; declare no written table.");
            }
        }

        /// <summary>A producer's view of the plan: the plan's statements, held to the names the producer declares.</summary>
        /// <param name="owner">The composition.</param>
        /// <param name="producer">The producer's class.</param>
        /// <param name="declared">The extras it declares.</param>
        private sealed class ProducerSink(DetailsComposition<TEntity, TKey> owner, Type producer, IReadOnlySet<string> declared) : IDetailsPlanSink<TEntity>
        {
            /// <inheritdoc />
            public void AddExtra(string name, FormattableString sql, SqlOptions? options)
            {
                options ??= SqlOptions.None;
                RequireRead(producer, options);
                if (options.ResultSets < 1)
                {
                    throw new InvalidOperationException(
                        $"{producer.Name} adds the details extra '{name}' as raw text that declares no result set. Declare the result sets it returns; the first is the extra.");
                }

                BatchResult<RawResult>? read = null;
                owner.Add(producer, declared, name, _ => Serialize(read!.Value.ResultSets[0]));
#pragma warning disable TELLMA0003
                read = owner._batch.Sql(sql, options);
#pragma warning restore TELLMA0003
            }

            /// <inheritdoc />
            public void AddExtra(string name, QuerySpec spec, QueryArguments? arguments)
            {
                BatchResult<RowPage>? read = null;
                owner.Add(producer, declared, name, _ => Serialize(read!.Value.Rows));
                read = owner._batch.Rows(spec, arguments, options: null);
            }

            /// <inheritdoc />
            public BatchResult<RowPage> AddRead(QuerySpec spec, QueryArguments? arguments)
            {
                return owner._batch.Rows(spec, arguments, options: null);
            }

            /// <inheritdoc />
            public BatchResult<RawResult> AddRead(FormattableString sql, SqlOptions? options)
            {
                options ??= SqlOptions.None;
                RequireRead(producer, options);
#pragma warning disable TELLMA0003
                return owner._batch.Sql(sql, options);
#pragma warning restore TELLMA0003
            }

            /// <inheritdoc />
            public void AddComputedExtra<TValue>(string name, Func<IReadOnlyList<TEntity>, TValue> compute)
            {
                owner.Add(producer, declared, name, visible => Serialize(compute(visible)));
            }

            /// <inheritdoc />
            public void AddComputedExtra<TRow, TValue>(
                string name, QuerySpec spec, QueryArguments? arguments, Func<IReadOnlyList<TEntity>, IReadOnlyList<TRow>, TValue> compute)
                where TRow : class
            {
                EntityRowsRead? read = null;
                owner.Add(producer, declared, name, visible => Serialize(compute(visible, [.. read!.Rows.Cast<TRow>()])));
                read = new EntityRowsRead(RowsEntity<TRow>(name, spec), owner._batch.Rows(spec, arguments, options: null), ownsRelated: false);
                owner._rowReads.Add(read);
            }

            /// <inheritdoc />
            public void AddComputedExtra<TRow, TValue>(
                string name, QuerySpec spec, QueryArguments? arguments, Func<IReadOnlyList<TEntity>, IReadOnlyList<TRow>, RelatedEntities, TValue> compute)
                where TRow : class
            {
                // --- As above, but what the rows point at stays with the extra ---
                EntityRowsRead? read = null;
                owner.Add(producer, declared, name, visible => Serialize(compute(visible, [.. read!.Rows.Cast<TRow>()], read.Related)));
                read = new EntityRowsRead(RowsEntity<TRow>(name, spec), owner._batch.Rows(spec, arguments, options: null), ownsRelated: true);
                owner._rowReads.Add(read);
            }

            /// <inheritdoc />
            public void OmitExtra(string name)
            {
                owner.Add(producer, declared, name, produce: null);
            }

            /// <summary>The entity a computed extra's query is rooted at, which must be its rows': its own columns fill the rows.</summary>
            /// <typeparam name="TRow">The rows' type.</typeparam>
            /// <param name="name">The extra's name.</param>
            /// <param name="spec">The query.</param>
            /// <returns>The entity's metadata.</returns>
            /// <exception cref="InvalidOperationException">The query is rooted at an entity whose rows are not <typeparamref name="TRow" />.</exception>
            private EntityMetadata RowsEntity<TRow>(string name, QuerySpec spec)
            {
                EntityMetadata entity = owner._materials.Map.Metadata(spec.Root);
                return typeof(TRow).IsAssignableFrom(entity.ClrType)
                    ? entity
                    : throw new InvalidOperationException(
                        $"{producer.Name} adds the details extra '{name}' over a query rooted at {entity.Name}, whose rows are not {typeof(TRow).Name}. Root the query at the rows' entity.");
            }

            /// <inheritdoc />
            public AccessDecision Decide(string resource, string action)
            {
                return owner._decide(resource, action);
            }
        }
    }

    /// <summary>
    ///     A producer's read of another entity: its statement, the rows it filled once the batch ran,
    ///     and, when the extra keeps them, the related entities its rows point at.
    /// </summary>
    /// <param name="entity">The read's entity.</param>
    /// <param name="read">The read's statement.</param>
    /// <param name="ownsRelated">Whether what the rows point at stays with the extra rather than joining the read's related entities.</param>
    internal sealed class EntityRowsRead(EntityMetadata entity, BatchResult<RowPage> read, bool ownsRelated)
    {
        /// <summary>The read's entity.</summary>
        public EntityMetadata Entity { get; } = entity;

        /// <summary>The read's statement.</summary>
        public BatchResult<RowPage> Read { get; } = read;

        /// <summary>Whether what the rows point at stays with the extra rather than joining the read's related entities.</summary>
        public bool OwnsRelated { get; } = ownsRelated;

        /// <summary>The rows the read's own columns filled, in row order; empty until the related entities are assembled.</summary>
        public IReadOnlyList<object> Rows { get; set; } = [];

        /// <summary>What the rows point at, when <see cref="OwnsRelated" />; empty until the related entities are assembled, and always otherwise.</summary>
        public RelatedEntities Related { get; set; } = new();
    }

    /// <summary>What a details composition turns rows read into related entities with.</summary>
    /// <param name="Map">The tenant schema's map.</param>
    /// <param name="Root">The stack's schema entity.</param>
    /// <param name="Materializer">The entity materializer.</param>
    /// <param name="Metadata">The tenant model's entity metadata.</param>
    internal sealed record DetailsMaterials(QueryexSchemaMap Map, EntityDescriptor Root, EntityMaterializer Materializer, IEntityMetadataProvider Metadata);
}
