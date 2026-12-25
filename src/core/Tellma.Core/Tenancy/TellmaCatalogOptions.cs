// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using System.ComponentModel.DataAnnotations;

namespace Tellma.Core.Tenancy
{
    /// <summary>
    ///     The catalog database and the tenant registry's refresh, bound from <c>Tellma:Catalog</c>.
    /// </summary>
    /// <remarks>
    ///     Validated by the startup gate. The connection string may carry a credential, so no
    ///     validation message ever quotes it.
    /// </remarks>
    public sealed class TellmaCatalogOptions : IValidatableObject
    {
        /// <summary>The configuration section the options bind from.</summary>
        public const string SectionPath = "Tellma:Catalog";

        /// <summary>The shortest refresh interval accepted.</summary>
        public static readonly TimeSpan MinRefreshInterval = TimeSpan.FromSeconds(1);

        /// <summary>The longest refresh interval accepted.</summary>
        public static readonly TimeSpan MaxRefreshInterval = TimeSpan.FromHours(1);

        /// <summary>The longest staleness bound accepted.</summary>
        public static readonly TimeSpan MaxMaxStaleness = TimeSpan.FromDays(1);

        /// <summary>The longest lease-renewal grace accepted.</summary>
        public static readonly TimeSpan MaxLeaseRenewalGrace = TimeSpan.FromHours(1);

        /// <summary>
        ///     The catalog's SqlClient connection string. It names the catalog database and the
        ///     credential the host reaches it with, and its own pool size: <c>Max Pool Size=10</c> is
        ///     the recommended bound.
        /// </summary>
        [Required]
        public string? ConnectionString { get; set; }

        /// <summary>How often each instance probes the catalog's version; 15 seconds by default.</summary>
        public TimeSpan RefreshInterval { get; set; } = TimeSpan.FromSeconds(15);

        /// <summary>
        ///     How long a snapshot is served while refreshes fail; 5 minutes by default. Beyond it
        ///     every tenant request is refused as catalog-unavailable, so a suspension never stays
        ///     ignored because the catalog is unreachable.
        /// </summary>
        public TimeSpan MaxStaleness { get; set; } = TimeSpan.FromMinutes(5);

        /// <summary>
        ///     How long past <see cref="MaxStaleness" /> a tenant's last-known entry may still renew the
        ///     lease of a job this instance is already running, and record on it that the job ended; 15
        ///     minutes by default, and zero for never. It keeps a longer catalog outage from starting a
        ///     running job a second time on another instance, and from repeating what an ended one
        ///     committed. It serves nothing else, and a suspension or a relocation the snapshot already
        ///     shows, or this instance wrote itself, stops both at once; one another
        ///     instance made during the outage goes unseen by them for at most this long.
        /// </summary>
        public TimeSpan LeaseRenewalGrace { get; set; } = TimeSpan.FromMinutes(15);

        /// <inheritdoc />
        public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
        {
            // The connection string is parsed, never quoted: it may hold a password.
            if (!string.IsNullOrWhiteSpace(ConnectionString) && !Parses(ConnectionString))
            {
                yield return new ValidationResult(
                    $"{SectionPath}:{nameof(ConnectionString)} is not a valid SqlClient connection string.",
                    [nameof(ConnectionString)]);
            }

            if (RefreshInterval < MinRefreshInterval || RefreshInterval > MaxRefreshInterval)
            {
                yield return new ValidationResult(
                    $"{SectionPath}:{nameof(RefreshInterval)} is {RefreshInterval}; it must lie between {MinRefreshInterval} and {MaxRefreshInterval}.",
                    [nameof(RefreshInterval)]);
            }

            if (MaxStaleness < RefreshInterval || MaxStaleness > MaxMaxStaleness)
            {
                yield return new ValidationResult(
                    $"{SectionPath}:{nameof(MaxStaleness)} is {MaxStaleness}; it must be at least {nameof(RefreshInterval)} ({RefreshInterval}) and at most {MaxMaxStaleness}.",
                    [nameof(MaxStaleness)]);
            }

            if (LeaseRenewalGrace < TimeSpan.Zero || LeaseRenewalGrace > MaxLeaseRenewalGrace)
            {
                yield return new ValidationResult(
                    $"{SectionPath}:{nameof(LeaseRenewalGrace)} is {LeaseRenewalGrace}; it must lie between {TimeSpan.Zero} and {MaxLeaseRenewalGrace}.",
                    [nameof(LeaseRenewalGrace)]);
            }
        }

        /// <summary>Whether a value parses as a SqlClient connection string.</summary>
        /// <param name="connectionString">The value.</param>
        /// <returns>True when it parses.</returns>
        internal static bool Parses(string connectionString)
        {
            try
            {
                _ = new SqlConnectionStringBuilder(connectionString);
                return true;
            }
            catch (ArgumentException)
            {
                return false;
            }
            catch (FormatException)
            {
                return false;
            }
            catch (KeyNotFoundException)
            {
                return false;
            }
        }
    }
}
