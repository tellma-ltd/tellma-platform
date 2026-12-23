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
the honest part only: no retry for the new code, and the server's words.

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

### Responses
