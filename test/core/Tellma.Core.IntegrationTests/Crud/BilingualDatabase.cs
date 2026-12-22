// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using System.Globalization;
using Tellma.Core.Abstractions.Caching;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Excel;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.IntegrationTests.Data;
using Tellma.Core.Localization;

namespace Tellma.Core.IntegrationTests.Crud
{
    /// <summary>
    ///     A tenant of English and Arabic with widgets named in both: twelve of them, three English
    ///     names in turn, two Arabic names in turn, and every fourth with no Arabic name. A call runs
    ///     in either language, on one instance whose caches both languages share.
    /// </summary>
    /// <param name="sql">The SQL Server the databases are created on.</param>
    public sealed class BilingualDatabase(SqlServerFixture sql) : IAsyncLifetime
    {
        /// <summary>The widgets seeded: ids 1 to this.</summary>
        public const int WidgetCount = 12;

        /// <summary>The Arabic word the widgets' second names start with.</summary>
        public const string ArabicWord = "لوح";

        private ServiceProvider? _instance;

        /// <summary>The two tenant databases and their composition.</summary>
        public ConnectDatabase Connect { get; } = new(sql);

        /// <summary>A widget's English name, in slot 1.</summary>
        /// <param name="id">The widget's id.</param>
        /// <returns>The name.</returns>
        public static string English(int id)
        {
            return string.Create(CultureInfo.InvariantCulture, $"Board {id % 3}");
        }

        /// <summary>A widget's Arabic name, in slot 2.</summary>
        /// <param name="id">The widget's id.</param>
        /// <returns>The name; null for every fourth widget.</returns>
        public static string? Arabic(int id)
        {
            return id % 4 == 0 ? null : string.Create(CultureInfo.InvariantCulture, $"{ArabicWord} {id % 2}");
        }

        /// <inheritdoc />
        public async ValueTask InitializeAsync()
        {
            await Connect.InitializeAsync();
            await Connect.ExecuteAsync(
                ConnectDatabase.TenantA,
                $"UPDATE [core].[Settings] SET [SecondaryLanguage] = 'ar'; UPDATE [core].[VersionTags] SET [Tag] = NEWID() WHERE [Name] = N'{VersionTagNames.Settings}';",
                DataQueryDatabase.Stamped(
                    "[fixture].[Widgets]",
                    "[Id], [Code], [Kind], [Name1], [Name2], [Subject], [Price]",
                    [
                        .. Enumerable.Range(1, WidgetCount).Select(static id =>
                            string.Create(CultureInfo.InvariantCulture, $"({id}, 'B{id:00}', 'Plain', N'{English(id)}', {(Arabic(id) is string name ? $"N'{name}'" : "NULL")}, N'b{id}', {id})")),
                    ]));
            _instance = Connect.CreateInstance(static services => services.Replace(ServiceDescriptor.Singleton(new LanguageDeclaration(["en", "ar"], []))));
        }

        /// <inheritdoc />
        public async ValueTask DisposeAsync()
        {
            if (_instance is not null)
            {
                await _instance.DisposeAsync();
            }

            await Connect.DisposeAsync();
        }

        /// <summary>Seeds a caller who is a member of one role holding the permissions.</summary>
        /// <param name="permissions">The role's permissions: a resource, an action and a filter, null for none.</param>
        /// <returns>The caller's subject.</returns>
        public async Task<string> SeedCallerAsync(params (string Resource, string Action, string? Filter)[] permissions)
        {
            (int userId, string subject) = await Connect.SeedCallerAsync("Reader");
            await Connect.SeedMembershipAsync(userId, await Connect.SeedRoleAsync(permissions));
            await Connect.BumpPermissionsAsync(userId);
            return subject;
        }

        /// <summary>Runs a call in a scope of its own, in one of the tenant's languages.</summary>
        /// <typeparam name="T">What the call answers.</typeparam>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="language">The language: <c>en</c>, slot 1, or <c>ar</c>, slot 2.</param>
        /// <param name="call">The call.</param>
        /// <returns>What it answered.</returns>
        public async Task<T> InAsync<T>(string subject, string language, Func<AsyncServiceScope, Task<T>> call)
        {
            ArgumentNullException.ThrowIfNull(call);
            await using AsyncServiceScope scope = await Connect.ScopeAsync(subject, services: _instance);
            RequestContext request = scope.ServiceProvider.GetRequiredService<IRequestContextAccessor>().Current;
            LocalizationContext reader = scope.ServiceProvider.GetRequiredService<ExcelContextFactory>()
                .Localize(ExcelJobCulture.Of(request) with { Culture = language == "ar" ? "ar-SA" : "en-US", Language = language });
            Assert.Equal(language == "ar" ? 2 : 1, reader.ContentLanguageIndex);
            using (LocalizationScope.Enter(reader))
            {
                return await call(scope);
            }
        }
    }
}
