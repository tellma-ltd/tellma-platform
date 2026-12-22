// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Sharing;
using Tellma.Core.IntegrationTests.Access;

namespace Tellma.Core.IntegrationTests.Sharing
{
    /// <summary>
    ///     The stored dashboards' sharing model against a real tenant database, as the reports' is:
    ///     a new dashboard is its creator's alone; View reads and Edit saves without deleting or
    ///     sharing; a role grant reaches its current members; publishing, a transfer that stamps the
    ///     row and drops the new owner's own grant; a delete that removes the row's grants and
    ///     notices; the shared-with-me filter; and the share notice raised and withdrawn.
    ///     The class has its own databases, so it alone seeds their users, roles and dashboards.
    /// </summary>
    /// <param name="fixture">The tenant databases and their composition.</param>
    [Trait("Category", "Integration")]
    public sealed class DashboardSharingTests(ConnectDatabase fixture) : IClassFixture<ConnectDatabase>
    {
        /// <summary>The dashboards' resource.</summary>
        private const string Resource = "core.Dashboard";

        /// <summary>The share notice's type.</summary>
        private const string Notice = "core.dashboard.shared";

        /// <summary>The test's cancellation.</summary>
        private static CancellationToken Token => TestContext.Current.CancellationToken;

        [Fact]
        public async Task A_new_dashboard_is_its_creators_who_alone_reads_saves_deactivates_and_deletes_it()
        {
            (int owner, string ownerSubject) = await fixture.SeedCallerAsync("Owner one");
            (_, string otherSubject) = await fixture.SeedCallerAsync("Other one");

            int id = await CreateAsync(ownerSubject);

            Assert.Equal(owner, await ScalarAsync<int>($"SELECT [OwnerId] FROM [core].[Dashboards] WHERE [Id] = {id}"));
            Assert.Equal([id], await VisibleAsync(ownerSubject, id));
            Assert.Empty(await VisibleAsync(otherSubject, id));
            await RenameAsync(ownerSubject, id, "Renamed");
            _ = await Assert.ThrowsAsync<NotFoundException>(() => RenameAsync(otherSubject, id, "Taken"));

            await using (AsyncServiceScope scope = await fixture.ScopeAsync(ownerSubject))
            {
                _ = await Dashboards(scope).DeactivateAsync([id], cancellationToken: Token);
                _ = await Dashboards(scope).DeleteByIdsAsync([id], null, Token);
            }

            Assert.Equal(0, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[Dashboards] WHERE [Id] = {id}"));
        }

        [Fact]
        public async Task A_view_grant_reads_without_saving_and_an_edit_grant_saves_without_deleting_or_sharing()
        {
            (_, string ownerSubject) = await fixture.SeedCallerAsync("Owner two");
            (int viewer, string viewerSubject) = await fixture.SeedCallerAsync("Viewer two");
            (int editor, string editorSubject) = await fixture.SeedCallerAsync("Editor two");
            int id = await CreateAsync(ownerSubject);

            await ActAsync(ownerSubject, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(viewer, ShareAccess.View), new UserGrant(editor, ShareAccess.Edit)], null));

            Assert.Equal([id], await VisibleAsync(viewerSubject, id));
            Assert.Equal([id], await VisibleAsync(editorSubject, id));
            ForbiddenException refused = await Assert.ThrowsAsync<ForbiddenException>(() => RenameAsync(viewerSubject, id, "By viewer"));
            Assert.Equal((AccessActions.Save, ForbiddenReason.OutsideFilter), (refused.Action, refused.Reason));
            await RenameAsync(editorSubject, id, "By editor");
            Assert.Equal("By editor", await ScalarAsync<string>($"SELECT [Title1] FROM [core].[Dashboards] WHERE [Id] = {id}"));

            await using (AsyncServiceScope scope = await fixture.ScopeAsync(editorSubject))
            {
                ForbiddenException delete = await Assert.ThrowsAsync<ForbiddenException>(() => Dashboards(scope).DeleteByIdsAsync([id], null, Token));
                Assert.Equal(AccessActions.Delete, delete.Action);
            }

            ForbiddenException share = await Assert.ThrowsAsync<ForbiddenException>(() => ActAsync(editorSubject, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(viewer, ShareAccess.Edit)], null)));
            Assert.Equal(AccessActions.Share, share.Action);
        }

        [Fact]
        public async Task A_published_role_grant_reaches_its_current_members_and_everyone_reaches_all()
        {
            (_, string ownerSubject) = await fixture.SeedCallerAsync("Owner three");
            (int member, string memberSubject) = await fixture.SeedCallerAsync("Member three");
            (_, string strangerSubject) = await fixture.SeedCallerAsync("Stranger three");
            int role = await fixture.SeedRoleAsync();
            await fixture.SeedMembershipAsync(member, role);
            string publisher = await PublisherAsync(ownerSubject);
            int byRole = await CreateAsync(publisher);
            int forAll = await CreateAsync(publisher);

            await ActAsync(publisher, ShareableNames.PublishAction, [byRole], new PublishArguments([new RoleGrant(role, ShareAccess.View)], null, null));
            await ActAsync(publisher, ShareableNames.PublishAction, [forAll], new PublishArguments(null, null, Everyone: true));

            Assert.Equal([byRole, forAll], await VisibleAsync(memberSubject, byRole, forAll));
            Assert.Equal([forAll], await VisibleAsync(strangerSubject, byRole, forAll));
        }

        [Fact]
        public async Task Publishing_and_transferring_need_their_role_grants_though_the_owner_shares()
        {
            (_, string ownerSubject) = await fixture.SeedCallerAsync("Owner seven");
            (int heir, _) = await fixture.SeedCallerAsync("Heir seven");
            int role = await fixture.SeedRoleAsync();
            int id = await CreateAsync(ownerSubject);

            // --- The owner shares with a user without any grant, but neither publishes nor transfers ---
            await ActAsync(ownerSubject, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(heir, ShareAccess.View)], null));
            ForbiddenException publish = await Assert.ThrowsAsync<ForbiddenException>(() => ActAsync(ownerSubject, ShareableNames.PublishAction, [id], new PublishArguments([new RoleGrant(role, ShareAccess.View)], null, null)));
            ForbiddenException everyone = await Assert.ThrowsAsync<ForbiddenException>(() => ActAsync(ownerSubject, ShareableNames.PublishAction, [id], new PublishArguments(null, null, Everyone: true)));
            ForbiddenException transfer = await Assert.ThrowsAsync<ForbiddenException>(() => ActAsync(ownerSubject, ShareableNames.TransferAction, [id], new TransferArguments(heir)));

            Assert.Equal(
                [(Resource, AccessActions.Publish), (Resource, AccessActions.Publish), (Resource, AccessActions.Transfer)],
                new[] { publish, everyone, transfer }.Select(static refused => (refused.Resource, refused.Action)));
            Assert.Equal(0, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[DashboardShares] WHERE [DashboardId] = {id} AND [UserId] IS NULL"));
            Assert.NotEqual(heir, await ScalarAsync<int>($"SELECT [OwnerId] FROM [core].[Dashboards] WHERE [Id] = {id}"));
        }

        [Fact]
        public async Task A_transfer_stamps_the_row_and_drops_the_new_owners_grant_and_a_delete_removes_the_grants_and_notices()
        {
            (_, string ownerSubject) = await fixture.SeedCallerAsync("Owner four");
            (int grantee, _) = await fixture.SeedCallerAsync("Grantee four");
            (int heir, string heirSubject) = await fixture.SeedCallerAsync("Heir four");
            string publisher = await PublisherAsync(ownerSubject, AccessActions.Transfer);
            int id = await CreateAsync(publisher);
            string stamp = $"SELECT CONVERT(nvarchar(40), [ModifiedAt], 127) FROM [core].[Dashboards] WHERE [Id] = {id}";
            string? before = await ScalarAsync<string>(stamp);
            string notices = $"SELECT COUNT(*) FROM [core].[Notifications] WHERE [Type] = N'{Notice}' AND [DedupKey] = N'{Resource}:{id}'";

            // --- Shares write grants beside the row, never the row, and notify each user grantee ---
            await ActAsync(publisher, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(grantee, ShareAccess.View), new UserGrant(heir, ShareAccess.Edit)], null));
            Assert.Equal(before, await ScalarAsync<string>(stamp));
            Assert.Equal(2, await ScalarAsync<int>(notices));

            // --- A transfer stamps the row and drops the new owner's own grant and notice ---
            await ActAsync(publisher, ShareableNames.TransferAction, [id], new TransferArguments(heir));
            Assert.NotEqual(before, await ScalarAsync<string>(stamp));
            Assert.Equal(heir, await ScalarAsync<int>($"SELECT [OwnerId] FROM [core].[Dashboards] WHERE [Id] = {id}"));
            Assert.Equal(0, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[DashboardShares] WHERE [DashboardId] = {id} AND [UserId] = {heir}"));
            Assert.Equal(1, await ScalarAsync<int>(notices));

            // --- The new owner deletes it, and its grants and notices go with it ---
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(heirSubject))
            {
                _ = await Dashboards(scope).DeleteByIdsAsync([id], null, Token);
            }

            Assert.Equal(0, await ScalarAsync<int>($"SELECT COUNT(*) FROM [core].[DashboardShares] WHERE [DashboardId] = {id}"));
            Assert.Equal(0, await ScalarAsync<int>(notices));
        }

        [Fact]
        public async Task Shared_with_me_lists_the_dashboards_others_own_that_reach_the_caller()
        {
            (int me, string meSubject) = await fixture.SeedCallerAsync("Me five");
            (_, string otherSubject) = await fixture.SeedCallerAsync("Other five");
            int mine = await CreateAsync(meSubject);
            int theirs = await CreateAsync(otherSubject);
            int unshared = await CreateAsync(otherSubject);
            await ActAsync(otherSubject, ShareableNames.ShareAction, [theirs], new ShareArguments([new UserGrant(me, ShareAccess.View)], null));

            await using AsyncServiceScope scope = await fixture.ScopeAsync(meSubject);
            RowPage page = await Dashboards(scope).QueryAsync(
                new QueryRequest { Select = "Id", NamedFilters = [ShareableNames.SharedWithMeFilter], Filters = [Ids(mine, theirs, unshared)], OrderBy = "Id" },
                Token);

            Assert.Equal([theirs], Column(page.Rows));
        }

        [Fact]
        public async Task The_shares_extra_lists_the_grants_of_the_rows_the_caller_may_share_with_their_grantees_as_related_entities()
        {
            (int owner, string ownerSubject) = await fixture.SeedCallerAsync("Owner eight");
            (int bea, string beaSubject) = await fixture.SeedCallerAsync("Bea eight");
            (int ada, _) = await fixture.SeedCallerAsync("Ada eight");
            int role = await fixture.SeedRoleAsync();
            string publisher = await PublisherAsync(ownerSubject);
            int id = await CreateAsync(publisher);
            await ActAsync(publisher, ShareableNames.PublishAction, [id], new PublishArguments([new RoleGrant(role, ShareAccess.Edit)], null, Everyone: true));
            await ActAsync(publisher, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(bea, ShareAccess.Edit), new UserGrant(ada, ShareAccess.View)], null));

            // --- The owner: users, then the role, then everyone, with the users and the role related ---
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(publisher))
            {
                EntitiesResult<Dashboard> read = await Dashboards(scope).GetByIdAsync(id, new DetailsRequest { Include = [ShareableNames.SharesExtra] }, Token);
                JsonElement entry = Assert.Single(read.Extras![ShareableNames.SharesExtra].EnumerateArray());
                Assert.Equal(id, entry.GetProperty("id").GetInt32());
                JsonElement[] grants = [.. entry.GetProperty("grants").EnumerateArray()];
                Assert.Equal(
                    [(bea, null, "Edit"), (ada, null, "View"), (null, role, "Edit"), (null, null, "View")],
                    grants.Select(static grant => (Int(grant, "userId"), Int(grant, "roleId"), grant.GetProperty("access").GetString())));
                Assert.All(grants, grant => Assert.Equal(owner, grant.GetProperty("sharedById").GetInt32()));
                Assert.Superset(new HashSet<int> { bea, ada }, RelatedIds<User>(read, "core.User").ToHashSet());
                Assert.Contains(role, RelatedIds<Role>(read, "core.Role"));
            }

            // --- An Edit grantee may not share: the extra answers nothing for the row, and no grantee is related ---
            await using (AsyncServiceScope scope = await fixture.ScopeAsync(beaSubject))
            {
                EntitiesResult<Dashboard> read = await Dashboards(scope).GetByIdAsync(id, new DetailsRequest { Include = [ShareableNames.SharesExtra] }, Token);
                Assert.Equal(0, read.Extras![ShareableNames.SharesExtra].GetArrayLength());
                Assert.DoesNotContain(ada, RelatedIds<User>(read, "core.User"));
                Assert.Empty(RelatedIds<Role>(read, "core.Role"));
            }
        }

        [Fact]
        public async Task A_new_user_grant_notifies_its_grantee_once_and_removing_it_withdraws_the_notice()
        {
            (int owner, string ownerSubject) = await fixture.SeedCallerAsync("Owner six");
            (int grantee, _) = await fixture.SeedCallerAsync("Grantee six");
            int id = await CreateAsync(ownerSubject);
            string notices = $"SELECT COUNT(*) FROM [core].[Notifications] WHERE [Type] = N'{Notice}' AND [DedupKey] = N'{Resource}:{id}'";

            await ActAsync(ownerSubject, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(grantee, ShareAccess.View)], null));
            await ActAsync(ownerSubject, ShareableNames.ShareAction, [id], new ShareArguments([new UserGrant(grantee, ShareAccess.Edit)], null));
            Assert.Equal(1, await ScalarAsync<int>(notices));
            Assert.Equal(
                (grantee, owner, Resource),
                (await ScalarAsync<int>($"SELECT [UserId] FROM [core].[Notifications] WHERE [DedupKey] = N'{Resource}:{id}'"),
                 await ScalarAsync<int>($"SELECT [ActorUserId] FROM [core].[Notifications] WHERE [DedupKey] = N'{Resource}:{id}'"),
                 await ScalarAsync<string>($"SELECT [TargetResource] FROM [core].[Notifications] WHERE [DedupKey] = N'{Resource}:{id}'")));

            await ActAsync(ownerSubject, ShareableNames.ShareAction, [id], new ShareArguments(null, [grantee]));
            Assert.Equal(0, await ScalarAsync<int>(notices));
        }

        // --- Helpers ---

        /// <summary>The dashboards' service of a scope.</summary>
        /// <param name="scope">The scope.</param>
        /// <returns>The service.</returns>
        private static EntityService<Dashboard, int> Dashboards(AsyncServiceScope scope)
        {
            return scope.ServiceProvider.GetRequiredService<EntityService<Dashboard, int>>();
        }

        /// <summary>Creates a dashboard with no widgets as a caller.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <returns>The dashboard's id.</returns>
        private async Task<int> CreateAsync(string subject)
        {
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            EntitiesResult<Dashboard> saved = await Dashboards(scope).SaveAsync([new Dashboard { Title1 = "Sales", Widgets = [] }], new SaveOptions { ReturnEntities = false }, Token);
            return checked((int)Assert.Single(saved.Ids));
        }

        /// <summary>Renames a dashboard as a caller, echoing its stamp and leaving its widgets untouched.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="id">The dashboard.</param>
        /// <param name="title">The new title.</param>
        /// <returns>A task that completes when the save does.</returns>
        private async Task RenameAsync(string subject, int id, string title)
        {
            DateTimeOffset stamp = await fixture.ScalarAsync<DateTimeOffset>(ConnectDatabase.TenantA, $"SELECT [ModifiedAt] FROM [core].[Dashboards] WHERE [Id] = {id}");
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            _ = await Dashboards(scope).SaveAsync([new Dashboard { Id = id, Title1 = title, ModifiedAt = stamp }], new SaveOptions { ReturnEntities = false }, Token);
        }

        /// <summary>Gives a caller a role that publishes dashboards, and any other actions named, over every dashboard.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="actions">The other actions.</param>
        /// <returns>The caller's subject.</returns>
        private async Task<string> PublisherAsync(string subject, params string[] actions)
        {
            int user = int.Parse(subject["sub-".Length..], CultureInfo.InvariantCulture);
            int role = await fixture.SeedRoleAsync([.. actions.Prepend(AccessActions.Publish).Select(static action => (Resource, action, (string?)null))]);
            await fixture.SeedMembershipAsync(user, role);
            return subject;
        }

        /// <summary>Runs an action as a caller.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="action">The action.</param>
        /// <param name="ids">The targets.</param>
        /// <param name="arguments">The arguments.</param>
        /// <returns>A task that completes when the action does.</returns>
        private async Task ActAsync(string subject, string action, IReadOnlyList<int> ids, object arguments)
        {
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            _ = await Dashboards(scope).ExecuteActionAsync(action, ids, arguments, new ActionOptions(), Token);
        }

        /// <summary>The ids among some dashboards that a caller's query reads, inactive ones included.</summary>
        /// <param name="subject">The caller's subject.</param>
        /// <param name="ids">The dashboards.</param>
        /// <returns>The ids read, in order.</returns>
        private async Task<IReadOnlyList<int>> VisibleAsync(string subject, params int[] ids)
        {
            await using AsyncServiceScope scope = await fixture.ScopeAsync(subject);
            RowPage page = await Dashboards(scope).QueryAsync(new QueryRequest { Select = "Id", Filters = [Ids(ids)], OrderBy = "Id", IncludeInactive = true }, Token);
            return Column(page.Rows);
        }

        /// <summary>A filter of the dashboards among some ids.</summary>
        /// <param name="ids">The ids.</param>
        /// <returns>The filter.</returns>
        private static string Ids(params int[] ids)
        {
            return "Id in (" + string.Join(", ", ids.Select(static id => id.ToString(CultureInfo.InvariantCulture))) + ")";
        }

        /// <summary>The integers of a row set's first column.</summary>
        /// <param name="rows">The rows.</param>
        /// <returns>The integers.</returns>
        private static List<int> Column(QueryRowSet rows)
        {
            int[] buffer = (int[])rows.GetBuffer(0);
            return [.. buffer.Take(rows.RowCount)];
        }

        /// <summary>The ids of an entity's related rows of a read.</summary>
        /// <typeparam name="T">The related entity's type.</typeparam>
        /// <param name="read">The read.</param>
        /// <param name="entity">The related entity's name.</param>
        /// <returns>The ids; none when the read relates none.</returns>
        private static IEnumerable<int> RelatedIds<T>(EntitiesResult<Dashboard> read, string entity)
            where T : Entity<int>
        {
            return read.Related is not null && read.Related.Sets.TryGetValue(entity, out RelatedEntitySet? set) ? set.Entities.Cast<T>().Select(static instance => instance.Id) : [];
        }

        /// <summary>An integer member of a JSON object, null when it is absent or null.</summary>
        /// <param name="element">The object.</param>
        /// <param name="name">The member.</param>
        /// <returns>The integer.</returns>
        private static int? Int(JsonElement element, string name)
        {
            return element.TryGetProperty(name, out JsonElement value) && value.ValueKind != JsonValueKind.Null ? value.GetInt32() : null;
        }

        /// <summary>A scalar from tenant A.</summary>
        /// <typeparam name="T">The scalar's type.</typeparam>
        /// <param name="query">The query.</param>
        /// <returns>The scalar.</returns>
        private Task<T?> ScalarAsync<T>(string query)
        {
            return fixture.ScalarAsync<T>(ConnectDatabase.TenantA, query);
        }
    }
}
