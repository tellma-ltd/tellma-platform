# PC-FB35: Windows nightly flakes: dashboard tile shift, @perf misses, axe contrast mid-transition, support dialog width

## Implementer notes

PC-FB35 is a fix batch of five items under D-517 (triages D-566, D-568): **PC-F252, PC-F263,
PC-F265, PC-F270, PC-F271**. It has no CHECKPOINTS.md entry; the LEDGER rows, D-566, D-568 and the
brief scope it. Base 5c781370. Four of the five are fixed at their root; PC-F263 is three failures
under one row, of which two are fixed and one, the warm-launch @perf bound, is **not** fixed and
goes back to the orchestrator with its measurements (below, and in the summary's decisions).

Every e2e measurement below is local, on Windows 11, `TELLMA_E2E_SQL=container`, `--workers 1
--retries 0`, over the Acme Release build (`pnpm run build`, then the Acme client's build). Probe
specs were scratch copies under `specs/`, deleted after each run; nothing of them is committed.

### PC-F270: the support dialog measured mid-entrance (test)

**Root cause.** At 390 px the modal panel is 358 px wide (the 16 px `--modal-margin` each side).
The modal's entrance animation (`tm-modal-enter`, `tm-modal-shell.css`) starts the panel at
`scale(0.98)`, and `getBoundingClientRect()` includes transforms: 358 × 0.98 = 350.84, the exact
CI value. "fills the screen below sm" read the box as soon as the form showed; under the parallel
`ng test core` run the animation had not yet ended.

**Proof.** A temporary copy of the test held the entrance at its first keyframe (a 3 s
`steps(1, end)` animation): the old test measured **350.8399658203125** and failed (`>= 351`), the
fixed test, which waits for the animation, passed (358). Reverted.

**Fix.** The test waits for the page's finite animations (`tmAnimationsEnded()`, the shared unit
helper in `tm-layout.testing.util.ts`) before reading the box. The screenshot test in the same file
now uses the same helper instead of its own `getAnimations()` wait (same behaviour, but the helper
skips endless animations, which the local copy would have waited on forever).

### PC-F265 and PC-F271: axe read colours mid-transition (harness and test)

**PC-F265 root cause.** device-zone.spec.ts:362 scans the zone prompt right after it shows. The
prompt is a centred modal, which fades in (`tm-modal-enter`, opacity 0 to 1). The hint
(`.tm-zone-prompt__hint`, `--text-secondary` at 12 px) rests at 5.78:1 (light, #56686F on #FEFEFE)
and 6.16:1 (dark); axe rates the colour as drawn, so at opacity about 0.9 the hint reads about
4.6:1 and at 0.8 about 3.7:1, under AA. The e2e axe harness (`@tellma/core-testing/e2e`'s
`tmAxeViolations`) scanned the page "as it stands", with no settle, unlike the unit harness.

**PC-F271 root cause.** Both CI failures (50500863278 job 155823682271, 50509089169 job
155849139418) are color-contrast on `.tm-details__edit` at the General tab's view-mode scan
(admin-axe.spec.ts scan at /2/settings/general), the only tab scan there that waited for Edit to
be *visible* rather than *enabled*. A probe recorded Edit frame by frame on a warm launch of that
tab: natively `disabled` with no `aria-disabled` and no reason at 319 ms (as spec 0031 wants for a
transient cause), enabled at 465 ms, then a colour transition of about 130 ms (six running
transitions; background rgb(203,214,217) to rgb(38,87,103), text rgb(94,112,118) to
rgb(254,254,254)). The product is right; the scan could start while Edit was still disabled (no
transition yet for the scan's own animation wait to find) and read it part way through the change.

**Fix (one shared harness fix, plus the test's wait).**
- `client/projects/core/tellma-core-testing/e2e/tm-axe.ts`: the scan first waits for every
  finite animation and transition of the document to end (endless ones, such as a spinner's, are
  left running), as the unit harness already did. Every one of the e2e axe scans (about 200 calls)
  now rates colours at rest; the README's entry says so.
- `admin-axe.spec.ts`: the General tab's scan waits for Edit to be enabled, as the other tabs'
  scans do, so the transition has started before the harness looks for it.

**Proof.** A temporary copy with the old harness and the prompt's entrance slowed to 4 s
(linear): see "Local runs" for the negative control's result; the final runs use the new harness
unmodified.

### PC-F263: three @perf/axe failures under one row

**(c) details-axe.spec.ts:148, `aria-prohibited-attr` on the band (product).** The details band
is `<section aria-labelledby={titleId}>` (spec 0031 §5.3: a region labelled by the title). While
the record loads with nothing held, the title is a `tm-skeleton` (aria-hidden), so the section has
no accessible name, which makes its role `generic`, on which `aria-labelledby` is prohibited. axe
reports that as a violation when the section's subtree has no text yet (and as needs-review once
it has text), which is why it came and went with the scan's timing (the "Loading, with nothing
held" scan). The band carries only two ARIA attributes, `aria-labelledby` and `aria-busy`, and
`aria-busy` is global (permitted on every role), so `aria-labelledby` is the one axe flags. The
orchestrator's extra sighting (pc/PC-FB36 nightly 50543877464, Windows shard 1: the dark case on
chromium, `aria-prohibited-attr -> section` from the scan at details-axe.spec.ts:162) fits: the
cause is the same in either language and theme. A local probe that held the invoice's read showed
`aria-labelledby` pointing at an empty title while the skeleton showed; axe reported nothing there
only because the band already held text (its field labels), which makes axe's verdict
needs-review rather than a violation.

**Fix (product).** In `tm-details-frame.ts` the band carries `aria-labelledby` only once the title
has a name or a text (the same test the `h1` uses to choose its skeleton), and becomes the labelled
region when the name lands. The details-host unit test for the loading state now asserts no label
while the skeleton shows and the title's id once the name lands.

The `/details` entry point paid for it: the first form (a `computed` on the frame) measured 29.52
KB (30,223 B) against the 29.5 ceiling, the inline binding 29.51. Savings taken, as the budget note's
earlier entries did: `tm-details-tabs`' development check reads `ngDevMode` itself rather than
through `tmDevMode()`, so the production build drops the check and its message; measured **29.43
KB (30,134 B)**, under the ceiling, which is unchanged.

**(b) search-feedback.spec.ts:119, Enter's frame 2 (test).** Reproduced locally on chromium-ar: 4
of 22 runs of the spec on the base build failed with frame 2 (1 of 5 in the first baseline run).
A probe that logged each frame after Enter caught the failing case: at frame 1 (25 ms after the
key) the URL had already changed (pushState at 4 ms) but the route host showed its page skeleton
with `aria-busy`, and the page came in frame 2 (67 ms): the route host took its loading path, so
its synchronous path's preconditions were not all met (the page's component not yet settled).
The preload's chunks arrive in waves (each wave the imports of the one before): in the probe the
waves landed from 183 ms to 15 ms before Enter, the last wave 15 to 60 ms before it in passing
runs and 15 ms before it in the failing one. The test's "two idle periods" end whenever the main
thread is idle, which it is while the next wave is on the network, so Enter could beat the
preload's last wave. A user pressing Enter that early gets the skeleton and the page a frame later,
which spec 0024 §4.4 allows (the instant path is for a preloaded route). Fix: `preloadLanded()`
in `support/search.ts` runs the highlight's key and waits until the page has been idle once (the
preload's idle callback, queued first, has then run), no script fetched since is still on its way
and none has started for 300 ms (the widest gap between waves seen locally was 58 ms), and the page
has been idle once more (the last modules evaluate). See "Local runs".

**(a) nightly.spec.ts:117, the warm launch within 300 ms with the CPU slowed four times: not
fixed, back to the orchestrator.** Measured locally (chromium, warm, 4x CDP throttle) where the
time goes:
- The harness adds nothing: an init script's in-page mark of the first frame whose `h1` reads the
  greeting and is visible, taken on alternate launches, equals `headingShownAt` within 1 ms (4x:
  2356 to 2520 ms either way; 1x: 198 to 462 ms).
- The time is main-thread CPU in the app's own launch. One profiled 4x launch (2090 ms to the
  heading): `main-*.js` (694 KB decoded) 924 ms self time, native work ("(program)": parse,
  compile, style and layout) 656 ms, idle 181 ms; long tasks summed about 1.7 s of the launch. The
  shell renders at about 1.3 s; the home's 40 lazy chunks are fetched after it (1274 to 1660 ms),
  each in a few ms from the worker's cache, so the network adds little; their evaluation and the
  home's render take the rest.
- On CI the same bound is 600 ms (multiplier 2): the Windows medians were 760.8 and 764.7 ms
  (50528813461 shard 1, both attempts), and 600.8 ms in pc/PC-FB36's dispatch 50538670363 (passed
  on retry), so Windows sits at or over the bound; Linux passed in the same nightly. Locally the
  median is 1.99 to 2.61 s (5 of 5 failed), so this machine cannot hold it at all.
So it is neither a harness cost nor a fault a fix batch can remove: it is the launch's CPU cost,
of which the Windows runners' medians run 27% over the CI bound. Scoping the bound to the
runner needs the Linux median of the same build to state the ratio, which the nightly does not
record (the annotation is only in the report artifact, not in the job log). Options, for a ruling:
a Windows-only multiplier once a nightly records both medians (the test could print a `::notice`
of its median, as the cold launch does); or a performance item on the launch's CPU cost (the main
bundle's evaluation and the home's lazy chunks); or an amended bound.

### PC-F252: the assignments tile's relative times tick past a digit (test, plus a product question)

**Root cause.** The shift CI recorded (job 155802118055) is three `span.tm-attention-row__end`
moving 1340.78 to 1333.92 with their right edges fixed, 56.22 to 63.08 px wide: the home
assignments list's end slot (amount, `tm-relative-time` narrow, New) grew 6.86 px. The three
seeded assignments (`AcmeSampleDataStep`, invoices 18 to 20) are as old as the host: 7 min 56 s at the CI test, and
the test's two `page.clock.fastForward('01:05')` moved them past ten minutes, "9m ago" to "10m
ago", one more digit. The slot is end-aligned in LTR, so its start edge moves, which the Layout
Instability API reports as a shift. A scratch page with the same row confirmed it in LTR and
recorded no shift in RTL. Whether a run fails depends only on how old the host's seed is when the
flow moves the clock, which is why it came and went.

**Fix (test).** `pinAssignmentTimes()` (`support/dashboards.ts`) answers the tenant's
`assignments/summary` with the server's own answer, each list's rows dated two hours before the
flow (a second apart, order kept), so every relative time reads "2h ago" through the flow. The
geometry file installs it before `openTenant`, so the stored document and every later read agree.
The test's subject is the report tiles' boxes and status lines; the assignments tile's text
changing on its minute tick is the relative time's specified behaviour (spec 0023 §4.5: "keeps the
text current"), so the flow keeps it from changing rather than tolerating a shift. No shift
tolerance changed.

**Product question (not changed here).** A relative time that gains or loses a digit or changes
its unit ("9m" to "10m", "59m" to "1h", "9h" to "10h", "23h" to "1d") changes its slot's width once
a minute at most. Where the slot is end-aligned, its start edge moves: a real (if tiny) layout
shift for the user, which the Layout Instability API reports in LTR. In RTL the same slot keeps its
start (right) edge and records none (a scratch page with the home row, both directions). Every
relative time in an end-aligned or fixed-geometry slot:

| Surface | Slot | Rules it touches | Shift |
|---|---|---|---|
| Home assignments tile (`tm-assignment-list`, home variant; spec 0028 §7.4) | `tm-attention-row__end`, a `flex: none` row slot (amount, the time narrow, New) at the row's end, so the main column gives up what it gains | 0023 §2 "Reserved space" (not listed) and "Tabular digits" (each digit the same width, not their count); 0035 §18's Stable layout row, whose `dashboard-geometry.spec` asserts zero layout shift and is the one CI tripped | measured: 6.86 px per row (56.22 to 63.08 px), score 0.0000132 for three rows crossing together (job 155802118055 and the negative control); LTR only |
| Bell notification rows (`tm-bell-panel.ts:301`; spec 0028 §6.2, the time `narrow`) | the same `tm-attention-row__end`, a column of the time over the unread dot, so the time alone sets its width | 0023 §2 as above; 0035 §18 does not cover the panel, and no bell test asserts zero shift | estimated: one digit of `--text-xs` tabular digits, about 6.9 px (the home's measure, same font and size), per row that crosses; rows created at different minutes cross at different ticks, so usually one row at a time, a score near 0.000004 at the home's viewport; LTR only |
| Tray assignment rows (`tm-assignment-list`, tray variant; spec 0028 §7.2-§7.3) | `tm-attention-row__end` as a column of the time over New; the width is the wider of the two, so the time moves the slot only when it is the wider (always on rows without New) | 0023 §2 as above; no tray test asserts zero shift | estimated: as the bell, about 6.9 px per crossing row, none while New is the wider; LTR only |
| Job details page, "Started {relative}" (`tm-job-details-body.ts:155`; spec 0028 §10.5, `long`) | a start-aligned line of its own in the progress block, which 0028 §10.5 makes "of fixed geometry, so a status change moves nothing" | 0028 §10.5; 0023 §2 | estimated: none. The line is start-aligned and the time ends it in both shipped wordings ("Started {time}", "بدأت {time}"), so only the line's own end moves, and its box (one `1lh` line) keeps its size unless it wraps on a narrow screen. A translation that put text after `{time}` would move that text |

Other uses sit in running text, start-aligned, outside this question: the schedule status's next run,
the transfer expiry (its date follows the time and moves with it), the user sign-in lines (their
text after the time moves with it) and the reports grid's Modified column.

Options, each a design ruling because each changes how a row reads:
1. **Accept and record it.** Add relative times to 0023 §2 as a known exception ("a relative time
   may change its width on a minute tick"), and scope 0035 §18's zero-shift assertion to what the
   test controls, as the geometry test now does by pinning the times.
2. **Reserve the slot and start-align the time in it.** A reserved inline size (for example the
   width of "00m" in the narrow form) with the time aligned to the slot's start: the probe recorded
   no shift, but the times no longer line up at the row's end (a ragged time column). A reserved size
   with `text-align: end` still shifted, since the text node moves inside it.
3. **An inline-grid sizer** holding the widest form beside the live text: aligned end it shifted,
   aligned start it did not, the same trade as option 2.
4. **Coarser ticks in end slots.** Show minutes only up to a bound and then hours, so the width
   changes less often. It still changes at each unit boundary, so it only reduces the shift.

The job page needs no change under any option as worded today. One ruling would cover the home
tile, the bell and the tray, which share `tm-attention-row__end` and the same narrow time.

### Local runs

All on Windows, chromium unless said, `--workers 1 --retries 0`.

| What | Result |
|---|---|
| Baseline, base build: nightly.spec:117, search-feedback:119, details-axe:148, chromium + chromium-ar, `--repeat-each 5` | nightly:117 5 of 5 failed (medians 1989 to 2611 ms); search-feedback:119 failed 1 of 5 on chromium-ar (frame 2); details-axe:148 20 of 20 passed |
| Baseline, base build: search-feedback:119, chromium-ar, 25 runs beside a probe | 4 of 22 completed runs failed (frame 2); the probe caught one, above |
| Negative controls (old harness, the prompt's entrance slowed to 4 s; assignments pinned 9 min 30 s old) | device-zone:316 failed: color-contrast on #tm-modal-title-0, #tm-zone-prompt-0, #tm-zone-prompt-0-hint and the buttons; dashboard-geometry:255 failed with CI's shift exactly (0.0000132, three `span.tm-attention-row__end` 56.22 to 63.08 px) |
| Positive control (new harness, the same slowed entrance) | device-zone:316 passed (22.8 s against 11.2 s: the scan waited out the fade) |
| Fix build: dashboard-geometry:255, device-zone:316, admin-axe:300 (both themes), `--repeat-each 10` | 40 of 40 passed |
| Fix build: details-axe:148 (both themes), chromium + chromium-ar, `--repeat-each 10` | 40 of 40 passed |
| Fix build: search-feedback:120 (moved one line), chromium + chromium-ar, `--repeat-each 10` | 20 of 20 passed, every Enter in frame 1 |
| Support dialog, entrance held at its first keyframe (temporary copy) | old test 350.8399658203125, failed; fixed test passed |
| `ng test core`, five full parallel runs on the final code | 5 of 5: 4972 of 4972 each (the support dialog's suite in every run) |
| `ng test core-testing`; Acme client unit tests | 90 of 90; 42 of 42 |
| lint, typecheck, typecheck:emitted, api:check, size:check, Acme Release build, Acme E2E lint and typecheck | all pass; Acme initialJs 243.75 KB (unchanged, warn 244); `/details` 29.43 |

nightly.spec:117 was not rerun on the fix build: nothing on its path changed.

**Fix1 (Review 1), on a fresh build of the fix1 tree:**

| What | Result |
|---|---|
| `pnpm run build`, then size:check | gate OK; `/details` 29.45 of 29.5 (the band's loading name costs 0.02 KB) |
| Acme Release build (`Tellma.Distro.Acme.Client` build) | budgets pass: initialJs 243.74 (warn 244), detailsRoute 92.66, searchRoute 120.90, corePrimaryFirstFrame 55.73 |
| lint, typecheck, typecheck:emitted, api:check; Acme E2E lint and typecheck | all pass |
| `ng test core` (one full run); `ng test core-testing`; Acme client unit tests | 4972 of 4972; 90 of 90; 42 of 42 |
| Scratch unit probe of `tmAnimationsEnded` (not committed) | passed: a paused script animation throws after 5 s naming `script animation zzfade on <p class="zz">, paused`; a 400 ms animation in a same-origin frame is waited out; a paused one there is named |
| Scratch e2e probe of the harness (not committed), chromium + chromium-ar | passed: a paused CSS animation fails the scan after 5.3 s naming `animation zzfade on <p class="zz">, paused`; the same in a `srcdoc` frame after 5.1 s; an 800 ms animation in the frame is waited out (1.3 s) and the scan passes |
| details-axe:148 (both themes), device-zone:316, admin-axe:300 (both themes), chromium + chromium-ar, once | 10 of 10 passed |
| nightly.spec:117, chromium, once | failed as on the base build (median 2035 ms against 300 locally, PC-F263 (a), unchanged); the `::notice` prints only on CI |

### Deviations

None from the specs.

### Open risks

- The harness wait applies to every e2e axe scan: a scan of a page with a long finite animation
  now takes that long, up to the 5 s bound, past which it fails naming the animation. The set of animations is read once, so one that starts after the read (a
  transition the end of another sets off) is not waited on.
- `preloadLanded()` takes 300 ms of no script fetch as the preload's end: a preload whose waves
  are more than 300 ms apart on a loaded runner would still race Enter.

### What reviewers should examine hardest

- Whether the e2e axe harness's settle could hide a real contrast failure: it rates colours at
  rest, which is what a user reads; a state that is only ever transient is not rated.
- The band's label rule in `tm-details-frame.ts` against spec 0031 §5.3 ("a region labelled by the
  title"), while the title is a skeleton.
- `preloadLanded()`'s quiet window as the signal that a preload has landed, against the earlier
  fixed count of idle periods.
- The PC-F263 warm-launch decision: not fixed, measurements above.

## Review 1

Reviewed commit 1f20b517 by reading only (D-424: no builds, tests, e2e or size builds run). Read:
the diff; `tm-axe.ts` in full and the unit harness's `tmAnimationsEnded` (`tm-layout.testing.util.ts:128`)
and its axe twin (`tm-axe.testing.util.ts:66`); the frame's header and band
(`tm-details-frame.ts:205-235`, `:369-371`) and the controller's `title` (`tm-details-controller.ts:712`);
`tmDevMode` and its other call sites; the kit test that pins the tabs' dev throw
(`tm-details-kit.spec.ts:836`); `TmUrls.preload` and `#loadersOf` (`tm-urls.ts:491`, `:595`);
`tm-assignment-list.ts` (`fresh`, the end slot) and `tm-assignments-widget.ts`; the touched e2e specs
and helpers (`admin-axe`, `details-axe:144-170`, `dashboard-geometry`, `search-feedback`,
`nightly.spec:117-137`, `landed`); spec 0031 §3.3, §5.1, §5.3, §10.1; 0024's warm-launch row
(`:2134`); 0023 §2.2 and §4.5; 0028 §10.5 and the bell rows; 0035 §18; PLAN.md §6-§7; the
LEDGER rows; D-011, D-553, D-566, D-568, D-570. The pc/PC-FB35 CI was not consulted.

Judgments on the brief's questions (none of these is a finding unless it names one):

- **PC-F270.** Waiting is right. "Fills the screen" is a statement about the box the user sees, and
  `getBoundingClientRect()` after the entrance is that box. `offsetWidth` would pass even if a
  transform shrank the panel for good. `getAnimations()` flushes style, so the entrance is in the
  set even when it starts in the same frame. The test still checks `>= 351` of 390 and no
  horizontal overflow. The screenshot test's switch to the shared helper changes nothing it waited on.
- **PC-F265 / PC-F271, the harness.** Rating at rest is what WCAG asks: no criterion rates a
  colour part way through a 120-180 ms fade. Endless animations (the skeleton shimmer, the sweep,
  the spinner, the ring) are left out correctly and are rated as drawn, as before. A cancelled or
  removed animation rejects `finished`, which is caught, so nothing hangs on it. The longest
  finite animations in the code are the 1200 ms grid and tiles flashes, and no animation in the
  code is paused. The one gap I see is the missing bound (R1-2).
- **Edit disabled with no reason during load.** It is correct: spec 0031 §10.1 (line 1068) has
  transient causes (loading) disable natively, with no reason. `toBeEnabled()` is what the
  Invoicing, profile and Sales scans already use. The comment on the Sales tab says Edit there
  may be inactive "with its reason". That is a different cause, and it does not conflict.
- **PC-F263 (c).** The diagnosis is right: a `section` with no name has role `generic`, on which
  `aria-labelledby` is prohibited. The fix is in the shared frame, and the details-host loading
  test now pins both edges (no label while the skeleton shows, the title's id once the name lands).
  The error state keeps its label through the entity label's `text`, and a fresh open with a
  cached name is labelled at once. The cost is that the band is no region while it loads (R1-1).
- **The `/details` saving.** It follows the existing pattern: `tm-details-card.ts:228`,
  `tm-details-extra.ts:91` and `registerAside` already read `ngDevMode` inline, with the same
  comment. `tmDevMode()` is `typeof ngDevMode !== 'undefined' && !!ngDevMode`, so dev builds and
  tests behave exactly as before, and `tm-details-kit.spec.ts:836` still pins the throw. The
  headroom left is 0.07 KB.
- **PC-F263 (b).** It measures the right thing. `preloadLanded()` runs before `watchFrame` and the
  Enter, so it adds nothing to the measured interval, and it waits only for the preload, which the
  test's subject presumes (spec 0024 §4.4's instant path is for a preloaded route). It does not wait
  past any product delay after Enter. The reasoning that the preload's callback runs first holds:
  `TmUrls.preload` queues one `requestIdleCallback` when the highlight's effect runs, before the
  helper's own `idle()`. A debounce, had there been one, would still be covered by the 300 ms quiet
  window. It cannot hang: `expect.poll` gives up at the expect timeout with "the preloaded scripts
  have landed". The listeners come off in `finally`.
- **PC-F263 (a).** The evidence is sound for its claim that the harness adds nothing (the in-page
  mark matches `headingShownAt` within 1 ms at both 1x and 4x). That the time is the launch's own
  CPU is shown on this machine, where 4x takes 2.0-2.6 s, about three times CI's 760 ms, so the
  breakdown on the runners is inferred. That is reasonable, since CDP throttling scales the host's
  own CPU. Leaving the bound open is right, because changing spec 0024's "warm chrome ≤ 300 ms ...
  4x" (or PLAN §6's multiplier) for one OS is a ruling. The batch could have collected the data
  that ruling needs, though (R1-3).
- **PC-F252.** The test fix is correct and complete for the test's subject. The home widget passes
  no `seenAt`, so the pinned times change no New mark (`tm-assignment-list.ts:409-415`). A 304
  revalidation passes through unchanged, which leaves the stored pinned copy in force. Two hours
  stays "2h ago" for the whole flow. It does hide a real product shift, which the implementer
  states, and raising it as a product question is the right call. The question as written is
  incomplete (R1-4).
- **Rules.** No PC ids, `plans/` paths or decision ids in code, comments, test names or messages.
  The template and the `ngDevMode` comments cite specs only inline. Every new declaration
  (`pinAssignmentTimes`, `ASSIGNED_HOURS_AGO`, `preloadLanded`, `PRELOAD_QUIET_MS`) has TSDoc, and
  the README entry is updated. Nothing is OS-specific. The tests listed in the commit cover §7.1
  item 4 for the touched packages. tokens, lint:test and docs:build cover nothing this change
  touches.

### Findings

**Blocking:** none. **Major:** none.

**R1-1 (minor): while the title is a skeleton the band is no longer a region, and the commit
records no deviation.** `tm-details-frame.ts:369-371`. Spec 0031 §5.3 says the band "is a
`region` labelled by the title". With the change, a fresh open of a record whose name is not
cached renders a plain `section` with no role and only `aria-busy` (which assistive technology
largely ignores outside live regions and landmarks). It becomes a region only when the name lands.
A screen-reader user who lists landmarks during the load finds no body region, and it then
appears under them. The trade-off is defensible, because a region with an empty name is no region
anyway. It is still a departure from the spec's text, and the commit says "Deviations: none".
Fix: either record it under Deviations, with a SPEC-AMENDMENTS row (wording: "the band is a
region labelled by the title once the title names the record; while the title is its skeleton
the band carries no label"), or keep the region throughout by naming the band while loading, for
example `aria-label` set to the entity's singular label, or to the status's "Loading". Only
0.07 KB of `/details` headroom remains, so the second option may need a ceiling decision.

**R1-2 (minor): the shared e2e axe settle has no bound, so a finite animation that never ends
would hang every scan with an uninformative timeout.** `tm-axe.ts:101-104` (and the unit twin
`tm-axe.testing.util.ts:66`). The wait is `Promise.all` over `finished` with no limit. A paused
finite animation, a very long `animation-iteration-count`, or a duration set by mistake (a token
in seconds rather than ms) makes the `page.evaluate` run until the test's timeout. The report
then says only "Test timeout of N ms exceeded" inside `tmAxeViolations`, naming no animation, and
the shared harness now gates about 200 scans. Separately, `document.getAnimations()` sees only the
top document, while the scan also covers same-origin frames, whose animations are not waited on.
No frame animates today. Fix: race the wait against a bound (for example 5 s). On expiry, throw an
error that lists each animation still running (`animationName` or `transitionProperty`, and the
target's tag and class). Optionally, also wait on each in-scope frame's `getAnimations()`.

**R1-3 (minor): PC-F263 (a) goes back for a ruling without the measurement the ruling depends
on.** `nightly.spec.ts:133-137`. The implementer's preferred option, a Windows-only multiplier,
needs the Linux and Windows medians of the same build. It notes that the nightly does not record
them, because the median sits only in the report artifact's annotation. The cold-launch test in
the same file already prints a `::notice` (`:103`). The warm test could do the same with a
two-line, test-only change in this batch. Without it, every later nightly shows only Windows'
pass or fail. The test meanwhile keeps failing Windows nightlies: twice red, once over by 0.8 ms,
and under D-011 a pass on retry still fails the job. Fix: print
`::notice title=Warm launch median::<median> ms (<samples>)` before the assertion, so the next
nightly gives the ratio. In the decisions list, also offer the orchestrator a Windows-only
`@quarantine` of nightly.spec:117 until the ruling.

**R1-4 (minor): the PC-F252 product question names one surface and one spec rule, but the same
shift exists elsewhere and touches other rules.** Review file, "Product question" (line 153). It
cites only 0023 §2's "Reserved space" and the home assignments tile. The same end-aligned
`tm-attention-row__end` holding a `tm-relative-time narrow` is in:
- the bell's notification rows (`tm-bell-panel.ts:301-302`, spec 0028's notification rows);
- the tray's assignment rows (the shared `tm-assignment-list`).

Spec 0035 §18's Stable layout row pins "zero layout shift" on the home's geometry test, and that
shift is the one the negative control reproduced. Spec 0028 §10.5 also puts "Started {relative}"
inside the job details' progress block "of fixed geometry, so a status change moves nothing".
That one is worth checking for the same digit-count growth, depending on its alignment. Fix:
list these surfaces and rules in the question, so that the design ruling covers every relative
time in a fixed or end-aligned slot, and not only the home tile. This also lets the orchestrator
open one row for all of them.

### Responses

- R1-1: fixed. The band stays a region throughout: while the title is its skeleton it is named by the status's "Loading" (`aria-label`), and once the title names the record it is labelled by the title again (`tm-details-frame.ts`); the details-host loading test pins both. `/details` measured 29.45 of 29.5 after `pnpm run build`, so no ceiling moved and no deviation is needed.
- R1-2: fixed. Both waits are bounded at 5 s and throw naming each animation still running (its animation name or transition property, its target's tag and class, and whether it is paused): the e2e harness waits in the top document and every same-origin frame the scan includes, on one shared deadline (`tm-axe.ts`); the unit harness's `tmAxeViolations` now uses the shared `tmAnimationsEnded`, which reads the same-origin frames under the scanned element (`tm-layout.testing.util.ts`). Vitest's browser-mode test timeout is 15 s, so the unit bound fires first.
- R1-3: fixed. The warm-launch test prints `::notice title=Warm launch median::` with the median and its samples to 0.1 ms on CI before the assertion; bound and tags unchanged, not quarantined.
- R1-4: done. The product question now lists the home tile (measured), the bell's rows, the tray's rows and the job page's "Started {relative}" (estimated), each with the rules it touches (0023 §2, 0035 §18, 0028 §6.2/§7.2-§7.4/§10.5), its shift and the options; no product change.
