// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Excel;
using Tellma.Core.Abstractions.Jobs;

namespace Tellma.Core.Testing.Crud
{
    /// <summary>
    ///     Judges the refusal of a background export or import that asks for its caller to be present.
    ///     It is right only when the securable it names is a sensitive one that the start's run would
    ///     exercise, so a start refused for any other reason still fails the suite.
    /// </summary>
    internal static class BackgroundStartRefusals
    {
        /// <summary>The ending of every action that starts a background run.</summary>
        private const string StartSuffix = "/start";

        /// <summary>Whether a failure is a start's rightful refusal.</summary>
        /// <param name="securables">The registered securables, which say which pairs are sensitive.</param>
        /// <param name="resource">The stack's resource.</param>
        /// <param name="action">The action that failed.</param>
        /// <param name="body">The body the action ran with.</param>
        /// <param name="failure">The failure; null when the action answered.</param>
        /// <returns>True when the action is a start, and its refusal names a sensitive securable its run exercises.</returns>
        public static bool IsRightful(ISecurableRegistry securables, string resource, ApiActionDescriptor action, object? body, Exception? failure)
        {
            ArgumentNullException.ThrowIfNull(securables);
            ArgumentNullException.ThrowIfNull(resource);
            ArgumentNullException.ThrowIfNull(action);

            // --- The refusal's one error, and the securable it names ---
            if (!action.Name.EndsWith(StartSuffix, StringComparison.Ordinal)
                || failure is not ValidationException { Errors: [{ Code: JobStartCodes.InteractiveRequired, Arguments: IReadOnlyDictionary<string, object?> arguments }] }
                || arguments.GetValueOrDefault("resource") is not string named
                || arguments.GetValueOrDefault("action") is not string exercised
                || securables.Find(named, exercised) is not { IsSensitive: true })
            {
                return false;
            }

            // --- An import saves the stack's rows, and reads them when its mode updates them; an export
            // reads the stack and any entity its columns reach ---
            return action.RequestType == typeof(StartImportRequest)
                ? named == resource && (exercised == AccessActions.Save || (exercised == AccessActions.Read && body is StartImportRequest { Mode: not ImportMode.Insert }))
                : exercised == AccessActions.Read;
        }
    }
}
