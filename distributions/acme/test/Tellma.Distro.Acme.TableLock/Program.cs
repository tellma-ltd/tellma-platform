// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using System.Data;
using System.Globalization;

namespace Tellma.Distro.Acme.TableLock
{
    /// <summary>
    ///     Holds an exclusive lock on one table of a tenant's database until its standard input ends.
    ///     The tenant's readers go on, since they read the last committed rows; a writer of the table
    ///     waits. A background job of a test therefore stands still at its next write to the table,
    ///     for as long as the test needs, with nothing in the product aware of it.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         It takes the tenant's id, the table's schema and its name, and reads the deployment's
    ///         catalog connection string and database prefix from the environment, under the names the
    ///         hosts read them. It writes <c>held</c> once it holds the lock, and <c>awaited</c> once
    ///         the first request waits on it.
    ///     </para>
    ///     <para>
    ///         The lock belongs to a transaction that changes nothing and is always rolled back. It
    ///         also ends with the process, however that ends: the server rolls back the transaction
    ///         of a connection that closed.
    ///     </para>
    /// </remarks>
    internal static class Program
    {
        /// <summary>The variable that holds the deployment's catalog connection string.</summary>
        private const string CatalogVariable = "Tellma__Catalog__ConnectionString";

        /// <summary>The variable that holds the common name of the deployment's databases.</summary>
        private const string PrefixVariable = "Tellma__Sql__DatabasePrefix";

        /// <summary>The time between two looks for a request that waits on the lock.</summary>
        private static readonly TimeSpan WatchInterval = TimeSpan.FromMilliseconds(100);

        /// <summary>The program's entry point.</summary>
        /// <param name="args">The tenant's id, the table's schema and the table's name.</param>
        /// <returns>
        ///     0 once the lock is released; 1 when the watch for a waiting request failed, which ends
        ///     the lock at once; 2 for arguments or settings it cannot use.
        /// </returns>
        private static async Task<int> Main(string[] args)
        {
            string? catalog = Environment.GetEnvironmentVariable(CatalogVariable);
            string? prefix = Environment.GetEnvironmentVariable(PrefixVariable);
            if (args.Length != 3
                || !int.TryParse(args[0], NumberStyles.None, CultureInfo.InvariantCulture, out int tenant)
                || string.IsNullOrEmpty(catalog)
                || string.IsNullOrEmpty(prefix))
            {
                await Console.Error.WriteLineAsync($"Usage: <tenant id> <schema> <table>, with {CatalogVariable} and {PrefixVariable} set.").ConfigureAwait(false);
                return 2;
            }

            // The tenant's database sits beside the catalog. Unpooled, so closing a connection ends its session.
            string connectionString = new SqlConnectionStringBuilder(catalog)
            {
                InitialCatalog = string.Create(CultureInfo.InvariantCulture, $"{prefix}.{tenant}"),
                Pooling = false,
            }.ConnectionString;

            // --- The lock: exclusive, on the whole table, to the transaction's end ---
            using SqlConnection holder = new(connectionString);
            await holder.OpenAsync().ConfigureAwait(false);
            using SqlTransaction transaction = holder.BeginTransaction(IsolationLevel.ReadCommitted);
            await LockAsync(transaction, args[1], args[2]).ConfigureAwait(false);
            await Console.Out.WriteLineAsync("held").ConfigureAwait(false);

            // --- The watch, until the caller closes the input or is gone ---
            // Reading the console's input blocks its caller, so it runs on a thread of its own beside the watch.
            using CancellationTokenSource released = new();
            Task watch = WatchAsync(connectionString, holder.ServerProcessId, released.Token);
            Task<string> input = Task.Run(() => Console.In.ReadToEndAsync());

            // --- A watch that failed can never say that a request waits, so the caller hears it now ---
            if (await Task.WhenAny(input, watch).ConfigureAwait(false) == watch && watch.Exception is AggregateException failure)
            {
                await Console.Error.WriteLineAsync($"The watch for a request that waits on the lock failed: {failure.InnerException}").ConfigureAwait(false);
                return 1;
            }

            _ = await input.ConfigureAwait(false);
            await released.CancelAsync().ConfigureAwait(false);
            await transaction.RollbackAsync().ConfigureAwait(false);
            await watch.ConfigureAwait(false);
            return 0;
        }

        /// <summary>Takes the exclusive lock on a table, waiting for the writers it finds there.</summary>
        /// <param name="transaction">The transaction that holds the lock.</param>
        /// <param name="schema">The table's schema.</param>
        /// <param name="table">The table's name.</param>
        /// <returns>A task that completes once the lock is held.</returns>
        private static async Task LockAsync(SqlTransaction transaction, string schema, string table)
        {
            using SqlCommand command = transaction.Connection.CreateCommand();
            command.Transaction = transaction;

            // The table's name is a parameter, which the server itself quotes. The hints lock the whole
            // table whatever rows the query returns, so an empty table is held too.
            command.CommandText = """
                DECLARE @sql nvarchar(max) = N'SELECT TOP (1) 1 FROM ' + QUOTENAME(@schema) + N'.' + QUOTENAME(@table) + N' WITH (TABLOCKX, HOLDLOCK);';
                EXEC sys.sp_executesql @sql;
                """;
            _ = command.Parameters.Add(new SqlParameter("@schema", SqlDbType.NVarChar, 128) { Value = schema });
            _ = command.Parameters.Add(new SqlParameter("@table", SqlDbType.NVarChar, 128) { Value = table });
            _ = await command.ExecuteScalarAsync().ConfigureAwait(false);
        }

        /// <summary>Writes <c>awaited</c> once a request waits on the lock's session.</summary>
        /// <param name="connectionString">The tenant's database.</param>
        /// <param name="session">The session that holds the lock.</param>
        /// <param name="released">Cancelled once the lock is to be released.</param>
        /// <returns>A task that completes once a request waited, or the lock is to be released.</returns>
        private static async Task WatchAsync(string connectionString, int session, CancellationToken released)
        {
            try
            {
                using SqlConnection watcher = new(connectionString);
                await watcher.OpenAsync(released).ConfigureAwait(false);
                using SqlCommand command = watcher.CreateCommand();
                command.CommandText = "SELECT COUNT(*) FROM [sys].[dm_exec_requests] WHERE [blocking_session_id] = @session;";
                _ = command.Parameters.Add(new SqlParameter("@session", SqlDbType.SmallInt) { Value = session });
                while ((int)await command.ExecuteScalarAsync(released).ConfigureAwait(false) == 0)
                {
                    await Task.Delay(WatchInterval, released).ConfigureAwait(false);
                }

                await Console.Out.WriteLineAsync("awaited").ConfigureAwait(false);
            }
            catch (Exception failure) when (released.IsCancellationRequested && failure is OperationCanceledException or SqlException)
            {
                // Released before anything waited; a command cancelled in flight reports it as a SQL error.
            }
        }
    }
}
