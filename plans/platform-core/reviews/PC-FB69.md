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
| A change before the settings | It shows at once and is saved once, 600 ms later. The settings do not undo it, whichever of the two lands first. A calendar shows only once they are in, as only they say which ones the tenant has. |
| A second one | It takes the first one's place. One write carries the last. |
| The user leaves the tenant | It is saved at once in the tenant it was made in. The device keeps the language, as after any switch. |
| Another tab switches | As once the settings are in: what the server saved last wins. The settings may first bring what the server read before that, and this tab then shows its own language until the next sync, 2 s later. The exception is under "Risks and limits". |
| The settings never come | It is saved all the same: by its write, on the return of the network, or as the page closes. |
| The save is refused | It stands here, over whatever the settings bring, until another device's change moves the stored value. |
| A calendar the tenant turns out not to have | It is saved as the preference, and the tenant's own calendar shows. The menu offers none before the settings, so only a caller of `setCalendar` can do this. |
| A return to the tenant's default | It is saved at once. The settings name the language and the calendar as they arrive, and those show then. |
| After the reload, another language or calendar is picked, or another tab switches | Only the carried language or calendar goes. The time zone, region and digits are made and saved. |
| A later choice of a time zone whose message shows | The message goes at the press. If the later one fails too, it has a message of its own. A choice of another field leaves the message. |
| The stored value of a failed change's field moves: another tab, another device, or the zone prompt | The change ends, whether or not its message still shows. Neither Try again nor a later reload puts it over the newer value. |

### Where

- `src/l10n/tm-localization.ts`: the list (`#pick`, `#replace`, `#make`), `ɵready`, and the writer's condition in `#apply`.
- `src/l10n/tm-locale-write.ts`: a choice made before the stored members arrive has the base `null`, and `release` gives it the
  value that arrives.
- `src/l10n/tm-switch-failure.ts`: the watch over a change that failed, which ends the change and its message. It starts at the
  failure and outlives the message. The language a return to the default names now comes from `languages()`.
- The README's "A language that does not load".

### Room

core and the first frame had 60 and 10 bytes left. What was added is won back in the same file: two wrappers are gone
(`ɵloadLanguage` is the method itself and `ɵacceptLanguage` the signal itself), and so is a filter that did nothing.

| | Before | After | Limit |
|---|---|---|---|
| core | 57.94 KB | 57.93 KB | 58 |
| First frame | 56.49 KB | 57,851 bytes, 56.495 KB | 57,856 bytes |
| Initial JavaScript | 243.93 KB | 243.90 KB | warns at 244 |
| Search route | 121.76 KB | 121.76 KB | 122 |
| The message's chunk | 0.99 KB | 1.00 KB | 1 KB |

**The first frame has five bytes left in this build, and had one before the review's fixes, which add no code to it.** The names of its chunks change with each build and move the size by some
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
- **A return to the tenant's language before the settings** loads nothing itself and tells no other tab. The boot record gets the
  language once the settings name it. The service keeps none for places outside a tenant, so leaving the tenant in that document
  shows the distribution's default and records it.
- **A refused language and another tab's switch, before the settings** (R1-4). If the save of a language is refused and another tab
  then switches, this tab follows it at first, and goes back to its own refused language when the settings arrive. The writer
  cannot tell that it was told: the bus message reaches only the service, in the first frame, which has no room to pass it on.
- **A change of several members is one change** (R1-5): a later change of any of them takes the place of the whole, and it goes by its
  first member in the message and in the watch. `setLocale` says so. No caller in the platform sends two.
- **The watch starts at the failure.** A stored value that moves while the change is still loading does not end it. Nor is there a watch
  when the message's own chunk is lost.
- **A move to the value that showed when the change failed** is taken for this tab's own save, and leaves the change open.

### What to examine hardest

- The order of the write, its adoption and the first sync: `TmLocaleWrite` with the base `null`, and an adoption while the tab holds
  no `me` document yet.
- `ɵready()` on a cold launch: it makes the carried changes before the first frame, so that frame waits for their files.

### Checks

Run before the review unless said otherwise. The review's fixes have their own list below.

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

**After the review's fixes.** Build, `size:check` ("bundle-size gate OK."), the published host with its budgets, `typecheck`,
`typecheck:emitted` and `api:check`. The `l10n` and hub tests: 260 of 260. ESLint over the whole client found one fault, a rule about the
new watch's variable; it is settled, and `l10n` was linted again. The browser
specs were not run on these fixes and are left to the joint CI, which runs the same ones. The host of a first run did not start
within its 20 minutes on the busy machine, and a second run was stopped before any test.

| Taken out | Tests that failed |
|---|---|
| The end of a failed change as its stored value moves | 4 |
| Its end only for a move by another hand; settings that arrive are no move | 25 |
| The choice's end as its stored value moves, which R1-3's test holds; the end once what was picked shows | 2 |
| The end only by the change's own field | 3 |

## Spec sentences to change

- **0024 §7.2, "The locale write".** Add: "A change does not wait for the tenant's settings. One made before they arrive is saved at
  once, and stands over the stored preference they bring. It shows at once too, except a calendar, which shows once the settings say
  that the tenant has it."
- **0024 §7.2, `null`.** After "so `boot.lang` follows it" add: "Before the settings arrive the primary language is not known: the write
  goes out at once, and the language loads and shows when they name it. No other tab is told."
- **0024 §7.2, `setLanguage`.** Where it refuses a language outside `languages`, add: "Before the settings that is every language the
  distribution offers. One the tenant does not have is saved, and stands, as the server checks only the distribution's."
- **0024 §7.3, "The user picked it here".** "The new document makes the pick over the stored preference and saves it: before its first
  frame, or once the tenant's settings are in." becomes "The new document makes the pick over the stored preference, before its first
  frame, and saves it. A calendar shows once the tenant's settings are in."
- **0024 §7.3, "When a pick ends".** After "so does a switch in another tab" add: "Neither ends a change of the time zone, region or
  digits that was carried beside it." And "one no longer offered" becomes "one known to be no longer offered".
- **0024 §7.3, "The time zone, region and digits".** Add: "A later choice of the same one replaces it, and its message goes."
- **0024 §7.3, the message.** Where it says when the toast goes, add: "A change that failed ends, with its message, once the stored
  preference of its field moves by another hand. A later reload no longer carries it."
- **0024 §7.1, `languages` and `calendars`.** Add under the table: "Until the tenant's settings arrive, `languages` is every offered
  language, and `setCalendar` takes any registered
  calendar. The tenant's own calendar shows if the tenant does not have that one."

## Review 1

Read only: nothing was built or run. Paths are under `client/projects/core/tellma-core/src/l10n/` unless said otherwise.

### Findings

**R1-1 (major). The message of a time zone, region or digits goes when the calendar moves, and the change is lost in silence.**
`tm-switch-failure.ts:122` and `:137`. `active()` is the language for a change with a `language` member, and
`l10n.calendarCode()` for every other change, a time zone's too. The watch closes the toast once `active() !== from`.

- The code that saves a time zone is lost and its message shows. The user picks another calendar, which applies. The message
  goes, though the time zone was never made. The table says "A choice of another field leaves the message".
- The change is made before the settings and fails. The settings then arrive with `uq` as the tenant's own calendar,
  `calendarCode()` goes from `gc` to `uq`, and the message goes with nobody acting. This batch opened that way in: the
  saving code was not asked for before the settings until now. It is the silent loss of #157 again.
- A language has the second case too. `ar` is lost before the settings and its message shows; the settings bring a stored `fr`,
  the language moves from `en` to `fr`, and the message goes, though `ar` was not made. The comment at `:134` means only
  "what was picked came by itself".

The line is older than the batch, but the batch claims the rule and its test (`tm-switch-failure.spec.ts:1004`) tries only `digits`.
*Fix:* close on `active()` only for a language or a calendar, and only when it has become the one picked. Test a time zone's message
under a calendar pick, and one made before settings whose first calendar is `uq`.

**R1-2 (major). A time zone, region or digits that failed long ago is carried by a later reload, and put over a newer value.**
`tm-localization.ts:652` (`keep`), `:416`. A failed change now stays in `ɵopen` for the life of the document, and `keep` stores every
one that is `wanted()`. Before, `keep` took only the latest language or calendar pick, the change itself and the queue, so a failed time
zone was not carried by another pick's reload. A change leaves the list only by a `setLocale` of its field in this tab. These
newer choices do not remove it:

- a time zone, region or digits set in another tab or device, as the bus carries only the language;
- the device-zone prompt's "Change time zone" and the automatic update, in this same tab, which write `users/me/locale` themselves
  (`tm-zone-check.ts:449`) and never call `setLocale`.

*Scenario:* `Asia/Dubai` fails and the user closes its message. Later `Asia/Aden` is saved by the prompt or in another tab. Then
Arabic is picked, its file is lost, and the document reloads. The next one makes `Asia/Dubai` again and saves it over `Asia/Aden`, with
no word. If the message was not closed, it also outlives the prompt's saved change and its Try again puts the older zone back, which is
what #158's second part describes.
*Fix:* end an open time zone, region or digits when its stored value moves (the `release` effect sees that), or at least when its
message closes without Try again and when the zone check writes. If there is no room, carry failed changes other than the language or the
calendar only for their own Try again, as before.

**R1-3 (major). The test of another tab's switch passes without the rule it names.**
`tm-switch-failure.spec.ts`, "gives way to another tab's later switch once the settings bring what that tab saved". It never calls
`arrive(settings)`, so `client/sync` stays held and the settings never come. With no settings the language is the boot record's, which
the `l10n.switched` message has just set to `fr`, so `l10n.language()` is `fr` at once. `saveElsewhere`, the choice's base and `release`
play no part, and the test would pass with `#rebase` or `release` broken. The table's row "Another tab switches" has no other test.
*Fix:* after `saveElsewhere`, let the settings arrive, wait until the stored language is `fr`, and expect `fr` then. R1-4's case
belongs beside it.

**R1-4 (minor). A refused language comes back over another tab's later switch.**
`tm-locale-write.ts:65` (`stands`), `:277` (`release`), `tm-localization.ts:412`. Before the settings, tab 1 picks `ar` and the save is
refused (a 503), so its base stays `null`. Tab 2 then switches to `fr`, which is saved. Tab 1 hears of it and shows `fr`. The settings
arrive with `fr`: the base `null` stands over anything, so tab 1 turns back to `ar` by itself, and `release` makes `fr` the base, so it
stays. With the settings in, the base would have been `en` and the choice would have ended. The notes give up only another device's
change that the tab cannot know of, but here the tab was told, and the table says "what the server saved last wins".
*Fix:* on `l10n.switched`, have the writer forget a language choice whose base is `null` and that is not queued or in flight. If it is
left, state it under "Risks and limits".

**R1-5 (minor). A later choice of one member drops the other members of a change that carried several.**
`tm-localization.ts:658-661`. `setLocale` is public and takes several members. `#replace` closes the whole earlier change when any
field is shared. After `setLocale({ language: 'ar', timeZone: 'Asia/Dubai' })` has failed or is on its way, a pick of `Asia/Aden` closes the
language too: its message goes, and a reload does not carry it. A pick of `fr` loses the time zone the same way, which is #158's
first part. Before, a time zone picked later left such a language pick standing. No caller in the platform sends two members today.
*Fix:* take only the shared members out of the earlier change, or make one pick for each field in `setLocale`. If there is no room, say
it in the TSDoc of `setLocale`.

**R1-6 (minor). The spec sentences and the README say more than the code does before the settings.**

- **A calendar does not show at once.** `tmResolveCalendarCode(undefined, 'uq')` is `gc` (`tm-locale-resolution.ts:113`), so a calendar
  picked, or carried over a reload, shows only once the settings are in. The table's first row, the README ("it shows and is saved at once")
  and the proposed sentences for 0024 §7.2 ("shows and is saved at once") and §7.3 ("before its first frame") are wrong for it. The test
  "holds for the calendar, the time zone, …" leaves the calendar out of its first check without saying so.
- **A return to the tenant's default.** 0024 §7.2 says a `language` of `null` "applies the tenant's primary language through steps
  1–3, so `boot.lang` follows it". Before the settings, `#apply` sets `#bootLang` to `''`, loads nothing and tells no other tab
  (`tm-localization.ts:712`, `:736`, `:746`). Once the settings name the language, `#bootLang` stays `''`, so leaving the tenant shows the
  distribution's default and writes that to the boot record. If the tenant's language is lost, there is no message. A reload can carry
  such a change into a document without settings. The notes admit this only for a first language that is not offered.
- **`languages`.** 0024 §7.1's table gives the tenant's content languages, and §7.2 has `setLanguage` refuse any other. Before the
  settings it is every offered language, and one the tenant does not have is saved. The server accepts it (`UserService.Me.cs:230`
  checks the deployment's languages alone) and the client then shows it, so the behaviour holds, but the list of sentences names only
  `calendars`.

*Fix:* except the calendar in the sentences and the README, and add the sentences for `languages` and for a `null` language.

**Checked, with nothing to report**

- A save that lands before older settings: `adopt` keeps its update shown and the store makes it again over the sync's copy, so the
  choice holds. Pending members, a second pick during a write, and a later refusal keep the right base.
- The tenant of each write is the one the change was made in, and a carried change of another user or tenant is dropped. A user who is
  not a member gets a refused write and no more.
- The removed wrappers and the removed filter: every caller of `ɵloadLanguage` and `ɵacceptLanguage` still works, and no reader of the
  stored members counts keys. The server leaves out nulls, so the base `null` is never a stored value.

### Responses

- **R1-1:** fixed. The message goes with the calendar or the language only for a change of that one, and only once what was picked
  shows. Tests: a calendar and a language changed under a time zone's message; settings whose first calendar is `uq`; settings
  that bring another language, or the one picked.
- **R1-2:** fixed. A failed change ends once the stored value of its field moves by another hand, with or without its message, so no
  reload carries it. Tests: another tab and the zone prompt's save, with the message open and closed; and this tab's own earlier
  save, which ends nothing.
- **R1-3:** fixed. The settings now arrive, and the test waits for the stored `fr`. The batch has two more tests whose settings never
  come, and that is what both are about. "Holds for the calendar …" now says that the calendar does not show yet.
- **R1-4:** left, and stated under "Risks and limits". Telling the writer costs, by estimate, 20 bytes in the first frame, which
  has one, or 60 in the writer's chunk, which has 20.
- **R1-5:** left, and stated in `setLocale`'s TSDoc and under "Risks and limits". One pick for each field also breaks "every member
  switches in one pass".
- **R1-6:** fixed in the README, the table, the limits and the spec sentences: the calendar, `languages`, and a `null` language.
