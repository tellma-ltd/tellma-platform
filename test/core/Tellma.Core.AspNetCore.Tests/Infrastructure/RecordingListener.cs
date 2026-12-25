// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Concurrent;
using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.AspNetCore.Tests.Infrastructure
{
    /// <summary>A session termination listener that records what it is told.</summary>
    internal sealed class RecordingListener : ISessionTerminationListener
    {
        /// <summary>The terminated sessions, in the order told.</summary>
        public ConcurrentQueue<(string Subject, IReadOnlyList<string> Handles)> Ended { get; } = new();

        /// <summary>The sessions a sign-in replaced, in the order told.</summary>
        public ConcurrentQueue<(string Subject, IReadOnlyList<string> Handles)> Replaced { get; } = new();

        /// <summary>Every handle told, terminated or replaced, flattened.</summary>
        public IReadOnlyList<string> Handles => [.. Ended.Concat(Replaced).SelectMany(static told => told.Handles)];

        /// <summary>Runs while the listener is told, so a test can observe what holds at that moment.</summary>
        public Action<string, IReadOnlyList<string>>? During { get; set; }

        /// <inheritdoc />
        public Task SessionsTerminatedAsync(string subject, IReadOnlyList<string> sessionHandles)
        {
            During?.Invoke(subject, sessionHandles);
            Ended.Enqueue((subject, [.. sessionHandles]));
            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task SessionsReplacedAsync(string subject, IReadOnlyList<string> sessionHandles)
        {
            During?.Invoke(subject, sessionHandles);
            Replaced.Enqueue((subject, [.. sessionHandles]));
            return Task.CompletedTask;
        }

        /// <inheritdoc />
        public Task TenantAccessRevokedAsync(int tenantId, string subject)
        {
            return Task.CompletedTask;
        }
    }
}
