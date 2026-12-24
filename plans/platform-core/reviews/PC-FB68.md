# PC-FB68: PC-F397, a language switch that fails tells the user nothing

GitHub issue #153. The diff starts at 2eedbaada.

## What was wrong

`TmLocalization.setLocale` caught a failed switch and only recorded it in telemetry. The user who picked a language saw the
menu close and nothing else. In Chromium a lost module stays failed for the life of its document, so every later pick failed
the same way. A language nobody pressed for failed without even telemetry.

Two more faults stood in the way, and are fixed here:

- **The browser's error was hidden.** Transloco answers a failed load with an empty error of its own. In a published build that
  error came first, so a lost Arabic file did not look like a lost file: no reload would have followed, and the message gave
  the wrong reason. The new browser flow caught it. The browser's error now always decides.
- **A launch could enter a language that was not in.** With the tenant's settings on the device and the user's stored language
  lost, the app started right to left with English texts, and the device kept it. It now starts in the device's last language.

## What it does now

The app stays whole in its previous language in every case below.

| Case | What happens |
|---|---|
| Picked; a module lost; a reload may help and loses nothing | The document loads again once, under the recovery reload's rules, and the next document is in the language picked from its first frame. No message. |
| Picked; the reload is not allowed (unsaved work, or one ran less than 30 s ago), or the new document lost the file too | A sticky toast: "Couldn't load Arabic", with why, and Try again. |
| Picked; the browser is offline | The same toast: "You're offline. Check your connection, then try again." A later pick works once the network is back: in place where the browser asks for the file again, else through the reload. |
| Picked; the file is no module (a string pack the server refused) | The toast, and never a reload: Try again loads it in place. |
| Picked; the app was updated | The update service's own toast. Its Reload comes in the language the app is in, and the user picks again. |
| Picked; the message's own chunk is lost too | The recovery reload all the same. Where it is not allowed, the toast every press has, which is in the first bundle and names no language; its Try again reloads, and the user picks again. |
| Picked, and since then replaced by another pick of a language or a calendar or by another tab's switch, or left behind with its tenant | Nothing: no reload, no message, nothing stored. |
| Picked, and then a time zone, region or digits | The pick's reload or message still comes. The later change applies and is saved by itself, or crosses the reload beside the pick. |
| A calendar picked | As for a language, under the calendar's own name ("Couldn't load Umm al-Qura"). |
| A time zone, region or digits, when the code that saves it is lost | As for a language, under the section's name ("Couldn't load Language & region"). |
| Not picked here (the user's stored language, the tenant's, another tab's switch) | No message. See below. |

**Try again** asks for the files in place first. That is enough for a string pack, for the tables' code (asked for under another
address) and in a browser that fetches a lost module again, and it costs no unsaved work. If a module is still lost, it loads
the document again, or says that this could lose unsaved work and stays. So no browser gets a button that never works, and no
browser is told apart by name.

## Choices, and why

1. **A pick is one thing from the press on.** It knows its user and tenant at the press, and whether it is still the latest. The
   recovery asks it right before it reloads, the message before it shows, and the message goes once the answer is no.
   Only another pick of a language or a calendar replaces it: a time zone, region or digits undo neither, and
   the reload loses none of them. One that has applied goes out as the page hides. One that has not is stored beside the pick, and the
   next document makes each by itself, so that a language lost again does not take the time zone with it. Once the reload is under way, the old document applies nothing more, or the
   change would be saved twice.
2. **Session storage holds the pick (`tm.switch`), and what still waits beside it, only across the reload made for it.** It is written in the turn of the reload, by the recovery or by
   the message's Try again, and removed as the next document starts. That one makes it once, before its first frame or once the tenant's settings are in, and never reloads for it by itself. The
   boot record alone does not do: in a tenant the user's stored language goes over it. Writing the choice to the server before the
   reload would have stored a language the user never saw work. Two reloads are not ours to time, the update's and that of the first bundle's toast:
   there the pick is let go. A pick made while the document is already reloading takes the stored one's place, and any other change joins it.
3. **A language nobody pressed for** says nothing. Telemetry now records the loss (`tm.l10n.strings`). Every navigation asks for
   the files again, as before, and now also asks for the recovery reload: a browser that keeps the file failed can have it no other way.
   The reload comes only with a navigation, when nothing would be lost and the user has not pressed or typed anything since the files were
   asked for. The listener for that lives in the message's chunk, which loads with the first loss. For the time before, the browser tells only whether
   the page was ever used, so a first loss on a used page waits for the next navigation. (The app's own input clock counts pointer
   moves, which would stop nearly every reload.) A document such a reload started asks for no other, so a file lost for good does not
   load every page twice. A tab nobody touches stays in the old language until the user moves.
4. **Its place in the code.** `tmPressFailure` and `tmChunkFailure` decide as for any press. What is new is the message and the
   rule above, in a chunk of their own (`tm-switch-failure`, 0.99 KB).
5. **A calendar the user picks** went through the same silent catch. It now takes the language's path whole, so its Try again lands in the calendar. The message is the language's with
   the calendar's own name in it, so there is no new text.
6. **The language's name** is in the language the app shows ("Arabic", "الإنجليزية"), not the menu's native one, so that it reads
   and is spoken as part of the sentence.

## Bytes won back

The first bundle's part cost 0.29 KB in its first version, which measured 58.15; the entry point had 0.14 left. Won back 0.26 KB,
with no limit raised:

- the sentences about dropped search parameters, and the one about a missing boot script, were only ever shown in development,
  but shipped; a production build now drops them;
- the advice in the step-up challenge's error is development's alone (the error itself stays);
- `tmPressFailure` names its three texts instead of reading them through the error views' table.

Fix 1's rules cost 0.18 KB at first and passed the limit, so the same amount was won back. Nothing a user sees was cut:

- one toast function for the first bundle's message and the chunk's own;
- a pick that is not offered is refused in one place;
- shorter equal forms in the localization service, its resolution helpers and the search query's printer (outside a tenant the settings are
  undefined and the preferences empty, so the checks beside them said the same twice);
- shorter wording of three errors only a developer meets: a value that is no decimal, a number that is not finite, an invalid boot record.

Fix 2's rules cost 0.11 KB, and passed the limit too. The same was won back by dropping code that did nothing, with no change a user sees:

- `displayName` is a message with a fallback, so it goes through `ɵtext` instead of repeating it;
- checks of what always holds: a calendar in force has loaded, and the region and the default language are known once the language's metadata is;
- a second store of each locale's default digits, whose callers are computed signals that hold their result already;
- the comparisons before `<html lang dir>` is set, since setting an attribute to the value it has changes nothing;
- the order in which the language resolves is one list; a tenant's default language and calendar are resolved in one line each.

## Tests

| Test | What it holds |
|---|---|
| `tm-switch-failure.spec.ts`, "that the user picked" (40) | the reload once, landing in the language in and outside a tenant, over the stored one, and saved; the message, and no reload, when the new document fails too, however late; the update's toast, in both documents; unsaved work, before and after; Try again in place; the announcement; offline and a later pick, both ways; a file that is no module; the message in Arabic; the tenant's default; the tenant's settings not in yet; a document of another place, or of another user; a language no longer offered; the browser's error over Transloco's; Try again's reload whatever the 30 s guard says; each way a pick is replaced or left behind, before its file fails, during the check, while it waits and while the document reloads; a time zone picked after the language, which leaves it standing and is neither lost nor saved twice, wherever the reload finds it; the app's end while the message's code loads; storage empty at every other time |
| The same, "when the message's own code is lost too" (2) | the reload; the toast from the first bundle, and its Try again |
| The same, a calendar (2) and a time zone (1) | the reload, the message by name, and Try again that lands in the calendar; one that was replaced; a time zone whose saving code is lost |
| The same, "that nobody picked here" (11) | silence and telemetry, then one reload at the next navigation; in place where the browser can; nothing over unsaved work, a press, a key, or a pick of the user's; a page used before the first loss; a reload again once the user's own pick has applied, or was left behind with its place; no check for a file that is no module; the start in the device's language; no second reload |
| `tm-me-hub.spec.ts`, "takes back a choice whose files did not load" | the field in My settings goes back, and the same choice asks for the file again |
| `recovery-reload.spec.ts` (EN, AR) | every file of the switch lost behind a live worker, the message's code too: one reload, the same page in the other language, no toast |
| `chunk-retry.spec.ts` (EN, AR) | the pick over an unsaved edit: the message names the language, the edit stays through Try again, and once the edit is done Try again lands in the language |

In Arabic the flows pick English, whose strings every page has already. What can be lost there is the code that saves the
choice, so the Arabic flow loses that file.

**Seen to fail.** I took each rule out, a few at a time, so that each pointed at a test of its own; every one failed at least one test. For the
first version: the press's toast when the message's code is lost, Try again's reload and its limit to lost modules, the offline text, the name for the tenant's default, the telemetry nobody
pressed for and its limit to one reload, and the two faults above. For fix 1: the reload that asks the pick; the check after it; the pick's place; the queue's place; the replay that
never reloads; the removal from storage at the start; the kept pick's place and user, and its offer; a new pick over a waiting one, and another tab's switch over both; the
latest pick over a reload under way; Try again's storing; the message that goes; the press or key, and the page used before; the user's own pick, until it applies; Try again told from a first press; the
check for modules alone; the calendar; the field. For fix 2: the time zone that leaves the pick standing; what still waits, carried; what has applied, not carried; nothing applied once the
document reloads; a change made then, taken over; the message that stays under a time zone; the calendar's Try again; `pointerdown` alone out of the listener; a failed pick of
another place; the catch for the app's end; the place of what is carried.

Two of these rules (the check after the update check, and Try again past the 30 s guard) had no test that failed at first; each has one now.

**Two limits left as they are.** In the next document, while the tenant's settings are still on their way, a new language or another tab's switch drops everything that was carried, a time zone too. And the
message about a lost saving code stays, with its Try again for the first change, if a later change of the same field then saves.

**What to examine hardest.** `#make` and `ɵready()` in the localization service, and the moment between a reload's request and the document's end.

## Spec sentences to change

- **0024 §7.2, step 1.** "cannot load, the app stays as it is, in its language." Add: "What follows depends on who asked (§7.3)."
- **0024 §7.3**, a new bullet after "A lost feature table": "**A language that does not load.** The app stays whole in its previous
  language, at a launch the device's last one.
  - *The user picked it here.* The press follows §4.4. Where the recovery reload is allowed, the pick crosses it in session storage. The next
    document makes the pick once, before its first frame, or once the tenant's settings are in, over the stored preference, and saves it. A failure there shows the
    message and never reloads by itself. A pick of another user or tenant, or one no longer offered, is dropped. Where no reload is allowed, a sticky toast names the language or the calendar and says why, with Try again: it
    loads in place first, then reloads the document into the pick if a module stays lost and nothing would be lost. The update's Reload, and the general toast shown when
    the message's own code is lost, do not carry the pick: the user picks again.
  - *The pick is the user's latest only.* Once the user picks another language or calendar, another tab switches, or the user leaves the tenant, a pick that fails reloads nothing and says nothing.
    A time zone, region or digits changed after it leave it standing, and a reload neither loses such a change nor makes it twice.
  - *Nobody picked it here* (a stored language, the tenant's, another tab's switch). Nothing is said. Telemetry records the loss, and each navigation asks for the files again. It may ask
    for the recovery reload, except once the user has pressed or typed since the files were asked for, over a pick of the user's, or in a document that such a reload started."
- **0032 §8.3, "Saving"**, after "applies at once": "A choice whose files do not load is taken back: the field shows what is in force."
- **0025 §11**, "Session storage holds": add "a pick of a language or a calendar while the document reloads for it (`tm.switch`, spec 0024 §7.3), with the locale's other changes that have not applied yet".
- **0024 §4.4, "A press with no place for a view."** Add after the first sentence: "A pick of a language or a calendar is such a press."
- **0024 §4.4, "A load nobody waits for."** Add: "A language nobody picked here says nothing either (§7.3)."
- **0024 §4.4, "Scope"**, the list of what the recovery reload covers: add "a language's or a calendar's files".
- **0024 §11.** Add the texts: "Couldn't load {language}", and offline "You're offline. Check your connection, then try again."
- **0024 §13**, the `TmLocalization` row: add "a picked language that does not load: the reload into it, the message, Try again, offline; one nobody
  picked: silence and one reload at a navigation; a pick replaced or left behind while its file fails". The lost-chunks flow: add "a language's files lost: one reload into the language picked, and over unsaved work the message".

ARCHITECTURE.md says nothing of a failed switch, so nothing there disagrees.

## Sizes

| | Before | First version | Fix 1 | Fix 2 | Limit |
|---|---:|---:|---:|---:|---:|
| `@tellma/core` | 57.86 | 57.93 | 57.95 | 57.94 | 58 |
| the same at gzip level 9 | – | 57.83 | 57.85 | 57.84 | 58 |
| `tm-switch-failure`, new | – | 0.89 | 0.95 | 0.99 | 1 |
| `@tellma/locale-ar/shell-strings` | 2.65 | 2.72 | 2.72 | 2.72 | 3 |
| Acme's first frame | 56.39 | 56.49 | 56.50 | 56.49 | 56.5 |
| Acme's initial JavaScript | 243.80 | 243.93 | 243.92 | 243.93 | 260 (warns at 244) |
| Acme's search route | 121.75 | 121.76 | 121.76 | 121.76 | 122 |

Next to nothing is left in the first frame and in the message's chunk, and 0.06 KB in the entry point: the next change to any of them has to win its bytes first.

## Checks

For fix 2, on the final tree, two workers each: client build; sizes; typecheck and emitted typecheck; lint; the API check (no change); `ng test core`, whole
(5640 passed); the Arabic package's and Acme's client tests; Acme's Release publish with its budgets; and, over that publish, `chunk-retry`, `recovery-reload` and
`entity-language-switch` in Chromium, English and Arabic: 40 passed, no retry. The lint rules' own tests and the browser package's typecheck and format ran just before the
last shorter forms, which touch none of what they check.

For fix 1, `language-errors`, `tenant-languages` and `launch` ran too: 79 of 80 passed. The one that failed, "language-switch: no request, and under 100 ms", met a `client/sync` in the
measured moment, as it did before this item. It is fixed on the sibling branch.

**Not run:** Firefox and WebKit; the other browser specs, and of fix 2 those three as well; any .NET test (no C# changed); the nightly tier. No browser flow
covers a language nobody picked, an offline pick, a replaced pick, a calendar, a time zone that crosses the reload, the field in My settings, or a reload whose message chunk did load: units hold those.

## Review 1

### Findings

Read, not run: no build or test was run (D-424), and every scenario below comes from reading the code. CI's run for the branch
(51635532862) was skipped, so there is none to cite. Paths under `src/` are `client/projects/core/tellma-core/src/`.
Counts: 0 blocking, 5 major, 5 minor.

#### Major

**R1-1. The failure of a switch the user has replaced reloads the document over the newer one, which is then lost without a word.**
`src/l10n/tm-switch-failure.ts:78-86`, `src/l10n/tm-localization.ts:508-513`, `:660-662`.
`tmSwitchFailure` runs beside the queue of switches, not in it. Its "picked another language" check comes only after
`tmChunkFailure`, which has by then reloaded the document itself, and it compares the active language, which a switch still loading
has not changed.
*Scenario:* the user picks Arabic, whose module is lost. `tm.switch` holds Arabic, and the update check asks the worker, which goes
to the network. Nothing on screen moves, so the user picks French. French's `#apply` clears `tm.switch` and starts to load. The check
answers `none`, nothing is unsaved, and the document reloads. The next one finds no pick and starts in English: neither language, and
no message.
The same happens with:
- a time zone, region, digits or calendar picked just after the language: its `#apply` clears the kept language, and the reload
  drops both when the second is still loading (the writer's chunk, on its first use);
- a reload nobody pressed for (`:57-63`), asked for by a navigation while the user's own pick loads;
- the active language picked again to cancel (the menus call `setLanguage` for a checked item too). The language never differs from
  `from`, so the document reloads, or "Couldn't load Arabic" shows and stays, for what the user has taken back;
- a newer version found by the check: `:79-82` shows the update toast for the replaced pick, before the check at `:84`.

*Fix:* count the switches in the service and give `tmSwitchFailure` a way to ask whether its own is still the latest. Ask before the
reload, not only after it, which `tmChunkFailure` needs a hook for. Also have `#apply` write its own change to `tm.switch` as it
starts and remove it once applied, instead of clearing the key, so that any reload lands in the latest pick. Tests: a second pick
held in its load while the first one's check answers; the active language picked again; a time zone picked after the language.

**R1-2. The pick is filed under the tenant the app is in when the load fails, not the one it was made in.**
`src/l10n/tm-localization.ts:717-732` (`#lost` calls `#place()`), against `:663`, where `#apply` reads the tenant as it starts.
*Scenario:* in tenant 17 the user picks Arabic, and the file takes seconds to fail. Meanwhile the user goes to tenant 18. The failure
stores `{ at: "<sub>/18" }`, and `tmSwitchFailure` reads tenant 18 as its own `tenantId` too (`tm-switch-failure.ts:74`), so its
check of the tenant passes. The document reloads, or a toast shows in 18. The next document switches to Arabic in tenant 18 and
**saves it as the user's preference there**, which the user never asked for. The test of "another place" fails the load at once, so it does not see this.
*Fix:* read the place when `setLocale` is called, and pass it to `#lost` and `tmSwitchFailure`. When the app has left it, keep nothing and
say nothing. Test: a load that fails after a navigation to another tenant.

**R1-3. Only the language toast's own closing drops the pick; every other way out keeps it, and a later document switches and saves.**
`src/l10n/tm-localization.ts:719-721` stores every failed change; the one place that forgets it for a closed message is
`src/l10n/tm-switch-failure.ts:127-132`. The README and choice 2 say that closing the toast or leaving the tenant drops the pick.
It stays in all of these:
- the user leaves the tenant, or another tab's switch lands, while the check runs: `:84-86` returns with the pick kept;
- the update toast is closed (`:79-82`);
- a calendar's toast (`:65-69`), or the first bundle's toast when the message's chunk is lost, is closed: `tmPressFailure` knows
  nothing of `tm.switch`;
- another press's toast replaces the language one, as both have the key `press`: the handle settles as `replaced`, and closing the
  new toast forgets nothing;
- a calendar whose loader fails with an error that is no module's: `tmPressFailure` returns false, so **nothing at all is said**, yet
  the calendar changes in the next document.

*User sees:* hours later, a reload for any reason turns the app to the language or calendar given up on, saves it to the server, and
so moves the user's other tabs and devices. "Duplicate tab" copies session storage as well, so a copy made while the toast shows
makes the switch at once and broadcasts it.
*Fix:* keep the pick in storage only while something that can use it stands: write it just before a reload, and with a toast only
until that toast closes for any reason but its action. Clear it on the early return, and give `tmPressFailure` and the update toast
a way to report that they closed. Tests for the update toast, the calendar toast, a replaced toast and the early return.

**R1-4. The next document makes the pick as if the user had just pressed, so it may reload again by itself.**
`src/l10n/tm-localization.ts:630-633`, `src/l10n/tm-switch-failure.ts:78-79`, `:90-93`.
The branch for a language nobody picked asks for no reload in a document a reload started (`:59-60`). The branch for a pick has no
such rule and relies on the 30 s guard alone.
- *Try again loads the document twice.* `host.location.reload()` at `:91` writes no recovery mark. If the first mark is more than 30 s
  old, as it is once the user has read the toast, the new document makes the pick, loses the file, is allowed a recovery reload
  and goes again. Only the third document shows the toast. This is every Try again on a file that stays lost.
- *It can loop.* If the file takes more than 30 s to fail while the worker still reaches the server (one file held by a proxy or a
  virus scanner), each document finds the guard expired and reloads. `ɵready` waits for the pick before the first render, so the
  user gets a wait of 30 s or more, a glimpse of the app, and the next reload, until the tab is closed. This is unlikely, but
  nothing ends it, and choice 1 says that a lost file "can never cost the user a working app".

*Fix:* mark the change that `ɵready` makes as already retried by a document, so its failure shows the message (or the update toast)
and never reloads by itself. Test: a kept pick that fails with the mark older than 30 s gives one toast and no reload.

**R1-5. In My settings the field keeps the language that did not load, and picking it again does nothing.**
`client/projects/core/tellma-core/admin/src/me/tm-me-region.ts:296-310`; not changed here, but it is one of the three places a language is picked.
`change()` puts the new value in `#shown` at once and returns early when the value equals it. `#shown` follows `#effective`, which a
failed switch never moves, as nothing was queued.
*Scenario:* offline, or with the reload used up, the user picks Arabic there. The toast shows. The user closes it. The field says
Arabic, the app is in English, the status line says nothing, and picking Arabic again is a silent no-op: the very fault of #153. Only
picking another value first gets out of it. A calendar that is lost does the same.
*Fix:* have the service tell its callers that a change failed (a signal, or a promise from an internal `setLocale`), and reset `#shown` to
`#effective` then. Test it in the section's own spec.

#### Minor

**R1-6. A kept pick that is no longer offered is never dropped, and in development it stops the app from starting.**
`src/l10n/tm-localization.ts:499-507`, `:630-631`. `ɵready` clears `#failed` and calls `setLocale`, which refuses a language or calendar
outside `languages()` or `calendars()` before `#apply` can clear `tm.switch`. This happens when an administrator removes the language or
calendar from the tenant, or when the pick was made before the settings were in, when every language is offered.
In production the key stays, and every later document tries it, so the switch happens if the language is offered again. In
development `#refuse` throws out of `ɵready`, which the app initializer awaits, so the app does not start, and does not on any reload
until session storage is cleared. *Fix:* remove the key before the replay, and skip a change that is not offered without the
developer's error. Test: the tenant drops the language between the two documents.

**R1-7. A newer pick does not cancel the one that still waits for the tenant's settings.**
`src/l10n/tm-localization.ts:212-213`, `:626-632`. `#apply` clears the stored key, not `#failed`.
*Scenario:* the new document has no settings for the tenant on the device, and the server is slow or the refresh failed, so the shell
shows with a skeleton. The user picks French in the session menu, and it applies. The settings arrive, `ɵready` runs again, and
the old Arabic pick is made over the French one and saved. *Fix:* set `#failed` to `null` in `setLocale`, except for the replay itself.

**R1-8. A reload nobody pressed for can come while the user types, and the check behind it runs for losses it cannot help.**
`src/l10n/tm-switch-failure.ts:57-63`, called from `src/l10n/tm-localization.ts:642-644`.
- The implementer's notes say the reload comes "never while the user reads or types". It is asked for at a navigation, but it runs when
  the update check answers, and the page does not wait for that. On a slow network this is seconds after the page is in use.
  `tmReloadSafety` covers forms, dialogs and writes, not a half-typed search or the place scrolled to. A route's lost
  chunk has no page to lose; here the whole page shows. *Fix:* drop the reload if the user has pressed or typed anything since the
  navigation, or run the check first and reload only as the next navigation starts. Correct the sentence either way.
- `tmChunkFailure` is called for any error, unlike the branch for a pick, which asks `lost &&` first. A string pack the server refuses, or
  a calendar code with no loader, makes every navigation fetch the worker's manifest for an answer that can never be a reload.
  `ɵready` runs twice in one navigation (`src/routes/tm-route-host.ts:400`, `:429`), so it may do so twice. *Fix:* return
  unless `tmIsChunkError(error)`.

**R1-9. The list of spec sentences misses one that is now false, and leaves out how long the pick lives.**
Spec 0025 §11 lists what session storage holds: drafts, `tm.login`, the recovery reload's guard and a session end, "and nothing else".
`tm.switch` is a fifth. The proposed 0024 §7.3 bullet does not say when the pick is dropped (another user, another tenant, another pick,
the message closed), which is the part a reader cannot guess. It also says "reloads the document when a module stays lost" of
Try again without the condition that nothing would be lost. *Fix:* add the 0025 §11 sentence, and complete the bullet once R1-1 to R1-4
are settled.

**R1-10. The TSDoc of `tmParseSearchQuery` says what a production build no longer does.**
`src/urls/tm-search-query.ts:343-357`: "an invalid parameter is dropped and reported" and "`report` - Receives a sentence for each
dropped entry". Those reports are now behind `ngDevMode`. Only the file's comment says so. *Fix:* "in a development build" in both.

#### Checked, with nothing to report

- **The guard on unsaved work.** The recovery reload and Try again both go through `tmReloadSafety` in the same turn as the reload, as every
  other press does. A queued locale write goes out on `pagehide`, as on any reload.
- **The error around Transloco.** The browser's error wins in either order, and a string pack's failure still rejects with
  Transloco's error once the tables settle. The packs are fetched JSON, not modules, so a load in place does recover them.
- **A launch whose stored language is lost** starts in the boot record's language and direction, offline too, and writes nothing to the
  user's stored preference.
- **The shorter texts.** The step-up error is a programming error thrown by `signIn`; the presenter shows its own strings for a
  step-up. Of the parser's callers, only `TmUrls` passes a sink. The missing boot script's message was shown in development only already.
- **The message.** The English and Arabic texts are both there, and the Arabic sits in a table every page has. One toast shows at a
  time, since the key is shared, and each show is announced once by the toasts' live region.
- **Sizes.** Nothing new in the first bundle could plainly wait: keeping the pick and making it again must be there before the first
  frame. The figures are the implementer's; I did not measure them.
- **Tests run.** The implementer's list covers the touched packages and the browser specs of the touched code. Firefox and
  WebKit were not run, and the list says so.

### Responses

Fix 1. All ten are fixed. The root was one, as the coordinator's message said: the pick was stored too early, kept too long and replayed as a fresh press. It
is now one object from the press on, stored only in the turn of its own reload. The notes above describe the new design.

- **R1-1, fixed.** The recovery asks the pick whether it is still wanted, in the turn of the reload and before it spends the 30 s guard. The update's toast and the message ask too. A
  second pick, a time zone, the active language picked again and another tab's switch each replace it, and a load nobody picked never reloads
  over a pick of the user's. I did not have `#apply` write its change to storage as the finding suggests: storage would then hold a pick
  at times when no reload is coming, which is R1-3. A pick made while the document is already reloading does take the stored one's place.
- **R1-2, fixed.** The user and tenant are read at the press. A pick whose tenant was left stores, reloads and says nothing, and one that still waited behind another is not made in the next tenant.
- **R1-3, fixed.** Nothing stores a pick but the reload made for it, so no way out has anything to clear. The update's Reload and the first bundle's toast let the pick go. A
  calendar whose loader fails with an error that is no module's still shows no toast, but nothing changes later either: the field goes back, and telemetry records it.
- **R1-4, fixed.** The next document makes the pick as a replay, which the recovery never reloads for, whatever the age of the last reload. That covers the reload of Try again too.
- **R1-5, fixed.** The service counts the picks that failed, and the section's values go back to what is in force as the count moves. The two menus always showed what is in force.
- **R1-6, fixed.** Storage is emptied as the document starts, before anything can refuse the pick, and one no longer offered is skipped without the developer's error.
- **R1-7, fixed.** Any new pick, and another tab's switch, drops the one that waits.
- **R1-8, fixed.** Only a lost module asks for the check. No reload comes once the user has pressed or typed since the files were asked for. The listener is in the message's chunk, so
  at a document's first loss it cannot say when an earlier press came. The browser says whether there was any, and if so the reload waits for the next navigation.
- **R1-9, fixed.** The list now has 0025 §11, when the pick is dropped, and Try again's condition.
- **R1-10, fixed.** Both sentences now say "in a development build".

## Review 2

### Findings

Read, not run: no build, test or browser run (D-424). The whole change, `2eedbaada..f757aeadf`. Paths under `src/` are
`client/projects/core/tellma-core/src/`. Counts: 0 blocking, 1 major, 5 minor.

#### Major

**R2-1. In My settings, a language that does not load is lost without a word once any other field is changed, and the page then says "All changes saved".**
`src/l10n/tm-localization.ts:675-679`, `src/l10n/tm-switch-failure.ts:98`, `:134`; choice 1 above and the proposed "The pick is the user's latest only".
Every change of the locale replaces the pick, a time zone, region or digits too, though those neither undo the language nor load a file of their own but the writer's.
The section invites several changes in a row, each saved as it is made.
*Scenario 1:* on a slow network the user picks Arabic. The file takes seconds to fail, and the update check then asks the server. Meanwhile the
user picks a time zone. Arabic fails: `wanted()` is false, so there is no reload and no toast. The language field goes back to English, the time
zone is saved, and the status line reads "All changes saved".
*Scenario 2, with no timing in it:* the toast "Couldn't load Arabic" stands. The user has not looked at the corner yet and picks a time zone. The toast goes
by itself (`:134`), its Try again with it, under the same status line.
This is the fault of #153 again, on one of its three pickers, and the notes accept it as "the price of one simple rule". I do not agree with
that price here, as the spec would then require it.
*Fix:* a change that names neither a language nor a calendar leaves the standing pick alone. In `#make`:
`const files = language !== undefined || calendar !== undefined`; `wanted: () => (!files || this.ɵpick() === pick) && here()`; set `ɵpick`, and take over a
reload under way (`:681`), only when `files`. The reload into Arabic then loses no time zone: a queued one goes out on `pagehide`, and one still
waiting needs only the writer, which the language pick asked for first. A calendar picked after a language still replaces it, which is rarer.
Bytes, to be measured: about 20 compressed. `typeof language === 'string' &&` and its twin for the calendar (`:660`) can be `language &&` and `calendar &&`, which
win about as many; only an empty code, which no caller passes, is treated differently.
*Tests:* turn "does not reload over a time zone picked just after the language" round: the document reloads with Arabic kept and the time zone queued. Add the toast that stays when a
time zone is picked under it. If the coordinator keeps the rule instead, open an issue for it, so that closing #153 does not hide it.

#### Minor

**R2-2. A failed pick left behind in one tenant turns the recovery off for every language nobody picked, for the rest of the document.**
`src/l10n/tm-switch-failure.ts:82`. The condition is `l10n.ɵpick() === null`, but a pick that failed stays in `ɵpick` until another replaces it, also once its tenant was left.
*Scenario:* in tenant 17 the user picks Arabic; it is lost, and unsaved work blocks the reload. The user goes to tenant 18, where Arabic is their stored language. The same
file is still lost, so the app shows English there, and no navigation ever asks for the reload that would recover it. The proposed spec sentence excepts only "a pick of the
user's", which this no longer is.
*Fix:* `!l10n.ɵpick()?.wanted()`. It is in the message's chunk, so the first frame pays nothing. Test: a failed pick, then another tenant whose stored language is lost, gives one reload.

**R2-3. The test of the press never makes a load, so it passes with no listener for presses.**
`src/l10n/tm-switch-failure.spec.ts:805-826`. The document starts at `/17`, and the first round, the `pointerdown`, navigates to `/17` again. The router skips a navigation to the
address it is at (`onSameUrlNavigation` is its default, `ignore`), so `ɵready()` does not run, nothing is asked for, the held check is never reached, and "0 reloads" holds whatever the press does. The second
round, the key, does navigate. Nothing else covers `pointerdown`: taking it out of the list at `tm-switch-failure.ts:57` should fail no test (one run settles it). So the press half of R1-8 has a rule but no test.
*Fix:* give the pointer round `/17/credit-review`, the key round `/17`, and end with `/17/credit-review`. Also assert that `tab.checks` moved in each round.

**R2-4. Two timing risks in the unit tests on a slow machine.**
- *An error after the test.* `src/l10n/tm-localization.ts:760-767` checks `#destroyed` before it loads the message's chunk, not after. When a test ends in between, `tmSwitchFailure` asks a destroyed injector
  (NG0205), its promise rejects with nobody to handle it, and Vitest fails the run for an unhandled error. This spec loads the chunk beforehand; the others do not.
  `tm-feature-strings.spec.ts:552` ("keeps every text ... when a switch to a third one cannot load") starts the first import of the chunk and ends a few tasks later.
  *Fix:* in the chunk, not the first bundle: return at the top of `tmSwitchFailure` when the injector is destroyed (a `try` around the first `get` will do). Or load the chunk in that spec's `beforeAll` too.
- *A state that lasts 600 ms.* `tm-switch-failure.spec.ts:335` expects `localeSave()` to be exactly `saving` after a whole start, a navigation and five renders, and `:382` waits to see it. The write goes out
  600 ms after the switch and is answered at once, so a machine that takes longer finds `saved`. *Fix:* drop `:335`, since the wait on the call's body right after it proves the save; at `:382` wait for a state other than `idle`.

**R2-5. Try again on a calendar that did not load reloads the document without the calendar, and says nothing.**
`src/l10n/tm-switch-failure.ts:87-91`, `src/app/tm-chunk-recovery.ts:222`; `README.md:2168`.
*Scenario:* the user picks Umm al-Qura over unsaved work, or with no worker on the page. The calendar's chunk is lost, and the toast shows. Once nothing is unsaved the user presses Try again: `tmRetryInPlace` reloads the document with nothing kept, and it comes
back in the old calendar. The automatic reload carries the pick and the button the user presses does not. The README says a calendar "follows the same rules", and the proposed §7.3 names only the update's Reload and
the toast for a lost message chunk as letting a pick go.
*Fix, preferred, all in the message's chunk:* drop the branch at `:87-91` and let every pick take the language's path. The name is the calendar's own text, `Calendar_uq`, which the session menu reads already, so "Couldn't load {language}" serves with no new string. A
change with neither needs a general title, such as `errors.offline.title`. The branch's removal pays for part of it (0.05 KB is left). *Else* say in the README and in §7.3 that a calendar's Try again does not carry the pick.

**R2-6. The proposed spec sentences: one is not true in every case, one is in the wrong spec, and the bullet is longer than it needs to be.** (`plans/platform-core/reviews/PC-FB68.md:108-130`)
- "That document makes the pick once, before its first frame": not where the device holds no settings of the tenant yet. It then waits for them, as `ɵready()` and a test of its own say, and the first frame shows without it. Say
  "before its first frame, or once the tenant's settings are in". `README.md:2152` has the same words.
- "A choice whose files do not load is taken back" belongs in **0032 §8.3**, "Saving", which says that a change "applies at once" and is now the sentence that misleads. 0024 §7.2 describes the write, not the fields.
- The latest-pick bullet follows R2-1, and the list of what does not carry a pick follows R2-5.
- To shorten: that storage is "written in the turn of the reload, removed as the next document starts" can go from §7.3, since the 0025 §11 sentence says when the item exists; "a launch starts in the device's last one" can join the
  first sentence.

#### Review 1's ten

Fixed by a rule, with a test that would fail without it: R1-1 to R1-7 and R1-10 (a comment). R1-1's reload over a newer pick is gone, but its silence remains for a time zone, region or digits picked after the language (R2-1).
Not fully: **R1-8**, whose press has no working test (R2-3), and **R1-9**, whose list still has R2-6.

#### Checked, with nothing to report

- **The life of a pick.** The queue never waits for the recovery, so a check that hangs holds no later pick. `ɵready()` waits only for the loads, as before, plus the writer's chunk in a replay. A replay never reloads by itself, also after a Try again's
  reload, which writes no mark. No path reloads twice without a press. The kept pick is taken from storage before anything can refuse it, and survives a detour through sign-in only for the same user and tenant: the store's
  boot step, which names the user in the boot record, is awaited before `ɵready()`.
- **Unsaved work.** Every new reload goes through `tmReloadSafety` in its own turn. Held locale and preference writes go out on `pagehide`. The reload nobody pressed for adds the input clock to that. An editor's clone is in the address, so that reload does not empty it.
- **`tm-chunk-recovery.ts` for the other callers.** With no `need`, `needed` is true and the call to `reload` is the old one: same order, same answers, same guard, spent only when a reload comes. `tmPressFailure`'s three texts are the ones of the
  `offline` view, the only view that could reach that line, and its return value is unchanged for a caller with no `need`.
- **The shorter code.** Equal, with null, undefined, empty text and order: `tmSwitchLanguages`, `tmResolveRegion`, the localization's computed values (outside a tenant the preferences are empty, so the settings' check said the same), `#once`, the
  calendar's error, the printer, and `payload?.['filter']` after the branch that takes `null` and a non-text. `TmUrls` reported dropped entries in development alone already, as spec 0024 says. In `signIn` only the order of the telemetry call and the building of
  the address changed, with nothing between them that can fail; the sign-in mark, the address and its parameters are the same. The boot script's message never showed in a production build.
- **The input clock.** Two passive listeners from the first lost language on, for the document's life; the cost is a number per press. A press that starts a navigation comes before that navigation's load, so it does not block its reload; a press during a second one does.
- **My settings.** The count resets the fields to the preferences in effect, which include queued and flying writes, so another member's save is not undone. A field whose value does not change keeps the text being typed. A pick that waits behind the failed
  one may show its old value until it applies, a moment later.
- **Older than this change, not counted.** A language picked in a tenant before its settings are in is applied but not saved, so the stored one takes over once they arrive
  (`tm-switch-failure.spec.ts:701` holds this). It is a silent loss too, and worth an issue.

### Responses

Fix 2. All six are fixed.

- **R2-1, fixed.** Only a language or a calendar replaces the pick. The finding's sketch leaves two gaps, both closed: a time zone still waiting when the document reloads (the code that saves it may not have come
  yet) was lost, and one lost with that code overwrote the stored language. Storage now holds a list: the pick and what has not applied. A change that has applied is not in it, and once
  the reload is under way the old document applies nothing more, so none is made twice. Choice 1 is corrected.
- **R2-2, fixed** as suggested, with the test.
- **R2-3, fixed.** Each round goes to another address and holds a check of its own. With `pointerdown` out of the listener the test fails.
- **R2-4, fixed.** The service catches what comes after the app's end, for every spec, and reports nothing then. The test waits for the call's body, or for any state but `idle`; no wait was added.
- **R2-5, fixed** the preferred way. Try again lands in the calendar, and the message names it. A change with neither names the settings' section, "Language & region", a text the app has.
- **R2-6, fixed.** The sentences above are corrected, and the README's.
