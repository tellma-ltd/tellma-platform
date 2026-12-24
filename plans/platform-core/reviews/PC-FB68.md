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
| Picked, and since then replaced by another pick or another tab's switch, or left behind with its tenant | Nothing: no reload, no message, nothing stored. |
| Not picked here (the user's stored language, the tenant's, another tab's switch) | No message. See below. |

**Try again** asks for the files in place first. That is enough for a string pack, for the tables' code (asked for under another
address) and in a browser that fetches a lost module again, and it costs no unsaved work. If a module is still lost, it loads
the document again, or says that this could lose unsaved work and stays. So no browser gets a button that never works, and no
browser is told apart by name.

## Choices, and why

1. **A pick is one thing from the press on.** It knows its user and tenant at the press, and whether it is still the latest. The
   recovery asks it right before it reloads, the message before it shows, and the message goes once the answer is no.
   A change of any member replaces it, a time zone too. If the language then fails, nothing says so but the menu and the field, which show the language
   in force: the price of one simple rule.
2. **Session storage holds the pick (`tm.switch`) only across the reload made for it.** It is written in the turn of the reload, by the recovery or by
   the message's Try again, and removed as the next document starts. That one makes it once, before its first frame, and never reloads for it by itself. The
   boot record alone does not do: in a tenant the user's stored language goes over it. Writing the choice to the server before the
   reload would have stored a language the user never saw work. Two reloads are not ours to time, the update's and that of the first bundle's toast:
   there the pick is let go. A pick made while the document is already reloading takes the stored one's place.
3. **A language nobody pressed for** says nothing. Telemetry now records the loss (`tm.l10n.strings`). Every navigation asks for
   the files again, as before, and now also asks for the recovery reload: a browser that keeps the file failed can have it no other way.
   The reload comes only with a navigation, when nothing would be lost and the user has not pressed or typed anything since the files were
   asked for. The listener for that lives in the message's chunk, which loads with the first loss. For the time before, the browser tells only whether
   the page was ever used, so a first loss on a used page waits for the next navigation. (The app's own input clock counts pointer
   moves, which would stop nearly every reload.) A document such a reload started asks for no other, so a file lost for good does not
   load every page twice. A tab nobody touches stays in the old language until the user moves.
4. **Its place in the code.** `tmPressFailure` and `tmChunkFailure` decide as for any press. What is new is the message and the
   rule above, in a chunk of their own (`tm-switch-failure`, 0.95 KB).
5. **A calendar the user picks** went through the same silent catch. It now gets what every press gets, in the general words.
   It cost no code.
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

## Tests

| Test | What it holds |
|---|---|
| `tm-switch-failure.spec.ts`, "that the user picked" (35) | the reload once, landing in the language in and outside a tenant, over the stored one, and saved; the message, and no reload, when the new document fails too, however late; the update's toast, in both documents; unsaved work, before and after; Try again in place; the announcement; offline and a later pick, both ways; a file that is no module; the message in Arabic; the tenant's default; the tenant's settings not in yet; a document of another place, or of another user; a language no longer offered; the browser's error over Transloco's; Try again's reload whatever the 30 s guard says; each way a pick is replaced or left behind, before its file fails, during the check, while it waits and while the document reloads; storage empty at every other time |
| The same, "when the message's own code is lost too" (2) | the reload; the toast from the first bundle, and its Try again |
| The same, a calendar (2) | the general press; one that was replaced |
| The same, "that nobody picked here" (10) | silence and telemetry, then one reload at the next navigation; in place where the browser can; nothing over unsaved work, a press, a key, or a pick of the user's; a page used before the first loss; a reload again once the user's own pick has applied; no check for a file that is no module; the start in the device's language; no second reload |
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
check for modules alone; the calendar; the field.

Two of these rules (the check after the update check, and Try again past the 30 s guard) had no test that failed at first; each has one now.

**What to examine hardest.** `#make` and `ɵready()` in the localization service, and the moment between a reload's request and the document's end.

## Spec sentences to change

- **0024 §7.2, step 1.** "cannot load, the app stays as it is, in its language." Add: "What follows depends on who asked (§7.3)."
- **0024 §7.3**, a new bullet after "A lost feature table": "**A language that does not load.** The app stays whole in its previous
  language; a launch starts in the device's last one.
  - *The user picked it here.* The press follows §4.4. Where the recovery reload is allowed, the pick crosses it in session storage: written in the turn
    of the reload, removed as the next document starts. That document makes the pick once, before its first frame, over the stored preference, and saves it. A failure there shows the
    message and never reloads by itself. A pick of another user or tenant, or one no longer offered, is dropped. Where no reload is allowed, a sticky toast names the language and says why, with Try again: it
    loads in place first, then reloads the document into the language if a module stays lost and nothing would be lost. The update's Reload, and the general toast shown when
    the message's own code is lost, do not carry the pick: the user picks again.
  - *The pick is the user's latest only.* Once the user changes any member of the locale, another tab switches, or the user leaves the tenant, a pick that fails reloads nothing and says nothing.
  - *Nobody picked it here* (a stored language, the tenant's, another tab's switch). Nothing is said. Telemetry records the loss, and each navigation asks for the files again. It may ask
    for the recovery reload, except once the user has pressed or typed since the files were asked for, over a pick of the user's, or in a document that such a reload started."
- **0024 §7.2**, where the Language & region section shows the save's state: "A choice whose files do not load is taken back: the field shows what is in force."
- **0025 §11**, "Session storage holds": add "a pick of a language or a calendar while the document reloads for it (`tm.switch`, spec 0024 §7.3)".
- **0024 §4.4, "A press with no place for a view."** Add after the first sentence: "A pick of a language or a calendar is such a press."
- **0024 §4.4, "A load nobody waits for."** Add: "A language nobody picked here says nothing either (§7.3)."
- **0024 §4.4, "Scope"**, the list of what the recovery reload covers: add "a language's or a calendar's files".
- **0024 §11.** Add the texts: "Couldn't load {language}", and offline "You're offline. Check your connection, then try again."
- **0024 §13**, the `TmLocalization` row: add "a picked language that does not load: the reload into it, the message, Try again, offline; one nobody
  picked: silence and one reload at a navigation; a pick replaced or left behind while its file fails". The lost-chunks flow: add "a language's files lost: one reload into the language picked, and over unsaved work the message".

ARCHITECTURE.md says nothing of a failed switch, so nothing there disagrees.

## Sizes

| | Before | First version | Fix 1 | Limit |
|---|---:|---:|---:|---:|
| `@tellma/core` | 57.86 | 57.93 | 57.95 | 58 |
| the same at gzip level 9 | – | 57.83 | 57.85 | 58 |
| `tm-switch-failure`, new | – | 0.89 | 0.95 | 1 |
| `@tellma/locale-ar/shell-strings` | 2.65 | 2.72 | 2.72 | 3 |
| Acme's first frame | 56.39 | 56.49 | 56.50 | 56.5 |
| Acme's initial JavaScript | 243.80 | 243.93 | 243.92 | 260 (warns at 244) |
| Acme's search route | 121.75 | 121.76 | 121.76 | 122 |

Nothing is left in the first frame, and 0.05 KB in the entry point: the next change to either has to win its bytes first.

## Checks

On the final tree, two workers each: client build; sizes; typecheck and emitted typecheck; lint and its own tests; the API check (no change);
`ng test core`, whole (5633 passed); the Arabic package's and Acme's client tests; Acme's Release publish with its budgets; the
browser package's typecheck and format; and, over that publish, `chunk-retry`, `recovery-reload`, `language-errors`,
`entity-language-switch`, `tenant-languages` and `launch` in Chromium, English and Arabic: 79 of 80 passed, no retry.

The one that failed is `language-errors.spec.ts`, "language-switch: no request, and under 100 ms", on a `client/sync` that fell in the
measured moment; the time was not reached. Repeated alone, it failed 3 of 20 times on this build and 2 of 20 on the first version's, always on that
request. PC-FB63's notes record the same failure on the build before it. The test should wait for the hub's sync before it measures. It is left as it
is, since it is not this item's.

**Not run:** Firefox and WebKit; the other browser specs; any .NET test (no C# changed); the nightly tier. No browser flow
covers a language nobody picked, an offline pick, a replaced pick, the field in My settings, or a reload whose message chunk did load: units hold those.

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
