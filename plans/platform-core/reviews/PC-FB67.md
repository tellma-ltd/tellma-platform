# PC-FB67: Firefox on Linux stops answering the browser suite

## Implementer notes

PC-FB67 is one item, **PC-F396** (#27). Base pc/PC-FB63 4eb16203b, with pc/PC-FB63 2eedbaada merged at the end. No `docs/` file
changed, and nothing in the product changed: the fault is in Playwright.

### The verdict

**Playwright loses its hold on the page.** At a first load the app was shown to run on. At a reload that was shown for a small
page with the same header, and is inferred for the app. The app sends `Cross-Origin-Opener-Policy: same-origin`, for which
Firefox replaces the page's browsing context as the document loads. Playwright's Firefox ships with site isolation turned off,
and with that setting the replacement can cost Playwright its channel, in two ways:

1. **A first load.** The new context stays in the blank page's content process. Each context has a channel of its own that
   numbers its messages from 1, and Playwright tells a new channel from an old one by the process alone. When the old channel's
   acknowledgement of message 12 is lost in the replacement, the new channel's message 12 is dropped as a repeat of it. That
   message names the page's own script world, so every `page.evaluate` waits for good. The title, the locators and the
   screenshots use another world and still answer.
2. **A reload.** The page changes process, and now and then neither world answers again. On Linux the load was never reported
   either (51 of 51). Which step loses the page was not traced.

**What is shown for reloads, and what is inferred:**

- *Shown, the app on Linux:* the fault depends on the setting, 51 of 400 reloads against 0 of 1,800.
- *Shown, a small page with the same header, on Windows, the shipped setting:* 20 of 256 reloads fell silent. In all 20 the
  server had sent the new document, which had fired `load`, held its text, and went on sending a request from a timer for the
  3 s it was then watched, some 10 s into the silence. Playwright saw those requests too. In 3 of the 20 `page.reload` had
  reported the load. With the setting, 0 of 460.
- *Shown, the same page:* another load does not always help. Another reload brought the page back in 8 of 11, and in 3 fell
  silent again. A `goto` brought it back in 4 of 9; the other 5 were reported as interrupted, though in 2 of them a script was
  then answered.
- *Inferred:* that the app too ran on in its 51 silent reloads, and in the first sighting. The symptoms and the cure are the
  same, but no request of the app was recorded there. That Playwright is left on the channel of a discarded process, or on none,
  is a guess.

Playwright has a report of the first: [issue 42731](https://github.com/microsoft/playwright/issues/42731), the same message 12,
on 1.63.0. It was closed on 22 September 2026 with the label v1.64. We are on 1.61.1. The pull request linked to it adds only a
test, so that 1.64's browser holds the fix is my inference, not something I checked. It says nothing of reloads.

### What the four sightings have in common

Each is Firefox at a document load of the app. Three are first loads and match way 1; the fourth is the users page after a
reload and matches way 2. I matched them by their symptoms. Only the nightly run 51596550458 left a report to read: its page
snapshot, taken after the failure, shows the home page drawn in full while every script evaluated in the page hung.

### The hypotheses

| Hypothesis | What tells it apart | Outcome |
|---|---|---|
| The app's main thread is blocked | No telemetry; the page's text cannot be read either | Out for first loads. For reloads unlikely, not excluded for the app: a small page's timer ran on in 20 of 20. The nightly run's telemetry left at 31.05 s and 32.09 s, which are the app's own 30 s and 1 s timers. In all 73 silent first loads on Linux the title and the app bar's text were read |
| The browser is short of memory or a process died | A crash event; other pages suffer too | Out. No crash was reported, and the next page in the same browser loaded |
| Playwright lost its channel, at a first load | A message dropped as a repeat of a different one, once for each silent page | In. 73 dropped messages for 73 silent pages, the same count in each of the four jobs, each one the main world's announcement |
| Playwright lost its channel, at a reload | Silent reloads without a dropped message, gone when the process stays the same | In, by the setting's effect and the protocol log: without the setting a reload opens another channel, with it none. I did not trace which step loses the channel |

### The figures on Linux

Run 51610242445, the published Acme app, GitHub's Ubuntu runners, four jobs a setting, three pages at a time. The browser was
instrumented to log a dropped message, and changed in no other way.

| | First loads | Silent | Reloads | Silent | Dropped messages |
|---|---|---|---|---|---|
| As Playwright ships it | 3,886 | 73 (1.9 %) | 400 | 51 (12.8 %) | 73 |
| With site isolation | 2,412 | 0 | 1,800 | 0 | 0 |

At the shipped rates the second row would have held about 45 and 230. With none seen, the true rates are below about 0.13 % and
0.17 % (95 %).

### The fix

- **`playwright.config.ts`**: the `firefox` project sets `fission.webContentIsolationStrategy: 1`, Firefox's own default for the
  people who use it. The app has a process of its own, and a reload keeps process and channel. Playwright turns isolation off
  because it cannot follow a frame of another site into its own process; its configuration file says so. The app has no such
  frame.
- **`leaveApp`** (`support/acme.ts`): with the setting, `page.goto('about:blank')` from the app is always reported as
  interrupted by another navigation to `about:blank` (12 of 12 on a small server). That broke the `zone-labels` flow. In
  `leaveHeldWrites` a `catch` hid it, so its aborts could have begun before the page had left. Both now leave for `data:,`.
- **The page watch**: when a document does not answer, the report also says whether Playwright read the page's text in its own
  world. That separates a page that stands still from a lost script world. The two reads run side by side, so the report takes
  no longer.
- **The suite's README** has the finding in plain words, beside the note on Chromium's new tabs.

No time limit, retry or quarantine was added.

### The tests

- **`specs/firefox-process.spec.ts`** launches Firefox with the project's own launch options and reads Playwright's protocol log.
  It checks that the app's first load opens one channel from a fresh process and that a reload opens none. It reads what the
  browser reports, so it fails when the setting goes or an update ignores it. Seen failing against the app without the setting:
  the first load's channel then starts at `id-4`, in the blank page's process, and the reload opens another channel.
- **`specs/page-watch.spec.ts`** covers the watch's new line, with an evaluation that is never answered. Seen failing without the
  line. **`tm-page-report.spec.ts`** covers its wording.
- `zone-labels` failed in Firefox while it still left for `about:blank`, and passes with `leaveApp`.

### The other Firefox projects

Only `client/e2e` has one, for the showcase. Neither of its two servers sends the header, so it keeps Playwright's setting. The
identity suite runs in Chromium alone.

### Deviations

- Two of the four dispatches were used. The first (51606464472) gave no evidence: I had installed Firefox alone, and the suite's
  setup signs in with Chromium.
- The probe and the changed workflow were commits of this branch and are taken out again; `nightly-tier.yml` equals the base's.

### Checks

On the merged branch, on Windows, the published Release host with SQL Server in a container, two workers:

- Every `@cross-engine` flow in Firefox, the quarantined one included: 29 passed, 2 skipped (two settings flows that skip
  Firefox). They include the email and file viewer frames, the realtime and hung-leader flows and the warm launch.
- `page-watch`, `my-settings`, `pins` and `language-errors` in Chromium: 31 passed.
- The cross-engine flows of `language-errors` and `my-settings` in WebKit, which now leave through `leaveApp`: 4 passed.
- The E2E package's typecheck, lint and test (24 passed).
- The client's lint, typecheck, typecheck:emitted, `core-testing` unit tests (96 passed), build, size:check and api:check; the
  Acme client's lint and unit tests (55 passed). Its Release build ran within the publish. `core-testing` is not in the size
  table, and no size limit changed.
- `lint:test`: 662 passed, before the merge and again after review 1's fixes.

On Linux, before the merge: every `@cross-engine` Firefox flow but the quarantined one, twice in each of two jobs: 112 passed,
8 skipped. `firefox-process.spec.ts` then compared the two loads in two steps; it has since run here alone.

**Not run:** the full Chromium suites, the other flows in WebKit, the showcase's browser suite, the .NET tests, and the merged
branch on Linux.

**A trap for others:** my first local publish used the build tool compiled earlier in this worktree, so its `index.html`
preloaded four fonts and the cold launch's font flow failed, 10 of 10 with either setting. With the tool compiled again it
preloads one and the flow passes. A publish does not compile the tool itself; `pnpm install` does.


### What to examine hardest

1. Whether running Firefox with isolation hides anything the suite should see. A frame of another site would be invisible to
   Playwright; the email and file viewers' frames are `blob:` frames of the app's own origin, and their flows pass.
2. The reload's cause, which rests on the setting's effect and a small page's timer, not on a traced step or the app itself.
3. `firefox-process.spec.ts` reads Playwright's debug log. A change of its format fails the test rather than passing it.

## Review 1

### Findings

Range read: `git diff 2eedbaada f93f1bd59`. Nothing was built or run (D-424). The figures were counted again from the logs of run
51610242445, and the mechanism was read in the Juggler sources of the installed Firefox build 1532. 0 blocking, 1 major, 2 minor.

**R1-1 (major): the conclusion for a reload is stated as fact, and the evidence does not show it.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/README.md:443-447`; this file, lines 10, 19 and 36.

- The README says of both cases "The page itself runs on". For first loads that is shown: all 73 silent pages gave their title and
  the app bar's text. For reloads nothing shows it. In all 51 silent reloads the load never ended, no script was answered, and the
  locator's text timed out. The title was silent in 28 and was Playwright's made-up "Loading https://…/1" in the other 23.
- That is what the hypothesis table gives as the sign of a blocked main thread ("the page's text cannot be read either"). The row
  is still marked "Out", on first-load evidence and a first-load nightly alone.
- "Playwright can end up on the channel of one that is discarded" is a guess too, as the notes admit ("I did not trace which step
  loses the channel"); the README drops that caveat. The Juggler sources allow another course: `_willChangeBrowserRemoteness`
  removes whichever actor is bound at that moment, which would leave the page with no channel at all.
- "Only another load does [help]" was not tried: the probe closed each silent page. The upstream report says it of first loads.

What is shown for reloads is that the one setting takes the rate from 51 in 400 to 0 in 1,800, so the fault depends on the process
change. That is a good reason for the fix, but not proof that the app ran.

Failure scenario: #27 began as a reload and would be closed as "the app runs on". A later reload that hangs with neither world
answering, an app fault included, is then put down to Playwright on the README's word.

Fix: in the README, keep "the page runs on" for first loads. For reloads, say that neither the scripts nor the text answered, that
the cause was not traced, and that the setting ends it. Limit "only another load does" to what is known. In this file, limit the
verdict and the table's first row to first loads. The comment on #27 should say the same. To settle it instead, a probe could
record whether a silent reload's page still sends its 30 s telemetry, which Playwright reports from the browser's own process.

**R1-2 (minor): other distributions get the fault and no word of the cure.**
`client/projects/core/tellma-core-testing/README.md:9`; `client/projects/core/tellma-core-testing/e2e/tm-sign-in.ts:84`.

The platform's own host sends the header (`src/core/Tellma.Core.AspNetCore/Surfaces/SpaHosting.cs:65`), so any distribution whose
suite has a Firefox project meets the same silence: 2 first loads and 13 reloads in 100 on Linux. The setting and its reason are
only in Acme's configuration and README. The published package, which such a suite builds on, says nothing of them; `signInAs` now
suggests `data:,` with no reason why `about:blank` will not do. The package's README also still describes the watch's report
without its new line.

Fix: a short note in the package's README, giving the Firefox preference, why it is needed, and that a flow then leaves the app for
`data:,` because `about:blank` is reported as interrupted. Add to `tmWatchPage`'s entry that a document which does not answer is
also asked for its text.

**R1-3 (minor): the watch's new test leaves the page's `evaluate` stubbed.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/page-watch.spec.ts:106-113`.

The `finally` stops the watch but does not put `page.evaluate` back. When the test fails, the suite's fixture reads its own report of
the same page afterwards. Each of its four reads through `evaluate` then waits out its 5 s, about 20 s more, and the printed report
says the document, the store and the worker did not answer. That is the stub speaking, in the one report meant to explain the
failure.

Fix: restore it in the `finally`, for example `delete (page as { evaluate?: unknown }).evaluate;`, which uncovers the class's method.

**Checked, with no finding**

- *Figures.* The tallies give 3,886, 73, 400 and 51 as shipped, and 2,412, 0, 1,800 and 0 with the setting. The 73 dropped messages
  match the silent first loads job by job (18, 22, 11, 22). Every one is message 12, a script context's announcement (`id-8`) taken
  for a `pageNavigationStarted`. No fault counted was an error rather than a silence. The flows' jobs show 56 passed and 4 skipped
  each.
- *Mechanism of the first load.* The content side's channel id is `'process-' + processID`, its numbering starts at 1, and the
  browser side clears its answered messages only when that id changes. This agrees with upstream issue 42731.
- *The setting's reach.* Every Firefox the Acme suite starts takes it: the project, the quarantine job through the same project, and
  the loader through the project's options. The smoke, the development server's check, the global setup, the real tabs and the
  persistent context are Chromium's. No spec that sets its own `launchOptions` is a `@cross-engine` one. The showcase's servers do
  not send the header.
- *Frames of another site.* The app's policy is `frame-src 'self' blob:`, the identity server's pages hold no frame, and the email
  and file viewers' frames are `blob:` ones, whose flows passed on Linux with the setting.
- *`leaveApp`.* `goto` resolves only once the empty document has loaded, and rejects otherwise. The `catch` in `leaveHeldWrites` is
  the old one, with its reason stated. The `goto('about:blank')` calls that remain are in flows Firefox does not run.
- *The watch's line.* The second read starts with the first and has the same limit, so the report's 27 s bound holds. A late
  rejection is caught, and a page that is closed or has left the app is not asked.
- *The process test.* It fails without the setting by a fixed property, not by the rare loss. It was seen failing on Windows only;
  on Linux it was seen passing, four times, in its earlier two-step form.
- *Leftovers.* Nothing of the probe or its workflow is in the range, and no plan, ruling or finding id is in code, comments or
  test names.

### Responses

**R1-1. Fixed, and probed.** The finding is right: nothing I had showed that a page runs on after a silent reload, and "only
another load does" was wrong. A small page with the header, whose timer sends its server a request every 200 ms, settles it for
that page: it ran on in 20 of 20 silent reloads. For the app it stays an inference, marked as one. The suite's README, the verdict
and the table's first row above now say what was shown for which, and the step that loses the page is called untraced.

**R1-2. Fixed.** The package's README has a section for a suite that runs Firefox: the preference, its reason, `data:,`, and the
limit on frames of another site. `tmWatchPage`'s entry names the new line, and `signInAs` says why not `about:blank`.

**R1-3. Fixed.** The `finally` uncovers the class's `evaluate` again. Checked by making the test fail on purpose: the suite's report of the
page now gives the document, the store and the worker in full, where it said "no answer in 5 s" of each, and the failed test takes
23 s where it took 43 s.

**Checks after the fixes.** `page-watch` in both Chromium projects: 24 passed. The E2E package's typecheck and lint. The client's
lint, typecheck, typecheck:emitted, `core-testing` unit tests, build, size:check, api:check and lint:test (662 passed), and the
Acme client's unit tests (55 passed). Not run again: the Firefox and WebKit flows and the Acme Release build, since after them only
comments, READMEs and the watch's Chromium test changed. No dispatch was made; two of the four stay unused.

## For issue 27

> **Cause.** This is a fault between Playwright and its build of Firefox. Our host sends `Cross-Origin-Opener-Policy:
> same-origin`, for which Firefox replaces the page's browsing context as the document loads. Playwright turns Firefox's site
> isolation off, and in that state it can lose its hold on the page during the replacement.
>
> **First loads (the three later sightings, matched by their symptoms).** Playwright drops one message of the new page as a
> repeat of an old one, the message that names the page's script world. Every `page.evaluate` then waits for good. The app runs
> on. We loaded the Acme app 3,886 times on GitHub's Linux runners: 73 loads fell silent, a dropped message was logged for each,
> and the page's title and text could still be read in all 73. Playwright has a report of it: microsoft/playwright#42731.
>
> **Reloads (the original sighting, the users page).** 51 of 400 reloads of the app fell silent on the same runners. Here neither
> the scripts nor the text answer, so the app could not be seen to run. A small page with the same header did run on, in each of
> 20 silent reloads, by the requests its timer kept sending. We take the app to do the same but did not show it, and we did not
> trace the step that loses the page.
>
> **Fix.** The suite's Firefox now runs with site isolation on, as it does for people who use Firefox. With it, none of 2,412
> first loads and none of 1,800 reloads of the app fell silent. A test checks what the browser reports, so it fails if the setting
> is lost or a Playwright update ignores it. No time limit, retry or quarantine was added.
>
> **If it comes back.** The failed test's page watch now says whether the page's text could still be read. If it could, the app
> was running. If it could not, treat it as a new sighting, and do not put it down to this fault without other evidence.
