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
