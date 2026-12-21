# PC-FB41: Fix batch: PC-F283, PC-F284, PC-F285, PC-F286, PC-F287

## Implementer notes

PC-FB41 is a fix batch of five items under D-517, from the D-582 wrap-up. Base 4c94e498
(origin/platform-core). All five are in; none was dropped.

### PC-F283: a refused login's transient number counts on either side of 18456

**What:** `DataErrors.Classify` keyed reported-transient on `SqlErrorInfo.Primary`, the first
error above class 10 that is not 3621. SQL Server reports a database the login cannot open as
[18456, 4060] as well as [4060, 18456], so the first order came out Final.

**Fix (`src/core/Tellma.Core/Data/Batches/DataErrors.cs`):** `Primary` now passes over 18456
(login failed) as well as 3621, and falls back to the first 18456 when nothing else names a
cause. So [18456, 4060] and [4060, 18456] both classify on 4060 (Reported), and a lone 18456
stays Final with 18456 as its primary.

**The order trap in the other transient numbers:** only login-time numbers ride beside 18456:
4060, 40613 (database unavailable) and 40501 (service busy). The fix covers each of them, since
it removes the companion rather than naming one number. I kept the general rule that a
transient number after another cause does not count: the existing pin [2627, 1205] → Final
stays, because a deadlock after a duplicate key is not a retry-safe failure.

**Tests (`test/core/Tellma.Core.Tests/Data/Batches/DataErrorsTests.cs`):** a theory over 4060,
40613 and 40501 in both orders beside 18456 (Reported, primary = the refusal), and a fact for a
lone 18456 and [18456, 18452] (Final, primary 18456 and 18452).

### PC-F284: the destructive-confirmation form path under the stateless transport

**What:** `WriteFlow.Elicits` read `McpServer.ClientCapabilities`, which is null under the
stateless transport: there is no initialize handshake, so the form path never ran and every
client got the token path.

**SDK check:** ModelContextProtocol.Core 2.2.0 (NuGet cache, net10.0 XML docs):
`McpServer.ClientCapabilities` is documented as null in stateless mode;
`JsonRpcMessageContext.ClientCapabilities` is the per-request capabilities the client sends in
`_meta` (`io.modelcontextprotocol/clientCapabilities`), reached as
`RequestContext<T>.JsonRpcRequest.Context`.

**Fix (`src/core/Tellma.Core.Mcp/Tools/WriteFlow.cs`):** `Elicits` reads the request's own
capabilities first, the session's second, and still requires `IsMrtrSupported`.

**Tests (Tellma.Core.Mcp.IntegrationTests):** `McpCalls.AnsweringForms` declares form
elicitation and records each question. `DestructiveActionTests` now asserts the form path:
the question is asked within the call ("Run drill on `gl.Center`?"), a decline answers
"declined" with no confirmation token and runs nothing, an accept runs once. `DeleteTests`
gains the same case for a delete ("Delete 1 record(s) of `gl.Center`?"): a decline keeps the
record, an accept deletes it. The README rows and the Mcp README say why the request's `_meta`
is read.

### PC-F285: Yes and No in every shipped language for a boolean cell

**What:** the import read boolean text only by the invariant words (`true`/`false` and the
like); `CellDecodeTarget.BooleanLabels` existed but the import pipeline never filled it.

**Fix:**
- `src/core/Tellma.Core/Resources/ServerStrings.resx`, `.ar.resx` and a new `.am.resx`:
  `Boolean_Yes` / `Boolean_No` (Yes/No, نعم/لا, አዎ/አይ). The shipped resource cultures are
  neutral, `ar` and `am`.
- `src/core/Tellma.Core/Excel/HeaderIndexCache.cs`: `BooleanLabels(ExcelContext)` renders the
  two words in each candidate culture (the request's, the tenant's languages, English; the same
  list the header index uses), case-insensitive and trimmed, cached per culture list. A word
  that means yes in one candidate and no in another is dropped, so it is refused instead of
  read one way.
- `src/core/Tellma.Core/Excel/ImportDecoders.cs`: a `bool` column's decode target gets those
  labels.
- `src/core/Tellma.Core/README.md`: the server-only resources and the decoding paragraph.

**Tests:**
- Unit, `ImportSessionTests`: a Role template in an English request of an English and Arabic
  tenant reads نعم, " لا ", YES, no, `true` and "false"; Amharic አዎ is refused in that tenant
  (row 2) and an Arabic نعم in an English and Amharic tenant (row 3), each as
  `Excel.Import.InvalidCell` at the IsPublic column.
- Unit, `CoreResourcesTests`: the server-only key set now includes the two words (the email
  assertions run only over the `Email_` keys), and a theory pins the pair in each shipped
  language.
- Service level, `ExcelSynchronousImportTests.A_boolean_column_reads_yes_and_no_in_the_tenants_languages_and_english`:
  the real export, staging and synchronous import through the action invoker, on the first
  tenant with Arabic as its secondary language. It imports five roles whose IsPublic cells read
  نعم, لا, Yes, no and `true`, and reads `[IsPublic]` back from the database.

### PC-F286: the action dialog's alert is worded by the error presenter

**What:** the dialog's failure alert worded its heading and detail itself (the problem's title
and detail, `tm.actionDialog.outcomeUnknown`, `tm.actionDialog.failed`).

**Fix (`client/projects/core/tellma-core/entity/src/tm-action-dialog.ts`):** for a `TmApiError`,
`#show` loads `@tellma/core/errors` with `import()` (still lazy) and takes the heading and
detail from `TmErrorPresenter.describe(error, { kind: 'action', entity })`'s `title` and
`message`. The dialog's own words, now in `#localText`, stand in when the chunk fails to load
and for a failure that is not a `TmApiError`. Kept from PC-125: the list of items (the dialog's
own, which leaves out what sits on fields and prefixes a row's name), the trace id under the
alert, outcome-unknown worded apart from offline (the presenter's table has its own
outcome-unknown row), and the live language (`describe`'s signals are computeds).

**Chunk:** `@tellma/core/entity (tm-action-dialog chunk)` measured 4.18 KB against its 4.25 KB
ceiling after `pnpm run build` (4.04 before). No budget was touched.

**Tests (`tm-entity-actions.spec.ts`, 42 passed):** three assertions moved to the table's words:
a 500 reads "Something went wrong" and "Acme couldn't finish this." instead of the problem's own
title, and a 422 that the table does not list reads "Couldn't complete this". A new test shows a
500 in the table's words, rewords it in Arabic after `setLanguage('ar')`, and keeps its
reference. The outcome-unknown test passes unchanged against the presenter's wording.
`admin/src/users/tm-user-details.spec.ts`: the Invite dialog's 422 and 500 tests read the alert
right after the click; they now wait for it, since it shows once the presenter's chunk has loaded
(the 422 test failed in the full `core` run without the wait).

### PC-F287: the drag-drop expression test runs in WebKit on Linux

**What:** `expression-editor.spec.ts` skipped the drag-and-drop test with `test.fixme` in WebKit
on Linux.

**Fix:** the skip and its comment are gone (the `browserName` fixture went with them), and the
file's header no longer says Linux WebKit is unchecked. This machine cannot run Linux WebKit:
the orchestrator's nightly dispatch is the proof there.

**Runs (Windows, Release client, `TELLMA_E2E_SQL=container`, `--retries 0 --repeat-each 5`):**
see "Local checks" below.

### Deviations

1. **PC-F283, the rule's shape.** The fix does not count 4060 at any position. It removes 18456
   from the choice of primary, which covers 4060, 40613 and 40501 in either order. A transient
   number after another cause (for example [2627, 1205]) is still Final (spec 0012 §6.4 lists
   the numbers without an order; the existing pin reads it as "the primary").
2. **PC-F285, where the words live.** The words are server-only resources (`ServerStrings`), not
   `Strings`, so the browser's string pack does not grow. This is the first Amharic satellite of
   `ServerStrings`; the emails are still English and Arabic only.
3. **PC-F285, the integration fixture.** `ExcelImportDatabase`'s instance now offers English and
   Arabic (a `LanguageDeclaration` of `["en", "ar"]`) so a tenant whose secondary language is
   Arabic can import its words. The boolean test also seeds an administrator, since a role save
   asserts the tenant keeps one.
4. **PC-F286, the wording of an unlisted refusal.** A 4xx the error table does not list now
   heads with "Couldn't complete this" unless its problem code has a `Problem_` key. Before, the
   problem's own `title` text was the heading. That is the presenter's rule (spec 0024 §11),
   which the swap adopts on purpose.
5. **PC-F284, an extra test.** The delete tool's form path got its own integration case, beside
   the destructive action's, since `Elicits` serves both.

### Open risks

- **PC-F287 on Linux WebKit** is unproven until the nightly dispatch. If it fails there, the
  orchestrator restores the skip and files the failure (brief).
- **The test's setup in Firefox and WebKit on a loaded Windows machine.** At 6 workers, 5 of 10
  Firefox and WebKit runs failed before the drag (page load, panel open, a Firefox context-close
  protocol error); at 2 workers all 10 passed. The drag and undo themselves never failed. CI runs
  the cross-engine flows on Linux, where this was not measured.
- **PC-F286's fallback** (the errors chunk failing to load) has no unit test: the spec's rig
  cannot make one `import()` fail without mocking the module graph. The fallback is the code
  that ran before this batch, moved unchanged into `#localText`.
- **PC-F284** is proven against the SDK's own client in the integration suite. A real client
  that declares forms only in its initialize call, and not per request, would still get the
  token path under the stateless transport. That is the SDK's contract for stateless mode.

### What reviewers should examine hardest

- `DataErrors.Primary`: that passing over 18456 cannot hide a cause that should be Final, for
  example a 18456 beside a non-transient number (it then classifies on that number, as before).
- `HeaderIndexCache.BooleanLabels`: the cache key (per culture list) and the dropping of a word
  that means yes in one candidate and no in another.
- `#show` in `tm-action-dialog.ts`: the `await import()` now sits between the error and the
  alert, so the alert appears one microtask later. Check that `#running` and the page context's
  error entry still settle in order.

### Local checks

- dotnet build: Tellma.Core.Tests, Tellma.Core.IntegrationTests and
  Tellma.Core.Mcp.IntegrationTests, "Build succeeded", 0 warnings; then `Tellma.slnx` once at
  the end: "Build succeeded", 0 warnings, 0 errors.
- `dotnet format --verify-no-changes` on Tellma.Core, Tellma.Core.Mcp, Tellma.Core.Tests,
  Tellma.Core.IntegrationTests and Tellma.Core.Mcp.IntegrationTests: clean (one using order in
  `ImportKit.cs` fixed and re-verified).
- Unit (PR-tier filter): Tellma.Core.Tests Excel, Localization and DataErrorsTests, 2089 passed,
  2 skipped (Linux-only scratch files, ICU generator).
- Integration: Tellma.Core.Mcp.IntegrationTests DestructiveActionTests and Safety.DeleteTests,
  10 passed. Tellma.Core.IntegrationTests ExcelSynchronousImportTests, 21 passed.
- Client: `pnpm run lint`, `typecheck` and `typecheck:emitted` passed. `ng test core` over
  `tm-entity-actions.spec.ts`: 42 passed. The full `ng test core`: 4967 passed, 14 failed; one
  failure was the Invite 422 test above (fixed). The other 13 were cold-load timeouts and timing
  bounds in specs this batch does not touch (dashboards, details, report studio, report
  parameters, session flows, tenant shell, settings). Those ten files plus the share dialog's,
  re-run together: 387 passed, 2 failed (cold loads in the report studio and the share dialog);
  those two files re-run alone: 75 passed.
- `pnpm run build`, then `size:check` passed (tm-action-dialog chunk 4.18 / 4.25 KB) and
  `api:check` passed (no public surface changed).
- Acme: unit tests 42 passed; Release build within budgets (initialJs 243.85 / warn 244,
  searchRoute 120.91 / 121, detailsRoute 92.67 / 93, corePrimaryFirstFrame 55.83 / 56).
- Acme E2E: `lint` and `typecheck` passed. The drag-drop test, Windows, Release client,
  `TELLMA_E2E_SQL=container`, `--retries 0 --repeat-each 5`:
  - all four projects at 6 workers: chromium 5/5, chromium-ar 5/5, firefox 1/5, webkit 4/5. All
    five failures came before the drag: four Firefox runs timed out loading the Customers page or
    closing the sign-in context ("Browser.removeBrowserContext" protocol error), and one WebKit
    run timed out opening the column editor's panel;
  - firefox and webkit at 2 workers: a first attempt never started (the host's provisioning ran
    past the web server's 20-minute start limit); the second: firefox 5/5, webkit 5/5.
