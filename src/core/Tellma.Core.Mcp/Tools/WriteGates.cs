// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.AspNetCore.Hosting;
using Tellma.Core.AspNetCore.Problems;
using Tellma.Core.Localization;
using Tellma.Core.Mcp.Hosting;
using Tellma.Core.Mcp.Observability;

namespace Tellma.Core.Mcp.Tools
{
    // Spec 0016 §11.6: the refusals a write tool answers before it calls any service. They run in
    // the order an agent can act on: the agents' exposure first (no grant changes it), then the
    // sensitive securables (the web app serves them), then the tenant's state (an operator's call).
    /// <summary>
    ///     The refusals of the write tools that no service call makes: a stack or action the
    ///     distribution keeps read-only for agents, an operation on a sensitive securable, and a
    ///     mutation the tenant's state refuses.
    /// </summary>
    internal static class WriteGates
    {
        /// <summary>The problem code of a write to an entity or action that is read-only for agents.</summary>
        public const string AgentReadOnlyCode = "agent-read-only";

        /// <summary>The string a distribution names its product by in the message language.</summary>
        private const string DisplayNameKey = "Distribution_DisplayName";

        /// <summary>Refuses a write to a stack, or a mutating action, that agents may only read.</summary>
        /// <param name="stack">The stack.</param>
        /// <param name="action">The action, when the write is one; null for a save or a delete.</param>
        /// <exception cref="McpProblemException">The stack or the action is read-only for agents.</exception>
        public static void EnsureAgentsMayWrite(StackDescriptor stack, ActionDescriptor? action = null)
        {
            ArgumentNullException.ThrowIfNull(stack);

            // A read-shaped action stays open on a read-only stack: only a mutation is a write.
            bool readOnly = action is null
                ? stack.Mcp == McpExposure.ReadOnly
                : IsReadOnlyForAgents(stack.Mcp, action);
            if (readOnly)
            {
                throw new McpProblemException(
                    new ProblemDescription(StatusCodes.Status403Forbidden, AgentReadOnlyCode)
                    {
                        Arguments = new Dictionary<string, object?>(StringComparer.Ordinal) { ["entity"] = stack.Resource },
                    },
                    outcome: McpToolOutcome.Denied);
            }
        }

        /// <summary>
        ///     Whether agents may only read through an action: a mutation, on a stack or of an action
        ///     that agents may only read. The action tool refuses such an action, and the describer
        ///     flags it as not served, by this one rule.
        /// </summary>
        /// <param name="stack">The exposure of the stack the action belongs to.</param>
        /// <param name="action">The action.</param>
        /// <returns>Whether the action tool refuses it.</returns>
        public static bool IsReadOnlyForAgents(McpExposure stack, ActionDescriptor action)
        {
            ArgumentNullException.ThrowIfNull(action);
            return action.Mutation && (stack == McpExposure.ReadOnly || action.Mcp == McpExposure.ReadOnly);
        }

        // Spec 0014 §4.3 and spec 0015 §9.1: a save, a delete and an entity action rely on the stored
        // rows of their stack, so each asks for the assurance of the stack's read as well as its own.
        /// <summary>
        ///     Whether a write of an entity's rows belongs to the web app alone: its own securable is
        ///     sensitive, or the entity's read is. The write tools refuse such a write, and the
        ///     describer and the caller's matrix leave it out, by this one rule.
        /// </summary>
        /// <param name="securables">The securable registry.</param>
        /// <param name="resource">The entity.</param>
        /// <param name="action">The write's action: a save's, a delete's or an entity action's.</param>
        /// <returns>True when no agent may run it.</returns>
        public static bool IsSensitiveWrite(ISecurableRegistry securables, string resource, string action)
        {
            ArgumentNullException.ThrowIfNull(securables);
            return securables.Find(resource, action) is { IsSensitive: true } || securables.Find(resource, AccessActions.Read) is { IsSensitive: true };
        }

        // An import saves the rows it matches as tellma_save would, though it is an API action: what
        // an action does to the stack's rows is told by the pair it asks for, not by its kind.
        /// <summary>
        ///     Whether an action belongs to the web app alone. One that asks for a write of its stack's
        ///     own rows, as an entity action, a save or a delete does, follows the rule of those writes;
        ///     any other API action asks for its own securable alone. The action tool refuses such an
        ///     action, and the describer and the caller's matrix leave it out, by this one rule.
        /// </summary>
        /// <param name="securables">The securable registry.</param>
        /// <param name="resource">The entity the action belongs to.</param>
        /// <param name="siblings">Every action of that entity.</param>
        /// <param name="action">The action.</param>
        /// <returns>True when no agent may run it; false for an action any member may run.</returns>
        public static bool IsSensitiveAction(ISecurableRegistry securables, string resource, IEnumerable<ActionDescriptor> siblings, ActionDescriptor action)
        {
            ArgumentNullException.ThrowIfNull(securables);
            return SecurableOf(resource, action) is SecurableRef securable
                && (WritesRows(resource, siblings, securable)
                    ? IsSensitiveWrite(securables, securable.Resource, securable.Action)
                    : securables.Find(securable.Resource, securable.Action) is { IsSensitive: true });
        }

        /// <summary>Refuses an action that belongs to the web app alone, naming the sensitive securable.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="stack">The stack the action belongs to.</param>
        /// <param name="action">The action.</param>
        /// <exception cref="McpProblemException">The action's securable is sensitive, or it writes the stack's rows and their read is.</exception>
        public static void EnsureActionNotSensitive(IServiceProvider services, StackDescriptor stack, ActionDescriptor action)
        {
            ArgumentNullException.ThrowIfNull(stack);
            if (SecurableOf(stack.Resource, action) is not SecurableRef securable)
            {
                return;
            }

            EnsureNotSensitive(services, securable.Resource, securable.Action);
            if (WritesRows(stack.Resource, stack.Actions, securable))
            {
                EnsureNotSensitive(services, securable.Resource, AccessActions.Read);
            }
        }

        /// <summary>The securable an action is evaluated under: its entity's resource and the entity action's, or the API action's own.</summary>
        /// <param name="resource">The entity the action belongs to.</param>
        /// <param name="action">The action.</param>
        /// <returns>The securable; null for an API action any member may run.</returns>
        public static SecurableRef? SecurableOf(string resource, ActionDescriptor action)
        {
            return action switch
            {
                EntityActionDescriptor entity => new SecurableRef(resource, entity.Action),
                ApiActionDescriptor api => api.Securable,
                _ => null,
            };
        }

        /// <summary>Whether a securable is a write of an entity's own rows: its save, its delete, or one of its entity actions.</summary>
        /// <param name="resource">The entity.</param>
        /// <param name="actions">Every action of the entity.</param>
        /// <param name="securable">The securable.</param>
        /// <returns>True when it is.</returns>
        private static bool WritesRows(string resource, IEnumerable<ActionDescriptor> actions, SecurableRef securable)
        {
            return string.Equals(securable.Resource, resource, StringComparison.Ordinal)
                && (securable.Action is AccessActions.Save or AccessActions.Delete
                    || actions.Any(action => action is EntityActionDescriptor entity && string.Equals(entity.Action, securable.Action, StringComparison.Ordinal)));
        }

        /// <summary>Refuses a write of an entity's rows that belongs to the web app alone, naming the sensitive securable.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="resource">The entity.</param>
        /// <param name="action">The write's action: a save's, a delete's or an entity action's.</param>
        /// <exception cref="McpProblemException">The write's securable, or the entity's read, is sensitive.</exception>
        public static void EnsureWriteNotSensitive(IServiceProvider services, string resource, string action)
        {
            EnsureNotSensitive(services, resource, action);
            EnsureNotSensitive(services, resource, AccessActions.Read);
        }

        /// <summary>Refuses an operation whose securable is sensitive, which the web app alone serves.</summary>
        /// <param name="services">The request's services.</param>
        /// <param name="resource">The securable's resource.</param>
        /// <param name="action">The securable's action.</param>
        /// <exception cref="McpProblemException">The securable is sensitive.</exception>
        public static void EnsureNotSensitive(IServiceProvider services, string resource, string action)
        {
            ArgumentNullException.ThrowIfNull(services);
            if (services.GetRequiredService<ISecurableRegistry>().Find(resource, action) is not { IsSensitive: true })
            {
                return;
            }

            // --- The distribution's name in the message language, else as configured ---
            string displayName = services.GetService<ResourceTexts>() is ResourceTexts texts && texts.Declares(DisplayNameKey) && texts.Render(DisplayNameKey) is string localized
                ? localized
                : services.GetRequiredService<IOptions<DistributionOptions>>().Value.DisplayName ?? string.Empty;
            throw new McpProblemException(
                new ProblemDescription(StatusCodes.Status403Forbidden, McpToolCallFilter.SensitiveOperationCode)
                {
                    Arguments = new Dictionary<string, object?>(StringComparer.Ordinal)
                    {
                        ["displayName"] = displayName,
                        ["resource"] = resource,
                        ["action"] = action,
                    },
                },
                outcome: McpToolOutcome.Denied);
        }

        /// <summary>
        ///     Refuses a mutation the tenant's state refuses: any on a frozen tenant, and one that is
        ///     not allowed when read-only on a read-only tenant.
        /// </summary>
        /// <remarks>
        ///     The pipeline refuses the same mutation at its persist; refusing it here as well means a
        ///     destructive call never previews a write that cannot run, and an API action that writes
        ///     through batches of its own is refused before it starts.
        /// </remarks>
        /// <param name="services">The request's services.</param>
        /// <param name="allowWhenReadOnly">Whether the operation declares that a read-only tenant admits it.</param>
        /// <exception cref="TenantUnavailableException">The tenant's state refuses the mutation.</exception>
        public static void EnsureTenantWritable(IServiceProvider services, bool allowWhenReadOnly)
        {
            ArgumentNullException.ThrowIfNull(services);
            TenantDescriptor tenant = services.GetRequiredService<IRequestContextAccessor>().Current.RequireTenant();
            string? refused = tenant.State switch
            {
                TenantState.ReadOnly when !allowWhenReadOnly => TenantProblemCodes.ReadOnly,
                TenantState.Frozen => TenantProblemCodes.Frozen,
                TenantState.Active or TenantState.ReadOnly or TenantState.Provisioning or TenantState.Suspended or TenantState.Retired => null,
                _ => null,
            };
            if (refused is not null)
            {
                throw new TenantUnavailableException(tenant.Id, tenant.State, refused, retryAfter: null);
            }
        }
    }
}
