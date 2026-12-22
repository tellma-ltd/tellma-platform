// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;
using System.Data;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Data.Batches;
using Tellma.Core.Tenancy;

namespace Tellma.Core.Access
{
    /// <summary>Verifies the scope's caller through the user connection, the users' table and the caller's own tenant list.</summary>
    /// <param name="connector">The scope's user connection.</param>
    /// <param name="accessor">The scope's request context.</param>
    /// <param name="connections">Opens the scope's tenant database outside the batch executor, which refuses a schema it does not know.</param>
    /// <param name="directory">The caller's tenant list.</param>
    /// <param name="gate">Bounds the check on the users' table.</param>
    /// <param name="logger">The logger.</param>
    internal sealed class MembershipVerifier(
        UserConnector connector,
        IRequestContextAccessor accessor,
        ITenantConnectionProvider connections,
        ITenantMembershipDirectory directory,
        MembershipCheckGate gate,
        ILogger<MembershipVerifier> logger) : IMembershipVerifier
    {
        /// <summary>
        ///     The one statement run against a database of an unknown schema version: the subject's
        ///     active row, on the two columns every version has.
        /// </summary>
        private static readonly string ActiveMember = $"SELECT CAST(COUNT(*) AS int) FROM {PersistChecks.Users.Delimited} WHERE [Subject] = @subject AND [IsActive] = 1;";

        /// <inheritdoc />
        public Task ConfirmAsync(bool acceptRecent, CancellationToken cancellationToken)
        {
            return connector.ConfirmAsync(acceptRecent, cancellationToken);
        }

        /// <inheritdoc />
        public Task<bool> IsActiveMemberAsync(CancellationToken cancellationToken)
        {
            RequestContext context = accessor.Current;
            return context.Subject is string subject && UserConnector.IsBindable(subject)
                ? gate.RunAsync(context.RequireTenant().Id, token => ReadAsync(subject, token), cancellationToken)
                : Task.FromResult(false);
        }

        /// <inheritdoc />
        public async Task<bool> KnowsTenantAsync(CancellationToken cancellationToken)
        {
            // --- The scope connected from the cache, so the caller was an active member a moment ago ---
            if (connector.Current is not null)
            {
                return true;
            }

            RequestContext context = accessor.Current;
            if (context.Subject is not string subject || !UserConnector.IsBindable(subject))
            {
                return false;
            }

            // --- Else the hints behind the caller's own tenant list, in the catalog ---
            int tenantId = context.RequireTenant().Id;
            try
            {
                IReadOnlyList<TenantMembership> memberships = await directory.ListAsync(subject, cancellationToken).ConfigureAwait(false);
                return memberships.Any(membership => membership.IsActive && membership.Tenant.Id == tenantId);
            }
            catch (Exception failure) when (failure is not OperationCanceledException || !cancellationToken.IsCancellationRequested)
            {
                // The catalog is out of reach as well: nothing says the caller knows the tenant.
                TenancyLog.MembershipHintsUnreadable(logger, tenantId, failure);
                return false;
            }
        }

        /// <summary>Reads the subject's active row.</summary>
        /// <param name="subject">The subject.</param>
        /// <param name="cancellationToken">Cancels the read.</param>
        /// <returns>Whether there is one.</returns>
        private async Task<bool> ReadAsync(string subject, CancellationToken cancellationToken)
        {
            SqlConnection connection = await connections.OpenAsync(cancellationToken).ConfigureAwait(false);
            await using (connection.ConfigureAwait(false))
            {
                await using SqlCommand command = connection.CreateCommand();
                command.CommandText = ActiveMember;

                // Typed as the column is, so the comparison seeks the index and stays binary.
                command.Parameters.Add(new SqlParameter("@subject", SqlDbType.VarChar, 255) { Value = subject });
                return await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is int and > 0;
            }
        }
    }
}
