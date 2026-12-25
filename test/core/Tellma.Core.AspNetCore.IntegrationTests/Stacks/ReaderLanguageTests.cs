// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Net;
using System.Text.Json.Nodes;
using Tellma.Core.AspNetCore.IntegrationTests.Infrastructure;

namespace Tellma.Core.AspNetCore.IntegrationTests.Stacks
{
    /// <summary>
    ///     A multilingual name over the wire, as a reader of English and one of Arabic ask for it by
    ///     <c>Accept-Language</c>: a query and a report answer in the reader's language and say
    ///     <c>localized</c>, an answer that names the numbered slots is the same in both and does not,
    ///     and a record carries its slots alone.
    /// </summary>
    /// <param name="deployment">The suite's deployment.</param>
    [Trait("Category", "Integration")]
    public sealed class ReaderLanguageTests(AcmeDeployment deployment)
    {
        private const int Tenant = AcmeDeployment.LiveTenant;

        [Fact]
        public async Task A_query_by_the_name_answers_in_the_readers_language_and_says_so()
        {
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);

            // --- The name is each reader's own slot, on the entity and through a reference ---
            foreach ((string route, string prefix) in new[] { ("customers/query", ""), ("sales-invoices/query", "Customer.") })
            {
                JsonObject query = Wire.Query($"Id, {prefix}Name, {prefix}Name1, {prefix}Name2", filter: null);
                JsonNode english = (await admin.PostAsync(Tenant, route, query, In("en"))).Expect(HttpStatusCode.OK);
                JsonNode arabic = (await admin.PostAsync(Tenant, route, query, In("ar"))).Expect(HttpStatusCode.OK);

                Assert.All([english, arabic], static answer => Assert.True(answer["localized"]!.GetValue<bool>()));
                Assert.NotEmpty(Wire.Rows(english));
                Assert.All(Wire.Rows(english), static row => Assert.Equal(Text(row, 2), Text(row, 1)));
                Assert.All(Wire.Rows(arabic), static row => Assert.Equal(Text(row, 3) ?? Text(row, 2), Text(row, 1)));
                Assert.Contains(Wire.Rows(arabic), static row => Text(row, 1) != Text(row, 2));
                Assert.Equal(english["count"]!.ToJsonString(), arabic["count"]!.ToJsonString());
            }

            // --- The slots are the same to both readers, and the member is absent ---
            JsonObject slots = Wire.Query("Id, Name1, Name2", filter: null);
            JsonNode first = (await admin.PostAsync(Tenant, "customers/query", slots, In("en"))).Expect(HttpStatusCode.OK);
            JsonNode second = (await admin.PostAsync(Tenant, "customers/query", slots, In("ar"))).Expect(HttpStatusCode.OK);
            Assert.Equal((false, false), (first.AsObject().ContainsKey("localized"), second.AsObject().ContainsKey("localized")));
            Assert.Equal(Wire.Rows(first).Select(static row => row.ToJsonString()), Wire.Rows(second).Select(static row => row.ToJsonString()));
        }

        [Fact]
        public async Task A_report_says_localized_for_an_expression_over_the_name_or_an_order_by_it_and_not_for_its_path()
        {
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);

            JsonNode expression = await RunAsync(admin, "ar", /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "expr": "Name" }, { "expr": "Name1" } ] } }""");
            JsonNode ordered = await RunAsync(admin, "ar", /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ], "orderBy": [ { "term": 0 } ] } }""");
            JsonNode path = await RunAsync(admin, "ar", /*lang=json,strict*/ """{ "formatVersion": 2, "list": { "columns": [ { "path": "Name" } ] } }""");

            Assert.Equal((true, true, false), (expression["localized"]!.GetValue<bool>(), ordered["localized"]!.GetValue<bool>(), path["localized"]!.GetValue<bool>()));
        }

        [Fact]
        public async Task A_record_carries_its_numbered_names_and_never_the_readers()
        {
            using SpaClient admin = await deployment.SignInAsync(deployment.Administrator);
            int id = Wire.Rows((await admin.PostAsync(Tenant, "customers/query", Wire.Query("Id", "Code = 'C-001'"))).Expect(HttpStatusCode.OK))[0][0]!.GetValue<int>();

            JsonObject customer = Assert.Single(Wire.Entities((await admin.PostAsync(Tenant, "customers/get", new JsonObject { ["id"] = id }, In("ar"))).Expect(HttpStatusCode.OK)));

            Assert.False(customer.ContainsKey("name"));
            Assert.False(string.IsNullOrEmpty(customer["name1"]!.GetValue<string>()));
            Assert.False(string.IsNullOrEmpty(customer["name2"]!.GetValue<string>()));
        }

        /// <summary>Sets the language a request is read in.</summary>
        /// <param name="language">The language tag.</param>
        /// <returns>The change to the request.</returns>
        private static Action<HttpRequestMessage> In(string language)
        {
            return request =>
            {
                request.Headers.AcceptLanguage.Clear();
                request.Headers.AcceptLanguage.ParseAdd(language);
            };
        }

        /// <summary>A row's text cell.</summary>
        /// <param name="row">The row.</param>
        /// <param name="column">The cell's index.</param>
        /// <returns>The text; null for an empty cell.</returns>
        private static string? Text(JsonArray row, int column)
        {
            return row[column]?.GetValue<string>();
        }

        /// <summary>Runs an inline list of the customers.</summary>
        /// <param name="client">The caller's client.</param>
        /// <param name="language">The language the run is read in.</param>
        /// <param name="document">The report document.</param>
        /// <returns>The run's answer.</returns>
        private static async Task<JsonNode> RunAsync(SpaClient client, string language, string document)
        {
            return (await client.PostAsync(Tenant, "reports/run", new JsonObject
            {
                ["inline"] = new JsonObject { ["root"] = "acme.Customer", ["kind"] = "List", ["document"] = JsonNode.Parse(document) },
            }, In(language))).Expect(HttpStatusCode.OK);
        }
    }
}
