// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Collections.Concurrent;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Realtime;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Tenancy;
using Tellma.Testing.Entities;

namespace Tellma.Core.IntegrationTests.Assignments
{
    /// <summary>
    ///     One fixture database for the assignment writer's tests, created once with its users and
    ///     reset before each test: active individuals, an inactive one and an active service account.
    ///     The host records the client events the writer publishes and audits every batch's writes
    ///     against change tracking. The class's tests run one at a time, so the events and the audit
    ///     see only the running test's batches.
    /// </summary>
    /// <param name="sql">The suite's server.</param>
    public sealed class AssignmentsDatabase(SqlServerFixture sql) : IAsyncLifetime
    {
        /// <summary>The first of the active individuals the database holds.</summary>
        public const int FirstUserId = 101;

        /// <summary>The active individuals the database holds, from <see cref="FirstUserId" /> on.</summary>
        public const int ActiveUsers = 4;

        /// <summary>An inactive individual, past the active ones.</summary>
        public const int InactiveUserId = 151;

        /// <summary>An active service account.</summary>
        public const int ServiceUserId = 161;

        /// <summary>A user id no row holds.</summary>
        public const int UnknownUserId = 199;

        /// <summary>The fixture's assignable tree, whose rows the tests assign.</summary>
        public const string NodeResource = "fixture.Node";

        /// <summary>The statement that returns the database to its state after creation, the users kept.</summary>
        private const string ResetText = "DELETE FROM [core].[Assignments];";

        /// <summary>The host, once created.</summary>
        private FixtureTenant? _tenant;

        /// <summary>The fixture host over the database.</summary>
        public FixtureTenant Tenant => _tenant ?? throw new InvalidOperationException("The database is not created yet.");

        /// <summary>The database's connection string.</summary>
        public string ConnectionString => Tenant.ConnectionString;

        /// <summary>The client events the writer published since the last reset.</summary>
        public RecordingPublisher Events { get; } = new();

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            ArgumentNullException.ThrowIfNull(sql);
            _tenant = await FixtureTenant.CreateAsync(
                sql.MasterConnectionString,
                sql.NewDatabaseName("fx_assign"),
                services => services.AddScoped<IClientEventPublisher>(_ => Events),
                cancellationToken: TestContext.Current.CancellationToken);

            // --- The users: the active individuals, an inactive one and a service account, created by the system user ---
            await SqlServerFixture.ExecuteAsync(
                ConnectionString,
                [
                    .. Enumerable.Range(FirstUserId, ActiveUsers).Select(static id => IndividualInsert(id, active: true)),
                    IndividualInsert(InactiveUserId, active: false),
                    Invariant($"INSERT INTO [core].[Users] ([Id], [Kind], [Name1], [IsActive], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById]) VALUES ({ServiceUserId}, '{UserKind.Service}', N'fx-assign-service', 1, SYSDATETIMEOFFSET(), {WellKnownIds.SystemUserId}, SYSDATETIMEOFFSET(), {WellKnownIds.SystemUserId});"),
                ]);
        }

        /// <summary>Deletes every assignment, the users kept, and forgets the events.</summary>
        /// <returns>A task that completes when the database is reset.</returns>
        public async Task ResetAsync()
        {
            await SqlServerFixture.ExecuteAsync(ConnectionString, ResetText);
            Events.Clear();
        }

        /// <summary>
        ///     Creates a scope bound to the fixture tenant: the platform's own principal when no user is
        ///     named, else a user's, whose id defaults the assigner and the closer.
        /// </summary>
        /// <param name="userId">The scope's user; null for the platform's own principal.</param>
        /// <returns>The scope; the caller disposes it.</returns>
        public AsyncServiceScope CreateScope(int? userId = null)
        {
            if (userId is not int user)
            {
                return Tenant.CreateScope();
            }

            // A scope serves one principal for its whole lifetime, so a user's is bound from the start.
            AsyncServiceScope scope = Tenant.Services.CreateAsyncScope();
            IRequestContextHolder holder = scope.ServiceProvider.GetRequiredService<IRequestContextHolder>();
            TenantDescriptor tenant = Tenant.Services.GetRequiredService<ITenantRegistry>().Get(FixtureTenant.TenantId).Descriptor;
            holder.Set(holder.Current with { Tenant = tenant, Kind = PrincipalKind.User, Subject = Invariant($"fx-assign-{user}"), UserId = user });
            return scope;
        }

        /// <inheritdoc />
        public ValueTask DisposeAsync()
        {
            return _tenant?.DisposeAsync() ?? ValueTask.CompletedTask;
        }

        /// <summary>The insert of one individual who was invited and has joined.</summary>
        /// <param name="id">The user's id.</param>
        /// <param name="active">Whether the user is active.</param>
        /// <returns>The statement.</returns>
        private static string IndividualInsert(int id, bool active)
        {
            string subject = Invariant($"fx-assign-{id}");
            return Invariant(
                $"INSERT INTO [core].[Users] ([Id], [Kind], [Subject], [Email], [InvitedAt], [JoinedAt], [Name1], [IsActive], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById]) VALUES ({id}, '{UserKind.Individual}', '{subject}', N'{subject}@example.com', SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET(), N'{subject}', {(active ? 1 : 0)}, SYSDATETIMEOFFSET(), {WellKnownIds.SystemUserId}, SYSDATETIMEOFFSET(), {WellKnownIds.SystemUserId});");
        }

        /// <summary>Formats text in the invariant culture.</summary>
        /// <param name="text">The text.</param>
        /// <returns>The formatted text.</returns>
        private static string Invariant(FormattableString text)
        {
            return text.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>A client event publisher that records every event.</summary>
        public sealed class RecordingPublisher : IClientEventPublisher
        {
            /// <summary>The events, in order.</summary>
            private readonly ConcurrentQueue<ClientEvent> _events = new();

            /// <summary>The events published so far, in order.</summary>
            public IReadOnlyList<ClientEvent> Published => [.. _events];

            /// <summary>Forgets every event.</summary>
            public void Clear()
            {
                _events.Clear();
            }

            /// <inheritdoc />
            public void Publish(IDataBatch? batch, ClientEvent clientEvent)
            {
                ArgumentNullException.ThrowIfNull(clientEvent);
                _events.Enqueue(clientEvent);
            }

            /// <inheritdoc />
            public Task PublishAsync(ClientEvent clientEvent)
            {
                Publish(null, clientEvent);
                return Task.CompletedTask;
            }
        }
    }
}
