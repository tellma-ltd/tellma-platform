// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Collections.Frozen;
using System.Numerics;
using System.Runtime.CompilerServices;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Blobs;
using Tellma.Core.Crud.Details;
using Tellma.Core.Crud.Enlistment;
using Tellma.Core.Crud.Validation;
using Tellma.Core.Data.Ids;
using Tellma.Core.Data.Queries;
using Tellma.Core.Data.Trees;

namespace Tellma.Core.Crud.Save
{
    // One save's state through spec 0015 §6.1 steps 1 to 6. The steps run in the spec's order:
    // the shape (§6.1 step 1), the type-level grant (§9.1), preprocessing (§6.2, §6.3), the ids
    // (§6.4), round trip 1 with the pipeline's own loads (§6.1 step 5), the ordered checks of §6.6
    // and the validators' rounds (§7.2), the value sets, then the raise order of §7.5. This part
    // holds the steps up to round trip 1; the round's composition and the checks that follow it
    // are the other parts. The same run serves a save enlisted with another operation's frame
    // (§13.3), whose stages run as tasks of its host's rounds: that mode is the enlisted part.
    /// <summary>One save of one stack, from its payload's shape to the outcome of its validation.</summary>
    /// <typeparam name="TEntity">The stack's entity type.</typeparam>
    /// <typeparam name="TKey">The stack's key type.</typeparam>
    /// <param name="operation">The operation, which holds the scope's services.</param>
    /// <param name="stack">The stack.</param>
    /// <param name="behavior">The service's hooks.</param>
    /// <param name="entities">The payload's roots.</param>
    /// <param name="options">The save's options.</param>
    /// <param name="cancellationToken">Cancels the save.</param>
    /// <param name="enlisted">The frame the save is enlisted with and how; null for a save of its own.</param>
    internal sealed partial class SaveRun<TEntity, TKey>(
        SaveOperation operation,
        StackDescriptor stack,
        IEntityBehavior<TEntity, TKey> behavior,
        IReadOnlyList<TEntity> entities,
        SaveOptions options,
        CancellationToken cancellationToken,
        EnlistedSaveSite? enlisted = null)
        : WriteRun(operation, stack.Resource, CrudOperationNames.Save), IEnlistedSave
        where TEntity : Entity<TKey>
        where TKey : struct, IBinaryInteger<TKey>
    {
        /// <summary>The value sets' spellings, by value ignoring case, built once per set.</summary>
        private static readonly ConditionalWeakTable<ValueSetDescriptor, FrozenDictionary<string, string>> Spellings = [];

        /// <summary>The operation, which holds the scope's services.</summary>
        private readonly SaveOperation _operation = operation;

        /// <summary>The stack.</summary>
        private readonly StackDescriptor _stack = stack;

        /// <summary>The service's hooks.</summary>
        private readonly IEntityBehavior<TEntity, TKey> _behavior = behavior;

        /// <summary>The payload's roots, in payload order.</summary>
        private readonly IReadOnlyList<TEntity> _entities = entities;

        /// <summary>The save's options.</summary>
        private readonly SaveOptions _options = options;

        /// <summary>Cancels the save.</summary>
        private readonly CancellationToken _cancellationToken = cancellationToken;

        /// <summary>The roots' entity.</summary>
        private readonly EntityMetadata _root = operation.Metadata.Get(typeof(TEntity));

        /// <summary>The frame the save is enlisted with and how; null for a save of its own.</summary>
        private readonly EnlistedSaveSite? _enlisted = enlisted;

        /// <summary>The save's errors, every step's: its own list, or the view that re-homes them into its host's.</summary>
        private readonly ValidationErrors<TEntity> _errors = enlisted is null
            ? new()
            : new ValidationErrors<TEntity>(enlisted.Site.Host.Errors, enlisted.Site.MapPath, stack.Resource);

        /// <summary>The frame a save of its own runs its participants in; null until opened, and for an enlisted save.</summary>
        private PipelineFrame? _frame;

        /// <summary>Every payload row at every depth, each before its children.</summary>
        private readonly List<SaveRow> _rows = [];

        /// <summary>The payload's roots, in payload order.</summary>
        private readonly List<SaveRow> _roots = [];

        /// <summary>Each walked row's path, by the row's reference.</summary>
        private readonly Dictionary<object, ValidationPath> _paths = new(ReferenceEqualityComparer.Instance);

        /// <summary>The concurrency stamp each root echoed, read before the server-owned columns were reset; null for an entity with none.</summary>
        private readonly DateTimeOffset?[] _stamps = new DateTimeOffset?[entities.Count];

        /// <summary>The references the save validates: each row's foreign key values above zero.</summary>
        private readonly List<(SaveRow Row, ReferenceMetadata Reference, long Value)> _references = [];

        /// <summary>The referenced ids to load, by target, the values of an open lookup apart from the others'.</summary>
        private readonly Dictionary<ReferenceUse, HashSet<long>> _targets = [];

        /// <summary>The uniqueness checks, one per entity and unique property the payload holds values of.</summary>
        private readonly List<UniqueProbe> _probes = [];

        /// <summary>The request context the save started under.</summary>
        private RequestContext _request = null!;

        /// <summary>The tenant's schema map.</summary>
        private QueryexSchemaMap _map = null!;

        /// <summary>The context the hooks and validators see.</summary>
        private SaveContext<TEntity> _context = null!;

        /// <summary>The operation's loader.</summary>
        private ContextLoader _loader = null!;

        /// <summary>The scheduler of the validators' rounds.</summary>
        private ValidationScheduler _scheduler = null!;

        /// <summary>The ids' reservation; null while none is held.</summary>
        private IdReservation? _reservation;

        /// <summary>Whether the reservation rides round trip 1, its ids assigned after it.</summary>
        private bool _deferred;

        /// <summary>The tree check, its load requested; null when the stack is no tree or no row names a parent.</summary>
        private TreeCycleValidator<TEntity>.TreeCheck? _tree;

        /// <summary>The payload's roots, as the allocator and the walkers take them.</summary>
        private IReadOnlyList<object> Payload => _entities;

        /// <summary>The rounds the groups enlisted with a save of its own run in; null while none can have enlisted.</summary>
        protected override EnlistmentRounds? Enlistments => _frame is { HasRounds: true } frame ? frame.Rounds : null;

        /// <summary>The frame the save's participants run in: its own, or its group's when enlisted.</summary>
        private EnlistmentFrame ParticipantFrame => _enlisted is null
            ? _frame ?? throw new InvalidOperationException("The save's frame opens before its participants run.")
            : Frame;

        // Spec 0014 §4.3: a sensitive read asks for a recent, stronger sign-in, and a save meets it
        // wherever it answers from the stored rows: an update's before image, whose write-once values
        // and stamp its refusals tell, and the rows it returns. Asked here, once, before anything is
        // sent, so nothing asks after a commit; it is the bar a sensitive Save asks for, so a session
        // that met that one meets this. A create that returns no row reads none of the stack's.
        /// <summary>Asks for the step-up a direct read of the stack asks for, when the save updates a stored row or returns the rows it saved.</summary>
        /// <exception cref="StepUpRequiredException">The stack's read is sensitive and the caller's sign-in is below the step-up bar.</exception>
        /// <exception cref="IndividualRequiredException">The same, for a service account, which cannot step up.</exception>
        private void EnsureReadAssurance()
        {
            if (_operation.Securables.Find(_stack.Resource, AccessActions.Read) is { IsSensitive: true }
                && (_options.ReturnEntities || _entities.Any(entity => PayloadRows.KeyOf(_root, entity) > 0)))
            {
                EnsureStepUp();
            }
        }

        /// <summary>Runs the save.</summary>
        /// <returns>The saved rows' ids, and the rows when asked for.</returns>
        public async Task<EntitiesResult<TEntity>> RunAsync()
        {
            // --- Step 1: the shape and the ceilings, before any round trip ---
            SaveShape.Check(Payload, _root, _stack.Limits, _operation.Walker, _errors);
            if (_errors.HasErrors)
            {
                throw new ValidationException(_errors.Items);
            }

            // --- Step 2: the type-level grant, the assurance of the rows the save reads, and the
            // read-back's extras admitted before any round trip ---
            _ = await _operation.Evaluator.RequireAsync(_stack.Resource, AccessActions.Save, _cancellationToken).ConfigureAwait(false);
            await NoteAccessAsync(_cancellationToken).ConfigureAwait(false);
            EnsureReadAssurance();
            if (_options.ReturnEntities)
            {
                DetailsPlanner.Admit(_stack, _options.Details);
            }

            // --- The frame, the context and the loader the hooks and validators see ---
            using ConfirmationFrame frame = _operation.Confirmations.Frame(_stack.Resource, CrudOperationNames.Save);
            try
            {
                Open(frame);
                using IDisposable flow = FrameFlow.Enter(_frame!);

                // --- Step 3: preprocessing, the pipeline's then the hook's; the rows are walked
                // again after the hook, which may add or drop children ---
                Walk();
                foreach (SaveRow row in _rows)
                {
                    Normalize(row);
                }

                await _behavior.PreprocessAsync(_context).ConfigureAwait(false);
                Walk();
                CheckFilled();
                CheckTemporaryReferences();

                // --- The loads round trip 1 carries for the pipeline's own checks ---
                CollectReferences();
                RequestUniqueness();
                RequestTree();

                // --- Step 4: the ids, at once from a warm buffer, else riding round trip 1 with the blob
                // rows; from here to the close of the last round the frame composes, and admits enlistment ---
                _frame!.BeginComposing(_scheduler, _loader, _map, _errors, _cancellationToken);
                ReserveIds();

                // --- Steps 5 and 6: round trip 1, the ordered checks, the validators and their rounds ---
                if (NeedsFirstRound())
                {
                    _loader.Enqueue(this, new PipelineLoad(ComposeFirstRound));
                }

                if (_loader.HasPending)
                {
                    _scheduler.RequestRound();
                }

                if (_deferred)
                {
                    // Round trip 1 then carries no validator's load: the validators keep their rounds.
                    _scheduler.AddPipelineRound();
                }
                else
                {
                    StartValidators();
                }

                _ = await _scheduler.RunAsync().ConfigureAwait(false);
                if (!_settled)
                {
                    // Nothing needed round trip 1: the one-round-trip create runs the checks without it.
                    await SettleAsync().ConfigureAwait(false);
                }

                // --- The value sets, the enlisted groups' with them, then the outcome in the order a
                // caller can act on ---
                CheckValueSets();
                _frame.Close(complete: true);
                ValidationOutcome.Raise(staleStamp: null, _errors, frame);

                // --- Steps 7 to 10: the persist, its commit and the post-commit phase ---
                EntitiesResult<TEntity> result = await PersistAsync().ConfigureAwait(false);
                Enlistments?.Count(failure: null);
                return result;
            }
            catch (Exception failure) when (failure is not OutOfMemoryException)
            {
                Enlistments?.Count(failure);
                throw;
            }
            finally
            {
                // A save that never sent its persist returns its ids: nothing outside the process saw
                // them. Once a persist was attempted, the batch marked the reservation, which then
                // keeps them whatever the outcome. The groups enlisted with the save do the same.
                _frame?.Close();
                Enlistments?.Release();
                _reservation?.Dispose();
            }
        }

        /// <summary>Opens the save's context: the schema map, the scheduler, the loader and the context the hooks see.</summary>
        /// <param name="frame">The save's confirmation frame.</param>
        private void Open(ConfirmationFrame frame)
        {
            _request = _operation.Accessor.Current;
            MultilingualShape shape = _request.TenantSettings?.Shape
                ?? throw new InvalidOperationException("The tenant's settings are not loaded in this scope, so the save has no schema to validate under.");
            _map = _operation.Schemas.Map(shape);

            // The dispatch closes over this run; the loader parks on the scheduler, and decides
            // visibility for the user each round is composed for.
            _scheduler = new ValidationScheduler(_stack.Limits.MaxValidationRounds, CrudOperationNames.Save, DispatchAsync, _operation.Metrics, _cancellationToken);
            _loader = new ContextLoader(_operation.Metadata, _map, _scheduler, ReadDecision);
            _frame = new PipelineFrame(_operation, _stack, CrudOperationNames.Save, frame, _options.Source);
            _context = NewContext(_frame);
        }

        /// <summary>The context the hooks and validators see.</summary>
        /// <param name="host">The frame they see as their host.</param>
        /// <returns>The context.</returns>
        private SaveContext<TEntity> NewContext(IWriteHost host)
        {
            return new SaveContext<TEntity>
            {
                Entities = _entities,
                Options = _options,
                Context = _request,
                Loader = _loader,
                Errors = _errors,
                Host = host,
                Enlistment = _enlisted?.Site.Pair,
                CancellationToken = _cancellationToken,
                NewRows = [.. _entities.Select(static entity => entity.Id <= TKey.Zero)],
                RowPaths = row => _paths.TryGetValue(row, out ValidationPath? path) ? path : null,
            };
        }

        /// <summary>
        ///     Walks the payload into its rows at every depth, each with its path and its owner. A walk
        ///     after the preprocessing hook keeps the path each child row had in the payload, so a row
        ///     after one the hook dropped or collapsed keeps its own index; a row the hook added takes
        ///     its position.
        /// </summary>
        private void Walk()
        {
            Dictionary<object, ValidationPath> sent = new(_paths, ReferenceEqualityComparer.Instance);
            _paths.Clear();
            _rows.Clear();
            _roots.Clear();
            var rules = RowRules.Of(_root);
            for (int index = 0; index < _entities.Count; index++)
            {
                SaveRow root = new(rules, _entities[index], ValidationPath.Root.Index(index), index, owner: null, collection: null);
                _roots.Add(root);
                _rows.Add(root);
                _paths[root.Row] = root.Path;
                Descend(root, sent);
            }
        }

        /// <summary>Adds a row's children, and theirs, in collection order.</summary>
        /// <param name="owner">The row.</param>
        /// <param name="sent">The paths the payload gave its rows, by reference; empty on the first walk.</param>
        private void Descend(SaveRow owner, Dictionary<object, ValidationPath> sent)
        {
            foreach (ChildCollectionMetadata collection in owner.Entity.Children)
            {
                if (collection.Getter(owner.Row) is not IReadOnlyList<object> children)
                {
                    continue;
                }

                var rules = RowRules.Of(collection.Child);
                ValidationPath path = owner.Path.Property(collection.Property);
                for (int index = 0; index < children.Count; index++)
                {
                    // An error path indexes the payload as the caller sent it, not as the hook left it.
                    ValidationPath at = sent.TryGetValue(children[index], out ValidationPath? kept) ? kept : path.Index(index);
                    SaveRow child = new(rules, children[index], at, owner.RootIndex, owner, collection);
                    owner.Children.Add(child);
                    _rows.Add(child);
                    _paths[child.Row] = child.Path;
                    Descend(child, sent);
                }
            }
        }

        // Spec 0015 §6.2 and §6.3, before the hook: the expected stamp is read before the server-owned
        // columns are reset; derived and server-owned columns are reset on every row (an update's
        // server-owned values are restored from its before image after round trip 1), and a new
        // row of an activatable entity is active (§12.2); strings are trimmed; nested children take
        // their parent key from the nesting; unconfigured twins are dropped; value-set values take
        // the set's spelling.
        /// <summary>Prepares one row for the hook.</summary>
        /// <param name="row">The row.</param>
        private void Normalize(SaveRow row)
        {
            RowRules rules = row.Rules;
            object entity = row.Row;

            // --- The stamp the client echoed, then the resets ---
            if (row.Owner is null && rules.Stamp is PropertyMetadata stamp)
            {
                _stamps[row.RootIndex] = (DateTimeOffset?)stamp.Getter(entity);
            }

            row.Entity.ResetDerived(entity);
            row.Entity.ResetServerOwned(entity);

            // Every row is created active, whatever its class initialises the flag to: the insert
            // writes the row's value, so the reset to a fresh instance's default is not enough.
            if (row.IsNew && entity is IActivatable activatable)
            {
                activatable.IsActive = true;
            }

            // --- Trimming: an empty nullable string is null ---
            foreach (PropertyMetadata property in rules.Trimmed)
            {
                if (property.Getter(entity) is string text)
                {
                    string trimmed = text.Trim();
                    if (trimmed.Length == 0 && property.IsNullable)
                    {
                        property.Setter(entity, null);
                    }
                    else if (trimmed.Length != text.Length)
                    {
                        property.Setter(entity, trimmed);
                    }
                }
            }

            // --- The nesting wins over any parent key the payload carried ---
            if (row is { Collection: ChildCollectionMetadata collection, Owner: SaveRow owner })
            {
                PayloadRows.SetId(collection.ParentKey, entity, owner.Id);
            }

            // --- Twins the tenant has not configured: dropped, or refused under an import ---
            int configured = (int)_map.Shape;
            foreach ((PropertyMetadata twin, int position) in rules.Twins)
            {
                if (position <= configured)
                {
                    continue;
                }

                if (_options.Source == SaveSource.Import && twin.Getter(entity) is object value && !(value is string text && text.Length == 0))
                {
                    _errors.Add(row.At(twin.Name), ValidationCodes.ImportLanguageNotConfigured);
                }

                twin.Setter(entity, null);
            }

            // --- Value-set values in the set's spelling ---
            foreach (PropertyMetadata property in rules.ValueSets)
            {
                if (property.Getter(entity) is string value && Spelling(property.ValueSet!, value) is string spelled && !string.Equals(spelled, value, StringComparison.Ordinal))
                {
                    property.Setter(entity, spelled);
                }
            }
        }

        // Spec 0015 §6.2 and spec 0019 §9.4: after the hook, a defaulted property it left empty is
        // required after all, and so is a null in any other client-written property whose column
        // admits none, which the table would otherwise refuse at the persist with no path. A
        // write-once property an update leaves null was not sent: it keeps its stored value.
        /// <summary>Refuses a defaulted property the hook left empty, and a null the column of a client-written property admits none of.</summary>
        private void CheckFilled()
        {
            foreach (SaveRow row in _rows)
            {
                // --- The defaulted properties: neither null nor empty once the hook ran ---
                foreach (PropertyMetadata property in row.Rules.Defaulted)
                {
                    if (property.Getter(row.Row) is null or "")
                    {
                        _errors.Add(row.At(property.Name), ValidationCodes.Required, Arguments(("property", property.Name)));
                    }
                }

                // --- The columns that admit no null ---
                foreach (PropertyMetadata property in row.Rules.Required)
                {
                    if (property.Getter(row.Row) is null && (row.IsNew || property.Ownership != PropertyOwnership.WriteOnce))
                    {
                        _errors.Add(row.At(property.Name), ValidationCodes.Required, Arguments(("property", property.Name)));
                    }
                }
            }
        }

        /// <summary>Refuses a temporary id that no row of the payload defines, at the reference that holds it.</summary>
        private void CheckTemporaryReferences()
        {
            HashSet<(Type Entity, long Id)> defined = [.. _rows.Where(static row => row.OriginalId < 0).Select(static row => (row.Entity.ClrType, row.OriginalId))];
            foreach (SaveRow row in _rows)
            {
                foreach (ReferenceMetadata reference in Checked(row))
                {
                    if (PayloadRows.ValueOf(reference.ForeignKey, row.Row) is long value && value < 0 && !defined.Contains((reference.Target.ClrType, value)))
                    {
                        _errors.Add(row.At(reference.ForeignKey.Name), ValidationCodes.EntityNotFound);
                    }
                }
            }
        }

        // Spec 0015 §7.4: the referenced rows of every foreign key load in round trip 1 under the
        // target's read decision. Whether a value changed is known only once the before images
        // loaded, so every value above zero loads and the check reports the new and changed ones.
        // A temporary id refers to a row of this payload, which needs no load.
        /// <summary>Collects every reference value above zero, by target and by whether the reference is an open lookup.</summary>
        private void CollectReferences()
        {
            foreach (SaveRow row in _rows)
            {
                foreach (ReferenceMetadata reference in Checked(row))
                {
                    if (PayloadRows.ValueOf(reference.ForeignKey, row.Row) is long value && value > 0)
                    {
                        _references.Add((row, reference, value));
                        var use = ReferenceUse.Of(reference);
                        if (!_targets.TryGetValue(use, out HashSet<long>? ids))
                        {
                            _targets[use] = ids = [];
                        }

                        _ = ids.Add(value);
                    }
                }
            }
        }

        /// <summary>The references of a row the save validates: every client-written one but the parent key its nesting sets.</summary>
        /// <param name="row">The row.</param>
        /// <returns>The references.</returns>
        private static IEnumerable<ReferenceMetadata> Checked(SaveRow row)
        {
            PropertyMetadata? parentKey = row.Collection?.ParentKey;
            return row.Rules.References.Where(reference => !ReferenceEquals(reference.ForeignKey, parentKey));
        }

        /// <summary>Requests the stored rows holding every unique value of the payload, one grouped load per entity and property.</summary>
        private void RequestUniqueness()
        {
            foreach (SaveRow row in _rows)
            {
                foreach (PropertyMetadata property in row.Rules.Unique)
                {
                    if (property.Getter(row.Row) is not object value)
                    {
                        continue;
                    }

                    UniqueProbe? probe = _probes.Find(candidate => ReferenceEquals(candidate.Rules, row.Rules) && ReferenceEquals(candidate.Property, property));
                    if (probe is null)
                    {
                        // A child property unique only within its parent is scoped by the nesting's parent key.
                        PropertyMetadata? scope = row.Rules.IsGloballyUnique(property) ? null : row.Collection?.ParentKey;
                        probe = UniqueProbe.Create(row.Rules, property, scope);
                        _probes.Add(probe);
                    }

                    probe.Holders.Add((row, value));
                }
            }

            foreach (UniqueProbe probe in _probes)
            {
                probe.Request(_loader);
            }
        }

        /// <summary>Requests the tree check's load, for a tree whose payload names a parent.</summary>
        private void RequestTree()
        {
            if (_root.Tree is null)
            {
                return;
            }

            _tree = new TreeCycleValidator<TEntity>(_operation.Metadata, _operation.Schemas).Request(_context);
        }

        // Spec 0015 §6.4: a warm buffer covers the payload's new rows at once, and the validators
        // start before round trip 1 with the final ids; otherwise the reservation statement rides
        // round trip 1 and the ids are assigned after it. Spec 0017 §4.2: the validators then start
        // after round trip 1, so the blob rows the attach rule reads ride it too, and the rule's
        // load is answered from the loader's cache. Every save, hosted or enlisted, reserves here.
        /// <summary>
        ///     Reserves the ids of the payload's new rows, assigning them at once when the buffer covers
        ///     them; otherwise defers them to round trip 1 and loads the payload's blob rows on it.
        /// </summary>
        private void ReserveIds()
        {
            if (_rows.TrueForAll(static row => !row.IsNew))
            {
                return;
            }

            // The buffers of the database the tenant lives in now; one a relocated database filled is dropped.
            _reservation = _operation.Buffer.ReserveBuffered(_operation.Database, typeof(TEntity), Payload);
            if (_reservation is null)
            {
                _deferred = true;
                BlobAttachments.Prefetch(_loader, _rows.Select(static row => (row.Entity, row.Row)));
                return;
            }

            _reservation.Assign(Payload);
            PrimeNewRows();
        }

        // Spec 0015 §13.3: every payload row of every stack taking part in a frame is primed on the
        // shared loader, so a validator of another stack in the frame reading a row by id costs
        // nothing, the rows of this payload included. An update row is primed with its before image
        // once the first round ran; a new row is primed once its id is final.
        /// <summary>Primes the payload's new roots on the loader, their ids final.</summary>
        private void PrimeNewRows()
        {
            foreach (SaveRow root in _roots)
            {
                if (root.IsNew)
                {
                    _loader.Prime<TEntity, TKey>((TEntity)root.Row);
                }
            }
        }

        /// <summary>Whether the pipeline's own loads need round trip 1: a deferred reservation, update rows, or references.</summary>
        /// <returns>True when they do.</returns>
        private bool NeedsFirstRound()
        {
            return _deferred || _roots.Exists(static row => !row.IsNew) || _targets.Count > 0;
        }

        /// <summary>Starts the service's validation hook, then every validator of the entity, as tasks of the rounds.</summary>
        private void StartValidators()
        {
            _validatorsStarted ??= _scheduler.Dispatches;
            EnlistmentFrame frame = ParticipantFrame;
            StartValidators(_scheduler, _context, task => () => FrameFlow.RunInAsync(frame, task));
        }

        // Spec 0015 §5.1: the first run and a re-run register the same tasks in the same order, each
        // at its slot (the hook first, then each validator), so a re-run's enlistments are matched to
        // the first run's by the task that made them.
        /// <summary>Starts the service's validation hook, then every validator of the entity, as tasks of a run's rounds, each at its slot.</summary>
        /// <param name="scheduler">The run's scheduler.</param>
        /// <param name="context">The context the tasks see.</param>
        /// <param name="wrap">Wraps a task's body, such as to run it inside the save's frame.</param>
        private void StartValidators(ValidationScheduler scheduler, SaveContext<TEntity> context, Func<Func<Task>, Func<Task>> wrap)
        {
            scheduler.Run(_behavior.GetType().Name, wrap(() => _behavior.ValidateAsync(context)), slot: 0);
            int slot = 1;
            foreach (IEntityValidator<TEntity> validator in _operation.Services.GetServices<IEntityValidator<TEntity>>())
            {
                scheduler.Run(validator.GetType().Name, wrap(() => validator.ValidateAsync(context)), slot++);
            }
        }

        // Spec 0015 §6.6 step 8: a new or changed value outside its set, unless a validator already
        // recorded an error at its path; an unchanged stored value passes. A hook or a validator may
        // have written a value in another case, which takes the set's spelling here as well.
        /// <summary>Refuses the payload's new and changed values that lie outside their value sets.</summary>
        private void CheckValueSets()
        {
            HashSet<ValidationPath> erred = [.. _errors.Items.Select(static error => error.Path)];
            foreach (SaveRow row in _rows)
            {
                foreach (PropertyMetadata property in row.Rules.ValueSets)
                {
                    if (property.Getter(row.Row) is not string value)
                    {
                        continue;
                    }

                    if (row.Before is object before && string.Equals(property.Getter(before) as string, value, StringComparison.Ordinal))
                    {
                        continue;
                    }

                    if (Spelling(property.ValueSet!, value) is string spelled)
                    {
                        if (!string.Equals(spelled, value, StringComparison.Ordinal))
                        {
                            property.Setter(row.Row, spelled);
                        }

                        continue;
                    }

                    ValidationPath path = row.At(property.Name);
                    if (!erred.Contains(path))
                    {
                        _errors.Add(path, ValidationCodes.ValueNotInSet, Arguments(("set", property.ValueSet), ("value", value)));
                    }
                }
            }
        }

        /// <summary>The set's spelling of a value that matches one of its values ignoring case.</summary>
        /// <param name="set">The set's name.</param>
        /// <param name="value">The value.</param>
        /// <returns>The set's spelling, or null when the value is outside the set.</returns>
        /// <exception cref="InvalidOperationException">No set has the name.</exception>
        private string? Spelling(string set, string value)
        {
            ValueSetDescriptor descriptor = _operation.ValueSets.Find(set)
                ?? throw new InvalidOperationException($"No value set is named '{set}', though a property draws from it. Contribute the set with the feature that declares the property.");
            FrozenDictionary<string, string> spellings = Spellings.GetValue(
                descriptor,
                static values => values.Values.ToFrozenDictionary(static entry => entry.Value, static entry => entry.Value, StringComparer.OrdinalIgnoreCase));
            return spellings.GetValueOrDefault(value);
        }

        /// <summary>An error's arguments.</summary>
        /// <param name="arguments">Each argument's name and value.</param>
        /// <returns>The arguments.</returns>
        private static Dictionary<string, object?> Arguments(params (string Name, object? Value)[] arguments)
        {
            return arguments.ToDictionary(static argument => argument.Name, static argument => argument.Value, StringComparer.Ordinal);
        }
    }
}
