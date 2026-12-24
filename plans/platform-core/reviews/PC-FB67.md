# PC-FB67: Firefox on Linux stops answering the browser suite

## Implementer notes

PC-FB67 is one item, **PC-F396** (#27). Base pc/PC-FB63 4eb16203b, with pc/PC-FB63 2eedbaada merged at the end. No `docs/` file
changed, and nothing in the product changed: the fault is in Playwright.

### The verdict

**The app runs on. Playwright loses its channel to the page.** The app sends `Cross-Origin-Opener-Policy: same-origin`, for which
Firefox replaces the page's browsing context as the document loads. Playwright's Firefox ships with site isolation turned off,
and with that setting the replacement can cost Playwright its channel, in two ways:

1. **A first load.** The new context stays in the blank page's content process. Each context has a channel of its own that
   numbers its messages from 1, and Playwright tells a new channel from an old one by the process alone. When the old channel's
   acknowledgement of message 12 is lost in the replacement, the new channel's message 12 is dropped as a repeat of it. That
   message names the page's own script world, so every `page.evaluate` waits for good. The title, the locators and the
   screenshots use another world and still answer.
2. **A reload.** The page moves through other processes, and Playwright can end up on the channel of a process that is discarded.
   The load is never reported, and neither world answers.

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
| The app's main thread is blocked | No telemetry; the page's text cannot be read either | Out. The nightly run's telemetry left at 31.05 s and 32.09 s, which are the app's own 30 s and 1 s timers. In all 73 silent first loads on Linux the title and the app bar's text were read |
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
- `lint:test`: 662 passed, run before the merge and before the last comment change in `tm-sign-in.ts`, not since.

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
2. The reload's cause, which rests on the setting's effect and not on a traced step.
3. `firefox-process.spec.ts` reads Playwright's debug log. A change of its format fails the test rather than passing it.

## Review 1

### Findings

### Responses
