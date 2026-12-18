# PC-FB33: Acme's high-credit-limit warning and its paused import, the studio's title row, and three lower size levels

## Implementer notes

PC-FB33 is a fix batch of three items under D-562: **PC-F170**, **PC-F256** and **PC-F266**. It
has no CHECKPOINTS.md entry; the LEDGER rows, D-562 and the brief scope it. Base a33a0268.

### PC-F170: a confirmable warning on an unusually high credit limit, and spec 0032 §11's paused import end to end

**The rule.** `CustomerService.ValidateAsync` (Acme) raises the confirmation
`Acme.Customers.HighCreditLimit` (`AcmeConfirmations.HighCreditLimit`, declared in `AcmeFeature`)
for every customer saved new, or with its credit limit changed, whose limit is above
`CustomerService.HighCreditLimit` = 10,000,000. The before images load first, so a save that leaves
an existing high limit alone does not ask again. The threshold sits far above every sample
customer's limit (the highest is 1,000,000: 250,000 times four), and an integration test reads
the live maximum to keep it so. Wording, with `{threshold, number}`:

- en: "The credit limit is above 10,000,000, which is unusually high. Confirm that it’s correct."
- ar: "حد الائتمان أعلى من 10,000,000، وهذا مرتفع على نحو غير معتاد. يُرجى التأكد من صحته."

**Two resource keys for one message** (see decisions for the orchestrator). The startup check and
the 409's `detail` (ProblemMapper) look the key up as it is, dotted; the import's warnings list and
the client's confirmable import errors (`TmServerText`) look it up with each dot as an underscore,
as every code's message is. Both `Acme.Customers.HighCreditLimit` and
`Acme_Customers_HighCreditLimit` are in `Strings.resx` and `Strings.ar.resx`, with a comment.

**The import tenants.** The paused-import flows save a whole 10,000-row chunk each, so they run on
two tenants of their own (12 "Acme Imports" and 13 "Acme Imports (Arabic)", each holding its own
administrator alone: `imports@localhost` and `imports-ar@localhost`), provisioned by the e2e host
like the state and languages tenants, so tenant 1's customer counts, searches and reports stay as
every other spec expects. The sample-data step, the development principals, the dev users in
`appsettings.Development.json`, `support/tenant-imports.ts`, `support/acme.ts` and
`playwright.config.ts` carry them; SampleDataTests checks each holds its administrator and no other
individual.

**The e2e flows** (`specs/import-confirmation.spec.ts`, chromium and chromium-ar). Each builds a
10,001-row workbook (`support/workbook.ts`, a minimal xlsx writer with inline strings) whose last
row's limit is above the threshold, so the import goes to the background, its first chunk
(10,000 rows) saves, and its second pauses on the warning:

1. The job's notice toasts ("A job is waiting for you to confirm a warning."); its View opens the
   import's page, which says the import waits and lists one warning at sheet row 10,002 in Acme's
   words; Confirm resumes the job, which finishes, and the warned row is saved with its limit.
2. Stop on the import's page asks first; confirmed, the page says the import stopped and lists the
   committed chunk; the warned row keeps the limit it had (nothing after the first chunk saved).

The `test.fixme` in `attention-jobs.spec.ts` is gone; its header points to the new spec.
Durations (local, `--workers 1`): 13.6 s, 11.5 s on chromium; 11.6 s, 10.4 s on chromium-ar,
in the range of the other Acme e2e tests, so they stay in the PR tier, not nightly.

**.NET test.** `SampleDataTests.A_credit_limit_set_above_the_threshold_waits_for_its_confirmation`
(over HTTP as the tenant's administrator): a new customer above the threshold gets a 409
`confirmation-required` with the English detail and nothing is written; C-003 raised above the
threshold gets a 409, then saves with `Tellma-Confirm`; resaving it unchanged asks nothing;
restoring its limit asks nothing; and the live maximum limit is at or under the threshold.

### PC-F256: the studio's title row

**(a) The crumb and Cancel.** The edit studio's crumb is the reports page's, "Reports" (the stored
reports' plural label, localized), linking to the reports page; it is known before the record
lands, so the title row no longer moves as the report's title arrives. Cancel on the edit studio
discards the edit and goes back to the report's own page, as leaving an edit does on other details
pages: `tm-details-page` has a new `cancelUrl` input (`TmDetailsSetup.cancelUrl`), and the
controller's `cancel()` navigates there with `replaceUrl` after the leave guard has passed. The
create studio's crumb is unchanged ("Reports", as the create page's has always been).

**(b) Preview with Save and Cancel.** A page action can now be a placeholder
(`TmPageAction.placeholder`): the registry publishes it only until an action of the same id
registers in the context, which takes its place. A details declaration's new `createActions`
(`TmDetailsLayoutAction[]`) asks the details frame to hold those places in create mode, disabled,
registered with Save and Cancel; the stored reports' declaration holds `studio.preview`. When the
create hatch's chunk lands, the studio's own Preview replaces the placeholder in the same slot.
Below `sm` the bar keeps Save and Cancel and moves Preview into More; while only the placeholder is
there, More stays in its place disabled (it is disabled while none of its items can run), and once
the studio's Preview registers it opens on an enabled Preview (unit test).

**Share on the edit studio** (found by the lifted pin). With the crumb fixed, the edit studio's
title-row test still failed on chromium: Share registered once the record was ready and the entity
model (which names the action grants) had loaded, after Save, Cancel and Preview were drawn, and
moved them. The studio now registers Share with Preview, before the record lands, disabled until
the record and the entity model have loaded; it is then enabled when the user may share or publish
the report, and removed when not (the platform's `TmPermissions.allows` for an action is false until
the Entities chunk loads, so the grant cannot be known earlier).

Unit tests: the registry's placeholder; the details frame holding a create layout's actions (wide
and below `sm`), holding none on a stored record, and a source page's Cancel going to `cancelUrl`;
the studio's edit-page crumb and Cancel; Share shown, disabled, before the record lands and enabled
after. Both `test.fail` pins in `warm-launch.spec.ts` are lifted, with their helpers; the studio's
four warm-launch tests then passed 24 of 24 on chromium and chromium-ar (`--repeat-each 3`), where
the edit studio's title-row test had failed 5 of 8 runs before (1 of 2 with Share registered once the record was ready, 4 of 6 with Share waiting only for the record's refusals).

### PC-F266: lower size levels

Measured on a local Release build of Acme (the e2e host's production build of the final tree, and
the Acme client build) and `size:check` on a fresh library build:

| Level | Was | Measured | Now |
|---|---|---|---|
| Acme `initialJs` warn | 245.5 | 243.79 KB | 244 |
| `corePrimaryFirstFrame` | 56.9 | 55.68 KB | 56 |
| `@tellma/core` `.` ceiling | 58.45 | 57.26 KB | 57.5 |
| `@tellma/core` `.` cap (gzip 9) | 58.5 | 57.16 KB | 57.5 |

Each is the measure rounded up to the next 0.5 KB (the Acme build also printed searchRoute 120.92
of 121 and detailsRoute 92.57 of 93; the fixture app's build measured 242.44 and 55.03, and
`build.fixture.spec.ts` now expects the 56 line). Each note (the Acme package's `initialJs` note,
`budgets.ts`'s comment with the tools README, the core package's `budgetNotes` and the cap's note)
says it was lowered by the product owner's ruling of 2026-12-18. This batch's own changes add to the
primary only the page action's `placeholder` filter, the declaration's `createActions` member and
the stored reports' one held action; the measures above include them (the `.` entry point measured
57.10 before this batch, so about 0.16 KB is this batch's). The entry points the batch also touched
stay under their ceilings: `@tellma/core/details` 29.45 of 29.5 and `@tellma/core/report-studio`
12.46 of 12.5, both close to their lines.

### Deviations

1. Spec 0034 §12.1: the edit studio's crumb is "Reports", linking to the reports page, not the
   report's title linking to its page (D-562; the amendment goes to the register at landing).
2. Spec 0034 §12.9: Cancel on the edit studio discards the edit and goes back to the report's page,
   where the spec has the studio re-enter edit mode (D-562; as above).
3. Spec 0034 §12.9 / §13: in create mode the details host holds Preview's place, disabled, until
   the studio's own registers; on the edit page Share registers before the record lands, disabled
   until the record and the user's grants are known, and goes if the user may neither share nor
   publish. New public API for it: `TmPageAction.placeholder`, `TmDetailsDeclaration.createActions`
   with `TmDetailsLayoutAction`, and `TmDetailsPage.cancelUrl`.
4. The confirmation's message is stored under two resource keys (dotted and underscored), because
   the platform looks a confirmation key up both ways.
5. The `set-credit-limit` action does not raise the warning: it writes through
   `ActionContext.Update`, a composed statement that runs none of the save's validators (the action
   has its own negative-limit check), and the item names saves and imports. Raising it there too
   would be a few lines in `SetCreditLimitAsync`; left for a ruling.

### Open risks

- A user who may edit a report but neither share nor publish it sees Share, disabled, while the
  edit studio loads, and then sees it go, which moves Save, Cancel and Preview once. The e2e covers
  an administrator only.
- `studio-overlay.spec.ts:46` failed on chromium in 3 of 5 local runs (it passed in the final run), always waiting for the
  studio's chunk on a cold start (a chunk request unanswered for 4.5 s while the worker installs).
  This is LEDGER's existing watch row ("studio-overlay ... fail about half the time on a cold start
  in a local single-worker chromium run, also at base"), not this batch's code: the page had drawn
  Save, Cancel and the held Preview, and the studio's own chunk had not arrived.
- The import flows each save 10,000 customers in their tenant on every run; the tenants are the
  e2e host's own and are recreated with its databases.

### Local checks (on the final tree unless noted)

- .NET: `dotnet build Tellma.slnx` (Build succeeded, 0 warnings); `dotnet format --verify-no-changes`
  over `distributions/acme/` (clean); Acme Web.Tests unit filter 81/81 (AcmeSampleDataTests
  included; no integration tests there); Acme IntegrationTests `SampleDataTests` 20/20 (container
  SQL Server).
- Client: lint; typecheck; typecheck:emitted; lint:test 618/618 (54 files); `ng test core` full,
  263 files / 4,964 tests; core-ui `tm-page-header.spec.ts` 11/11; Acme client unit 42/42;
  `pnpm run build`; api:check (drift in core, core.details, core.report-studio, read and approved);
  size:check (gate OK at the new levels); the Acme Release build (budgets OK, 0 warnings).
- Acme E2E: lint and typecheck; with `TELLMA_E2E_SQL=container`, `--retries 0 --workers 1`, chromium
  and chromium-ar: import-confirmation, attention-jobs, warm-launch, report-journeys,
  report-geometry, studio-keyboard, studio-overlay, report-feedback and report-axe, 110 passed and
  10 skipped (existing fixmes and skips), none failed, 19.2 min; the import flows took 12.5 s and
  11.3 s on chromium, 10.4 s and 7.3 s on chromium-ar. Warm-launch's studio tests with
  `--repeat-each 3`: 24/24.

### What reviewers should examine hardest

- `TmDetailsController.cancel()` with `cancelUrl`: the leave guard's interplay (Discard changes
  first, then the navigation with `replaceUrl`), and what happens if the navigation is refused.
- The placeholder filter in `TmPageRegistry.#merged` and the frame's scope that ends the held
  actions when the record stops being new (a create's first save landing on the edit page).
- The Share registration's `known` gate in `TmReportStudio`, and whether removing it once known is
  acceptable against showing it disabled.
- The two resource keys for one confirmation (decision for the orchestrator).

## Review 1

Reviewed d4197b58 against a33a0268 by reading only (D-424): no build, test or size run. The
branch's CI run 50390320878 was skipped (push to pc/, no gate), so every test claim below rests on
the implementer's local list. Blocking 0, major 2, minor 5.

### Findings

**R1-1 (major). The duplicated confirmation key works around a platform bug that contradicts
spec 0013; fix the platform rather than teach every feature to write each message twice.**
`distributions/acme/src/Tellma.Distro.Acme/Resources/Strings.resx:330-336` and
`Strings.ar.resx:330-336`, `README.md:29` (the Resources row now gives "each under its key as it is
and with its dots written `_`" as the rule), `AcmeConfirmations.cs:9-11` ("its message is the
string of the same key").
Spec 0013 (the pipeline codes paragraph, near line 1800) says: "A confirmation key's message is its key
by the same `.` → `_` mapping, in the declaring feature's `Strings` (spec 0015 §7.5)." The import
path (`ExcelImports.Unconfirmed`/`Pending` → `ImportError` code → `TmServerText.error`, which
replaces dots) and the client follow it. Three server sites do not, and look up the dotted key
as it is:
- `src/core/Tellma.Core/Crud/Checks/ConfirmationsCheck.cs:65`, `strings.Declares(key)`;
- `src/core/Tellma.Core.AspNetCore/Problems/ProblemMapper.cs:143`,
  `new ProblemDetail.Resource(confirmation.Requests[0].Key, …)`, whose comment claims "declared
  under its key as it is, which the composition requires";
- `src/core/Tellma.Core.Mcp/Tools/WriteFlow.cs:253`, `texts?.Render(request.Key, …)`.
Failure scenario: the next feature that declares a confirmation (Inventory's
`BackdatedRecost`, as the spec's own example) either copies Acme's two-key pattern or writes the
spec's underscored key, fails `core.confirmations` at startup, and then adds the dotted one only,
so its import warnings and the client's confirmable errors fall back to the server's raw text. The
dotted copy also ships in every language's string pack (`Strings` reaches the SPA, spec 0013),
where no client code reads it.
Suggested fix: in this batch, map the key with `ProblemMapper.MessageKey` (or
`StringKeyConventions.FromDottedKey("", key)`) at the three sites, update the tests that pin the
dotted spelling (`test/core/Tellma.Core.Tests/Crud/StackChecksTests.cs:387` and `:396`, the
`Pj.Backdated`/`Pj.OpenOrders` entries in `test/core/Tellma.Core.AspNetCore.Tests/Resources/Strings.resx:16-19`,
and whatever `Tellma.Core.Mcp.IntegrationTests/Safety/WarningTests.cs` and `ProblemMappingTests`
assert on the rendered text), then drop the dotted entries from both Acme resx files and correct
the README row, the resx comment and `AcmeConfirmations`' summary. SampleDataTests' 409 `detail`
assertion then proves the 409 path renders from the underscored key. If the orchestrator rules the
platform change out of this batch, open a fix row for it and mark the dotted entries as interim in
the resx comment, rather than stating the duplicate as Acme's convention in its README.

**R1-2 (major). Registering Share early trades the sharer's shift for a new one for every user
who may edit a report but neither share nor publish it; beyond D-562 and untested.**
`client/projects/core/tellma-core/report-studio/src/tm-report-studio.ts:600-602`, with
`client/projects/core/tellma-core/README.md:316-320` ("so it moves nothing as they arrive").
Before this batch, such a user never saw Share on the edit studio, so Share caused them no shift.
Now `shown = !creating && (!known || open)` draws Share (disabled) from the first frame and
removes it when the record and entity model land, which moves Save, Cancel and Preview once at
`sm` and wider (a move of the kind D-555 measured for Preview, about one button's width). That is a new title-row shift on
every warm launch of the edit studio for that population, against the zero shift spec 0024's
stable-layout row and spec 0031's warm-launch row pin, and outside what D-562 (b) ruled (Preview
only). The warm-launch studio tests sign in as an administrator, so no test would catch it; the
README sentence is wrong for this user.
Two further edges of the same gate: `known` reads `details.status() === 'ready'`, which goes back to
`loading` while any refresh is in flight (`tm-details-controller.ts:573-575`), so after the share
dialog's own `details.refresh({ quiet: true })` Share flickers to disabled, and for a non-sharer
any refresh re-adds Share and removes it again (one more move each time).
Suggested fix: keep Share registered for the edit page's whole life and never remove it: once
known and not open, leave it disabled with a reason (spec 0029 §7's `disabledReason`
"Needs “…”" for a missing grant; a short "You can't share this report." for a record refusal),
which matches 0029's rule that a permission-disabled action shows disabled rather than hidden.
Latch `known` (true from the first time the record landed and the model loaded) so a refresh does
not flip it. Add a unit test with a user lacking both grants (Share present and disabled with its
reason after the record lands, the order unchanged) and, if a non-sharing editor principal exists
in Acme, a warm-launch run as that principal. If hiding Share for such users is a product
requirement (spec 0034 §10's table hides the report page's Share), this is Ahmad's call like
D-555's, and the open risk should go to the LEDGER as a fix row rather than stay in the notes.

**R1-3 (minor). `set-credit-limit` sets an unusually high limit with no warning.**
`distributions/acme/src/Tellma.Distro.Acme/Services/CustomerService.cs:106-120`.
The negative-limit rule is enforced on both the save and the action (`ValidateActionAsync`); the
high-limit rule only on the save, so the reference action that exists to change limits bypasses
the confirmation: `POST customers/set-credit-limit { creditLimit: 50000000 }` writes 50M without a
409. Spec 0015 §7.5 lets "a validator, a hook or an action method" call `Require`. D-562 words the
rule as "a customer's credit limit above a threshold", not "a save's".
Suggested fix: in `ValidateActionAsync`, when the action is `set-credit-limit` and
`arguments.CreditLimit > HighCreditLimit`, call
`context.Host.Confirmations.Require(AcmeConfirmations.HighCreditLimit, <the action's target ids>, { threshold })`,
plus a SampleDataTests step (409, then 200 with `Tellma-Confirm`). If kept out, list it as a
fix row for the ruling the deviation asks for, rather than leaving it in the commit message only.

**R1-4 (minor). Cancel on the edit studio leaves a duplicate history entry, and its refused-navigation fallback is untested.**
`client/projects/core/tellma-core/details/src/tm-details-controller.ts:1121-1133`.
The usual path is report page → Edit (push `/reports/5/studio`) → Cancel, which replaces the studio
entry with `/reports/5`, so history holds `/reports/5`, `/reports/5`, and the user's next Back
"does nothing" (re-opens the same page). Create mode's `#leave` already prefers `location.back()`
when the app opened a page before.
Suggested fix: when the previous entry is the Cancel URL (for example, the report page's Edit
navigates with a `history.state` marker the studio can read, or the router's previous
navigation's final URL equals `cancelUrl`), go `location.back()`; else navigate with `replaceUrl`
as now. Add a hatch-spec case where the navigation is refused (a guard returning false) to pin
the fallback to view mode that the comment at :1122 promises.

**R1-5 (minor). The Stop flow does not show that the first chunk was saved, and its
"nothing after the first chunk" check is looser than it could be.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/import-confirmation.spec.ts:256-259`.
Spec 0032 §11 has the stopped import show "the rows listed as saved stay saved". The flow counts
one `[data-tm-import-committed]` element but never reads the store. The final
`not.toBe(paused.limit)` passes for any value; the stop flow's warned code never exists on any run,
so the exact expectation is `null`.
Suggested fix: assert `storedLimit(page, lang, warned)` is `null`, and that the first chunk's last
row (`IMP-…-STOP-10000`) is stored with limit 1000. Optionally also check the committed range's
text (sheet rows 2 to 10,001).

**R1-6 (minor). The E2E README's duration contradicts the measurement that keeps the flows in
the PR tier.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/README.md:344-345` says "Each takes about a
minute or more, most of it the first chunk's save". The notes measure 7.3 to 13.6 s, and D-562
moves the flows to nightly only if they are very slow next to other e2e tests, so the README states
the opposite of the fact the tier choice rests on. WATCHLIST 0032 §13 estimated 30 to 90 s and
asked for nightly.
Suggested fix: state the measured range, and have the integrate step read the two flows'
durations from the PR-tier CI report (Linux and, at the next nightly, Windows). Move them to
nightly if CI shows them well above the other Acme flows.

**R1-7 (minor). Two more tenants are provisioned, one after the other, on every e2e host start, for four tests; the cost is unmeasured.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/playwright.config.ts:41-45` with
`host/acme-e2e-host.mjs:229-248`. Each provision is a Migrator run, a tenant database and the sample
data, before any test starts, in every PR-tier e2e job and in the Windows nightly job that D-560
found at its time limit. The flows need isolation from tenant 1's counts and from each other's
notices, which are per user. They do not need a tenant per language (the warning renders in the
user's language, and the codes are per language already).
Suggested fix: measure the host start with and without tenants 12 and 13 from the CI logs. If it
is material, provision one imports tenant holding both `imports@localhost` and
`imports-ar@localhost` as administrators, which keeps the notices apart. If it is not, keep the
two and note the measured cost in the README.

Checked and found sound (no finding):
- **The rule fires on the right saves.** `IsNew` or `Changed(CreditLimit)` after the round that loads the
  before images, and `LoadAsync` adds no round of its own (`ContextLoader.LoadAsync` returns
  at once with nothing pending). New rows carry the pipeline's ids, which `ExcelImports.RowsById`
  maps back to sheet rows (10,002 here). The threshold is far above the sample maximum of
  1,000,000, and an integration test reads the live maximum.
- **The tenants are isolated and seeded idempotently.** Each of 12 and 13 holds its administrator
  alone (`AcmeSampleDataStep` follows the languages tenants' pattern). The subjects …030/…031 are
  unique. `importsAr` joins the Arabic principals before the pin keeper, and the provision lines
  converge on a kept database. The flows' codes are fixed per language and flow, and the warned
  limit is new on every run, so a rerun warns again.
- **The flows match spec 0032 §11 and §13.** The notice opens the Import page. The pending alert
  shows, and the warnings list holds one item at row 10,002 in Acme's words. Confirm sends
  `jobs/confirm`, the counts show and the pending alert goes, with the row stored. Stop asks first
  and sends `jobs/cancel`, then the stopped alert shows with the committed rows.
- **PC-F256 (a) and (b) follow D-562.** The crumb is the reports page's plural label, linking to
  the search URL. `cancelUrl` is applied only after the discard question and the reset, so the
  leave guard sees a clean record. `createActions` placeholders register with Save and Cancel in
  the frame's `ngOnInit` and end when the mode leaves `create`. `#merged` drops a placeholder only
  while an action of its id is registered, and the registry test covers hold, take-over, invoke
  and release. Both `test.fail` pins and their helpers are gone, and the studio tests now assert
  zero title-row moves for the administrator.
- **The levels follow D-562 (PC-F266).** Each is the measure rounded up to the next 0.5 KB:
  243.79 → 244, 55.68 → 56, 57.26 → 57.5, cap 57.16 → 57.5, with the cap no higher than the
  ceiling. The notes cite the ruling: the package.json notes by D-id, as earlier notes do, and the
  code comment in `budgets.ts` by date only, as PLAN §7.1 item 5 requires. `budgets.spec.ts` and
  `build.fixture.spec.ts` expect the new 56 line, and an integer level prints bare, as the
  fixture's `244` line already shows.
- **`/details` and `/report-studio` grew a little.** Against the last LEDGER figures (29.39 and 12.38) the batch adds
  about 0.06 KB to `/details` and 0.08 KB to `/report-studio`, for `cancelUrl`, the held actions,
  the crumb label and the Share gate. No saving stands out that does not drop behaviour; both stay
  under their ceilings, with 0.05 and 0.04 KB to spare.
- **api:check drift is additive and needed.** `TmDetailsDeclaration.createActions`,
  `TmDetailsLayoutAction`, `TmPageAction.placeholder` and `TmDetailsPage.cancelUrl` are new, and
  `TmReportStudioPage.reportUrl` is protected. Nothing is removed or narrowed.
- **AGENTS.md and PLAN §7.1 item 5 hold.** New C# has XML docs, and new TS declarations have TSDoc.
  There are no PC ids, `plans/` paths or decision ids in code comments, TSDoc or test names. The
  workbook writer uses only `node:fs`/`node:zlib` and runs on both OSes.

### Responses

Fix 1 (`PC-FB33: fix1 (R1-1 to R1-7)`).

- **R1-1, fixed in the platform.** `ConfirmationsCheck` now requires the message under the key with
  each dot written `_` (`StringKeyConventions.FromDottedKey`) and names that key in its problem;
  `ProblemMapper` renders a 409's detail from `MessageKey(key)` (its comment corrected); MCP's
  `WriteFlow.Warned` renders each warning's text from the same key. Tests that pinned the dotted
  spelling moved to it: `StackChecksTests` (the declared string `Gadget_Recost`, the problem's text
  naming `Gadget_Unwritten`), `Tellma.Core.AspNetCore.Tests` `Strings.resx` (`Pj_Backdated`,
  `Pj_OpenOrders`, which `WebApiProjectionTests`' detail assertion reads), and the MCP suite's
  `Strings.resx`/`Strings.ar.resx` (`McpSuite_CenterFlagged`); `WarningTests` now also asserts the
  text is the message, not the key. Acme's dotted entries are gone from both resx files, the
  comment, `AcmeConfirmations`' summary, Acme's Resources README row and `Tellma.Core`'s README
  `core.confirmations` row say the one rule. No other feature declared a dotted message.
- **R1-2, the reviewer's fix.** Share registers once on the edit page (the routed id known as the
  studio starts; never in the create hatch) and is never removed. `known` is latched: true from
  the first time the record is ready and the entity model loaded, so the share dialog's quiet
  refresh, or any refresh, leaves it as it was. Once known and not open, Share is disabled with
  its reason: the tenant's state or the missing grant (`TmPermissions.disabledReason`, spec 0029
  §7), else the record's refusal (`outside-filter` as the details actions word it, any other code
  as its server text), the same wording the details actions use. Spec 0034 §12.9 and §13 say only
  "edit page only"; §10.2's "When" column is the report page's bar; no section asks the studio to
  hide it. Tests: the two that asserted Share absent now assert it present and disabled with its
  reason; a new test signs in an editor with `Read` and `Save` but neither grant, holds the record's
  read, and checks Share is the same element before the record lands, after it lands (order Save,
  Cancel, Preview, Share; reason "Needs …") and through a quiet refresh held in flight. Reverting
  the latch fails that test (checked). The core README and the file's comments are corrected. No
  Acme principal edits reports without share or publish, so no warm-launch run as one was added.
- **R1-3, fixed.** `ValidateActionAsync` raises `Acme.Customers.HighCreditLimit` over every target
  when `set-credit-limit` sets a limit above the threshold, with the same `threshold` argument.
  `A_credit_limit_set_above_the_threshold_waits_for_its_confirmation` gains a step over HTTP: 409
  with the English detail and nothing written, then 200 with `Tellma-Confirm`, then the limit
  restored.
- **R1-4, fixed.** Cancel's way to `cancelUrl` now goes Back when the page opened over that page:
  the opening navigation was an in-app push whose previous navigation's path is `cancelUrl`'s
  (query and fragment ignored, so a report's parameters come back), and the history entry still
  carries that navigation's id. Otherwise it navigates with `replaceUrl` as before. A refused
  move (a guard, or a newer navigation) leaves the record in view mode. To stay inside the details
  entry's 29.5 KB, the Back logic is a 0.41 KB lazy chunk, `tm-details-back` (budget 0.5 KB added),
  loaded only by such a Cancel; the controller keeps only the opening navigation. Hatch-spec tests:
  aging, the customer's page, the studio, Cancel, then Back opens aging (fails with the old replace,
  checked); and the refused fallback twice, opened from the customer's page (the Back path) and
  from nowhere (the replace path), each with a leave check on the page that refuses every way out:
  the URL stays and the record shows in view mode.
- **R1-5, fixed.** The Stop flow asserts the first chunk's last row (`IMP-…-STOP-10000`) is stored
  with limit 1000 and the warned row is `null`.
- **R1-6, fixed.** The E2E README now says about 7 to 15 seconds each (measured 7.3 to 13.6 s
  before, 11.5 to 14.3 s in this fix's run).
- **R1-7, measured; two tenants kept.** The flows run one after the other within a project, but the
  English and Arabic projects run side by side on CI (`workers` unset), and each tenant's first
  language is its project's, so one tenant would serve one project in its second language. The
  measured cost (Windows, fresh container, `DEBUG=pw:webserver` timestamps, ±1.3 s) is 10.8 to
  12.9 s for tenant 12 and 16.0 to 18.2 s for tenant 13, about 29 s of a 4 min 44 s host start
  (about 10%); tenants 9 to 11 take 14.5 to 17 s each. One shared tenant would save about 15 s.
  The README notes the cost; whether that is material is left to the integrate step's reading of
  the CI host-start times.
