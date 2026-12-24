// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Access;
using Tellma.Core.Data.Metadata;
using Tellma.Core.Notifications;

namespace Tellma.Core.Composition.Checks
{
    /// <summary>
    ///     <c>core.notification-types</c>: every type's key and category match their grammars, keys
    ///     are unique, every severity is defined, a channel-only type is neither mutable nor a toast,
    ///     and every target names a stack resource (an entity a feature contributed, through its leaf)
    ///     whose key a 64-bit target id holds, or a registered securable resource.
    /// </summary>
    /// <remarks>
    ///     Reads the composition and the securable registry. The type registry keeps the first type of
    ///     a key, so that this check, and not a failing constructor, is where a mistake surfaces. A
    ///     model that does not build is the entity-metadata check's to report; the targets are then
    ///     not judged.
    /// </remarks>
    /// <param name="record">The realised composition.</param>
    internal sealed class NotificationTypesCheck(TellmaCompositionRecord record) : IStartupCheck
    {
        /// <inheritdoc />
        public string Name => CoreCheckNames.NotificationTypes;

        /// <inheritdoc />
        public bool RequiresInfrastructure => false;

        /// <inheritdoc />
        public Task<IReadOnlyList<CompositionProblem>> CheckAsync(IServiceProvider services, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            List<CompositionProblem> problems = [];

            // --- Every type on its own ---
            foreach (ContributedNotificationType contributed in record.NotificationTypes)
            {
                CheckType(contributed.Descriptor, contributed.Owner.Name, problems);
            }

            // --- Keys are unique, compared ordinally as the registry finds them ---
            foreach (IGrouping<string, ContributedNotificationType> clash in record.NotificationTypes
                .Where(static contributed => contributed.Descriptor.Key is not null)
                .GroupBy(static contributed => contributed.Descriptor.Key, StringComparer.Ordinal)
                .Where(static group => group.Count() > 1))
            {
                string owners = string.Join(" and ", clash.Select(static contributed => $"'{contributed.Owner.Name}'"));
                problems.Add(new CompositionProblem(
                    Name,
                    $"The notification type '{clash.Key}' is registered more than once, by the features {owners}.",
                    "Register each notification type once, in the feature whose code raises it; a changed meaning is a new key."));
            }

            // --- The targets, against the model ---
            if (services.GetService<EntityMetadataSource>()?.Build.Provider is IEntityMetadataProvider metadata)
            {
                (ISecurableRegistry? securables, bool failed) = SecurableRegistry.ForChecks(services);
                CheckTargets(metadata, securables, failed, problems);
            }

            return Task.FromResult<IReadOnlyList<CompositionProblem>>(problems);
        }

        /// <summary>Checks one type on its own: its key, its category, its target page, its severity and the channel-only rule.</summary>
        /// <param name="type">The type.</param>
        /// <param name="owner">The name of the feature that registered it.</param>
        /// <param name="problems">Receives the problems.</param>
        private void CheckType(NotificationTypeDescriptor type, string owner, List<CompositionProblem> problems)
        {
            string described = $"The notification type '{type.Key}' of the feature '{owner}'";

            // --- The key and the category ---
            if (!NotificationNames.IsTypeKey(type.Key))
            {
                problems.Add(new CompositionProblem(
                    Name,
                    $"{described} does not have a well-formed key.",
                    $"Key the type with two or more dot-separated segments of lowercase letters, digits and hyphens, each starting with a letter, at most {NotificationNames.MaxTypeKeyLength} characters, led by the feature's slug, such as 'acme.document.approved'."));
            }

            if (!NotificationNames.IsCategory(type.Category))
            {
                problems.Add(new CompositionProblem(
                    Name,
                    $"{described} has the category '{type.Category}', which is not well formed.",
                    $"Name the category with lowercase letters, digits and hyphens, starting with a letter, at most {NotificationNames.MaxCategoryLength} characters, such as 'jobs'."));
            }

            // --- The page a channel's link opens: a path of the app, for a type that points at no record ---
            if (type.TargetPage is string page)
            {
                if (type.TargetResource is not null)
                {
                    problems.Add(new CompositionProblem(
                        Name,
                        $"{described} declares both the target resource '{type.TargetResource}' and the target page '{page}'.",
                        "Declare the resource alone when each notification points at a record, whose page the link opens, or the page alone when none does."));
                }

                if (!NotificationNames.IsTargetPage(page))
                {
                    problems.Add(new CompositionProblem(
                        Name,
                        $"{described} has the target page '{page}', which is not well formed.",
                        $"Name the page by its path in the tenant, one or more segments of lowercase letters, digits and hyphens, each starting with a letter, separated by slashes, at most {NotificationNames.MaxTargetPageLength} characters, such as 'assignments'."));
                }
            }

            // --- The severity: rows store it by name, which an undefined value has none of ---
            if (!Enum.IsDefined(type.Severity))
            {
                problems.Add(new CompositionProblem(
                    Name,
                    $"{described} has the undefined severity {(int)type.Severity}.",
                    "Use Info, Success, Warning or Error."));
            }

            // --- A channel-only type writes no row, so the inbox can neither be muted nor toast ---
            if (!type.Inbox && (type.Mutable || type.Toast))
            {
                problems.Add(new CompositionProblem(
                    Name,
                    $"{described} is channel-only, yet {(type.Mutable ? "mutable" : "a toast")}{(type.Mutable && type.Toast ? " and a toast" : string.Empty)}.",
                    "Declare a channel-only type (Inbox = false) with Mutable = false and Toast = false: it writes no inbox row to mute or to toast."));
            }
        }

        /// <summary>
        ///     Checks that every target names a stack resource of the composition with an integer key,
        ///     or a registered securable resource, spelled as registered.
        /// </summary>
        /// <param name="metadata">The model's entity metadata.</param>
        /// <param name="securables">The securable registry; null when none is composed or composing it failed.</param>
        /// <param name="securablesFailed">
        ///     Whether composing the securable registry failed, so a target that is no stack resource
        ///     cannot be judged and is left for the next start.
        /// </param>
        /// <param name="problems">Receives the problems.</param>
        internal void CheckTargets(IEntityMetadataProvider metadata, ISecurableRegistry? securables, bool securablesFailed, List<CompositionProblem> problems)
        {
            // A target is the resource the client routes to (spec 0021 §11). The stack resources are
            // the entities the features contributed as stacks, named by their leaves' metadata; an
            // entity mapped without a stack (a child, a platform table) has no route of its own. A
            // registered securable resource is a target too, matched as spelled, since the client
            // maps it to a route by name.
            Dictionary<Type, EntityMetadata> byType = [];
            foreach (EntityMetadata entity in metadata.All)
            {
                _ = byType.TryAdd(entity.ClrType, entity);
            }

            Dictionary<string, EntityMetadata> resources = new(StringComparer.Ordinal);
            foreach (ContributedEntity stack in record.Entities)
            {
                if (byType.TryGetValue(record.LeafOf(stack.EntityType), out EntityMetadata? entity))
                {
                    _ = resources.TryAdd(entity.Name, entity);
                }
            }

            int unjudged = 0;
            foreach (ContributedNotificationType contributed in record.NotificationTypes)
            {
                NotificationTypeDescriptor type = contributed.Descriptor;
                if (type.TargetResource is not string target)
                {
                    continue;
                }

                string described = $"The notification type '{type.Key}' of the feature '{contributed.Owner.Name}'";
                if (!resources.TryGetValue(target, out EntityMetadata? entity))
                {
                    // Without a composed registry, a securable resource cannot be told from a mistake.
                    if (securablesFailed)
                    {
                        unjudged++;
                    }
                    else if (securables?.Resources.Contains(target, StringComparer.Ordinal) != true)
                    {
                        problems.Add(new CompositionProblem(
                            Name,
                            $"{described} targets '{target}', which is neither a stack resource nor a registered securable resource of the composition.",
                            "Target an entity a feature contributes as a stack (contribution.Entity<T>()) or a registered securable resource, by its name as registered, such as 'core.User', so the client can route to it; set the target to null for a type that points at nothing."));
                    }

                    continue;
                }

                // The rows' target id is a 64-bit integer, which holds an int or a long key and
                // nothing else.
                Type key = Nullable.GetUnderlyingType(entity.Key.ClrType) ?? entity.Key.ClrType;
                if (key != typeof(int) && key != typeof(long))
                {
                    problems.Add(new CompositionProblem(
                        Name,
                        $"{described} targets '{target}', whose key is a {key.Name}, which a notification's 64-bit target id cannot hold.",
                        "Target an entity keyed by an int or a long, or set the target to null and carry the reference in the arguments."));
                }
            }

            // --- One pointer for every target left unjudged: the securables check says why ---
            if (unjudged > 0)
            {
                problems.Add(new CompositionProblem(
                    Name,
                    $"{unjudged} notification type target{(unjudged == 1 ? " that is" : "s that are")} not a stack resource could not be checked, because the securable registry did not compose.",
                    $"Fix the problems {CoreCheckNames.Securables} reports; the targets are checked on the next start."));
            }
        }
    }
}
