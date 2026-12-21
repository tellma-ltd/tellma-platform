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
- **PC-F286's fallback** (the errors chunk failing to load) had no unit test in commit 1; fix1
  covers it through a loader token (R1-3).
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

## Review 1

I reviewed commit 5e7793e9 by reading the diff, the touched tests and code paths, the specs, and
the ModelContextProtocol.Core 2.2.0 XML docs in the NuGet cache. I ran no builds or tests (D-424).
No CI run can be cited yet: the pc/PC-FB41 push run 50734027188 was skipped, and nightly dispatch
50734119970 was still queued.

Checked, with no finding:
- **PC-F283.**
  - `Primary` passing over 18456 classifies every shape 0012 §6.4 and D-135 care about:
    - [18456, 4060] and [4060, 18456] are Reported;
    - a lone 18456 is Final;
    - [18456, 18452] and other final companions are Final on the companion;
    - [2627, 1205] stays Final.
  - Wrong credentials cannot start retrying. SQL Server answers a bad password or unknown login
    with 18456 alone, which still falls back to 18456 as primary and is Final. 4060 beside 18456
    was already Reported in the [4060, 18456] order, so the other order adds no new retry class.
  - The other callers of `Primary` keep their meaning: `Translate`, the retry metric's `error`
    tag, `IsOwnPrimaryKeyViolation` and `IsOutOfBand` (DataExecutor.cs:490, 603, 685). Only
    `Translate`'s message for [18456, X] changes, to X's message, which is more useful.
  - It agrees with `SqlCatalogReader.ClassifyLoginFailureAsync` (SqlCatalogReader.cs:114-118),
    which takes 4060 at any position, on every list a refused login produces.
  - Deviation 1 is sound. Taking 4060 "anywhere", as the ledger row asked, would also turn
    [2627, 1205] Reported, against the existing pin.
  - The new theory fails on the old code ([18456, 4060] was Final).
- **PC-F284.**
  - The SDK docs confirm the claim. `McpServer.ClientCapabilities` is "null in stateless
    transport mode". `JsonRpcMessageContext.ClientCapabilities` is the per-request `_meta`
    declaration, which the server "MUST NOT infer" from earlier requests. The transport is
    unconditionally stateless (McpTellmaBuilderExtensions.cs:118), so the request's context is
    the only source there. The session fallback is right for a stateful host.
  - A client that declares no form capability still gets the preview. Both sources are null for
    it, and the existing default-client preview tests in `DeleteTests` and `DestructiveActionTests`
    would break if it got a form, since it has no handler.
  - Both form tests assert the question, the decline and the accept. Both fail on the old code,
    which never asked (`asked` stayed empty).
- **PC-F285.**
  - The words come from the request's language, the tenant's languages and English. That is
    0019 §3.1's list plus the request culture, as in §8.1's header index.
  - `ServerStrings.am.resx` builds into the existing `am` satellite, as `Strings.am.resx` does.
    `Every_shipped_language_words_a_boolean_in_the_server_only_resources` reads it with
    `tryParents: false`, so it would fail if the file were not wired.
  - አዎ / አይ and نعم / لا are the standard Amharic and Arabic words.
  - A conflicting word is refused as `Excel.Import.InvalidCell` at its cell, the same refusal as
    any unreadable boolean.
  - `HeaderIndexCache` is a singleton over the singleton `IcuStringLocalizerFactory`
    (LocalizationComposition.cs:41), so it holds no captive scoped dependency.
  - The fixture's `LanguageDeclaration` and the seeded administrator are test-only. The tenant's
    secondary language is restored in `finally`, and the class fixture is not shared with any other
    class.
- **PC-F286.**
  - Deviation 4 follows 0024 §11's 400-dialog rule: the problem's `Problem_` title, else
    "Couldn't complete this". This is the presenter's `#refused` (tm-error-presenter.ts:312-325).
  - In production, the common codes keep a real heading, because they are keyed (`validation` →
    "Validation failed", `partial-failure`, `concurrency-conflict`). The specs read "Couldn't
    complete this" only because their rig loads no `Problem_validation`.
  - An unkeyed code loses only the server's title, and its detail still shows. Not a regression
    worth a finding.
  - `#running` stays true until the alert is set, because `#show` is awaited inside the `try`.
    So the page context and the button settle in the old order.
  - Users see no slower alert in production. The worker's `shell` group caches the errors chunk at
    install, as it does every chunk except the ECharts, report studio and support ones
    (client/projects/core/tellma-core-tools/README.md:208-211). So the `import()` resolves from
    cache, offline included. The two Invite waits are a test-rig effect of a cold chunk load.
  - No budget or ceiling changed in the diff.
- **PC-F287.** The skip and the unused `browserName` fixture are gone, and the header comment
  matches. Linux WebKit is unproven until nightly 50734119970.
- **AGENTS and PLAN §7.1 item 5.** Spec references appear only in inline comments. No PC ids or
  `plans/` paths are in code, test names or messages. Every new member has XML docs or TSDoc.

### Findings

**R1-1 (minor): the boolean collision rule has no test that would fail if it broke.**
- Where: `src/core/Tellma.Core/Excel/HeaderIndexCache.cs:245-256`.
- No pair of shipped words collides, so no test reaches the `colliding` branch. If the branch
  were deleted, or kept the first culture's value, every test would still pass. A later satellite
  whose Yes is another language's No would then be read one way silently.
- Suggested fix: `HeaderIndexCache` takes its `IStringLocalizerFactory` by constructor. Add a unit
  test with a fake factory whose localizer gives one culture's `Boolean_Yes` the same word as
  another culture's `Boolean_No`, in either case. Assert that the word is absent from
  `BooleanLabels` and that the other words map as before.

**R1-2 (minor): no test proves the boolean words are cached per language list.**
- Where: `HeaderIndexCache.cs:234-235`; `test/core/Tellma.Core.Tests/Excel/ImportKit.cs:106` and
  `:126`.
- `ImportKit.ParseAsync` builds a new importer, and with it a new `HeaderIndexCache`, on every
  call. The unit test's two tenants (en/ar, then en/am) therefore never share a cache. The
  integration test imports booleans under one language list only.
- Failure scenario: a key that left out a language would make the second tenant read the first
  tenant's words. Production uses one singleton cache (ExcelComposition.cs:56), and every test
  would still pass.
- Suggested fix: in the unit test, parse both workbooks through one `kit.Importer()` instance, or
  call `BooleanLabels` twice on one `kit.HeaderCache()`. Assert that the en/ar list holds نعم and
  not አዎ, and the en/am list the reverse.

**R1-3 (minor): no test tells the presenter's wording from the fallback's, for the outcome-unknown
case or for a failed chunk load.**
- Where: `client/projects/core/tellma-core/entity/src/tm-entity-actions.spec.ts:819-820`;
  `tm-action-dialog.ts:567-575`.
- The outcome-unknown test checks "We couldn't confirm this" and "Check whether it went through".
  Both strings appear in the presenter's `tm.errors.outcomeUnknown` and in the dialog's own
  `tm.actionDialog.outcomeUnknown` (tm-action-dialog.ts:90-93). So the test passes whichever
  path words it. No test shows that an offline outcome goes through `describe`.
- The fallback (`() => null`) is also untested. The notes say the rig cannot make one `import()`
  fail. The codebase already uses a seam for this: an injection token whose factory returns the
  `import()`, which specs override (`tm-search-state.ts:53-62`;
  `attention-pages/src/tm-notification-open-body.ts:63`).
- Suggested fix:
  - Assert a phrase only the presenter has, such as "before Acme answered".
  - Either cover the fallback through such a loader token, if the chunk's 0.07 KB of headroom
    allows it, or record the untested fallback in the open risks as accepted. Today the notes give
    "cannot" as the reason, and that reason does not hold.

**R1-4 (minor): the edited `tm-user-details.spec.ts` has no recorded green run after its edit
(PLAN §7.1 item 4).**
- Where: `client/projects/core/tellma-core/admin/src/users/tm-user-details.spec.ts:815-816`,
  `:899`; "Local checks" in the notes.
- The full `ng test core` run found the Invite 422 failure, and the wait was then added. The
  re-runs the notes list ("those ten files plus the share dialog's", then two files alone) do not
  include `tm-user-details.spec.ts`. The 500 test's edit (line 899) is also unrecorded.
- Suggested fix: run `ng test core` over `tm-user-details.spec.ts` and add the result to the
  notes and the commit's Tests line.

**R1-5 (minor): the test README's server-only resources entry is now wrong.**
- Where: `test/core/Tellma.Core.Tests/README.md:31`.
- The entry reads "the server-only resources holding exactly the email notification's, the welcome
  email's and the test message's subjects and bodies in English and Arabic". The test now also
  pins `Boolean_Yes` and `Boolean_No` in that key set, and a new theory pins the pair in English,
  Arabic and Amharic. "Exactly" is no longer true (AGENTS.md README rule).
- Suggested fix: add "and the words a boolean cell reads as, in English, Arabic and Amharic".

### Responses

All five fixed in fix1 (`PC-FB41: fix1 (R1-1 to R1-5)`).

- **R1-1: fixed.** New `test/core/Tellma.Core.Tests/Excel/FakeBooleanLocalizers.cs`, an
  `IStringLocalizerFactory` whose localizer words Yes and No by the language of the localization
  scope the cache renders in. `HeaderIndexTests.A_word_one_language_reads_as_yes_and_another_as_no_reads_as_neither_whichever_comes_first`
  (theory: an English reader and an Arabic reader, so either language comes first) gives English
  Yes/No, Arabic Ja/YES and Amharic yes/Nein over the English, Arabic and Amharic tenant. It
  asserts that "Yes" is absent, in any case, and that the other words map as before: Ja true,
  Nein false, No false. Amharic's "yes" after the clash proves a dropped word is not added back.
  Deleting the collision branch, or keeping the first culture's value, fails it.
- **R1-2: fixed.** `HeaderIndexTests.A_booleans_words_are_cached_per_language_list_and_each_list_reuses_its_own`
  reads one `kit.HeaderCache()` for an English and Arabic tenant, then for an English and
  Amharic one. It asserts نعم and not አዎ in the first, the reverse in the second. It then asserts
  that another context of the first list (another tenant id) and the second context again return
  the same instances.
- **R1-3: fixed, both parts.**
  - The outcome-unknown test asserts "before Acme answered", which only the presenter's
    `tm.errors.outcomeUnknown` has.
  - The dialog loads the errors entry point through a new `ɵTM_ACTION_DIALOG_ERRORS` token
    (root, factory `() => import('@tellma/core/errors')`), as `ɵTM_SEARCH_ERROR_VIEWS` does. The
    step-up path and `#show` both use it. The token is internal to the dialog's chunk and is not
    exported from `@tellma/core/entity`, so there is no public surface. New test "words a failure
    in the dialog's own words when the error presenter's code cannot load" provides a rejecting
    loader. An unknown outcome then reads the dialog's own "before the action finished" (not
    "before Acme answered"), and a 500 reads the problem's own "on our side" title (not "Acme
    couldn't finish this."), each with its reference.
  - Measured after `pnpm run build`: `@tellma/core/entity (tm-action-dialog chunk)` 4.24 / 4.25 KB
    (4.18 before fix1). It fits, so nothing was raised. 0.01 KB of headroom remains.
- **R1-4: fixed.** `ng test core` over `tm-user-details.spec.ts` and `tm-entity-actions.spec.ts`:
  95 passed, 0 failed. Commit 1's re-run of "ten files plus the share dialog's" did include
  `tm-user-details.spec.ts`, but the notes did not say so.
- **R1-5: fixed.** `test/core/Tellma.Core.Tests/README.md:31` now ends the server-only entry
  with "and the words a boolean cell reads as, in English, Arabic and Amharic". The `Excel/` row
  adds the collision rule and the per-list cache.

**fix1 local checks:**
- Tellma.Core.Tests: build "Build succeeded", 0 warnings. Unit filter on Excel and Localization:
  2036 passed, 2 skipped. `dotnet format --verify-no-changes`: clean.
- Client: `ng test core` over the two specs, 95 passed. `lint`, `typecheck` and
  `typecheck:emitted` passed. `pnpm run build`, then `size:check` passed (tm-action-dialog
  4.24 / 4.25).

- `api:check` passed (no public surface changed). Acme unit tests 42 passed. Acme Release build
  within budgets: initialJs 243.86 / warn 244, searchRoute 120.91 / 121, detailsRoute
  92.67 / 93, corePrimaryFirstFrame 55.84 / 56.
