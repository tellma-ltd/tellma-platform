// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.IntegrationTests.Access;
using Tellma.Core.Queryex;

namespace Tellma.Core.IntegrationTests.Sharing
{
    /// <summary>
    ///     The codes the standard reports reserve, against a real server: a member's save that sets a
    ///     code on insert, or changes one, to a composed feature's name and a dot is refused, in any
    ///     case; any other code saves; and a row that already holds such a code keeps saving.
    /// </summary>
    /// <param name="fixture">The two tenant databases and the composition over them.</param>
    [Trait("Category", "Integration")]
    public sealed class ReportCodeTests(ConnectDatabase fixture) : IClassFixture<ConnectDatabase>
    {
        /// <summary>A list of the users' names.</summary>
        private const string Definition = /*lang=json,strict*/ """{ "formatVersion": 1, "list": { "columns": [ { "path": "Name" } ] } }""";

        /// <summary>The test's cancellation token.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        /// <summary>A code set on insert, or changed, to a feature's prefix in any case is refused at its member; another code saves.</summary>
        /// <returns>A task that completes when the saves were checked.</returns>
        [Fact]
        public async Task A_code_set_on_insert_or_changed_to_a_features_prefix_is_refused_and_another_saves()
        {
            (_, string subject) = await fixture.SeedCallerAsync("Coder one");

            // --- Set on insert, in either case: refused at the row's code ---
            foreach (string reserved in new[] { "core.mine", "CORE.Mine" })
            {
                ValidationException refused = await Assert.ThrowsAsync<ValidationException>(() => SaveAsync(subject, 0, reserved, "Mine"));
                ValidationError error = Assert.Single(refused.Errors);
                Assert.Equal(("[0].Code", ReportValidationCodes.CodeReserved), (error.Path.ToString(), error.Code));
            }

            // --- A code outside every prefix saves; changing it into one is refused ---
            int id = await SaveAsync(subject, 0, "mine", "Mine");
            Assert.Equal("mine", await fixture.ScalarAsync<string>(ConnectDatabase.TenantA, $"SELECT [Code] FROM [core].[Reports] WHERE [Id] = {id}"));
            ValidationException changed = await Assert.ThrowsAsync<ValidationException>(() => SaveAsync(subject, id, "core.other", "Mine"));
            Assert.Equal(ReportValidationCodes.CodeReserved, Assert.Single(changed.Errors).Code);
        }

        /// <summary>A member's own row that already holds a prefixed code saves as long as the code stays.</summary>
        /// <returns>A task that completes when the save was checked.</returns>
        [Fact]
        public async Task An_owned_row_that_keeps_a_prefixed_code_still_saves()
        {
            (int owner, string subject) = await fixture.SeedCallerAsync("Coder two");
            int version = QueryexLanguage.Version;
            int id = await fixture.ScalarAsync<int>(
                ConnectDatabase.TenantA,
                $$"""
                DECLARE @id int = NEXT VALUE FOR [core].[sq_Reports];
                INSERT INTO [core].[Reports] ([Id], [Code], [Title1], [Root], [Kind], [DefinitionJson], [QueryexVersion], [OwnerId], [IsActive], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById])
                VALUES (@id, N'core.legacy', N'Legacy', 'core.User', 'List', N'{{Definition}}', {{version}}, {{owner}}, 1, SYSDATETIMEOFFSET(), {{owner}}, SYSDATETIMEOFFSET(), {{owner}});
                SELECT @id;
                """);

            _ = await SaveAsync(subject, id, "core.legacy", "Renamed");

            Assert.Equal("Renamed", await fixture.ScalarAsync<string>(ConnectDatabase.TenantA, $"SELECT [Title1] FROM [core].[Reports] WHERE [Id] = {id} AND [Code] = N'core.legacy'"));
        }

        /// <summary>Saves a report over the users as a caller: an insert, or an update that echoes the stored stamp.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="id">The report; 0 to insert one.</param>
        /// <param name="code">The code.</param>
        /// <param name="title">The title.</param>
        /// <returns>The report's id.</returns>
        private async Task<int> SaveAsync(string subject, int id, string code, string title)
        {
            DateTimeOffset stamp = id == 0 ? default : await fixture.ScalarAsync<DateTimeOffset>(ConnectDatabase.TenantA, $"SELECT [ModifiedAt] FROM [core].[Reports] WHERE [Id] = {id}");
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            Report report = new()
            {
                Id = id,
                Code = code,
                Title1 = title,
                Root = "core.User",
                Kind = ReportKind.List,
                DefinitionJson = Definition,
                ModifiedAt = stamp,
            };
            EntitiesResult<Report> saved = await scope.ServiceProvider.GetRequiredService<EntityService<Report, int>>().SaveAsync([report], new SaveOptions { ReturnEntities = false }, Token);
            return checked((int)Assert.Single(saved.Ids));
        }
    }
}
