// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Tellma.Core.AspNetCore.IntegrationTests.Infrastructure;

namespace Tellma.Core.AspNetCore.IntegrationTests.Stacks
{
    /// <summary>
    ///     Pivots over the reference distribution's sales lines, run over the wire on its live tenant:
    ///     sales by center and quarter as the sample report lays them out, and a share and an average
    ///     line rolled up the centers' tree, every cell equal to SQL Server's own value and scale over
    ///     the lines below its member, with and without a having.
    /// </summary>
    /// <remarks>
    ///     The case adds a head office with Riyadh and Jeddah below it and seven lines posted in a year
    ///     no other case posts in, so the pivots read those lines alone.
    /// </remarks>
    /// <param name="deployment">The suite's deployment.</param>
    [Trait("Category", "Integration")]
    public sealed class ReportPivotTests(AcmeDeployment deployment)
    {
        private const int Tenant = AcmeDeployment.LiveTenant;

        /// <summary>The year the case's lines are posted in.</summary>
        private const int Year = 2031;

        /// <summary>The lines of the case: center, corporate or not, posting date and amount.</summary>
        private static readonly (string Center, bool Corporate, string Date, decimal Amount)[] Lines =
        [
            ("PV-HQ", false, "2031-01-15", 2_000m),
            ("PV-RUH", true, "2031-02-10", 9_000m),
            ("PV-RUH", false, "2031-04-10", 7_000m),
            ("PV-RUH", false, "2031-08-10", 7_000m),
            ("PV-RUH", false, "2031-11-10", 7_000m),
            ("PV-JED", true, "2031-05-20", 4_000m),
            ("PV-JED", false, "2031-09-20", 16_000m),
        ];

        [Fact]
        public async Task Sales_by_center_and_quarter_and_a_share_and_an_average_roll_up_the_centers_as_sql_server_reads_the_lines()
        {
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);
            Dictionary<string, int> centers = await SeedAsync(admin);

            // --- Sales by center and quarter, as the sample report lays them out ---
            JsonNode sales = await RunAsync(admin, /*lang=json,strict*/ """
                {
                  "formatVersion": 1,
                  "parameters": [ { "key": "Year", "labelKey": "Acme_Report_Year", "required": true, "default": "year(today())", "type": "Numeric", "display": "integer", "format": { "grouping": false } } ],
                  "filter": "year(Invoice.PostingDate) = @Year",
                  "pivot": {
                    "rows": [ { "path": "Center", "expand": false, "attributes": [ { "path": "Center.Code" } ] } ],
                    "columns": [ { "expr": "quarter(Invoice.PostingDate)", "labelKey": "Acme_Report_Quarter" } ],
                    "measures": [ { "expr": "sum(Amount)", "labelKey": "Acme_Report_Sales", "format": { "decimals": 0 } }, { "expr": "count()", "labelKey": "Acme_Report_Lines" } ],
                    "rowTotals": true,
                    "columnTotals": true
                  }
                }
                """);

            // --- The tree from the tenant's root down, the head office's own line in its phantom; the quarters by value ---
            JsonNode cube = sales["cube"]!;
            Assert.Equal(
                ["Total", "Root", "PV-HQ", "PV-HQ (own)", "PV-JED", "PV-RUH"],
                Members(cube["rowMembers"]!, centers));
            Assert.Equal(["Total", "1", "2", "3", "4"], cube["columnMembers"]!.AsArray().Select(static member => member!["key"]?.ToJsonString() ?? "Total"));

            // --- A center's display row on the wire: its id and display-name columns, named camelCase like every wire name ---
            JsonNode office = cube["rowMembers"]!.AsArray().Single(member => member!["kind"]!.GetValue<string>() == "Member" && member["key"]!.GetValue<int>() == centers["PV-HQ"])!;
            Assert.Equal(string.Create(CultureInfo.InvariantCulture, $$"""{"id":{{centers["PV-HQ"]}},"name1":"Head office"}"""), office["display"]!.ToJsonString());
            Assert.Equal(
                [
                    "Total: 52000.0000 7 | 11000.0000 2 | 11000.0000 2 | 23000.0000 2 | 7000.0000 1",
                    "Root: 52000.0000 7 | 11000.0000 2 | 11000.0000 2 | 23000.0000 2 | 7000.0000 1",
                    "PV-HQ: 52000.0000 7 | 11000.0000 2 | 11000.0000 2 | 23000.0000 2 | 7000.0000 1",
                    "PV-HQ (own): 2000.0000 1 | 2000.0000 1 | - | - | -",
                    "PV-JED: 20000.0000 2 | - | 4000.0000 1 | 16000.0000 1 | -",
                    "PV-RUH: 30000.0000 4 | 9000.0000 1 | 7000.0000 1 | 7000.0000 1 | 7000.0000 1",
                ],
                Grid(cube, centers));

            // --- The columns: the dimensions by axis with their expansion, the attribute of the row's, then the measures ---
            Assert.Equal(
                [("Dimension", 0, 0, false), ("Dimension", 0, 1, true), ("Attribute", 0, 0, null), ("Measure", null, null, null), ("Measure", null, null, null)],
                sales["columns"]!.AsArray().Select(static column => (
                    column!["role"]!.GetValue<string>(),
                    column["dimension"]?.GetValue<int>(),
                    column["axis"]?.GetValue<int>(),
                    column["expand"]?.GetValue<bool>())));
            Assert.All(sales["columns"]!.AsArray(), static column => Assert.Null(column!["order"]));

            // --- A descending dimension says so on the wire, so a client sorting its members again by text keeps the direction ---
            JsonNode descending = await RunAsync(admin, $$"""
                { "formatVersion": 1, "filter": "year(Invoice.PostingDate) = {{Year}}", "pivot": { "rows": [ { "path": "Center", "order": "desc" } ], "columns": [ { "expr": "quarter(Invoice.PostingDate)", "order": "desc" } ], "measures": [ { "expr": "count()" } ] } }
                """);
            Assert.Equal(["desc", "desc", null], descending["columns"]!.AsArray().Select(static column => column!["order"]?.GetValue<string>()));
            Assert.Equal(["4", "3", "2", "1"], descending["cube"]!["columnMembers"]!.AsArray()
                .Where(static member => member!["kind"]!.GetValue<string>() == "Member")
                .Select(static member => member!["key"]!.ToJsonString()));

            // --- A share and an average line, each a division of the rolled-up partials, never an average of averages ---
            const string Measures = /*lang=json,strict*/ """
                [ { "expr": "sum(Amount)" }, { "expr": "sum(Amount, Invoice.Customer.CustomerType = 'Corporate') / sum(Amount)" }, { "expr": "avg(Amount)" } ]
                """;
            JsonNode shares = await RunAsync(admin, $$"""
                { "formatVersion": 1, "filter": "year(Invoice.PostingDate) = {{Year}}", "pivot": { "rows": [ { "path": "Center" } ], "columns": [], "measures": {{Measures}}, "rowTotals": true } }
                """);
            Assert.Equal(
                [
                    "Total: 52000.0000 0.250000 7428.571428",
                    "Root: 52000.0000 0.250000 7428.571428",
                    "PV-HQ: 52000.0000 0.250000 7428.571428",
                    "PV-HQ (own): 2000.0000 - 2000.000000",
                    "PV-JED: 20000.0000 0.200000 10000.000000",
                    "PV-RUH: 30000.0000 0.300000 7500.000000",
                ],
                Grid(shares["cube"]!, centers));
            await AssertSqlServerAgreesAsync(shares["cube"]!, having: false);

            // --- Under a having the head office's own line fails in SQL: no phantom, and the subtotals cover the survivors ---
            JsonNode having = await RunAsync(admin, $$"""
                { "formatVersion": 1, "filter": "year(Invoice.PostingDate) = {{Year}}", "pivot": { "rows": [ { "path": "Center" } ], "columns": [], "measures": {{Measures}}, "having": "sum(Amount) >= 5000", "rowTotals": true } }
                """);
            Assert.Equal(
                [
                    "Total: 50000.0000 0.260000 8333.333333",
                    "Root: 50000.0000 0.260000 8333.333333",
                    "PV-HQ: 50000.0000 0.260000 8333.333333",
                    "PV-JED: 20000.0000 0.200000 10000.000000",
                    "PV-RUH: 30000.0000 0.300000 7500.000000",
                ],
                Grid(having["cube"]!, centers));
            await AssertSqlServerAgreesAsync(having["cube"]!, having: true);
        }

        /// <summary>Seeds the head office, Riyadh and Jeddah under the tenant's root, then one invoice per line.</summary>
        /// <param name="admin">The administrator.</param>
        /// <returns>The centers' codes by id, the tenant's root as <c>Root</c>.</returns>
        private async Task<Dictionary<string, int>> SeedAsync(SpaClient admin)
        {
            // --- The centers, saved as an administrator saves them ---
            int root = await CenterOperationTests.RootAsync(admin);
            List<int> ids = Wire.IdsOf((await admin.PostAsync(Tenant, "centers/save", Wire.Save(
                CenterOperationTests.Center(-1, "PV-HQ", "Head office", "BusinessUnit", root),
                CenterOperationTests.Center(-2, "PV-RUH", "Riyadh", "Sale", -1),
                CenterOperationTests.Center(-3, "PV-JED", "Jeddah", "Sale", -1)))).Expect(HttpStatusCode.OK));
            Dictionary<string, int> centers = new(StringComparer.Ordinal) { ["Root"] = root, ["PV-HQ"] = ids[0], ["PV-RUH"] = ids[1], ["PV-JED"] = ids[2] };

            // --- One invoice per line, to a corporate customer or a retail one ---
            int corporate = await deployment.ScalarAsync<int>(Tenant, "SELECT TOP 1 [Id] FROM [acme].[Customers] WHERE [CustomerType] = 'Corporate' ORDER BY [Id];");
            int retail = await deployment.ScalarAsync<int>(Tenant, "SELECT TOP 1 [Id] FROM [acme].[Customers] WHERE [CustomerType] = 'Retail' ORDER BY [Id];");
            int administrator = await deployment.AdministratorIdAsync(Tenant);
            StringBuilder sql = new();
            for (int index = 0; index < Lines.Length; index++)
            {
                (string center, bool isCorporate, string date, decimal amount) = Lines[index];
                int serial = (Year * 1_000) + index;
                _ = sql.Append(CultureInfo.InvariantCulture, $"""
                    INSERT INTO [acme].[SalesInvoices] ([Id], [SerialNumber], [PostingDate], [CustomerId], [IsClosed], [IsPosted], [CreatedAt], [CreatedById], [ModifiedAt], [ModifiedById])
                    VALUES (NEXT VALUE FOR [acme].[sq_SalesInvoices], {serial}, '{date}', {(isCorporate ? corporate : retail)}, 0, 0, SYSDATETIMEOFFSET(), {administrator}, SYSDATETIMEOFFSET(), {administrator});
                    INSERT INTO [acme].[SalesInvoiceLines] ([Id], [InvoiceId], [CenterId], [Description], [Amount])
                    SELECT NEXT VALUE FOR [acme].[sq_SalesInvoiceLines], [Id], {centers[center]}, NULL, {amount} FROM [acme].[SalesInvoices] WHERE [SerialNumber] = {serial};

                    """);
            }

            _ = sql.Append(CultureInfo.InvariantCulture, $"SELECT COUNT(*) FROM [acme].[SalesInvoices] WHERE YEAR([PostingDate]) = {Year};");
            Assert.Equal(Lines.Length, await deployment.ScalarAsync<int>(Tenant, sql.ToString()));
            return centers;
        }

        /// <summary>Runs an inline pivot over the sales lines, its year given where it declares one.</summary>
        /// <param name="admin">The administrator.</param>
        /// <param name="document">The document.</param>
        /// <returns>The result.</returns>
        private static async Task<JsonNode> RunAsync(SpaClient admin, string document)
        {
            return (await admin.PostAsync(Tenant, "reports/run", new JsonObject
            {
                ["inline"] = new JsonObject { ["root"] = "acme.SalesInvoiceLine", ["kind"] = "Pivot", ["document"] = JsonNode.Parse(document) },
                ["arguments"] = new JsonObject { ["Year"] = Year },
            })).Expect(HttpStatusCode.OK);
        }

        /// <summary>
        ///     Checks every cell of a one-axis pivot of sales, share and average against SQL Server's
        ///     own value and scale over the lines below its member.
        /// </summary>
        /// <param name="cube">The pivot's cube.</param>
        /// <param name="having">Whether the pivot drops the centers whose own lines sum below 5,000.</param>
        /// <returns>A task that completes when every cell is checked.</returns>
        private async Task AssertSqlServerAgreesAsync(JsonNode cube, bool having)
        {
            var cells = cube["cells"]!.AsArray().Select(static cell => cell!.AsArray()).ToDictionary(static cell => cell[0]!.GetValue<int>());
            foreach (JsonNode? member in cube["rowMembers"]!.AsArray())
            {
                // --- The member's lines: every line, a node's subtree, or a phantom's node alone ---
                string kind = member!["kind"]!.GetValue<string>();
                int? node = member["key"]?.GetValue<int>();
                string under = kind switch
                {
                    "Total" => string.Empty,
                    "Phantom" => string.Create(CultureInfo.InvariantCulture, $"AND X.[Id] = {node}"),
                    _ => string.Create(CultureInfo.InvariantCulture, $"AND X.[Node].IsDescendantOf((SELECT [Node] FROM [gl].[Centers] WHERE [Id] = {node})) = 1"),
                };
                string survivors = having
                    ? string.Create(CultureInfo.InvariantCulture, $"AND L.[CenterId] IN (SELECT S.[CenterId] FROM [acme].[SalesInvoiceLines] AS S JOIN [acme].[SalesInvoices] AS SI ON SI.[Id] = S.[InvoiceId] WHERE YEAR(SI.[PostingDate]) = {Year} GROUP BY S.[CenterId] HAVING SUM(S.[Amount]) >= 5000)")
                    : string.Empty;
                string expected = (await deployment.ScalarAsync<string>(Tenant, string.Create(CultureInfo.InvariantCulture, $"""
                    SELECT CONVERT(nvarchar(64), SUM(L.[Amount])) + N' '
                        + ISNULL(CONVERT(nvarchar(64), SUM(CASE WHEN C.[CustomerType] = 'Corporate' THEN L.[Amount] END) / SUM(L.[Amount])), N'-') + N' '
                        + CONVERT(nvarchar(64), AVG(L.[Amount]))
                    FROM [acme].[SalesInvoiceLines] AS L
                    JOIN [acme].[SalesInvoices] AS I ON I.[Id] = L.[InvoiceId]
                    JOIN [acme].[Customers] AS C ON C.[Id] = I.[CustomerId]
                    JOIN [gl].[Centers] AS X ON X.[Id] = L.[CenterId]
                    WHERE YEAR(I.[PostingDate]) = {Year} {under} {survivors};
                    """)))!;

                Assert.Equal(expected, string.Join(' ', cells[member["id"]!.GetValue<int>()].Skip(2).Select(static value => value?.GetValue<string>() ?? "-")));
            }
        }

        /// <summary>The members, each by its center's code, a phantom marked as its node's own lines.</summary>
        /// <param name="members">The members.</param>
        /// <param name="centers">The centers' ids by code.</param>
        /// <returns>The captions.</returns>
        private static List<string> Members(JsonNode members, Dictionary<string, int> centers)
        {
            return [.. members.AsArray().Select(member => Caption(member!, centers))];
        }

        /// <summary>A member's caption: Total, its center's code, or its code marked as its node's own lines.</summary>
        /// <param name="member">The member.</param>
        /// <param name="centers">The centers' ids by code.</param>
        /// <returns>The caption.</returns>
        private static string Caption(JsonNode member, Dictionary<string, int> centers)
        {
            string kind = member["kind"]!.GetValue<string>();
            if (kind == "Total")
            {
                return "Total";
            }

            int node = member["key"]!.GetValue<int>();
            string code = centers.Single(center => center.Value == node).Key;
            return kind == "Phantom" ? code + " (own)" : code;
        }

        /// <summary>The rows of a cube, each its caption then its cells in column order, a missing cell as a dash.</summary>
        /// <param name="cube">The cube.</param>
        /// <param name="centers">The centers' ids by code.</param>
        /// <returns>One line per row member.</returns>
        private static List<string> Grid(JsonNode cube, Dictionary<string, int> centers)
        {
            int[] columns = [.. cube["columnMembers"]!.AsArray().Select(static member => member!["id"]!.GetValue<int>())];
            var cells = cube["cells"]!.AsArray().Select(static cell => cell!.AsArray())
                .ToDictionary(static cell => (cell[0]!.GetValue<int>(), cell[1]!.GetValue<int>()));
            return [.. cube["rowMembers"]!.AsArray().Select(member =>
            {
                int row = member!["id"]!.GetValue<int>();
                IEnumerable<string> values = columns.Select(column => cells.TryGetValue((row, column), out JsonArray? cell)
                    ? string.Join(' ', cell.Skip(2).Select(static value => value?.GetValue<string>() ?? "-"))
                    : "-");
                return Caption(member, centers) + ": " + string.Join(" | ", values);
            })];
        }
    }
}
