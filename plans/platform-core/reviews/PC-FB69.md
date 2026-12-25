# PC-FB69: PC-F398 and PC-F399, changes of the locale that are not lost and never come back older

GitHub issues #157 and #158. The diff starts at 195afa100.

## Implementer notes

### What was wrong

- **#157.** The shell shows its menus before a tenant's settings arrive, on a device that holds none and with a slow server. A
  language picked then showed at once but was never saved, since the code that saves loaded only with settings. When the
  settings came, the stored language took over in silence. A time zone, region or digits picked then were dropped.
- **#158 (a).** Changes carried across a reload waited for the settings too. Another pick, or another tab's switch, dropped all of
  them, not only the language or the calendar.
- **#158 (b).** The message about a time zone, region or digits whose saving code was lost stayed after a later choice of the same
  one was saved. Its Try again then put the older value back.

### What it does now

**One list, one rule.** `TmLocalization.ɵopen` holds the changes the user made that have not applied, those of the tab's last
document included. A change leaves it when it applies or when a later one of the same field takes its place. The language and
the calendar are one field, as before. Another tab's switch counts as a pick of a language. The list replaces `#kept`, `#queue`
and `ɵpick`. A reload stores it, and only a change in it may reload the document or have a message.

**Nothing waits for the settings.** The server saves a member of the user's row without them, so the change shows and is saved
at once, as any other, and stands over the older value the settings bring.

| Case | What happens |
|---|---|
| A change before the settings | It shows at once and is saved once, 600 ms later. The settings do not undo it, whichever of the two lands first. |
| A second one | It takes the first one's place. One write carries the last. |
| The user leaves the tenant | It is saved at once in the tenant it was made in. The device keeps the language, as after any switch. |
| Another tab switches | As once the settings are in: what the server saved last wins. |
| The settings never come | It is saved all the same: by its write, on the return of the network, or as the page closes. |
| The save is refused | It stands here, over whatever the settings bring, until another device's change moves the stored value. |
| A calendar the tenant turns out not to have | It is saved as the preference, and the tenant's own calendar shows. The menu offers none before the settings, so only a caller of `setCalendar` can do this. |
| A return to the tenant's default | The settings name the language and the calendar as they arrive. |
| After the reload, another language or calendar is picked, or another tab switches | Only the carried language or calendar goes. The time zone, region and digits are made and saved. |
| A later choice of a time zone whose message shows | The message goes at the press. If the later one fails too, it has a message of its own. A choice of another field leaves the message. |

### Where

- `src/l10n/tm-localization.ts`: the list (`#pick`, `#replace`, `#make`), `ɵready`, and the writer's condition in `#apply`.
- `src/l10n/tm-locale-write.ts`: a choice made before the stored members arrive has the base `null`, and `release` gives it the
  value that arrives.
- `src/l10n/tm-switch-failure.ts`: one line, which reads the list.
- The README's "A language that does not load".

### Room

core and the first frame had 60 and 10 bytes left. What was added is won back in the same file: two wrappers are gone
(`ɵloadLanguage` is the method itself and `ɵacceptLanguage` the signal itself), and so is a filter that did nothing.

| | Before | After | Limit |
|---|---|---|---|
| core | 57.94 KB | 57.93 KB | 58 |
| First frame | 56.49 KB | 57,855 bytes, 56.499 KB | 57,856 bytes |
| Initial JavaScript | 243.93 KB | 243.92 KB | warns at 244 |
| Search route | 121.76 KB | 121.76 KB | 122 |

**The first frame has one byte left in this build.** The names of its chunks change with each build and move the size by some
bytes: over 24 made-up sets of names it measured 57,844 to 57,854, 57,849 on average. A merge that adds to it has no room.

### Deviations

- **The test on carried changes** ("neither loses nor repeats …") expected both time zones and both digits, though a later one
  of each had replaced the first. It now holds that nothing is lost, nothing is made twice and each field crosses once.
- **Two tests recorded the behaviour the issues call wrong** (a carried pick that waits for the settings). They are replaced by the
  group "and was carried with other changes into a document of the reload".
- **A language picked before the settings that the tenant does not offer** stands and is saved. The menu lists every offered
  language until the settings are in, and the server accepts any of them. To take it back in silence is the fault of #157.
- **One browser test** is in the E2E project, beside the other language switches.

### Risks and limits

- **Another tab's switch while a picked language still loads here** does not stop that one: it applies when its file lands, and the
  other tab follows. This is older than the batch.
- **A tenant whose first language the distribution does not offer:** a return to the tenant's default there takes the distribution's
  default, now loaded by the ordinary follow-up instead of the change itself. A failure of that load has no message.

### What to examine hardest

- The order of the write, its adoption and the first sync: `TmLocaleWrite` with the base `null`, and an adoption while the tab holds
  no `me` document yet.
- `ɵready()` on a cold launch: it makes the carried changes before the first frame, so that frame waits for their files.

### Checks

Run on the final tree unless said otherwise:

- Build, `size:check` ("bundle-size gate OK."), and the published Acme host with its budgets.
- The unit tests of `l10n` and of the locale's hub. 252 of 252 passed.
- `tsc` over core, ESLint over `l10n`. The E2E project's `typecheck` and `lint`.
- Browsers, English and Arabic, two workers, over the published host: `chunk-retry`, `recovery-reload` and
  `entity-language-switch`. 40 of 42 passed, all 21 Arabic ones among them. Once the cause was
  known, the English `entity-language-switch` ran again on the same build: 7 of 7 passed.

**The two that failed** are the first two of `entity-language-switch` in English: the page did not switch within the helper's 15
seconds. The host's log gives the cause, which is not in this change. On a local host Angular's service worker answers nothing until
it has fetched every file of the app, and the language's files waited for that. In these two pages it took 19.8 and 19.2 seconds, as
the machine was busy, and 6 to 13.5 in all the others. Outside a local host the worker does not wait. A test that switches language on
a first visit can fail this way on any busy machine, in any batch.

Run just before the last edit, which changed one expression of `#make` and the order of a test's imports: all of core's unit tests
(5,655 passed), locale-ar's, the Acme client's, `typecheck`, `typecheck:emitted`, `lint`, `lint:test` and `api:check`.

**Rules taken out.** Five runs of the `l10n` and hub tests, each with one to three rules taken out. Each run failed:

| Taken out | Tests that failed |
|---|---|
| Saving without settings | 12 |
| The base of a choice made before the stored members; language and calendar as one field; the refusal | 4 |
| Any calendar before the settings; the later change's place; the base's move | 20 |
| The default named late; another tab's switch; closing a change once applied | 6 |
| Skipping a carried change that was replaced; the overlay while the settings are out | 3 |

The new browser test fails on the build before this change: the language shows, and no write of it is sent.

Not run: the other browser specs, WebKit and Firefox, and any .NET test, as nothing there changed.

## Spec sentences to change

- **0024 §7.2, "The locale write".** Add: "A change does not wait for the tenant's settings. One made before they arrive shows and is
  saved at once, and stands over the stored preference they bring."
- **0024 §7.3, "The user picked it here".** "The new document makes the pick over the stored preference and saves it: before its first
  frame, or once the tenant's settings are in." becomes "The new document makes the pick over the stored preference, before its first
  frame, and saves it."
- **0024 §7.3, "When a pick ends".** After "so does a switch in another tab" add: "Neither ends a change of the time zone, region or
  digits that was carried beside it." And "one no longer offered" becomes "one known to be no longer offered".
- **0024 §7.3, "The time zone, region and digits".** Add: "A later choice of the same one replaces it, and its message goes."
- **0024 §7.1, `calendars`.** Add under the table: "Until the tenant's settings arrive, `setCalendar` takes any registered calendar.
  The tenant's own shows if the tenant does not have that one."
