// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Collections.Concurrent;
using System.Globalization;
using System.Numerics;
using System.Reflection;
using System.Text.Json;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Api;

namespace Tellma.Core.Mcp.Tools
{
    /// <summary>Records a write answered with, as its service read them back.</summary>
    /// <param name="Ids">The records' ids, in the order the call named them.</param>
    /// <param name="Entities">The records read back; empty when the write read none back.</param>
    internal sealed record WrittenRecords(IReadOnlyList<long> Ids, IReadOnlyList<object> Entities);

    /// <summary>
    ///     Calls a stack's write operations, closed over the stack's entity and key types, from a
    ///     tool that knows the stack only by its descriptor: the same service operations the web
    ///     surface calls, so every permission, validation and concurrency rule is the service's.
    /// </summary>
    internal abstract class StackWriter
    {
        /// <summary>The writers built, by entity type.</summary>
        private static readonly ConcurrentDictionary<Type, StackWriter> Writers = new();

        /// <summary>The writer of a stack.</summary>
        /// <param name="stack">The stack.</param>
        /// <returns>The writer, built once per entity type.</returns>
        public static StackWriter For(StackDescriptor stack)
        {
            ArgumentNullException.ThrowIfNull(stack);
            return Writers.GetOrAdd(stack.EntityType, static (_, descriptor) => Create(descriptor), stack);
        }

        /// <summary>Whether the stack's deletes may take the records' descendants with them.</summary>
        public abstract bool IsTree { get; }

        /// <summary>Saves records sent as the details page's JSON.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="entities">The records, each a JSON object of the stack's entity.</param>
        /// <param name="path">The argument the records came in, which a refused record is named under.</param>
        /// <param name="options">How the save runs.</param>
        /// <param name="cancellationToken">Cancels the save's reads and validation.</param>
        /// <returns>The saved records.</returns>
        public abstract Task<WrittenRecords> SaveAsync(
            IServiceProvider services, IReadOnlyList<JsonElement> entities, string path, SaveOptions options, CancellationToken cancellationToken);

        /// <summary>Deletes records by id, or with their descendants on a tree.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="ids">The ids.</param>
        /// <param name="withDescendants">Whether the records' descendants go too.</param>
        /// <param name="cancellationToken">Cancels the delete's reads and validation.</param>
        /// <returns>The deleted count.</returns>
        public abstract Task<AffectedResult> DeleteAsync(IServiceProvider services, IReadOnlyList<long> ids, bool withDescendants, CancellationToken cancellationToken);

        /// <summary>Runs an entity action that answers its target records.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="action">The action's name.</param>
        /// <param name="ids">The target ids.</param>
        /// <param name="input">The action's arguments, in the type it takes; null for none.</param>
        /// <param name="cancellationToken">Cancels the action's reads and validation.</param>
        /// <returns>The target records, read back.</returns>
        public abstract Task<WrittenRecords> ActAsync(IServiceProvider services, string action, IReadOnlyList<long> ids, object? input, CancellationToken cancellationToken);

        /// <summary>Runs an entity action that answers a result of its own.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="action">The action's name.</param>
        /// <param name="resultType">The action's result type.</param>
        /// <param name="ids">The target ids.</param>
        /// <param name="input">The action's arguments, in the type it takes; null for none.</param>
        /// <param name="cancellationToken">Cancels the action's reads and validation.</param>
        /// <returns>The action's result.</returns>
        public abstract Task<object?> ActForResultAsync(
            IServiceProvider services, string action, Type resultType, IReadOnlyList<long> ids, object? input, CancellationToken cancellationToken);

        /// <summary>Builds the writer closed over a stack's types: a tree's when its entity is one.</summary>
        /// <param name="stack">The stack.</param>
        /// <returns>The writer.</returns>
        private static StackWriter Create(StackDescriptor stack)
        {
            Type tree = typeof(TreeEntity<>).MakeGenericType(stack.KeyType);
            Type definition = tree.IsAssignableFrom(stack.EntityType) ? typeof(TreeStackWriter<,>) : typeof(StackWriter<,>);
            return (StackWriter)Activator.CreateInstance(definition.MakeGenericType(stack.EntityType, stack.KeyType))!;
        }
    }

    /// <summary>The writer of a stack over <typeparamref name="TEntity" /> keyed by <typeparamref name="TKey" />.</summary>
    /// <typeparam name="TEntity">The stack's leaf entity.</typeparam>
    /// <typeparam name="TKey">The key type.</typeparam>
    internal class StackWriter<TEntity, TKey> : StackWriter
        where TEntity : Entity<TKey>
        where TKey : struct, IBinaryInteger<TKey>
    {
        /// <summary>The path a refused id is named under.</summary>
        private const string IdsPath = "ids";

        /// <summary>The action calls closed over each result type, built once per type.</summary>
        private static readonly ConcurrentDictionary<Type, ResultCall> ResultCalls = new();

        /// <summary>An action call closed over its result type.</summary>
        /// <param name="service">The stack's service.</param>
        /// <param name="action">The action's name.</param>
        /// <param name="ids">The target ids.</param>
        /// <param name="input">The action's arguments, in the type it takes; null for none.</param>
        /// <param name="cancellationToken">Cancels the action.</param>
        /// <returns>The action's result.</returns>
        private delegate Task<object?> ResultCall(EntityService<TEntity, TKey> service, string action, IReadOnlyList<TKey> ids, object? input, CancellationToken cancellationToken);

        /// <inheritdoc />
        public override bool IsTree => false;

        /// <inheritdoc />
        public override async Task<WrittenRecords> SaveAsync(
            IServiceProvider services, IReadOnlyList<JsonElement> entities, string path, SaveOptions options, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(entities);

            // --- Each record read as the details page's JSON is read, refused by its index when it does not read ---
            List<TEntity> records = new(entities.Count);
            for (int index = 0; index < entities.Count; index++)
            {
                string at = string.Create(CultureInfo.InvariantCulture, $"{path}[{index}]");
                try
                {
                    records.Add(entities[index].Deserialize<TEntity>(LocalizedMembers.PayloadOptions)
                        ?? throw ToolArguments.Invalid(at, $"The record at '{at}' must be a JSON object."));
                }
                catch (LocalizedMemberException localized)
                {
                    throw localized.ToBadRequest(at);
                }
                catch (JsonException exception)
                {
                    string member = exception.Path is { Length: > 1 } jsonPath ? at + jsonPath[1..] : at;
                    throw ToolArguments.Invalid(member, $"The record at '{at}' does not read as the entity: {exception.Message}");
                }
            }

            EntitiesResult<TEntity> result = await Service(services).SaveAsync(records, options, cancellationToken).ConfigureAwait(false);
            return new WrittenRecords(result.Ids, [.. result.Entities]);
        }

        /// <inheritdoc />
        public override Task<AffectedResult> DeleteAsync(IServiceProvider services, IReadOnlyList<long> ids, bool withDescendants, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(ids);
            return withDescendants
                ? throw new InvalidOperationException("Only a tree's records are deleted with their descendants.")
                : Service(services).DeleteByIdsAsync(WireIds.ToKeys<TKey>(ids, IdsPath), cancellationToken: cancellationToken);
        }

        /// <inheritdoc />
        public override async Task<WrittenRecords> ActAsync(IServiceProvider services, string action, IReadOnlyList<long> ids, object? input, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(ids);

            EntitiesResult<TEntity> result = await Service(services)
                .ExecuteActionAsync(action, WireIds.ToKeys<TKey>(ids, IdsPath), input, new ActionOptions(ReturnEntities: true), cancellationToken)
                .ConfigureAwait(false);
            return new WrittenRecords(result.Ids, [.. result.Entities]);
        }

        /// <inheritdoc />
        public override Task<object?> ActForResultAsync(
            IServiceProvider services, string action, Type resultType, IReadOnlyList<long> ids, object? input, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(resultType);
            ArgumentNullException.ThrowIfNull(ids);
            ResultCall call = ResultCalls.GetOrAdd(resultType, static type => typeof(StackWriter<TEntity, TKey>)
                .GetMethod(nameof(ResultAsync), BindingFlags.NonPublic | BindingFlags.Static)!
                .MakeGenericMethod(type)
                .CreateDelegate<ResultCall>());
            return call(Service(services), action, WireIds.ToKeys<TKey>(ids, IdsPath), input, cancellationToken);
        }

        /// <summary>The stack's service in the request's scope.</summary>
        /// <param name="services">The request's services.</param>
        /// <returns>The service.</returns>
        protected static EntityService<TEntity, TKey> Service(IServiceProvider services)
        {
            return services.GetRequiredService<EntityService<TEntity, TKey>>();
        }

        /// <summary>Runs an action that answers a result of its own, the result boxed.</summary>
        /// <typeparam name="TResult">The action's result type.</typeparam>
        /// <param name="service">The stack's service.</param>
        /// <param name="action">The action's name.</param>
        /// <param name="ids">The target ids.</param>
        /// <param name="input">The action's arguments, in the type it takes; null for none.</param>
        /// <param name="cancellationToken">Cancels the action.</param>
        /// <returns>The action's result.</returns>
        private static async Task<object?> ResultAsync<TResult>(
            EntityService<TEntity, TKey> service, string action, IReadOnlyList<TKey> ids, object? input, CancellationToken cancellationToken)
        {
            return await service.ExecuteActionAsync<TResult>(action, ids, input, new ActionOptions(), cancellationToken).ConfigureAwait(false);
        }
    }

    /// <summary>The writer of a tree's stack, whose deletes may take the records' descendants with them.</summary>
    /// <typeparam name="TEntity">The stack's leaf entity.</typeparam>
    /// <typeparam name="TKey">The key type.</typeparam>
    internal sealed class TreeStackWriter<TEntity, TKey> : StackWriter<TEntity, TKey>
        where TEntity : TreeEntity<TKey>
        where TKey : struct, IBinaryInteger<TKey>
    {
        /// <inheritdoc />
        public override bool IsTree => true;

        /// <inheritdoc />
        public override Task<AffectedResult> DeleteAsync(IServiceProvider services, IReadOnlyList<long> ids, bool withDescendants, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            ArgumentNullException.ThrowIfNull(ids);
            return withDescendants
                ? Service(services).DeleteWithDescendantsAsync(WireIds.ToKeys<TKey>(ids, "ids"), cancellationToken)
                : base.DeleteAsync(services, ids, withDescendants: false, cancellationToken);
        }
    }
}
