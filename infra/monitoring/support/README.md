# Support alert queries

One `.kql` file per alert the support requests' telemetry is designed to back: the counter a
committed submit adds to on the runtime's meter (`Tellma.Core`).

| File | Alerts on |
|---|---|
| `support-requests.kql` | Any stored support request: a member reported a problem from inside the app, and the provider's support team reads it over the admin surface (`/api/admin/v1/tenants/{id}/support-requests`). |

The counter carries no tenant and no user. Its two tags say whether the request carries a
screenshot and page data; the request's number and its tenant are in the `SupportRequestSubmitted`
log record. On-premises, the operator routes the alert to whoever supports the deployment.

**These are checked against the code.** A test in `Tellma.Core.Tests` resolves every
`customMetrics` name and every `customDimensions[...]` key the queries read to an instrument or a
tag the support requests emit, and requires the counter to back a query. Renaming the instrument or
a tag therefore fails the build instead of leaving an alert that never fires.

The queries are written against Application Insights' `customMetrics` table, where the
OpenTelemetry instruments land through the Azure Monitor exporter that `UseAzureWebDefaults` adds
when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set. They become
`Microsoft.Insights/scheduledQueryRules` resources in the per-distribution Bicep when the alerts are
deployed.
