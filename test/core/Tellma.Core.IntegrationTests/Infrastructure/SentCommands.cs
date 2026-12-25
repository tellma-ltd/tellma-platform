// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using System.Collections.Concurrent;
using System.Diagnostics;

namespace Tellma.Core.IntegrationTests.Infrastructure
{
    /// <summary>
    ///     The texts of the commands the SQL client sends from the flow that started the recording,
    ///     through the client's diagnostic events. The commands of tests that run at the same time
    ///     are left out.
    /// </summary>
    internal sealed class SentCommands : IObserver<DiagnosticListener>, IObserver<KeyValuePair<string, object?>>, IDisposable
    {
        /// <summary>The SQL client's diagnostic listener's name.</summary>
        private const string ListenerName = "SqlClientDiagnosticListener";

        /// <summary>The event raised before a command is sent.</summary>
        private const string BeforeCommand = "Microsoft.Data.SqlClient.WriteCommandBefore";

        /// <summary>Marks the flows whose commands are recorded.</summary>
        private static readonly AsyncLocal<SentCommands?> Current = new();

        /// <summary>The subscriptions, released on disposal.</summary>
        private readonly List<IDisposable> _subscriptions = [];

        /// <summary>The texts recorded.</summary>
        private readonly ConcurrentQueue<string> _texts = new();

        /// <summary>The texts of the commands sent so far, in order.</summary>
        public IReadOnlyList<string> Texts => [.. _texts];

        /// <summary>Starts recording the commands of the current flow.</summary>
        public void Start()
        {
            Current.Value = this;
            _subscriptions.Add(DiagnosticListener.AllListeners.Subscribe(this));
        }

        /// <inheritdoc />
        public void OnNext(DiagnosticListener value)
        {
            if (value.Name == ListenerName)
            {
                lock (_subscriptions)
                {
                    _subscriptions.Add(value.Subscribe(this));
                }
            }
        }

        /// <inheritdoc />
        public void OnNext(KeyValuePair<string, object?> value)
        {
            // The event's payload is an internal type of the client, so its command is read by name.
            if (value.Key == BeforeCommand && ReferenceEquals(Current.Value, this) && value.Value?.GetType().GetProperty("Command")?.GetValue(value.Value) is SqlCommand command)
            {
                _texts.Enqueue(command.CommandText);
            }
        }

        /// <inheritdoc />
        public void OnCompleted()
        {
        }

        /// <inheritdoc />
        public void OnError(Exception error)
        {
        }

        /// <inheritdoc />
        public void Dispose()
        {
            Current.Value = null;
            lock (_subscriptions)
            {
                foreach (IDisposable subscription in _subscriptions)
                {
                    subscription.Dispose();
                }

                _subscriptions.Clear();
            }
        }
    }
}
