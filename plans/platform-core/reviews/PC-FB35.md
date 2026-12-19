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

**Product question (not changed here).** A relative time that gains a digit or a unit moves an
end-aligned row's start edge, a real (if tiny) layout shift for the user too, once a minute at
most. Spec 0023 §2's "Reserved space" list does not cover it, and "Tabular digits" keeps each digit
the same width but not the count. A scratch probe of fixes: a reserved inline size with
`text-align: end` still shifted (the text node moves); a reserved inline size with the time
start-aligned in its slot did not; an inline-grid sizer aligned end shifted, aligned start did
not. Each changes the row's look (a ragged time column), so it is a design ruling, not a flake fix.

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

### Deviations

None from the specs.

### Open risks

- The harness wait applies to every e2e axe scan: a scan of a page with a long finite animation
  now takes that long. The set of animations is read once, so one that starts after the read (a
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
