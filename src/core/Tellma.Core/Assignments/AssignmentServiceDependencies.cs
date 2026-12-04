// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Crud;

namespace Tellma.Core.Assignments
{
    // The assignments' stack service's constructor is public, so it names only public types; the
    // platform's internal collaborators reach it through this one public bundle, which only the
    // platform can build, as the support requests' stack does.
    /// <summary>
    ///     What the assignments' stack service needs from the platform beyond its pipeline: the guarded
    ///     batches of the summary and of the seen mark, the scope's request context and open write
    ///     frames, the client events the mark announces, what the summary's users are read with, the
    ///     options and the instruments. One per scope.
    /// </summary>
    public sealed class AssignmentServiceDependencies
    {
        /// <summary>Gathers the collaborators.</summary>
        /// <param name="runner">Runs every batch behind the connect prologue.</param>
        /// <param name="accessor">The scope's request context.</param>
        /// <param name="frames">The write frames the scope's persists are nested in.</param>
        /// <param name="publisher">Announces the caller's changed assignments.</param>
        /// <param name="stacks">The stack registry, whose users' stack states the users' related select.</param>
        /// <param name="metadata">The entity metadata, which resolves the users' leaf.</param>
        /// <param name="schemas">The query schemas the users' projection is held to.</param>
        /// <param name="options">The assignments options: the summary's caps.</param>
        /// <param name="metrics">The assignments' instruments.</param>
        /// <exception cref="ArgumentNullException">An argument is null.</exception>
        internal AssignmentServiceDependencies(
            IGuardedBatchRunner runner,
            IRequestContextAccessor accessor,
            WriteFrames frames,
            IClientEventPublisher publisher,
            IStackRegistry stacks,
            IEntityMetadataProvider metadata,
            IQueryexSchemaProvider schemas,
            IOptions<AssignmentsOptions> options,
            AssignmentsMetrics metrics)
        {
            Runner = runner ?? throw new ArgumentNullException(nameof(runner));
            Accessor = accessor ?? throw new ArgumentNullException(nameof(accessor));
            Frames = frames ?? throw new ArgumentNullException(nameof(frames));
            Publisher = publisher ?? throw new ArgumentNullException(nameof(publisher));
            Stacks = stacks ?? throw new ArgumentNullException(nameof(stacks));
            Metadata = metadata ?? throw new ArgumentNullException(nameof(metadata));
            Schemas = schemas ?? throw new ArgumentNullException(nameof(schemas));
            Options = options ?? throw new ArgumentNullException(nameof(options));
            Metrics = metrics ?? throw new ArgumentNullException(nameof(metrics));
        }

        /// <summary>Runs every batch behind the connect prologue.</summary>
        internal IGuardedBatchRunner Runner { get; }

        /// <summary>The scope's request context.</summary>
        internal IRequestContextAccessor Accessor { get; }

        /// <summary>The write frames the scope's persists are nested in.</summary>
        internal WriteFrames Frames { get; }

        /// <summary>Announces the caller's changed assignments.</summary>
        internal IClientEventPublisher Publisher { get; }

        /// <summary>The stack registry.</summary>
        internal IStackRegistry Stacks { get; }

        /// <summary>The entity metadata.</summary>
        internal IEntityMetadataProvider Metadata { get; }

        /// <summary>The query schemas.</summary>
        internal IQueryexSchemaProvider Schemas { get; }

        /// <summary>The assignments options, read when used so the startup gate validates them first.</summary>
        internal IOptions<AssignmentsOptions> Options { get; }

        /// <summary>The assignments' instruments.</summary>
        internal AssignmentsMetrics Metrics { get; }
    }
}
