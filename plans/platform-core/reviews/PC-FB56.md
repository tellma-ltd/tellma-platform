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
pointer's click on another row than the one pressed does nothing. A click by a key, an assistive technology or code is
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
| 0028 §6.2 | Say that a touch released on another row than the one pressed opens nothing, in every roving list. |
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
| `/attention-rows` | 7.30 | 7.45 | 7.5 |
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

### Responses
