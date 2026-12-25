// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Validation;
using Tellma.Distro.Acme.Entities;
using Tellma.Module.Gl;

namespace Tellma.Core.Mcp.IntegrationTests.Infrastructure
{
    /// <summary>
    ///     The suite's own feature, composed into the host beside Acme's: one confirmation, raised by
    ///     a center rule for a center whose code begins <see cref="FlaggedPrefix" />, and three API
    ///     actions on the centers that change no record: a destructive one any member may run, which
    ///     counts its runs, a destructive one secured by the centers' delete, and one that is not
    ///     destructive but raises the same confirmation for a label with the prefix. It adds no
    ///     entity, column or securable, so the model the migrator made is the host's.
    /// </summary>
    internal sealed class McpSuiteFeature : ITellmaFeature
    {
        /// <summary>The key of the warning the rule raises.</summary>
        public const string FlaggedKey = "McpSuite.CenterFlagged";

        /// <summary>The code prefix that marks a center for review.</summary>
        public const string FlaggedPrefix = "FLAG-";

        /// <inheritdoc />
        public string Name => "mcp-suite";

        /// <inheritdoc />
        public void Declare(FeatureDeclaration declaration)
        {
        }

        /// <inheritdoc />
        public void Contribute(FeatureContribution contribution)
        {
            ArgumentNullException.ThrowIfNull(contribution);
            _ = contribution
                .Confirmation(FlaggedKey)
                .Validator<MyCenter, FlaggedCenterRule>()
                .EntityCompanion<Center, CenterDrills<Center>>();
        }
    }

    /// <summary>The body of a drill.</summary>
    /// <param name="Label">What the drill is called.</param>
    public sealed record DrillRequest(string Label);

    /// <summary>What a drill answers.</summary>
    /// <param name="Label">The drill's label.</param>
    /// <param name="Runs">How many drills ran in the process, this one included.</param>
    public sealed record DrillResult(string Label, int Runs);

    /// <summary>The drills run so far, across every host of the process, whatever leaf ran them.</summary>
    internal static class DrillRuns
    {
        /// <summary>The action's name.</summary>
        public const string Action = "drill";

        /// <summary>The name of the drill secured by the centers' delete.</summary>
        public const string GuardedAction = "guarded-drill";

        /// <summary>The name of the drill that is not destructive and warns about a flagged label.</summary>
        public const string WarnedAction = "warned-drill";

        /// <summary>The runs so far.</summary>
        private static int _count;

        /// <summary>The runs so far.</summary>
        public static int Count => Volatile.Read(ref _count);

        /// <summary>Counts one run.</summary>
        /// <returns>The runs so far, this one included.</returns>
        public static int Next()
        {
            return Interlocked.Increment(ref _count);
        }
    }

    /// <summary>
    ///     API actions on the centers that write nothing, so a confirmation's flow is driven without
    ///     a record to spend: each run is counted, and only the count changes.
    /// </summary>
    /// <typeparam name="TCenter">The centers' leaf.</typeparam>
    /// <param name="confirmations">The confirmations the call carries.</param>
    public sealed class CenterDrills<TCenter>(IConfirmations confirmations)
        where TCenter : Center
    {
        /// <summary>Runs a drill.</summary>
        /// <param name="request">The drill.</param>
        /// <returns>The drill's label and the runs so far.</returns>
        [ApiAction(DrillRuns.Action, MemberOnly = true, Destructive = true, Description = "Runs a drill that changes nothing.")]
        public Task<DrillResult> DrillAsync(DrillRequest request)
        {
            ArgumentNullException.ThrowIfNull(request);
            return Task.FromResult(new DrillResult(request.Label, DrillRuns.Next()));
        }

        /// <summary>Runs a drill only a member who may delete centers may run; it counts nothing.</summary>
        /// <param name="request">The drill.</param>
        /// <returns>The drill's label and the runs so far.</returns>
        [ApiAction(DrillRuns.GuardedAction, Action = AccessActions.Delete, Destructive = true, Description = "Runs a drill that changes nothing, for members who may delete centers.")]
        public Task<DrillResult> GuardedDrillAsync(DrillRequest request)
        {
            ArgumentNullException.ThrowIfNull(request);
            return Task.FromResult(new DrillResult(request.Label, DrillRuns.Count));
        }

        /// <summary>Runs a drill that is not destructive, once a label with the flagged prefix is confirmed.</summary>
        /// <param name="request">The drill.</param>
        /// <returns>The drill's label and the runs so far.</returns>
        /// <exception cref="ConfirmationRequiredException">The label is flagged and the call confirms nothing.</exception>
        [ApiAction(DrillRuns.WarnedAction, MemberOnly = true, Description = "Runs a drill that changes nothing, and warns about a flagged label.")]
        public Task<DrillResult> WarnedDrillAsync(DrillRequest request)
        {
            ArgumentNullException.ThrowIfNull(request);
            return request.Label.StartsWith(McpSuiteFeature.FlaggedPrefix, StringComparison.Ordinal) && !confirmations.IsConfirmed(McpSuiteFeature.FlaggedKey)
                ? throw new ConfirmationRequiredException([new ConfirmationRequest(McpSuiteFeature.FlaggedKey, [], new Dictionary<string, object?>())])
                : Task.FromResult(new DrillResult(request.Label, DrillRuns.Next()));
        }
    }

    /// <summary>Warns, once per save, when a saved center's code marks it for review.</summary>
    internal sealed class FlaggedCenterRule : IEntityValidator<MyCenter>
    {
        /// <inheritdoc />
        public Task ValidateAsync(SaveContext<MyCenter> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            if (context.Entities.Any(static center => center.Code?.StartsWith(McpSuiteFeature.FlaggedPrefix, StringComparison.Ordinal) == true))
            {
                context.Host.Confirmations.Require(McpSuiteFeature.FlaggedKey);
            }

            return Task.CompletedTask;
        }
    }
}
