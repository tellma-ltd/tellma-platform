# PC-FB56: Small client fixes

## Implementer notes

PC-FB56 is a fix batch of six items, built in the order **PC-F344** (#148), **PC-F345** (#140), **PC-F346** (#141),
**PC-F347** (#146), **PC-F331** and **PC-F350**, a commit each (PC-F345's README lines are in PC-F346's). Base f359e17f2. No item was left out; one line of
PC-F331 was judged and skipped, below. No migration and no `docs/` file changed. ARCHITECTURE.md names the new admin route.

### PC-F344: the signature image

**What was wrong.** (1) A picked file is in no field until its upload lands, so the record was not dirty: Cancel, or a
link, threw the picture away without asking. (2) Crop went away when the upload landed after Done: the stored picture came
back as a new `src`, and `TmImage` drops its pick for any new `src`.

**The fix.**
- `TmUploads.ɵheld` says whether a pick uploads, or failed and waits for Try again. The record's `dirty` counts it, so
  Cancel and the leave guard ask the usual "Discard changes?" and the badge shows. The draft writer now compares the
  working copy itself, since a pick changes nothing that a draft holds.
- `TmImage.editedSrc` lets the host name the `src` it stored the last edit under. `TmValueEditor` binds the picture it
  uploaded last. For that `src` the pick and its fit stay; any other `src` drops them, as before.

**Tests.** `tm-uploads`, `tm-image`, `tm-value-editor`, `tm-details-host` (an upload running; one that failed), and one flow
each in `tm-me-hub` and `tm-user-details`.

### PC-F345: the tray under updates, and the time-zone prompt

**The tray: the tests came first, and showed two faults.** An update applied while the user is in the tray:
- a focused row that moved lost its focus to the page, since the browser drops the focus of an element that is moved in the
  document;
- a touch's click opened the row that had slid under the finger. A mouse did not: its press and release on two
  rows make no click on either.

Neither needs the bell's hold, so the tray still updates at once, as the ruling says. The fix is in the shared directive
`tm-roving-rows`: a control whose row moved gets its focus back, without scrolling, unless the user has left it; and a
pointer's click on another row than the one pressed, or whose press began outside the list, does nothing. A click by a key, an assistive technology or code is
never dropped.

**The time-zone prompt.** The input-idle clock runs on while a tab is hidden, so a return found the user idle already and
the prompt opened at once. `TmZoneCheck` now counts two seconds from the moment the tab came into view, afresh on every
return, and then still wants idle hands and no open modal. `TmInputIdle` and `TmBanners` are unchanged. The README notes the
moved title key `tm.attentionRows.assignment.title`.

**Tests.** `tm-attention-panels` (focus through inserts, drops and reorders; a withdrawn focused row; a press by mouse and by
touch), `tm-roving-rows` (2), `tm-zone-check` (5), and in the browser `attention-keyboard` and `device-zone`.

### PC-F346: five rulings

| Ruling | What changed |
|---|---|
| 71.10, role members | A reader who may read some users alone sees "You can only see members you have permission to view." over the list, and "No members are visible to you." when it is empty. "You don't have access…" stays for a denied read alone. |
| 71.23, the email preview | The line reads "Remote content isn't loaded in this preview." in English and Arabic. The code did not change: a link aimed at the frame itself is refused by the app's CSP, and links still open in a new tab. The README and PC-215's review no longer say that such a link loads a page. |
| 72.28, one support request | `GET /api/admin/v1/tenants/{id}/support-requests/{requestId}`, in one statement, with the list's policy, tenant rules, `no-store` and audit line; an unknown request is 404. |
| 71.2, ReadOnly in every tab | Tests only: `multi-tab` holds 30 s, 15 for the registry, 10 for the jitter and 5 for the rest. |
| 73.28, the pager's width | Tests only: `search-geometry` states the behaviour as intended, no longer as a known gap. The assertions are the same. |

**Tests.** `tm-role-details`, `tm-email-body`, `AdminEndpointsTests` (2) and `SupportRequestTests` (1).

### PC-F347: the session flows test that failed with a slow drafts chunk

**The cause, proven.** With the drafts import slowed by 2.5 s the test failed every time, and only then. The page under test
counts as visited after two seconds, so the visit's `nav.recent` waits, unsent, among the preferences. Asking for the
tab's drafts flushes them, the flush sends `users/me/preferences/set`, and the tab truly answers dirty and busy. The product
is right (specs 0024 §8.4 and 0025 §8); the test had let two seconds pass by loading the chunk after the page opened.

**The fix.** The test loads the chunk before it opens the page. It passes with the import slowed by 2.5 s. No timeout was
raised and no retry added.

### PC-F331: a chunk that arrives after the user left

Each place was judged:

| Place | Verdict |
|---|---|
| The report's export | Guarded in the export's own chunk, so `/reports` pays nothing. Leaving cancels an export, so none starts. |
| The table's drill | Guarded in the drill's chunk. A late drill took the user off the page they had gone to. |
| The parameter bar's drawer, the child files' preview, the dashboard editor's three dialogs | Guarded: nothing opens over the next page. |
| Cancel on a page with a `cancelUrl`, such as a studio | Guarded. A late Cancel took the user back. |
| The leave guard, the record actions, the action run, the controller's `#present` | One helper, `tmPresentError`. It still shows the error after the page is gone, on the app's injector; only a torn-down app shows nothing. |
| The save chunk's load in the controller (old line 1175) | **Skipped.** The page is busy while Save loads, and a busy page refuses navigation, so it cannot be left; and a guard there could drop the user's save in silence. |

`tm-details-frame.ts` `#showError` also reads the injector after a lazy import with no check that the page is still there. It
was not in the list, opens nothing over another page, and was left alone; `/details` has no byte to spare for it.

**Tests**, one for each kind: `tm-details-present` (2), `tm-details-hatch`, `tm-child-files`, `tm-report-export` (2),
`tm-report-summary-drill`, `tm-report-host-page` and `tm-dashboard-editor`. `tm-details-actions` now waits for the presenter
before the same assertion, since the action's answer no longer waits for the presenter's chunk.

### PC-F350: the report page's test

The 422 test, Reset, the summary below sm and "Fill in" read an element before the parameter bar's chunk had drawn it. They
now wait for it through one helper, `rendered`, and assert as before. With that chunk slowed by 2.5 s the old file fails on
the 422 test and the new one passes.

### Deviations and names chosen

- **`TmImage.editedSrc`** is a new public input, `string | null`.
- **A failed upload that waits for Try again** also makes the record dirty. The ruling names an upload that runs; the
  picture is as unsaved.
- **The two seconds also count from the page's own load**, not only from a return.
- **The focus and press rules sit in the shared directive**, so the bell's panel and the home lists have them too. The bell's
  hold on arrivals was not extended to the tray.
- **The line over the role members** shows only with at least one member listed. The empty list has its own text.
- **An export pressed just before leaving starts nothing**, in the background either.
- **The email preview's line** ends with a full stop, as every line there does.

### Spec sentences to complete

| Spec | Sentence |
|---|---|
| 0005 §7.1 | Add `editedSrc?: string \| null`: the `src` a host stored the last edit under; for it the pick and its fit stay. |
| 0031 §4.2, §8.1 and Decision 3 | "`dirty` is `model() !== base`" becomes: or while a picked file uploads, or its upload failed and waits for a retry. |
| 0031 §11.1 | The draft is written on a change of `model` that differs from the base, not whenever the record is dirty. |
| 0032 §10.2 item 3 | The line is "Remote content isn't loaded in this preview."; a link with no target opens a new tab. |
| 0011 (line 1869) | The support-request reads are "the list, one request by its number, a request's dump and its screenshot". |
| 0028 §6.2 | Say that a click whose press began on another row, or outside the list, opens nothing, in every roving list. |
| 0024 (line 1598) and 0025 (line 697) | `dirty` in the drafts answer is `TmDrafts.dirtyCount`, or 1 when there is no draft but the page or an open dialog says it is dirty. |
| 0024 §7.8 step 7.2 | The two seconds also count from the page's load. |

### Tests seen failing first

- **PC-F344 and PC-F345**, with the rules switched off: 15 tests failed (`ɵheld` out of `dirty`, `editedSrc` unbound, the
  zone's fresh wait off, the tray as it was).
- **PC-F346**: with the partial texts and the email line switched back, their tests failed; with the route
  removed, the 2 `AdminEndpointsTests` failed.
- **PC-F347 and PC-F331**, with the old order and every guard out: each new test failed, and no other.
- **PC-F350**: above.
- The files switched off were put back and checked against their copies.

### Sizes, KB gzip

| Measure | Before | After | Limit |
|---|---|---|---|
| `@tellma/core` | 58.07 | 58.07 | 58, over at the base too |
| zone check chunk | 2.44 | 2.48 | 2.5 |
| `/details` | 30.37 | 30.36 | 30.5 |
| `/details`, save chunk | 6.78 | 6.78 | 7 |
| `/details`, draft chunk | 2.92 | 2.92 | 3 |
| `/details`, actions, action run and child files chunks | 4.67, 1.75, 3.80 | 4.64, 1.74, 3.83 | 5, 2, 4 |
| `/reports` | 20.46 | 20.46 | 20.5 |
| `/reports`, export, drill and parameter bar chunks | 0.96, 2.11, 2.35 | 0.97, 2.13, 2.38 | 1, 2.5, 2.5 |
| `/dashboards`, editor and settings chunks | 12.19, 6.20 | 12.16, 6.19 | 12.2, 6.2 |
| `/admin`, role members chunk | 3.95 | 3.98 | 4 |
| `/attention-rows` | 7.30 | 7.49 | 7.5 |
| `/drafts` | 1.38 | 1.46 | 1.5 |
| `/entity-editing` | 13.38 | 13.42 | 13.5 |
| `/uploads` | 1.30 | 1.31 | 1.5 |
| `@tellma/core-ui/image` | 9.29 | 9.32 | 9.34 |
| `@tellma/locale-ar/admin-strings` | 5.29 | 5.34 | 5.5 |
| Acme `initialJs` | not measured | 244.07 | warns at 244 |
| Acme `searchRoute`, `detailsRoute`, first frame | not measured | 121.78, 94.11, 56.49 | 122, 94.5, 56.5 |

No limit was raised. Every other entry in `size:check` is within its limit and moved by 0.01 KB at most, but for the role
permissions chunk (8.57 to 8.62 of 9, the new strings).
**`initialJs` warns** by 0.07 KB. The batch puts nothing in the first load: the only `@tellma/core` code it changes is the
zone check's lazy chunk, and no first-load file holds the roving rows. The base's own growth of the primary is what the
other batch takes back. The dashboard settings chunk sat on its limit, and one byte of another chunk's hashed name took it over, so two
needless null checks went. **The zone check, `/attention-rows` and the image entry have next to nothing left.**

### Checks

| Check | Result |
|---|---|
| `Tellma.slnx` build | Build succeeded, 0 warnings |
| `dotnet format --verify-no-changes`, the four C# files | Clean |
| Unit, in full: `Tellma.Core.AspNetCore.Tests` | 1,220 passed |
| Integration, on a container: `SupportRequestTests` | 18 passed |
| `lint`, `typecheck`, `typecheck:emitted`, `build` | Clean |
| `size:check` | `@tellma/core` alone is over, as at the base |
| `api:check` | Two goldens changed and approved: `core-ui.image` and `core.entity-editing` |
| `lint:test`, with the boot template's limit | 624 passed |
| Client unit, in full: core | 5,257 passed, 1 failed; see below |
| Client unit, in full: core-ui, its CSP run, locale-ar, the Acme client | 2,904, 4, 13 and 42 passed |
| Acme lint; the browser suite's lint and typecheck | Clean |
| Acme Release publish | 0 errors, the `initialJs` warning above |
| Browser, Chromium, en and ar, on a container: `attention-keyboard`, `device-zone`, `search-geometry`, `multi-tab`, `signature-geometry`, `session`, `responsive` | 86 passed at the first run |
| Browser, more specs over the shared code: `attention-panels`, `details-draft`, `dashboard-keyboard`, `dashboard-journeys`, `roles`, `outgoing-emails`, and the ReadOnly timing flow | 28 passed, 7 failed under load; the 7 passed when run again |

- **The failure of the full core run** is the first test of `tm-report-studio.spec.ts`, which waits 4 s for the studio's cold
  chunks. It failed twice while the machine was at full load and passed with its file alone (55 passed). Nothing it loads
  changed here. It has the shape of PC-F350 and may deserve the same care.
- **`SupportRequestTests`** once failed an existing test on its 5 s tolerance for a time stamp, under load; the class passed
  whole when run again.
- **The 7 browser failures** were waits that ran out while the API check and three other agents had the machine: the service worker's
  cache (5, all of `outgoing-emails` in Arabic), the share dialog's 5 s, and the timing flow's own 240 s. With two
  workers all passed, the timing flow within its 30 s.
- **Not run:** the full gate, Firefox and WebKit, and the other integration suites.

### What to examine hardest

1. **`tm-roving-rows.ts`.** The focus it gives back: a user who leaves the list by a click on something that takes no focus, by
   closing the panel, or by a screen reader, must not be pulled back. The click it drops: a press on a row's inner button, a
   press that began outside the list, and a row redrawn in place under the pointer.
2. **`dirty` with an upload.** Everything that reads it: the leave guard, the badge, the reload safety, a refresh's
   conflict check, and Save while an upload runs or has failed.
3. **`TmImage` with `editedSrc`.** An image replaced, cropped again, deleted, and the record saved or cancelled between.
4. **`TmZoneCheck.#quiet`.** That it can neither ask in a hidden tab nor wait for ever while holding the `zone-prompt` lock.
5. **The simplifications that paid for the bytes**: `enroll` in `tm-details-record.ts`, `scrollTo` and `#gone` in
   `tm-details-controller.ts`, the draft writer's condition, `widgetRows` and `#load` in `tm-dashboard-editor.ts`, and
   `tm-role-members.ts`, whose texts now go through one method.

## Review 1

### Findings

Read, not run: no build or test was run, and every scenario below comes from reading the code. Paths are under
`client/projects/core/tellma-core/` unless they start at the repo's root. Counts: 0 blocking, 1 major, 7 minor.

#### Major

**R1-1. A row that moves still loses focus once the user has left the list and come back.**
`attention-rows/src/tm-roving-rows.ts:135-153, 181-185`.
`unfocused()` sets `#left` to true when focus leaves, and nothing sets it back when focus returns: `focused()` sets `#stop`
and `#focus` only. `#sync()` gives focus back only while `#left` is false.
*Scenario:* the user tabs from a tray row to "See all" and back with Shift+Tab. A copy lands and moves the row. The browser
drops the focus, `#left` is still true, and focus is lost to the page, which is the fault PC-F345 fixes. The same follows a
control that refused focus once (line 185). A move by the browser itself inside the list (Tab, or a click on another row)
may do it too, since its microtask can run while the page's body is the active element. An arrow key hides the fault, as its
`focus()` call runs in script and the microtask then reads the new control. The unit test (`tm-roving-rows.spec.ts:165-177`)
leaves the list but never returns.
*Fix:* `this.#left = false` in `focused()`, beside `#focus`. Add a case that leaves, returns to the row, moves it, and expects
the focus on it.

#### Minor

**R1-2. A press that began outside the list still opens a row.** `attention-rows/src/tm-roving-rows.ts:74-87`.
`pointerdown` is heard on the list alone, and a null `#pressed` lets the click through.
*Scenario:* a finger goes down on the panel's "See all" or on the space under a short list, a copy adds a row there, and the
finger lifts. `#pressed` is null, so the new row opens. It is the ruled fault with another starting point.
*Fix:* hear `pointerdown` on the document in capture (removed on destroy), and record "outside the list" apart from "no
press". Drop the click for the first and keep it for the second. Otherwise record the limit under Deviations.

**R1-3. A press that ends in a scroll is remembered.** `attention-rows/src/tm-roving-rows.ts:74-87`.
Only a click clears `#pressed`. A touch scroll ends in `pointercancel` with no click, so the row stays recorded. The next
real press overwrites it, so touch and mouse are safe. A later click that counts a press (`detail` above 0) but comes with no
`pointerdown` is dropped on any other row. Some assistive technologies may send such a click; this was not run.
*Fix:* clear `#pressed` on `pointercancel`, on the same target as the `pointerdown`.

**R1-4. The public doc comment of `dirty` is now wrong.** `details/src/tm-details-context.ts:156`.
It says "Whether the working copy differs from the base: an edit wrote to it." Since PC-F344 it is also true while a picked
file uploads or waits for a retry, with `model` equal to the base. A layout's author who reads it would assume a dirty record
has a changed model. *Fix:* say so in the comment.

**R1-5. Signing out drops a held pick without asking.** `src/session/tm-session-flows.ts:592-598`.
`#answer` counts the drafts and `writesInFlight`. A held pick writes no draft, and `TmHttpApi.upload` is not counted as a
write (`src/api/tm-http-api.ts:359`).
*Scenario:* a signature's upload fails and the page shows "Unsaved changes". The user signs out from the menu, no question is
asked, and the pick is gone. Cancel and the leave guard both ask now, so sign-out is the one way out that does not. It was so
before this change, but the badge now contradicts it.
*Fix:* count a dirty page context in the answer, as `tmReloadSafety` does, or record it as accepted for the owner.

**R1-6. The studio spec's first test stays flaky.** `report-studio/src/tm-report-studio.spec.ts:148-157, 332`.
`open()` waits for the definition, the checks and the action bar for 4 s each, and the first test pays for the first fetch of
every chunk behind them. The checks also wait for the browser to be idle (`tm-report-studio.ts:161`), which a loaded runner
delays.
*What it should wait for:* the chunks first, with no 4 s limit, and only then the rendered state. In a `beforeAll` with its
own generous timeout, import the modules the page defers: `./tm-studio-definition`, `./tm-studio-preview`,
`./tm-studio-checks`, and what the details frame loads for its action bar. The three waits then measure rendering alone.
Raising `TM_WAIT_DEADLINE_MS` is not the fix: it must stay under the 5 s test timeout. If the idle wait still fails under
load, answer `requestIdleCallback` at once in this spec, as the third test already replaces it.

**R1-7. A spec sentence is missing from "Spec sentences to complete".**
`docs/specs/0011-distribution-host-and-multitenancy.md:1869` lists the support-request reads as "the list, a request's dump
and its screenshot". PC-F346 adds the read of one request. *Fix:* add a row for 0011 to the table.

**R1-8. [CI fixes] The new wait on the hub lock has the short default limit.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/session-sign-out.spec.ts:372` (at 777de0352).
`expect.poll(... waiting).toBe(1)` passes no timeout, so Chromium gives it 5 s. The second tab asks for the lock only after
its first page has rendered and its leader chunk has loaded, and the wait for the connection two lines below gets
`HUB_CONNECT_MS` (30 s) for the same kind of work. On a slow runner the fix for one race can fail as another.
*Fix:* pass `{ timeout: HUB_CONNECT_MS }`.

#### Examined and found sound

- **PC-F344.** No reader of `dirty` stays dirty for ever or in view mode, and no draft is lost or written for a pick alone.
  Save, Cancel and the leave guard clear the held uploads. `editedSrc` holds over a delete, a reset, a second pick, a new fit
  and a new server copy. Cancel removes the editor, so a discarded pick does not stay on screen.
- **PC-F345.** The time-zone prompt waits again after each return, never asks in a hidden tab, and lets its lock go.
- **PC-F346.** The new route has the list's group, policy, tenant rules, `no-store` and audit. An unknown request and another
  tenant's give the same 404. The partial-members text also covers a reader who sees only their own row.
- **PC-F331.** No guard drops something wanted or hides an error. The one line left out is justified: a busy page refuses to
  be left.
- **The size changes** in `tm-role-members.ts`, `tm-dashboard-editor.ts` and the details controller keep their behaviour.
- **[CI fixes]** PC-F352 covers the case that matters. The string packs are fetched as JSON, not as modules, so losing one
  shows the boot page as before. PC-F358 is right.

### Responses

- **R1-1. Fixed.** Focus that returns to a control clears the note that the user left. The new test leaves, returns, moves the
  row and expects the focus on it; it failed first, with the focus on the page's body.
- **R1-2. Fixed.** Presses and clicks are heard on the whole document, in capture, until the list goes. A click on a row whose
  press began outside the list is dropped. So is one whose press began before the list was drawn, of which the list hears
  only the release. A press that was clicked elsewhere is over. Test seen to fail first.
- **R1-3. Fixed.** `pointercancel`, which ends a press that turned into a scroll, forgets the press. A click that comes with no
  press at all is taken by the row under it: there was no time for anything to move. Test seen to fail first.
  One limit stays: a press outside that ends with no click, such as a drag of the mouse, is remembered, so one later click
  that counts a press but sends none is dropped. The click after it is taken.
- **R1-4. Fixed.** The comment now says what `dirty` holds, and that `model` may equal the base. The API
  golden holds no comments, so it did not change.
- **R1-5. Fixed, with no byte in `@tellma/core`'s main entry or in the session flows.** The sign-out already asks the drafts
  service through a face the service registers. `TmDrafts` now registers one that answers 1 when it holds no draft but the
  current page context or an open dialog's says `dirty: true`. A details page always loads `TmDrafts`, so it always answers.
  `dirtyCount` itself is unchanged, and only the declared type's comment changed in the main entry. The question counts
  tabs, not drafts, so 1 is enough. Dashboards and the report studio publish the same `dirty`, so they are covered too. Tests: the
  answer to a drafts query (a dialog, then a page), and the signature that still uploads; both failed first.
- **R1-6. Fixed.** A `beforeAll` with a 60 s limit opens the studio once and waits for the panel, the preview, the checks and the
  action bar, so every chunk is loaded. The imports alone were not enough: the shell's and the details frame's chunks still
  loaded in the first test, and the lint rule on entry points forbids importing the frame's from there. No wait and no
  assertion changed.
- **R1-7. Fixed.** The row for 0011 is in the table, with one for the drafts answer of R1-5.
- **R1-8.** Fixed by the orchestrator on the integration branch.

**Sizes after these fixes**, in bytes: `/attention-rows` 7,671 of 7,680, so it has 9 bytes left; `/drafts` 1,497 of 1,536; `/details` 31,085,
as before; `@tellma/core` 58.07 KB, as before. The rows' new listeners were paid for by two shared helpers in `tm-roving-rows.ts` and three needless
checks removed there (a focused element is always in the document, `contains(null)` is false, and an unchanged place may be
written again); no limit was raised.

**Checks after these fixes:** the nine specs around the change (291 passed), `lint`, `typecheck`, `typecheck:emitted`, `build`,
`lint:test` (624 passed) and `api:check` (no golden changed) are clean; `size:check` has `@tellma/core` alone over, as at the base; the
Acme Release publish has only the `initialJs` warning (244.06 KB); `attention-keyboard` in Chromium, en and ar, on a container: 6 passed.
Not run: the full client suites again, the other browser specs, Firefox and WebKit, and the .NET suites, as no C# changed.

## Merge of the integration branch (c1ef516cf)

Six files conflicted; the rest merged by text.

- **`dirty` counts all three**: a working copy that differs from the base, a cell a grid still holds, and a picked file not stored
  yet. The comments of the record and the context, and the README, say so.
- **The draft writer does not read `dirty`.** It writes while the copy differs from the base or a grid holds a cell, and clears the
  draft it wrote once neither is so. A picked file alone writes no draft and keeps none alive. A new test in
  `tm-details-save-cells.spec.ts` holds a cell and an upload at once, and lets them go one after the other.
- **A draft that could not be opened** keeps the other branch's mark and notice, behind this branch's `#gone` check.
- **"Discard changes?" from the dialogs' chunk**: the tests here that press Cancel already waited for the question.
- **The signature**: `uploadedSrc` and the other branch's shared text for a file too large sit side by side in the value editor.
- **`session-sign-out.spec.ts`** is the other branch's version, with the hub-lock wait of R1-8.
- **The drafts answer of R1-5** now also covers a held cell, through the page context's `dirty`, before its draft is written.

**Sizes, no limit raised:** `@tellma/core` 57.92 of 58; `/details` 30.45 of 30.5 (31,178 B), its draft chunk 2.01 of 2.5 and save chunk 6.98
of 7; `/attention-rows` 7.49 of 7.5; `/drafts` 1.46 of 1.5; grid-engine 15.01 of 15.04. Acme: `initialJs` 243.87, so its warning is gone,
`searchRoute` 121.83 of 122, `detailsRoute` 86.17 of 94.5, first frame 56.36 of 56.5.

**Checks on the merged tree:** `build`, `size:check`, `lint`, `typecheck`, `typecheck:emitted`, `api:check`, `lint:test` (624 passed), the
browser suite's lint and typecheck, the solution build (0 warnings) and the Acme Release publish are clean. .NET:
`Tellma.Core.AspNetCore.Tests` 1,220, `Tellma.Core.Tests` 7,966, `Tellma.Core.Abstractions.Tests` 1,093 and `Tellma.Core.Testing.Tests` 182
passed. Browser, Chromium, en and ar, on a container: `attention-keyboard`, `attention-panels`, `signature-geometry`, `details-cells`,
`details-draft`, `session`, `session-sign-out` and `device-zone`, 64 passed at the first run.
- **The full core client run**: 5,304 passed, 15 failed in 10 files, on waits and time limits with the machine at full load. Each of the
  10 files then passed whole when run alone.
- **`SupportRequestTests`** failed one existing test on its 5 s tolerance for a time stamp (17 of 18 passed), as before; run again, all 18 passed.
- **Not run on the merged tree:** the core-ui, locale-ar and Acme client suites, the other browser specs, Firefox and WebKit, the
  identity server's tests and the other integration suites.
