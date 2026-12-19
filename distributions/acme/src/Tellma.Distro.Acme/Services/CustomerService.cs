// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics.CodeAnalysis;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Validation;
using Tellma.Distro.Acme.Entities;

namespace Tellma.Distro.Acme.Services
{
    // Spec 0018 §1.4: set-credit-limit is the reference action with arguments. It writes through
    // ActionContext.Update (spec 0015 §11.2), so the update runs under the caller's read filter and
    // the action grant's filter, all or nothing, with stamping.
    // A credit limit above HighCreditLimit is a warning, not an error: a save or an import that sets
    // one waits until the caller confirms it, and a background import pauses on it as spec 0032 §11
    // describes. The threshold sits well above every sample customer's limit, so the development
    // data never raises it.
    /// <summary>
    ///     The customers' stack service: the standard operations, the <c>set-credit-limit</c> action,
    ///     the rule that no credit limit is negative, and the warning on an unusually high one.
    /// </summary>
    /// <param name="factory">The pipeline factory the scope resolves.</param>
    public sealed class CustomerService(IEntityPipelineFactory factory) : EntityService<Customer>(factory)
    {
        /// <summary>The action's name, its route under the stack's segment.</summary>
        public const string SetCreditLimitAction = "set-credit-limit";

        /// <summary>
        ///     The credit limit above which a customer saved new, or with its limit changed, raises
        ///     <see cref="AcmeConfirmations.HighCreditLimit" />.
        /// </summary>
        public const decimal HighCreditLimit = 10_000_000m;

        /// <summary>The root property the arguments' errors are reported under.</summary>
        private const string ArgumentsProperty = "Arguments";

        /// <summary>The argument the warning's message renders the threshold from.</summary>
        private const string ThresholdArgument = "threshold";

        /// <summary>
        ///     Sets the credit limit of the target customers, in each customer's own currency. Requires
        ///     the <c>SetCreditLimit</c> action on the customers; a limit below zero is refused with
        ///     <see cref="AcmeValidationCodes.NegativeCreditLimit" />.
        /// </summary>
        /// <param name="context">The action's context.</param>
        /// <param name="arguments">The new limit.</param>
        /// <returns>A task that completes when the update is composed.</returns>
        [EntityAction(SetCreditLimitAction, Description = "Sets the credit limit of customers.")]
        [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "An action is an instance method by contract; the registry refuses a static one.")]
        public Task SetCreditLimitAsync(ActionContext<Customer, int> context, SetCreditLimitArguments arguments)
        {
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(arguments);

            // The hook refuses a negative limit before the update is sent; composing it costs nothing.
            context.Update(new Dictionary<string, object?>(StringComparer.Ordinal) { [nameof(Customer.CreditLimit)] = arguments.CreditLimit });
            return Task.CompletedTask;
        }

        /// <summary>
        ///     Validates a save: no customer's credit limit is negative, and a customer saved new, or
        ///     with its limit changed, above <see cref="HighCreditLimit" /> asks the caller to confirm
        ///     <see cref="AcmeConfirmations.HighCreditLimit" />.
        /// </summary>
        /// <param name="context">The save's context.</param>
        /// <returns>A task that completes when the rules ran.</returns>
        protected override async Task ValidateAsync(SaveContext<Customer> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            await base.ValidateAsync(context).ConfigureAwait(false);
            for (int index = 0; index < context.Entities.Count; index++)
            {
                if (context.Entities[index].CreditLimit < 0)
                {
                    context.Errors.Add(index, static customer => customer.CreditLimit, AcmeValidationCodes.NegativeCreditLimit);
                }
            }

            // --- The high limits this save sets: the before images load with the round, so an unchanged one is spared ---
            await context.Loader.LoadAsync().ConfigureAwait(false);
            List<long> high = [];
            for (int index = 0; index < context.Entities.Count; index++)
            {
                Customer customer = context.Entities[index];
                if (customer.CreditLimit > HighCreditLimit && (context.IsNew(index) || context.Changed(index, static row => row.CreditLimit)))
                {
                    high.Add(customer.Id);
                }
            }

            if (high.Count > 0)
            {
                context.Host.Confirmations.Require(
                    AcmeConfirmations.HighCreditLimit,
                    high,
                    new Dictionary<string, object?>(StringComparer.Ordinal) { [ThresholdArgument] = HighCreditLimit });
            }
        }

        /// <summary>
        ///     Validates an action: the limit <c>set-credit-limit</c> sets is not negative, and one above
        ///     <see cref="HighCreditLimit" /> asks the caller to confirm
        ///     <see cref="AcmeConfirmations.HighCreditLimit" /> for every target customer, as a save does.
        /// </summary>
        /// <param name="action">The action's name.</param>
        /// <param name="context">The action's context.</param>
        /// <returns>A task that completes when the rule ran.</returns>
        protected override async Task ValidateActionAsync(string action, ActionContext<Customer, int> context)
        {
            ArgumentNullException.ThrowIfNull(action);
            ArgumentNullException.ThrowIfNull(context);
            await base.ValidateActionAsync(action, context).ConfigureAwait(false);

            // The arguments' own presence is the binding's; a null record never reaches the hook.
            if (!string.Equals(action, SetCreditLimitAction, StringComparison.Ordinal) || context.Arguments is not SetCreditLimitArguments arguments)
            {
                return;
            }

            if (arguments.CreditLimit < 0)
            {
                context.Errors.Add(
                    ValidationPath.Root.Property(ArgumentsProperty).Property(nameof(SetCreditLimitArguments.CreditLimit)),
                    AcmeValidationCodes.NegativeCreditLimit);
            }

            // --- A high limit: the same warning a save raises, over every customer the action sets it on ---
            if (arguments.CreditLimit > HighCreditLimit)
            {
                context.Host.Confirmations.Require(
                    AcmeConfirmations.HighCreditLimit,
                    [.. context.Ids.Select(static id => (long)id)],
                    new Dictionary<string, object?>(StringComparer.Ordinal) { [ThresholdArgument] = HighCreditLimit });
            }
        }
    }
}
