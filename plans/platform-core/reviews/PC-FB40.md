# PC-FB40: A rebased edit keeps its editors, signInAs boots no app, a share-dialog teardown, the warm-launch bound, the pivot quarantine

## Implementer notes

PC-FB40 is a fix batch of five items under D-517: **PC-F282** (my-settings.spec.ts:225, the
Profile edit whose mobile field never appeared), **PC-F279** (signInAs's scratch context booted
the app), **PC-F257** (an unhandled NG0205 that fails a full `ng test core` under load, D-579),
**PC-F263 (a)** (the nightly warm-launch bound, D-580 as D-581 corrects it) and **PC-F267** (the
pivot's quarantine, D-580). Base fa7fce47. Every e2e run used the Release Acme build on the e2e
host over a SQL Server container (`TELLMA_E2E_SQL=container`, a prebuilt webroot), with
`--retries 0`. "Before" is the HEAD build; "after" is this change's build.

### PC-F282: a product defect; a clean edit lost its null members' fields when its base moved

**Cause.** The nightly sighting's failed attempt (50683391544, Windows shard 1, chromium) was in
edit mode: its snapshot has Save and Cancel and editable name boxes, but Contact email, Mobile,
Gender, Picture and Signature show the read-only lock. Its host log has, in order, the edit, the
action, the hub's connection and a second `client/sync` after Edit; the passing retry connected
before Edit and had no second sync. The dispatch sighting (50678845389, shard 3, chromium-ar)
also entered edit mode (`tm.details.edit` and `tm.action.invoked` in its page watch).

So the stored `me` document moved after a clean Edit. The details follow (spec 0031 §3.1's
rebase) then set the clean working copy to the source's rebased row, as the stored document holds
it. The wire omits null members, so that row lacks `contactMobile`, `gender` and the other null
members. Signal Forms builds no field for a member the model lacks, and `TmField` shows a field
with no form node as read-only. Every other way into a record (land, start, restore) completes it
with `tmDetailsComplete`; the rebase did not. The test pressed Edit after `landed`, correctly, so
the test needs no change.

What a user sees: on a settings page (Profile, and any other source with `rebase`), a sync, a
locale or zone write, or another tab moving the stored record right after Edit, and before any
change, turns every empty field read-only until Cancel and Edit again.

**Fix:**
- `client/projects/core/tellma-core/details/src/tm-details-record.ts`: a new internal
  `ɵrebase(base)` completes the new base as every read is completed, moves a clean working copy
  with it (so the edit stays clean), and keeps an edited copy. From fix1 it also moves the server
  copy (`entity`) to the completed base, so a Cancel shows the moved row and the next Edit saves
  against its stamp.
- `client/projects/core/tellma-core/details/src/tm-details-follow.ts`: the follow calls it,
  instead of setting `model` and `base` to the raw row.
- `client/projects/core/tellma-core/admin/src/me/tm-me-hub.spec.ts`: "keeps every field editable
  when a locale change rebases an edit nothing has changed yet". The fixture's stored user omits
  `contactMobile`, as the wire does. The test enters edit mode, moves the row through the session
  menu's locale write, and checks that the edit stays clean, `contactMobile` is `null`, and the
  mobile number's editor is present with no lock. Against the old follow it fails (`expected
  undefined to be null`); with the fix it passes.

**Load reproduction (`--retries 0 --repeat-each 40`, chromium and chromium-ar):**

| Run | Before | After |
|---|---|---|
| Forced: Edit, then the session menu's calendar switch before any change (scratch spec, both projects) | 2 of 2 lost the mobile field's editor | 0 of 2 |
| my-settings.spec.ts:225, 6 workers (the config's local default), alongside 5 full `ng test core` runs | 2 of 80 failed with this signature (the mobile field's input never appeared); 31 more failed at the save's 409 | 0 of 80 with this signature; 38 failed at the save's 409 |
| my-settings.spec.ts:225, 1 worker, a 12-thread CPU burner alongside | 0 of 80 | 2 of 80 timed out at the fill (chromium-ar), with a different cause (below); 1 of 80 (chromium, the run's first test) ran out of time at the calendar restore, after 35 s of metadata load on a cold host |
| my-settings.spec.ts:225, chromium-ar alone, 1 worker, the burner, tracing on | - | 0 of 40 |

The 6-worker rows run the repeats of one serial group side by side, so the auditor's own
locale writes from other workers move `me` under each other's edits, which is this defect's
trigger; the 409s are those workers' concurrent saves of the same row, which the test does not
expect. The 1-worker row is the CI shape; its natural rate is low on this machine.

**A second, separate failure seen after the fix (not fixed here).** In the 1-worker after run, 2
of 40 chromium-ar runs timed out at the same fill with the page in **view** mode: their snapshots
show Edit, no Save and no lock, and their page watch records no `tm.details.edit` and no
`tm.action.invoked` for the press. So the Edit press reached no action: the dispatcher records
`tm.action.invoked` for every action it finds, refused ones included, and returns without it only
when it finds none. The rebase cannot cause this (it runs in edit mode only). It did not recur in
40 more runs with tracing on, and the 1-worker before run had 0 of 40, so its cause is not
established. Neither CI sighting is this kind. It is filed as a GitHub issue, with this evidence
and a request for a trace on its next sighting.

### PC-F279: the landing's own requests are answered, so the scratch context boots no app

**Cause, confirmed.** Playwright routes a navigation's first request only, never its redirect
target, even when a route answered the redirecting request (a probe on Playwright 1.61.1 showed
this). The round trip reaches `/tenants` through the BFF's redirect, so the route on `/tenants`
never matched, and the app booted in the scratch context. The host log shows it: after
`GET /tenants`, the scratch connection fetched `tm-boot.js`, the styles, `main` and the chunks,
and called the API.

**Fix** (`client/projects/core/tellma-core-testing/e2e/tm-sign-in.ts`): one route over the
host's origin. A navigation that starts at the landing still gets the stand-in page. Any other
request whose frame is at the landing, which is every request the landing's document makes, the
boot script first, is answered `204` with no body. Everything else, the identity pages and their
assets included, falls through. A worker's request has no frame and falls through. The landing
document itself still comes from the server, so the cookies are set exactly as before. The
comments say so.

**Proof (host log, a scratch spec that signs in 5 times per project and counts the host's
requests after each round trip, beyond the identity and `/tenants` requests):**

| Project | Before | After |
|---|---|---|
| chromium | 46, 46, 47, 46, 46 (`tm-boot.js`, styles, fonts, `main`, chunks, metadata, string packs) | 0, 0, 0, 0, 0 |
| chromium-ar | 62, 62, 62, 62, 62 (the Arabic string pack and fonts besides) | 0, 0, 0, 0, 0 |

The flows that sign in most, on both projects with `--retries 0`, on the after build:

| Run | Result |
|---|---|
| my-settings.spec.ts whole, `--repeat-each 10`, 1 worker (a serial group's repeats must not run side by side) | 117 passed, 2 failed, 1 did not run (the serial group's next test after a failure). Both failures are warmUp's "the service worker cached its shell group" at 60 s, the known load family (seen in PC-FB18, PC-FB21, PC-FB24, PC-FB26) |
| The ten details-*.spec.ts files, the PR tier's filter, 6 workers | after: 45 passed, 5 failed; before (the HEAD build, same command): 44 passed, 6 failed. The same tests fail on both builds (details-axe's edit-mode battery, details-keyboard's F2 flow): 60 s timeouts part way through, a landed wait, and the warm-up's shell-cache wait, all under the default local load |

### PC-F257: a picker's focusout ran after the test's injector was gone; fixed in the teardown

**Cause.** Forced with the share spec alone (the Everyone test repeated 40 times, a 20-thread CPU
burner): exit 1, one NG0205. The full stack runs from the spec's `afterEach` through
`TestBed.resetTestingModule`: the environment injector is destroyed first, then `ApplicationRef`
detaches its views, and removing the people picker's focused input makes Chromium fire its
`focusout` synchronously (a probe confirmed this: the element is still connected, `relatedTarget`
is null, and the active element is the body). The picker's departure resolves its typed text. The
preceding test ("offers active individual members only in Add people") ends with "Far" typed and
an empty, settled answer, so the resolution runs synchronously: `failResolution`, the parse, the
translate computed, and the transpiler's `injector.get` on a destroyed injector. Vitest attributes
the unhandled rejection to the next test. Without load the answer has not settled at teardown,
the resolution awaits, and the picker's destroy drops it, which is why it passed alone.

In the app the root injector outlives any closed dialog, so a closed share dialog cannot reach a
destroyed injector this way, and the departure's work is dropped by the picker's own destroy. So
the fix is in the test's teardown, not the product.

**Fix** (`client/projects/core/tellma-core/sharing/src/tm-share-dialog.spec.ts`): `afterEach`
blurs the active element and settles before `TestBed.resetTestingModule`, so the departure runs
while the app is alive. The error is neither swallowed nor filtered.

**Proof: `ng test core` in full, 5 runs each, under load** (the before runs beside the before
6-worker e2e run, the after runs beside the after 6-worker e2e run):

| Run | Before: exit, NG0205, unhandled errors | After: exit, NG0205, unhandled errors |
|---|---|---|
| 1 | 1, 1, 1 | 1, 0, 0 |
| 2 | 1, 0, 0 | 1, 0, 0 |
| 3 | 1, 1, 1 | 1, 0, 0 |
| 4 | 1, 1, 1 | 1, 0, 0 |
| 5 | 1, 1, 1 | 1, 0, 0 |

Every run, before and after, also exits 1 for test timeouts under that load: 2 to 11 tests per
run (15 s test timeouts and 4 s settle deadlines, in the tenant shell's focus rings, the report
parameter field, the report studio, the dashboards and others; none in the share dialog). The
unhandled NG0205, which is what this item is about, is gone in all five after runs. The forced
share run after the fix: exit 0, no NG0205. A quiet full run was not possible: other worktrees'
suites kept the machine busy (see the local checks).

### PC-F263 (a): the warm-launch bound raised to 500 ms, as an interim

`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/nightly.spec.ts`: `WARM_CHROME_MS` is 500
(1,000 ms on CI with the multiplier of 2, about 30% above the worst Windows median seen, 764.7
ms). The assertion stays. The test is retitled "a warm launch shows its chrome within 500 ms with
the CPU slowed four times @perf". The header comment and the constant's TSDoc say 500 ms, and an
inline comment says the quiet machine's target is 300 ms and that the bound comes back down with
https://github.com/tellma-ltd/tellma-platform/issues/20. The median `::notice` now states the
bound it is measured against ("against a bound of 1000 ms (500 ms times 2)"). No constant or
import becomes unused (`ACME_PERF_MULTIPLIER` and `median` are still used), and no README or other
test lists this bound; `warm-launch.spec.ts` has its own `WARM_CHROME_MS`, untouched. The test
was not run locally (a nightly @perf gate on CI runners).

### PC-F267: the pivot's quarantine lifted

`client/e2e/specs/pivot.spec.ts`: "scrolling the large cube runs no long task over 50 ms" keeps
`@perf @nightly` and loses `@quarantine`; its comment no longer calls it quarantined and keeps the
margin's history. It was the last client test tagged `@quarantine`. The nightly's
client-e2e-quarantine job already passes `--pass-with-no-tests`, and
`client/scripts/e2e-quarantine-summary.mjs` writes "No test is quarantined." for a report with no
rows and exits 0. A local run of that job's exact command and its summary step, with the tag
gone, exited 0 and 0. So an empty quarantine leaves the job green with no change to it.

The test itself, run locally on the showcase's production build (`CI=1`, chromium,
`--retries 0`): 0 of 8 passed. Five runs (`--repeat-each 5`) each saw about 50 long tasks of 51
to 79 ms; three more (`--repeat-each 3`, 1 worker) saw 5 or 6 each, of 51 to 63 ms. Other
worktrees' suites were running on the machine throughout (about 20 dotnet and 55 Chromium
processes, none of them this slot's), so this says little about a CI runner, but it is no evidence that
the margin holds either. The change is the ruling's; whether to keep the test in the nightly
battery on this evidence is for the orchestrator.

### Deviations

1. Spec 0024 §12's nightly gate bounds the warm launch's chrome at 300 ms with the CPU slowed
   four times. The gate now bounds it at 500 ms, an interim on Ahmad's ruling (D-580, D-581),
   until https://github.com/tellma-ltd/tellma-platform/issues/20 brings it back to 300 ms.

None for the others: the rebase now completes the record as spec 0031 §3.1's other paths already
do; PC-F279 and PC-F257 are test-only.

### Open risks

- The dropped Edit press above: 2 of 120 chromium-ar runs after the fix, cause not established;
  filed as a GitHub issue.
- The Chromium focusout on removal is a class: any spec that ends with focus in a picker holding
  settled typed text can raise the same NG0205 at teardown. Only the share dialog's teardown is
  changed here; a shared teardown helper would cover the rest. Issue
  https://github.com/tellma-ltd/tellma-platform/issues/109 covers it.
- The pivot's frame sits near the 50 ms limit under load (an earlier local battery saw tasks up to
  54 ms, and this machine, busy with other worktrees' suites, failed it 8 of 8), so without the
  quarantine it can fail the nightly battery.

### What reviewers should examine hardest

- `ɵrebase`'s clean test (`untracked(this.model) === untracked(this.base)`): it must keep a clean
  edit clean by reference after the completion, and never overwrite an edited copy.
- `fromLanding` in tm-sign-in.ts: that no request the identity pages need is answered empty, and
  that a request made while the frame is still at the identity page falls through.
- The share-dialog teardown: that blurring and settling first cannot hide a real leak.

### Local checks

| Check | Result |
|---|---|
| `pnpm run lint` (client) | pass |
| `pnpm run typecheck` (client) | pass |
| `pnpm run typecheck:emitted` | pass |
| `pnpm exec ng test core-testing` | pass, 90 of 90 |
| `pnpm exec ng test core`, full | not clean under the machine's load: 10 failures in 7 files, all 4 s settle deadlines and 15 s test timeouts, in files this change does not touch; 0 NG0205. The same files' worst three, run alone on HEAD's details sources and then on this change's, failed 3 and 2 tests (the same deadlines) |
| `ng test core`, the touched areas alone | details/src (18 files): 357 of 357; admin/src/me and sharing/src (4 files): 45 of 45 |
| The new me-hub test against the old follow | fails (`expected undefined to be null`); with the fix it passes |
| Acme unit tests | pass, 42 of 42 |
| Acme E2E lint and typecheck | pass, pass |
| `pnpm run build` | pass |
| `pnpm run api:check` | pass, no golden change (`ɵrebase` is internal) |
| `pnpm run size:check` | pass: `@tellma/core` 57.41 of 57.5 KB, `/details` 29.47 of 29.5 KB |
| Acme Release build | pass: initialJs 243.87 KB (warn 244; HEAD 243.86), corePrimaryFirstFrame 55.83 of 56, searchRoute 120.92 of 121, detailsRoute 92.69 of 93 |
| e2e and unit proof runs | as in the tables above |
| The client nightly quarantine job's command and summary, with no quarantined test | exit 0 and 0 |
| pivot.spec.ts:380 locally | 0 of 8 (see PC-F267) |
| nightly.spec.ts warm launch | not run (a nightly @perf gate on CI runners) |

## Review 1

Reviewed commit 572afbe8 by reading only (D-424: no builds, tests or e2e run). CI evidence: the push
run 50733077074 was skipped, and the nightly dispatch 50733216860 was still queued when this review
was written. So no runner evidence exists yet for any item. The test-adequacy and run claims below
are judged from the diff and the implementer's local records.

Verified without a finding:
- **PC-F282 diagnosis.** `edit()` sets `base` to `entity` (tm-details-controller.ts:1061), which
  `land()` completed (tm-details-record.ts:482), so a clean edit has `model === base`. The Profile
  source's `rebase` (tm-me-source.ts:216-219) returns the stored `me.user` itself, and
  `sameProfile` treats an absent member as `null`, so it accepts the completed base. The old follow
  then set `model` to that wire-shaped row, which has no `contactMobile`. `land`, `start` and
  `ɵrestore` all complete their rows (tm-details-record.ts:482, 498, 514); the rebase was the only
  path that did not. `ɵrebase` makes the same identity test the old follow made
  (`untracked(model) === untracked(base)`), keeps a dirty copy, and has one caller. Only
  tm-me-source.ts has a `rebase`. A dirty rebase during a pending save, or under the 409 dialog,
  behaves as before: the body and stamp were already taken, and the only difference is a completed
  base. The new me-hub test fails on the old follow at `toBeNull()` (`model.contactMobile` is
  `undefined`), as the notes say. The dirty branch is still covered by the existing test at
  tm-me-hub.spec.ts:457.
- **The dropped Edit press is not caused by this change.** `ɵrebase` is reached only when
  `mode === 'edit'` (tm-details-follow.ts:63), and the view-mode branch (`refresh({ quiet: true })`)
  is unchanged. The registry records `tm.action.invoked` for every action it finds, a refused one
  included (tm-page-registry.ts:307-321). The ring keeps sampled items (tm-telemetry-pipeline.ts:476),
  so the missing item does mean the press reached no registered action. PC-F279 changes only the
  scratch context. The counts don't show a change either. On chromium-ar the after runs had 2 of
  80 and the before runs 0 of 40, and that split arises by chance about 44% of the time (2 of 120
  overall against 0 of 80, about 36%). See R1-2 for where it goes.
- **PC-F279.** Redirected navigations never reach the route, and the form_post to
  `/bff/signin-oidc` is a navigation that falls through. Requests from the identity pages carry an
  `/id/...` frame URL and fall through. Service-worker requests are excluded before
  `request.frame()`, which would throw for them. The `startsWith('http')` guard covers
  `about:blank`. The landing's scripts are all external (`tm-boot.js`, `main`), so a 204 runs
  none. The cookie check after the round trip (tm-sign-in.ts:181-191) would still catch a sign-in
  starved of a real answer. The 46-62 to 0 count is sound for what it measures: every landing
  request is now answered by the route, and the host log shows none reached the server.
- **PC-F257.** In the app, TRANSLOCO_TRANSPILER comes from `provideTellmaUi` at the root
  (provide-tellma-ui.ts:95), and TmModal opens with no injector. Two orders are possible. If the
  DOM goes before the views are cleaned up, the picker's focusout runs while it and the root
  injector are alive, and its destroy then drops the async part through the epoch bump
  (tm-entity-picker.ts:1227-1239). If the views are cleaned up first, the template's `(focusout)`
  listener (tm-entity-picker.ts:246) is already removed. Either way no product path reaches a
  destroyed injector. Only TestBed destroys the environment injector before the views, so a
  test-side fix is enough. The blur and settle hide nothing: a settle that never finishes throws,
  and no error is filtered.
- **PC-F263 (a).** The assertion is kept at `WARM_CHROME_MS * ACME_PERF_MULTIPLIER` = 500 x 2. The
  retitle, the header comment, the TSDoc and the notice all say 500 ms. The TSDoc cites no spec.
  The issue #20 URL sits in an inline comment only. No other file names "within 300 ms".
- **PC-F267.** The tag is gone, and no client test is tagged `@quarantine` any more. The job runs
  `--pass-with-no-tests` (nightly-tier.yml:737) and is `continue-on-error`. The summary writes "No
  test is quarantined." for an empty report (e2e-quarantine-summary.mjs:183). The test now runs in
  the blocking nightly client battery, where the notes' local 0 of 8 under heavy load says it may
  fail. That is the ruling's accepted risk, and the nightly decides.
- **Budgets and rules.** No size, cap or budget file is in the diff. No PC id, `plans/` path,
  decision id or spec citation appears in any added TSDoc, test name or message. `ɵrebase`,
  `LANDING_STUB` and `fromLanding` have TSDoc. Nothing is platform-specific.

### Findings

**R1-1 (minor, pre-existing): Cancel after a rebase shows the pre-move server copy, and the next
Edit's Save meets a 409.** `ɵrebase` (tm-details-record.ts:529-536) moves `base`, and `model` when
it is clean, but leaves `entity` at the server copy from before the move. The follow has already
consumed the move (`watched = value`, tm-details-follow.ts:55).
- Cancel sets `model` to `entity` and returns to view mode (tm-details-controller.ts:1120,
  1140-1141). The follow then sees no new value and re-reads nothing.
- The next Edit takes that stale `entity` as its base (tm-details-controller.ts:1061). The Profile
  save sends `base.modifiedAt` (tm-me-source.ts:184), which is the old stamp.

Scenario on /2/me/profile: Edit, switch the calendar from the session menu, Cancel, Edit, change a
field, Save. The server refuses the old stamp, and the user gets "This record changed while you
were editing" for their own locale write. The old follow behaved the same way, so this change
neither causes nor worsens it. Under D-582 it goes to a GitHub issue. It may also be ruled part of
PC-F282's rebase fix, since both are about what a rebase moves. If so, the fix is to have
`ɵrebase` also set `entity` to the completed new base: the stored record moved, so the server copy
is the new row in both the clean and the dirty case. A me-hub test would cover it: Edit, locale
switch, Cancel, Edit, change, Save, and the save sends `LATER`.

**R1-2 (minor): The dropped Edit press is pre-existing and belongs in a GitHub issue, not in "its
own item".** The notes (reviews/PC-FB40.md, "A second, separate failure", and the first Open
risk) say it "should be its own item". D-582 forbids new rows and new watches: anything new that a
category-1 change did not cause goes to a GitHub issue. The checks above show this change did not
cause it. File the issue with the evidence:
- 2 of 120 chromium-ar runs, 1 worker under a CPU burner, after the fix; 0 of 40 before.
- The snapshots show view mode, with no `tm.details.edit` and no `tm.action.invoked`.
- The one path that runs in view mode at that moment is the follow's quiet re-read, after the
  second `client/sync` moves `me` right after `landed`.
- Ask for a trace on the next sighting.

Also fix the notes' wording, so the orchestrator does not open a ledger row for it. The second Open
risk (the focusout-on-removal class in other specs) is likewise new and not caused here, so it is a
GitHub issue too.

**R1-3 (minor, register): The 0025 register row for the interim bound does not name the 0024 §12
gate it changes.** SPEC-AMENDMENTS.md:49 (live) is keyed "0025 (the instant-warm-launch goal;
with 0024's CPU multiplier)". The 300 ms figure the gate enforces is in 0024 §12's gates table
(docs/specs/0024-client-app-foundation.md:2134: "warm chrome ≤ 300 ms in Playwright with 4× CPU
throttling"). The commit's Deviations and the notes cite 0024 §12. If the spec round follows the
row as keyed, it may edit 0025 and leave 0024 §12's table at 300 ms, which would contradict the
code. Suggested fix (the orchestrator's file): key the row "0024 §12 (the nightly gates row; with
0025's instant warm launch)", or add a 0024 §12 row with the same text.

**R1-4 (minor, records): The commit's Spec coverage cites "0031 §9.1 (rebase)", but the rebase rule
is 0031 §3.1.** The rule is the "Rebase" bullet at docs/specs/0031-details-page.md:235-237, under
"### 3.1 Routes, sources and instances". The register already keys its refinement as "0031 §3.1
("Rebase")" (SPEC-AMENDMENTS.md:432). §9.1 is the concurrency dialog. The notes repeat "spec 0031
§9.1's rebase" in "Deviations". The pre-existing inline comment at tm-details-follow.ts:60 says
"(spec 0031 §9.1)", in the hunk this change edits. Suggested fix: cite §3.1 in the integrate
commit's Spec coverage and in the notes, and make the inline comment "(spec 0031 §3.1)".

### Responses

**R1-1: fixed.** `ɵrebase` (tm-details-record.ts) now sets `entity` to the completed base as well
as `base`, whether or not the working copy was edited; a clean copy still follows by reference, and
an edited copy stays as it is. The completed base is the one value all three hold, so the dirty
check, a Cancel and the next Edit agree. New me-hub test: "shows the moved row on a Cancel after a
locale change rebased the edit, and the next Edit saves with its stamp". It presses Edit, moves the
row through the session menu's locale write, presses Cancel and checks the page shows the moved
row (`modifiedAt` LATER, region GB), then presses Edit, changes the mobile number and saves against
a server that refuses any stamp but LATER, and checks the save sent LATER with no conflict dialog.
With the `entity` line removed it fails at the Cancel check (`expected [ …(2) ] to deeply equal
[ …(2) ]`); with it, the file passes 23 of 23.

**R1-2: notes updated, no code change.** "A second, separate failure" and the first Open risk now
say the dropped Edit press is filed as a GitHub issue, and no longer that it should be its own
item. The second Open risk (the focusout-on-removal class) points at
https://github.com/tellma-ltd/tellma-platform/issues/109.

**R1-3: no change here.** The orchestrator fixes the register row.

**R1-4: fixed.** The inline comment at tm-details-follow.ts:60 now reads "(spec 0031 §3.1)", and
both of the notes' citations (the PC-F282 cause and "Deviations") cite §3.1. The impl commit is
published and unchanged; the integrate commit's Spec coverage cites 0031 §3.1.

**Fix1 checks (local):**

| Check | Result |
|---|---|
| `pnpm run lint`, `pnpm run typecheck` | pass |
| `ng test core`, details/src, admin/src/me and sharing/src | 403 of 403 (22 files) |
| Mutation: the `entity` line removed, tm-me-hub.spec.ts | the new test fails at the Cancel check; 22 others pass |
| `pnpm run build`, `pnpm run size:check` | pass; @tellma/core 57.32 of 57.5, @tellma/core/details 29.48 of 29.5 |
| Acme Release budget build | 0 errors, 0 warnings; initialJs 243.86 (warn 244), corePrimaryFirstFrame 55.84 of 56, searchRoute 120.92 of 121, detailsRoute 92.69 of 93 |
| my-settings.spec.ts, chromium and chromium-ar, `--retries 0 --repeat-each 10 --workers 1`, fix1 webroot | 120 of 120 passed |
