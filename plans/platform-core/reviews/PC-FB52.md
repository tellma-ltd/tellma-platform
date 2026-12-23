# PC-FB52: No lost work

## Implementer notes

PC-FB52 is a fix batch of four items, built in the order **PC-F333** (#132), **PC-F334** (#130, #73 items 4
and 5), **PC-F335** (#68) and **PC-F328** (#110), a commit each. Base a5b0e1b01. No item was dropped. No
migration and no `docs/` file changed. ARCHITECTURE.md needed no change.

### PC-F333: never offer a retry when a save's outcome is unknown

**The defect.** A write whose commit nothing could prove answered 503 `dependency-unavailable` with
`Retry-After`, the same as a write that never ran. The page offered Try again, which could save twice.

**The server.** `DataAccessTranslation.Unproven` answers an ambiguous commit whose probe said nothing with the
same exception under the new code `commit-unknown`, which carries no wait (`ProblemMapper`). A commit the
probe ruled out stays `dependency-unavailable`, worth a retry. Save, action, delete and enlisted writes use it.

**The client.** One verdict, `ɵtmSaveMayHaveCommitted` in `/error-paths`, is read by the details page's save
and by the error presenter, so they cannot disagree. A lost answer, an unreadable one, a gateway's page and a
5xx whose code proves nothing are open; a 4xx the server worded and the codes for work it never wrote are
not. An open save offers Close alone and points to the record, or for a create to the entity's list. The
draft keeps its "write in flight" mark, so the notice after a reload still says so. Actions and deletes get
the honest part only: no retry for the new code, and the server's words. An Excel import writes records, so it
follows the save's rule (R1-2).

### PC-F334: never reload over unsaved work when a module fails to load

**The defect.** Try again after a failed module reloaded the document whatever was open. The picker's modal
never reloaded and said nothing useful.

**The fix.** `tmReloadSafety` (`src/app/tm-chunk-error.ts`) answers `safe`, `unsafe` or `unknown` from the
writes in flight, the page and dialog contexts, and each open modal's own word. `TmChunkRecovery`,
`tmRetryInPlace`, the lazy picker page and the search picker all use it. Only `safe` reloads. Otherwise the
view stays and says why, in English and Arabic: a sticky toast on a page, and in place beside Close in the
picker's modal, where the text follows a switch of language. Offline, it never reloads and announces
"You're offline".

**Dialogs say whether they hold input** through `TmModalRef.unsaved`, or the second argument of an action
dialog's `guard`. These do: the generated action form, share, manage pins, credentials (a secret not copied),
user preferences, the reports parameter drawer (changes held before Apply), support, the record picker, the
search picker (a changed multi-selection), and the dialogs and panels that take no input. These say nothing,
so they block a reload, as the ruling allows: the dashboard gallery, widget and settings dialogs, search's
columns and filters drawers, the import, invite and transfer dialogs, the zone prompt, the session-ended
dialog, a distribution's slot panels and the launcher sheet.

**Offline wording.** "We'll keep trying" shows only where the page reads again by itself, which is search.
Everywhere else says "Check your connection, then try again."

### PC-F335: spread out the retries of a rate-limited read

`tm-http-api.ts` follows the owner's table: 1 s ± 25 % without a valid `Retry-After`; the wait named plus up
to 25 %, 10 s at most in all; no automatic retry over 10 s. Two retries at most, cancellation, telemetry and
the rule for writes are unchanged.

### PC-F328: the Edit press that did nothing

**The cause, seen in the real app.** My settings' Profile follows the stored `me` document. When that document
moves, as it does several times in the seconds after a load, the page reads it again quietly. The read made
the page's status `loading` for a moment, and that disabled Edit. A browser sends no click for a press on a
disabled button, so nothing ran and no telemetry was written. A probe against the built app logged the
button's changes beside the pointer's events. In the lost round:

| ms | event |
|---|---|
| 607 | Edit gains `disabled` |
| 610 | `pointerdown` on Edit, whose markup carries `disabled=""` |
| 612 | `pointerup`; no `mousedown` and no `click` |
| 615 | Edit loses `disabled` |

Before the fix, 1 of 60 rounds lost its press. A run at a 4 times slower CPU lost one too, in its third round,
and then ended early on the probe's own wait. How often Edit was disabled a second time was not counted then; it
was in the lost round and in one of the two others printed. My settings shows it because it is the page that
follows a stored document.

**The fix.** A quiet read keeps Edit enabled, as the package's README already said ("reads with neither").
A press during one waits for it, with the button's pending state, and edits the record it brings, so the
edit starts from the fresh stamp. A press whose read fails, or whose page or record has gone, is dropped. A
loud read (Refresh, a step) still disables Edit, as spec 0031 §3.2 says. No test's wait or retry was changed.
On the fixed code the probe ran 240 rounds, in both languages, at full speed and at a 3 times slower CPU: no press
was lost, and Edit was never disabled a second time.

### Deviations and names chosen

- **`commit-unknown`** is made by `DependencyUnavailableException.CommitUnknown` and read by `IsCommitUnknown`.
  Specs 0015, 0016 and 0024 already name the code, the 503 and the missing `Retry-After`.
- **A 5xx whose code the client does not know** counts as unknown for a save. So does an unreadable answer.
- **`TmErrorContext`** gained `create` (names the list instead of the record) and `rereads` (allows "We'll keep
  trying"). Both are optional.
- **`TmModalConfig.unsaved` and `TmModalRef.unsaved`** are where a dialog says whether it holds input, and
  `guard(check, unsaved?)` is the same for an action dialog. Leaving it out means unknown.
- **The refusal's text**, `tm.errors.reloadBlocked`: "This needs a reload, which could lose unsaved work. Save your
  changes and close any open dialogs, then try again." On a page it is a sticky toast. A toast keeps the
  language it was raised in, as every toast does.
- **The user preferences dialog** has a retry of its own, which loads the preferences again in place.
- **An attention verb and a preference that saves itself** keep Try again. Each writes an absolute value, so sending
  it twice changes nothing.
- **A background job whose action ends `commit-unknown`** is still retried by the worker. Spec 0020 owns that rule
  and this batch did not change it.
- **The client-outdated notice's Reload** did not change: it is a press on Reload, not a Try again.

### Spec sentences to complete

| Spec | Sentence |
|---|---|
| 0015 §14.1 | List the `CommitUnknown` factory and the `IsCommitUnknown` flag on `DependencyUnavailableException`. |
| 0024 §11 | `TmErrorContext`: add `create` and `rereads`. Give the text of `reloadBlocked`, and say that a page shows it as a sticky toast and the picker's modal in place. |
| 0024 §4.4 | Name `unsaved` on the modal's configuration and reference as the way a dialog says whether it holds input. |
| 0031 §3.2 | "`loading` over a held record: Edit disabled" holds for a loud read. During a quiet refresh Edit stays enabled, and a press starts the edit once the read lands. |
| 0031 §8.6 | `guard(check)` becomes `guard(check, unsaved?)`. |
| 0024 §4.4 | Say that a failed navigation's Try again asks the same check as every other, and that a page says it holds input with `dirty: true` in its context's `state` or with a `form`. |
| 0030 §13.3 | An import that may have gone through closes the dialog, marks the page stale and reads it again, and the error says to check the entity's list. |
| 0026 §9.3 | `settings`: `dirty` is true on My settings' Language & region while a refused choice waits for Try again. |

### Tests seen failing first

- **Server.** With the two rules switched off, 7 tests failed: 5 in `Tellma.Core.Tests` and 2 in
  `Tellma.Core.AspNetCore.Tests`. With them back, the same classes pass (280 and 113).
- **Client, PC-F333, PC-F334 and PC-F335.** With the rules switched off, 61 tests failed in 18 spec files.
- **PC-F328.** The 4 new tests failed on the code before the fix.
- **The picker's text in the other language** failed as first built: the reason stayed in English after a
  switch. The test caught it and the code was fixed.
- **Existing tests changed because the ruling reverses them:** the presenter's 5xx dialog now asks as an action, the
  restore spec's failure is `dependency-unavailable`, and the save spec's table lists the open outcomes. In the
  browser, `keyboard-errors.spec.ts` expected Try again after a 500 on a save. It now expects it after a
  `dependency-unavailable`, and Close alone after the 500. Two waits
  in the HTTP client's spec pin the random part to its least, so their exact numbers still hold.

### Sizes, KB gzip

| Measure | Before | After | Limit |
|---|---|---|---|
| Acme `initialJs` | 243.82 | 243.87 | warns at 244 |
| Acme `searchRoute` | 121.79 | 121.76 | 122 |
| Acme `detailsRoute` | 93.97 | 94.10 | 94.5 |
| Acme first frame | 56.26 | 56.34 | 56.5 |
| `@tellma/core` | 57.82 | 57.85 | 58 |
| `/details` | 30.24 | 30.35 | 30.5 |
| `/details`, save chunk | 6.77 | 6.77 | 7 |
| `/errors` | 6.33 | 6.49 | 6.5 |
| `/error-paths` | 0.54 | 0.73 | 1 |
| `/entity`, action dialog chunk | 4.24 | 4.24 | 4.25 |
| `/entity-editing` | 13.33 | 13.38 | 13.5 |
| `/reports` | 20.46 | 20.46 | 20.5 |
| `/search` | 32.18 | 32.17 | 32.5 |
| `/admin` | 32.10 | 32.09 | 32.5 |
| `/support` | 14.90 | 14.94 | 15 |
| `/sharing`, dialog body chunk | 8.26 | 8.26 | 8.3 |
| `@tellma/locale-ar/platform-strings` | 3.93 | 4.00 | 4 |
| Boot script template | not touched | not touched | 3.15 |

No limit was raised. **`/errors`, the action dialog and the Arabic platform strings have nothing left**, so a batch that
adds a word there has to win it back first.

### Checks

| Check | Result |
|---|---|
| `Tellma.slnx` build | Build succeeded, 0 warnings |
| `dotnet format --verify-no-changes`, this batch's C# files | Clean |
| Unit, in full: Core, Core.Abstractions, Core.AspNetCore, Core.Mcp, Acme.Web | 7,901 (2 skipped), 1,091, 1,167, 176 and 81 passed |
| Integration, on a container: `SavePersistTests`, `UserIdentityActionTests`, `AdministratorGuardTests`, `MembershipGuardTests` | 85 passed |
| `lint`, `typecheck`, `typecheck:emitted`, `build`, `size:check`, `api:check` | Clean |
| `lint:test`, with the boot template's limit | 622 passed; 2 timed out at 5 s under load and passed alone (files not touched here) |
| Client unit, in full: core | 5,171 passed, 7 failed; see below |
| Client unit, in full: core-ui, core-testing, locale-ar, the Acme client | 2,901, 95, 13 and 42 passed |
| Acme Release build | Within every budget |
| Browser, en and ar | All pass, some on a second run; see below |

- **The 7 failures of the full core run.** One was the picker's text above, a real defect, now fixed. The other six, in
  `tm-report-parameter-field`, `tm-tenant-shell` and `tm-manage-pins-dialog`, passed when their files ran again. The
  full run was not repeated after the fix; the specs of the files it touched were (146 passed).
- **Browser specs run once or more**, in Chromium: `chunk-retry`, `recovery-reload`, `my-settings`, `signature-geometry`,
  `details-save`, `details-draft`, `details-reload`, `details-feedback`, `details-axe`, `support-dialog`, `support-axe`,
  `keyboard-errors`, `language-errors`, `entity-picker`, `search-feedback`, `prefs-apply` and
  `attention-settings`. The first run had 8
  failures. Four were tests to correct, two each in English and Arabic: the 500 on a save above, and the new test in
  `chunk-retry`, which waited for a service worker its file blocks. The other four were waits that ran out while the
  machine was at full load, and passed on the second run (52 of 52).
- **The 40 repeats of PC-F328**, with a CPU burner beside them, no retries. "A calendar switched from the session menu…":
  40 of 40 in each language, one at a time, since its file's flows share a user. "Edits on a user's Signature tab and
  on My settings…": no press was lost, with 42 to 44 passes at each of the 3 widths in each language, over two runs.
  In the first of them 41 more tests stopped at the upload of the signature, with a 422: each test stages two files
  and a user may have 200 staged (`MaxStagedPerUser`). Fewer than 100 repeats of it per user stay under that.
- **Not run:** the full gate, Firefox and WebKit, and the integration suites other than the four classes above.

### What to examine hardest

1. **`NOTHING_COMMITTED` in `tm-save-outcome.ts`.** Each code listed there offers Try again on a save. A code that the
   server could ever send after a commit would bring the double save back.
2. **`tmReloadSafety`.** It trusts each dialog's own word. A dialog that wrongly says it holds nothing loses input.
3. **`ɵpressEdit`.** It waits for the running read. Look at a page closed, a record stepped away from, and a second press
   while it waits.
4. **The bounds of the 429 waits**, and that a `Retry-After` over 10 s is never retried.
5. **`tm-details-save.ts`**, where PC-FB53 adds a gate. This batch changed the imports, `present`, and the two places
   that read an outcome.

## Review 1

### Findings

Range a5b0e1b01...ef90310ef, by reading only (D-424): no build and no test was run. **0 blocking, 2 major, 7 minor**, and
one question for the owner. Paths under `client/projects/core/tellma-core` are given from that folder.

**R1-1 (major). A failed navigation's Try again still loads a new document without asking whether work would be lost.**
`src/app/tm-app.ts:86-89`, `TmNavigationFailure.retry()`, calls `location.assign` at once. It is the root's Try again
after a module that failed to load, so it is one of the paths of #73 item 4 and spec 0024 §4.4 ("every Try again that
reloads"). The template at line 102 says that the routed page stays below the view.
- *Failure.* A link's page chunk fails and the `offline` view shows above the page, which can still be used. The user goes
  on typing, opens a dialog, or starts a save, then presses Try again. The document goes, with the dialog's input. Leaving
  asked once, before the chunk was fetched, and never again: `location.assign` runs no router guard.
- *Offline.* The press neither keeps the view nor announces "You're offline". It navigates.
- The package README now says "No reload that follows a module's failure, the user's Try again or the one at startup, may
  lose work. One check decides for all of them". That is not true here. `tm-app.spec.ts:149-157` pins the unconditional
  assign.
- *Fix.* Send it through `tmRetryInPlace`, with a way to name the address: for example an optional last argument that runs
  in place of `location.reload()`. `ɵfailed` must keep `failure.error`. Add tests with a dirty page, a dialog that does not
  say, and offline. This lands in `@tellma/core` (57.85 of 58) and in the first frame (56.34 of 56.5). It should fit in
  under 0.1 KB, but only `size:check` can tell. If not, the bytes can come from the `say === false` and `say` branches of
  `tmRetryInPlace`, which could become one callback.

**R1-2 (major). An Excel import whose outcome is unknown tells the user to try again, and offers Import again.**
`search/src/tm-import-dialog.ts:736-748`. `#failed` presents an import's failed write as `kind: 'action'` and returns to
the check step, where Import is one press away with the same file and choices.
- *Failure.* An import is the longest write the app sends (the long timeout of spec 0016 §8.3), so it is the write a
  gateway is most likely to cut off. A gateway's 502 or 504, a 500 `internal` or an unreadable 200 reaches the `server` row:
  "Something went wrong. {displayName} couldn't finish this. Try again." If the import had committed, a second press in
  Insert mode adds every row of the file again. A bare 503 reads as "busy" in the same way.
- `commit-unknown` and `outcome-unknown` have honest words, but the dialog still stays ready to send.
- An import writes records through the save pipeline, so I read #132 as covering it. The notes' "Actions and deletes get
  the honest part only" does not mention imports.
- *Fix.* When `imported` is true, present with `{ kind: 'save', create: true, entity }`. That gives the unknown outcome its
  title, "Check the {entities} list" and Close alone, and changes no proven failure, as no `retry` is passed. Better still,
  close the dialog when `ɵtmSaveMayHaveCommitted(error)`, as it already does for `committed-result-lost`. Add a test with
  `unexpected-response` and one with `commit-unknown`. The first form adds a few bytes to the import dialog's own lazy
  chunk and nothing to `/errors`.
- *For the orchestrator.* Entity actions meet the same "couldn't finish this. Try again." on a gateway's 5xx. Spec 0024
  §10.6 and §11 word them so, and #132 leaves actions open, so I do not count that as a defect of this batch.

**R1-3 (minor). A settings save that provably committed can still answer `dependency-unavailable`.**
`src/core/Tellma.Core/Settings/SettingsService.Save.cs:309-317`. When the probe proves the commit, `ClosingReadsAsync` runs
a Read batch. If that batch exhausts its retries, which is likely just after a lost connection, `ApiActionInvoker.cs:86`
translates it to `dependency-unavailable` with `Retry-After`. The frame's `IsCommitted` is false, since the method commits
its own batch.
- *Failure.* `NOTHING_COMMITTED` (`error-paths/src/tm-save-outcome.ts`) takes the code as proof. The settings page clears
  the draft's mark, says the app is busy and offers Try again. The retry then conflicts with the user's own save. The stamp
  check prevents a double write, hence minor. It is the one path I found where a listed code follows a commit.
- *Fix.* In that catch block only, turn a failure of `ClosingReadsAsync` into `CommittedResultLostException`. Add a test
  with a proven commit whose closing read fails. No client bytes.

**R1-4 (minor). A waiting Edit press can start an edit while another write runs.**
`details/src/tm-details-controller.ts:1123`. `editEnabled` needs `!busy()` at the press, but `ɵpressEdit` does not ask again
after its wait, and `edit()` never does. The record's other actions stay enabled during a quiet read
(`tm-details-actions.ts:400`).
- *Failure.* Edit is pressed during a quiet read, then Deactivate or Delete before the read lands. The read lands and the
  page enters edit mode under the running write, which the rest of the page excludes.
- *Fix.* `if (!this.#destroyed && !this.#busy() && this.#record() === record)`, and a test. `/details` has 0.15 KB left.

**R1-5 (minor). A dropped Edit press is reported as done.** `details/src/tm-details-frame.ts:1004-1009`. After
`ɵpressEdit()` the action always sends `tm.details.edit` and returns `{ outcome: 'done' }`, also when the read failed or the
record went.
- *Failure.* The telemetry counts edits that never began, and an assistant that invoked the action is told that the page is
  in edit mode.
- *Fix.* Have `ɵpressEdit` return whether the edit started. If not, return `{ outcome: 'cancelled' }` and send no event.
  The two "drops a press" cases in `tm-details-host.spec.ts` can assert it. A few bytes in `/details`.

**R1-6 (minor). A page that says nothing about its input counts as clean, where a dialog that says nothing blocks.**
`src/app/tm-chunk-error.ts:54-66`. A custom page is dirty only if its context's `state` has a `dirty` member or it
publishes a `form`. `TmPageContext.state` does not say so, and the route host's default context is `state: {}`
(`src/routes/tm-route-host.ts:484`).
- *Failure.* A distribution's page guards its form as `tmLeaveGuard`'s own example shows, with
  `tmLeaveGuard({ dirty: … })`. The app then asks before a link leaves it, but a failed chunk inside the page, or a link's,
  reloads over the form with no question. No page in this repository is affected: the details page publishes `dirty`, and
  Acme's credit review holds no input.
- *Fix, smallest.* State the rule in the TSDoc of `TmPageContext.state` and of `tmLeaveGuard`, and in the README's paragraph
  on the check. That costs no bytes. Reading the leave checks from `tmReloadSafety` is more robust, but costs bytes in
  `@tellma/core`.

**R1-7 (minor). Two holders say they hold nothing while they do.**
- `reports/src/tm-report-parameter-drawer.ts:97` counts only committed values. Text typed in a field and not yet left
  (`TmReportParameterField.ɵdraft`) is not counted, so the automatic recovery reload can drop it. *Fix:* also
  `this.shownFields().some((field) => field.ɵdraft !== undefined)`. `/reports` has 0.04 KB left, so measure it. The bytes
  can come from `Object.keys(this.#held()).length > 0`, which the class writes twice.
- `admin/src/me/tm-me-hub.ts:166` publishes a constant `dirty: false` for Language & region. After a refused locale save
  the choice waits behind Try again, in memory only, and `pagehide` does not send it
  (`src/l10n/tm-locale-write.ts:588`). A recovery reload then drops it. The Notifications page counts `failed` as dirty.
  *Fix:* compute `dirty` from the locale write's `failed` state. `/admin` has 0.41 KB left.

**R1-8 (minor). The support dialog says "Couldn't send the request" when a gateway cut off the answer.**
`support/src/tm-support-dialog.ts:1040-1051`. The new branch covers `commit-unknown` alone. A 502, 504 or unreadable 200 on
the submit has no problem body and takes the `failed` heading, though the request may have gone through. The branch's own
comment says that this heading must never do that. A second send files a second request and alerts the administrators
twice.
- *Fix.* For `stage === 'submit'`, use `ɵtmSaveMayHaveCommitted(api)` for the heading. `/support` has 0.06 KB left, and one
  condition would replace two. Keeping Try again there is fine, as the wording is honest.

**R1-9 (minor, older than this batch). A create that saved can be restored with no warning after the session changes.**
`src/api/tm-http-api.ts:1024-1031`. When the session ended or changed while a write was out, its answer, a 200 included, is
discarded and the write rejects as `unauthenticated` or `cancelled`. `ɵtmSaveMayHaveCommitted` answers false for both, so
`details/src/tm-details-save.ts:299-304` clears the draft's "write in flight" mark.
- *Failure.* After sign-in the create's draft comes back without "check first", and a second Save inserts it twice.
- *Fix.* Keep the mark for these two kinds unless the status proves a refusal (`error.status` is 0 here), in the save chunk
  (6.77 of 7), not in the shared verdict. It can wait for a later batch if the orchestrator prefers.

**A background job can repeat a committed action. This needs a ruling.** Yes: a job whose action ends `commit-unknown` can
run it a second time. `JobEnding.Of` (`src/core/Tellma.Core/Jobs/JobEnding.cs:76-88`) treats only
`CommittedResultLostException` as final. `commit-unknown` falls to `Threw`, which is `Retry` with `Jobs.Internal`, as the
last row of spec 0020 §3.4 says. If the first run had committed, the action runs again.
- Spec 0020 does not name `commit-unknown`. §3.6 accepts the general risk: a handler is correct only if every step is
  idempotent or it checkpoints in the same transaction. Specs 0016 and 0024 say that `commit-unknown` is never retried,
  but they speak of routes and clients.
- **The ruling in issue 144 does not cover it.** #144 is about `PartialFailureException`, where the action is known to have
  committed. Here nobody knows.
- The question for the owner: fail such an item with its own code and no automatic retry, or leave it to §3.6's contract?
  This batch is not wrong to leave it, and its notes say so.

**Checked, with no finding.**
- *PC-F333, server.* Save, action, delete and enlisted writes all answer an unproven commit with `commit-unknown`, and a
  retry that ran out after an unknown attempt does too. `timeout` is never sent once a persist was sent. No `Retry-After`
  goes out. The MCP filter gives a model the same words. `NOTHING_COMMITTED` holds, but for R1-3.
- *PC-F333, client.* No write is retried by the API client. The picker's inline create uses the same save. Both languages
  say where to look, and a proven failure keeps Try again.
- *PC-F334.* The other dialogs that say `false` take no input worth keeping. Silent ones block. A refusal never traps the
  user: the lazy picker page says why beside Close, and elsewhere the toast is kept above the modals. The explicit Reload
  of an outdated client and the reload of a broken worker cache are other paths, and unchanged.
- *PC-F335.* The bounds match the owner's table, and the tests are deterministic at both ends, 10 s and above it.
- *PC-F328.* A second press, a page left, another record, a failed read and a record that became read-only are all handled,
  and the button shows as pending. A read that never ends stops at the client's watchdog.
- *Tests.* The changed assertions follow the rulings, and I found none that passes without its rule. Not run here.

### Responses

All nine are fixed, none is contested, and no limit was raised. Paths are as in the findings.

**R1-1. Fixed.** `retry()` goes through `tmRetryInPlace`, which takes an optional last argument that loads the document
again, here at the failed address. So the page and dialog check, the toast and the offline announcement are the shared
ones, and the README's sentence is true. Tests in `tm-app.spec.ts`: unsaved changes below the view (refused, then allowed
once they are saved), a dialog that does not say, and offline.

**R1-2. Fixed, in the better form.** When an import's write may have gone through, the dialog closes, the entity's
remembered pages turn stale, the page reads again, and the presenter gets `{ kind: 'save', create: true, entity }`: "Check
the {entities} list", with Close alone. This is the path `committed-result-lost` already took, and one condition now covers
both. A proven failure stays on the check, ready to try again. The same holds for `import/start`. Tests: a 502 page, an
unreadable 200, `commit-unknown` and a lost connection, through the real presenter, and a `dependency-unavailable` that
stays and then imports.

**R1-3. Fixed.** In that catch block only, a failure of the closing reads is logged as `CommittedResultLost` and thrown as
`CommittedResultLostException`. The names' mirror to the catalog now starts before the reads, as on the normal path, so a
failed read does not skip it either. An integration test commits, loses the response, and fails the reads. Without the rule
it gets `DependencyUnavailableException`, as the finding says.

**R1-4. Fixed** as proposed, with a test in which another write takes the page before the read lands.

**R1-5. Fixed.** `ɵpressEdit` returns whether the edit started. A dropped press answers `cancelled` and sends no event. All
the "drops a press" tests assert both, and the press that edits asserts `done` and one event.

**R1-6. Fixed in the documentation.** The TSDoc of `TmPageContext.state` and of `tmLeaveGuard` and the README's paragraph
state the rule. The leave checks were not added to `tmReloadSafety`: this round frees no bytes in `@tellma/core`, which R1-1
grows.

**R1-7. Both fixed.** The drawer also counts text a field has yet to commit. Language & region is `dirty` while the routed
tenant's own write stands failed, read as the section reads it, so another tenant's refusal does not mark it. It adds no
leave question, since only a leave guard asks one.

**R1-8. Fixed.** The shared verdict decides the heading for a submit, in place of the two conditions. The connection's
message stays with a lost connection, because it would be untrue of a gateway's page, which shows the heading and the
reference alone. A 500 `internal` now has the unconfirmed heading too, so one older assertion changed with the rule. Tests:
502, an unreadable 200, and a proven failure that keeps "Couldn't send the request".

**R1-9. Fixed here, in the save chunk.** The mark stays when a write ends with status 0 and the connection was not lost,
which is `unauthenticated` or `cancelled` with its answer discarded. Reading a declaration's `createdUrl` more shortly,
with the same result, pays for most of it, so the chunk grows by 9 bytes. The larger saving there, one walk for a
collection's own errors, is already in PC-FB53, so it is left to that batch. One side effect, accepted: the same two kinds also come from the check before a write is sent, so a save
stopped there keeps the mark, and the restored draft says to check first when nothing was sent. Telling the two apart would
need a change in `@tellma/core`. Tests: both kinds keep the mark, and a server's own 401, a write never sent and a busy
database clear it.

**Background jobs that end `commit-unknown`:** not touched.

**Seen failing first.** The settings test failed with its rule switched off. With the eight client files put back to the
last commit, 17 of the tests above failed, at least one for each of R1-1, R1-2, R1-4, R1-5 and R1-7 to R1-9. Two others
failed in that run under load, on code this round does not touch, and passed on the fixed code.

**Sizes, KB gzip.**

| Measure | Before | After | Limit |
|---|---|---|---|
| Acme `initialJs` | 243.87 | 243.93 | warns at 244 |
| Acme `searchRoute` | 121.76 | 121.74 | 122 |
| Acme `detailsRoute` | 94.10 | 94.12 | 94.5 |
| Acme first frame | 56.34 | 56.36 | 56.5 |
| `@tellma/core` | 57.85 | 57.86 | 58 |
| `/details` | 30.35 | 30.37 | 30.5 |
| `/details`, save chunk | 6.77 | 6.78 | 7 |
| `/search`, import dialog chunk | 4.94 | 4.96 | 5 |
| `/reports` | 20.46 | 20.46 | 20.5 |
| `/reports`, parameter drawer chunk | 1.30 | 1.32 | 1.5 |
| `/admin` | 32.09 | 32.15 | 32.5 |
| `/support` | 14.94 | 14.97 | 15 |

Every other measure is within 0.01 of what it was.

**Checks.**

| Check | Result |
|---|---|
| `Tellma.slnx` build | Build succeeded, 0 warnings |
| `dotnet format --verify-no-changes`, the two C# files | Clean |
| Integration on a container, `Settings` namespace | 43 passed |
| Unit, `Tellma.Core.Tests`, settings | 129 passed |
| Client `build`, `lint`, `typecheck`, `typecheck:emitted`, `size:check`, `api:check` | Clean, no API report changed |
| `lint:test` | 624 passed |
| Client unit, core in full | 5,188 passed, 6 failed; the 4 files alone: 103 of 103 |
| Acme Release build | Within every budget |
| Browser, en and ar | First run 80 of 84; every failure passed on a later run, see below |

- **The 6 failures of the full core run** are in `tm-dashboard-page`, `tm-report-parameter-field`, `tm-tenant-shell` and
  `tm-app`. The one in `tm-app` is an older test whose 1 s wait ran out. All four files passed when run again alone.
- **After `lint` and `api:check`** one line of the save chunk was shortened (`createdUrl`). The lint of the touched files, both
  typechecks, the build, the sizes, the full core run and the Acme build ran on the final code.
- **Browser specs:** `chunk-retry`, `recovery-reload`, `import-confirmation`, `search-transfer`, `transfer-pages`,
  `support`, `support-dialog`, `support-axe`, `keyboard-support`, `my-settings`, `details-save` and `details-draft`. Four
  Arabic tests failed in the first run, on waits under load. Three passed on the second. The fourth, the action bar test of
  `chunk-retry`, failed on the second run in both languages and passed in both when run alone. Its route sends every chunk
  through the test process, and the page watch shows the page drawn right after the 5 s wait for its title ended. It does
  not reach the code of this round, but it is fragile on a busy machine: it failed once in the first delivery's runs too.

## Size after the merge

With PC-FB54 and PC-FB50 merged in, `@tellma/core` measured 58.07 KB against its limit of 58. PC-FB54 and this batch each
fitted alone. The first bundle held the same code twice in three places, and two loops the platform does in one call. No
limit, text or public API changed.

- **One base64url decoder.** The profile cookie and the search URL's `#d=` payload each had their own. Both now use
  `tmDecodeBase64Url` (`src/json/tm-base64-url.ts`). The payload still refuses padding, which the cookie accepts.
- **One parser of a JSON object.** The payload used its own copy of `tmParseJsonObject`. The shared one lets an array
  through, but both readers of the payload refuse it, as it has no `filter`.
- **One load that runs once.** The locale write's loader repeated the metadata loaders' helper, now `tmLoadOnce`
  (`src/app/tm-load-once.ts`). One difference: a chunk that loads but whose service cannot be created is tried again on the
  next change, as a failed load is. Before, that failure was kept.
- **`tmAppConfigOf`** flattens the nested providers with `flat(Infinity)`, in the same depth-first order.
- **The string packs' reserved names** are compared with the key's first segment.

Of the code that grew in the two batches, what must run when chunks fail stays in the first bundle. The wait for a renewed
session (about 0.06 KB) has no lazy home: the leader tab and the session flows both use it, and the flows' chunk is at 3.99
of 4.

| Measure, KB gzip | Merged | Now | Limit |
|---|---|---|---|
| `@tellma/core` | 58.07 | 57.91 | 58 |
| `@tellma/core`, cap line | 57.98 | 57.82 | 58 |
| `/errors` | 6.49 | 6.49 | 6.5 |
| Session flows chunk | 3.99 | 3.99 | 4 |
| `/search`, import dialog chunk | 4.96 | 4.96 | 5 |
| Acme `initialJs` | not measured | 243.89 | warns at 244 |
| Acme `searchRoute` | not measured | 121.79 | 122 |
| Acme `detailsRoute` | not measured | 94.13 | 94.5 |
| Acme first frame | not measured | 56.36 | 56.5 |

Checks, all clean: client `build`, `size:check`, `typecheck`, `typecheck:emitted`, `lint` and `api:check` (no report changed);
`lint:test`, 624 passed; the 30 unit spec files of the folders touched, 523 passed; the Acme Release build. Browser, one
project at a time with no retries: `chunk-retry`, `recovery-reload`, `session`, `session-sign-out` and `store-boot`, 25 passed
in each language, and `rtl-boot`, 3 passed, which runs in the English project only.

## CI fixes (run 51261478494, by the orchestrator)

Three e2e failures, none from this batch's product changes.

- **PC-F352, product.** `session.spec.ts:218`, chromium-ar: one tab sat on "Acme couldn't start". The browser had lost the
  chunk of a language's client tables. Transloco answers any failed load with a `TranslationLoadError`, whose message is empty
  in production, so the startup saw no lost module and did not reload once. `TmLocalization` now loads the active language's and
  English's tables beside Transloco's load, which shares them: they fail first, with the browser's own error. Two cases in
  `provide-tellma.spec.ts` fail without the change. A failed language switch gives its callers the same error.
- **PC-F353, tests.** `session-sign-out.spec.ts:525` reloaded the first tab before the second had asked for the hub lock, and the
  first took the lead back; the flow now waits for the queued request. `:629` read the order of two requests from Playwright's
  request events, which can come swapped while a route is held: the browser's own times had both telemetry batches 1 to 2 ms
  before the logout. It and `session.spec.ts:241` now record the sends in the page (`recordSends`).
- **PC-F358, product, found by repeating the fixed tests here.** `session.spec.ts:219` failed 3 of 16 repeats on a loaded machine:
  a preference write was still running at the click, so the sign-out waited for it, as it should, and the overlay then kept "Waiting
  for a save to finish…" while the server ended the session. The wait now takes its text back when it ends. The unit test of that
  wait fails without the change.
- **The same two tests, their last wait.** With PC-F358 fixed, 2 of 48 repeats still failed, and 16 of 48 on a machine loaded further
  (10 of those ran out of time before the sign-out). In the six that stopped at the signed-out page no tab was stuck: the traces have
  each tab load `/signed-out` and the page watch has it drawn seconds later, one after the recovery reload of a script Chromium lost
  (D-549). Three whole documents load at once there, so the wait is now the 30 s session-sign-out.spec.ts gives the same step. The
  overlay's checks are unchanged.
