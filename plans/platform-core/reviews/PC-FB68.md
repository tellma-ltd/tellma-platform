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
| Picked; the app was updated | The update service's own toast. Its Reload lands in the language picked. |
| Picked; the message's own chunk is lost too | The recovery reload all the same. Where it is not allowed, the toast every press has, which is in the first bundle and names no language; its Try again reloads into the language picked. |
| Not picked here (the user's stored language, the tenant's, another tab's switch) | No message. See below. |

**Try again** asks for the files in place first. That is enough for a string pack, for the tables' code (asked for under another
address) and in a browser that fetches a lost module again, and it costs no unsaved work. If a module is still lost, it loads
the document again, or says that this could lose unsaved work and stays. So no browser gets a button that never works, and no
browser is told apart by name.

## Choices, and why

1. **The pick waits in the tab's session storage** (`tm.switch`), and the next document makes it as an ordinary switch, before
   its first frame. The boot record alone does not do: in a tenant the user's stored language goes over it. Writing the choice
   to the server before the reload was the other way; it would have stored a language the user never saw work, and turned the
   user's other devices to it. The new document starts in the old language and enters the new one only once it is in, so a file
   that stays lost can never cost the user a working app.
2. **The pick is dropped** when the user closes the toast, leaves the tenant or picks again, and by a document of another place
   than the one it was made in, which may offer other languages, or of another user: after a session expires, the next one may sign in
   at the same address, and the pick would have been saved as theirs. So a reload an hour later brings no surprise.
3. **A language nobody pressed for** says nothing. Telemetry now records the loss (`tm.l10n.strings`). Every navigation asks for
   the files again, as before, and now also asks for the recovery reload: a browser that keeps the file failed can have it no other way.
   The reload comes only with a navigation, never while the user reads or types, and only where nothing would be lost. A
   document such a reload started asks for no other. Without that, a file lost for good would load every page twice, for a
   language the user may not care about. The tab's next document, however it starts, asks anew. So a tab nobody touches
   stays in the old language until the user moves.
4. **Its place in the code.** `tmPressFailure` and `tmChunkFailure` decide as for any press. What is new is the message and the
   rule above, in a chunk of their own (`tm-switch-failure`, 0.89 KB).
5. **A calendar the user picks** went through the same silent catch. It now gets what every press gets, in the general words.
   It cost no code.
6. **The language's name** is in the language the app shows ("Arabic", "الإنجليزية"), not the menu's native one, so that it reads
   and is spoken as part of the sentence.

## Bytes won back

The first bundle's part cost 0.29 KB in its first version, which measured 58.15; the entry point had 0.14 left. Won back 0.26 KB,
with no limit raised (the two further faults and the checks on the kept pick then took 0.04):

- the sentences about dropped search parameters, and the one about a missing boot script, were only ever shown in development,
  but shipped; a production build now drops them;
- the advice in the step-up challenge's error is development's alone (the error itself stays);
- `tmPressFailure` names its three texts instead of reading them through the error views' table.

## Tests

| Test | What it holds |
|---|---|
| `tm-switch-failure.spec.ts`, "that the user picked" (20) | the reload once, landing in the language in and outside a tenant, over the stored one, and saved; the message when the new document fails too; unsaved work, before and after; Try again in place; the announcement; offline and a later pick, both ways; a file that is no module; the update's toast; the message in Arabic; the tenant's default; the tenant's settings not in yet; a document of another place, or of another user; the browser's error over Transloco's; the message going away on another pick, on leaving the tenant and on closing |
| The same, "when the message's own code is lost too" (2) | the reload; the toast from the first bundle, and its Try again |
| The same, "a calendar" (1) | the general press |
| The same, "that nobody picked here" (5) | silence and telemetry, then one reload at the next navigation; in place where the browser can; nothing over unsaved work; the start in the device's language; no second reload |
| `recovery-reload.spec.ts` (EN, AR) | every file of the switch lost behind a live worker, the message's code too: one reload, the same page in the other language, no toast |
| `chunk-retry.spec.ts` (EN, AR) | the pick over an unsaved edit: the message names the language, the edit stays through Try again, and once the edit is done Try again lands in the language |

In Arabic the flows pick English, whose strings every page has already. What can be lost there is the code that saves the
choice, so the Arabic flow loses that file.

**Seen to fail.** I took these out, a few at a time, and each has at least one test that then failed: keeping the pick; dropping it on
the next pick and on closing; the wait for the tenant's settings; the check of the place and of the user; the press's toast when the message's code is lost; Try again's
reload; its limit to lost modules; the offline text; the update's toast; the toast closing by itself; the name for the tenant's default;
the reload and the telemetry nobody pressed for, and its limit to one; the two faults above. The first rounds showed three rules that no test held (the limit to one
reload, the wait for the settings, the check of the place). Each has one now; the first of them uncovered the second fault above.

**What to examine hardest.** `ɵready()` making the kept switch before the first render, beside a tenant whose settings come late; the pick's
life in session storage; and the silence toward someone whose stored language never loads.

## Spec sentences to change

- **0024 §7.2, step 1.** "cannot load, the app stays as it is, in its language." Add: "What follows depends on who asked (§7.3)."
- **0024 §7.3**, a new bullet after "A lost feature table": "**A language that does not load.** The app stays whole in its previous
  language. When the user picked it here, the press follows §4.4: the recovery reload where it is allowed, and the next document
  makes the switch before its first frame, over the stored preference, and saves it; else a sticky toast that names the language
  and says why, with Try again, which loads in place first and reloads the document when a module stays lost. When nobody picked it here (a stored
  language, the tenant's, another tab's switch), nothing is said: telemetry records the loss, and each navigation asks for the files again
  and may ask for the recovery reload, except in a document that such a reload started. A launch whose language is lost
  starts in the device's last one."
- **0024 §4.4, "A press with no place for a view."** Add after the first sentence: "A pick of a language or a calendar is such a press."
- **0024 §4.4, "A load nobody waits for."** Add: "A language nobody picked here says nothing either (§7.3)."
- **0024 §4.4, "Scope"**, the list of what the recovery reload covers: add "a language's or a calendar's files".
- **0024 §11.** Add the texts: "Couldn't load {language}", and offline "You're offline. Check your connection, then try again."
- **0024 §13**, the `TmLocalization` row: add "a picked language that does not load: the reload into it, the message, Try again, offline; one nobody
  picked: silence and one reload at a navigation". The lost-chunks flow: add "a language's files lost: one reload into the language picked, and over unsaved work the message".

ARCHITECTURE.md says nothing of a failed switch, so nothing there disagrees.

## Sizes

| | Before | After | Limit |
|---|---:|---:|---:|
| `@tellma/core` | 57.86 | 57.93 | 58 |
| the same at gzip level 9 | – | 57.83 | 58 |
| `tm-switch-failure`, new | – | 0.89 | 1 |
| `@tellma/locale-ar/shell-strings` | 2.65 | 2.72 | 3 |
| Acme's first frame | 56.39 | 56.49 | 56.5 |
| Acme's initial JavaScript | 243.80 | 243.93 | 260 (warns at 244) |
| Acme's search route | 121.75 | 121.76 | 122 |

Little is left: 0.07 KB in the entry point, 0.01 in the first frame, and 0.07 before the initial JavaScript warns.

## Checks

On the final tree, two workers each: client build; sizes; typecheck and emitted typecheck; lint and its own tests; the API check (no change);
`ng test core`, whole (5610 passed); the Arabic package's and Acme's client tests; Acme's Release publish with its budgets; the
browser package's typecheck and format; and, over that publish, `chunk-retry`, `recovery-reload`, `language-errors`,
`entity-language-switch`, `tenant-languages` and `launch` in Chromium, English and Arabic: 80 passed, no retry.

An earlier whole run of the core tests, on a tree that lacked only the checks of the place and the user, had one failure: `provide-tellma.spec.ts`, "sweeps the user's other sessions at idle
after the first page's render", whose code this item does not touch. It passed with its file and in the final whole run.

**Not run:** Firefox and WebKit; the other browser specs; any .NET test (no C# changed); the nightly tier. No browser flow
covers a language nobody picked, an offline pick, or a reload whose message chunk did load: units hold those.

## Review 1

### Findings

### Responses
