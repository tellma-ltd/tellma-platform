# PC-FB29: Flake roots: the dev-app CI check, the keyboard pick, the report-page wait, Windows socket hang-ups and Windows tab visibility

## Implementer notes

PC-FB29 is a fix batch of five items (D-517): **PC-F234**, **PC-F258**, **PC-F259**, **PC-F224**
and **PC-F163**. It has no CHECKPOINTS.md entry; it is scoped by the LEDGER rows and the brief.
Base cab40ec0. No client library (`client/`) source changed; every change is in the Acme E2E
package, the Acme client's `package.json` (plus `pnpm-lock.yaml`), the two workflows, the E2E
README and CONTRIBUTING.md.

### PC-F234: `socket hang up` in Playwright's request client (root cause: Node.js 24.24.0)

**Root cause.** The failing calls' traces (FB27 dispatch 50242183857, multi-tab :650) end in
`Error: socket hang up at onSocketNT (node:_http_client:1219:29)`. Line 1219 of
`lib/_http_client.js` exists only in Node 24.24.0 (2026-12-09, a security release; checked against
the v24.24.0 tag: `onSocketNT` starts at 1183, the `else if (Agent.hasPendingRead(socket))` branch
at 1218, `new ConnResetException('socket hang up')` at 1219). That branch came with
nodejs/node#67606 ("http: re-check pending data before flushing on reused sockets"): when a socket is
handed to a request, Node peeks the OS buffer and, if any bytes are waiting, treats the socket as a
poisoned keep-alive socket, destroys it and fails the request with "socket hang up". It does not
check that the socket was reused. Playwright 1.61.1's `HttpsHappyEyeballsAgent`
(`createConnectionAsync`, `coreBundle.js` ~7966) hands a `tls.connect` socket to the agent on the
TCP `connect` event, before the TLS handshake; by the request's next tick the server's ServerHello
can already sit in the buffer, so a fresh connection is "poisoned". Destroying a socket with unread
bytes sends RST, which is exactly what Kestrel logged on every failure ("Failed to authenticate
HTTPS connection", `ConnectionResetException` 10054 / errno 104 inside
`SslStream.EnsureFullTlsFrameAsync`, 1-5 ms after accept, no request read). Upstream tracks it as
nodejs/node#68144 ("fresh TLS socket ... fails with 'socket hang up' since v24.24.0 (hasPendingRead
peeks TLS handshake bytes)"), open. It explains every fact in the LEDGER row: all sightings are
after 2026-12-09 (first 2026-12-16), both OSes (errno 104 on Linux, 10054 on Windows), only fresh
connections, only the first of a burst (the one whose handshake answer wins the race with the
tick), and the counts jumping between runs as runners picked up 24.24.0 (`setup-node` with
`node-version: 24`). It also explains why nothing reproduced locally: this machine runs 24.18.0, whose
`_http_client.js` has no such branch (1093 lines); 24 local runs of the three affected flows and a
120-request synthetic burst produced no handshake reset.

**What was built.**

- `.github/workflows/ci.yml`, `.github/workflows/nightly-tier.yml`: a workflow-level
  `env: NODE_VERSION: 24.23.0` with a comment giving the cause and the upstream issue, and every
  `setup-node` step (5 + 7) reads `node-version: ${{ env.NODE_VERSION }}`. Pinning is the fix at
  the cause: the regression is in the runtime, and no test-support code can stop Playwright's agent
  from handing over its sockets at connect (its agent is internal and global).
- D-544's stopgap is removed, since the pin makes it unnecessary: `maxRetries: 1` and its comment
  are gone from the six `route.fetch` calls (support/acme.ts `holdChunks`, support/attention.ts,
  chunk-retry, launch, support, tenant-shell) and the three `request.get` calls (home-transfer,
  outgoing-emails, service-worker). No retry was added anywhere.
- tenant-shell's "About with a newer server offers Reload, ..." (the row's tenant-shell:168, :175
  at the base, :168 again now) loses its `@quarantine` tag and its quarantine comment. tenant-shell:153 stays quarantined
  (PC-F141's, not this item's).
- distributions/acme/test/Tellma.Distro.Acme.E2E/README.md: one paragraph telling a developer to
  run the suite on a Node release without 24.24.0's check.

### PC-F258: `pickByKeyboard` read the active option a render early (helper fix, no product bug)

**Root cause.** The Resource cell's editor is a `tm-select` (`tm-permission-choice-editor`); the
helper stepped it with ArrowDown and read the box's `aria-activedescendant` right after each press.
`page.keyboard.press` resolves once the key's events are dispatched, but the combobox's
`aria-activedescendant` is a host binding that updates in the next change detection, so a read can
see the option before the one the key moved to. When that stale read matched the label, the loop
stopped one step late (the active option was already the next one), and the final read and Enter
took the next option. The sightings fit exactly: Windows ar read "العملاتacme.Currency"
(Currencies sorts right after Customers "العملاء" in Arabic), and Windows en never saw the
Customers row (Enter picked the following resource). The select's behaviour is right: the
attribute names the active option within a render, which is what assistive technology reads.

**What was built.** specs/admin-keyboard.spec.ts `pickByKeyboard`: after each ArrowDown it waits
until the active descendant's id changes before it reads the option, and the final check polls
until the active option matches before Enter. The search-picker branch now shares the final poll.

### PC-F259: the report page's wait, where the hold misses the worker's requests (test fix)

**Decision.** Drawing output before the skeleton while every server request is held would be
wrong (spec 0034 §3.2-§3.3: no held result means the skeleton; the run needs the server). But the
Linux WebKit failure is not that: the page watch shows the run answered (`tm.report.run ...
outcome: "empty"`, `acme-reports/credit-exposure ... ok: 1`) while the hold was still on. Playwright
routes the requests a service worker carries in Chromium alone (support/acme.ts's
`blockServiceWorkerOffChromium` says so), and these warm pages are controlled by the worker, so in
Firefox and WebKit `holdNetwork` holds nothing the worker relays and the run can draw its output
before any frame shows the skeleton. So the product is right and the wait was wrong for those
engines.

**What was built.** specs/warm-launch.spec.ts: `reportShownAt(page, outputMayLead)` also accepts
the host's settled status (`ready`, `waiting` or `error`) when `outputMayLead` is set;
`warmReportPage` takes `workerRouted` (the engine routes the worker's requests) and passes
`!workerRouted`. Only the coded report's no-shift test runs outside Chromium, and its no-move checks
(`settledBoxMoves`, `moreInset`) and Chromium's shift checks are unchanged. In Chromium the wait is
as strict as before.

### PC-F224: Windows tab visibility (deterministic: tabs open from the first tab)

**Root cause.** The probe lines in nightly 50257306911 (job 155007053651) and both FB27 dispatches
all read "The tabs are in 2 windows; visible: leader, follower", each tab focused: the follower
opened by `context.newPage()` (Playwright's `Target.createTarget` with no window) landed in a
window of its own, where bringing it to the front hides nothing. Chromium places such a target in
the window it takes as the profile's last used, and on the Windows runner that has sometimes been
none. Locally (Windows 11, the same launch) 20 of 20 such targets shared the window, with or
without the sign-in's scratch context in between, so the placement is the runner's. A second
window made apart (`newWindow: true`) reproduces the CI shape exactly (both visible).

**What was built.** support/tabs.ts: `RealTabs.newTab()` opens each further tab from the first tab
(`window.open('about:blank', '_blank', 'noopener')`, run with Playwright's user gesture), which
Chromium places in the opener's own window by construction, never by a "last used" lookup; it then
checks both tabs share a window (a clear error if not) and brings the new tab to the front.
`openTab` accepts the `RealTabs` and uses it. multi-tab-polling and hidden-leader-soak open their
follower with `openTab(tabs, ...)` and multi-tab-polling's blank tab with `tabs.newTab()`. The probe
(`tabsShape`, `expectVisibility`) stays. Nothing in the Windows job's time changes.

### PC-F163: the development server's CI check (non-blocking)

**What was built.**

- `playwright.dev-server.config.ts`, `dev-server/dev-server.spec.ts`, `scripts/dev-server.mjs`
  (package script `dev-server`): the Acme client served as `pnpm start` serves it (the emit, then
  `ng serve` with the development certificate), no web host or database. The flow loads the app's
  page (the shell must carry `tm-boot.js` and a module script) and walks every script file the
  shell's scripts reach through their imports, lazy chunks included, reading each from the
  server: an error answer, or a package import the server left unresolved, fails it. Files in the
  server's dependency cache and its own `/@vite/` files must load but are not parsed.
- `.github/workflows/ci.yml`: job `acme-dev-server` (ubuntu, 25 min). **Non-blocking by being
  left out of `all-checks-passed`'s `needs`** (with a comment there), not by `continue-on-error`:
  a job outside the gate still shows red on the pull request, while `continue-on-error` would turn
  it green and hide the break. `all-checks-passed`'s `needs` is unchanged (the ten jobs as before),
  and the new job has the same draft/integration `if:` as the others.
- CONTRIBUTING.md and the E2E README describe the check.

**It found a live break.** Its first run failed: `Failed to resolve import "echarts/charts" from
".angular/vite-root/acme/chunk-54TMAQAW.js"`, the HT-F1 class again: `@tellma/core-ui` depends on
`echarts`, and the Acme client, which imports the platform from source, did not list it, so every
chart report fails on the development server. Fixed as HT-F1 was: `echarts` (`catalog:`) added to
the Acme client's dependencies (pnpm-lock.yaml gains the importer entry). The check then passed.

**The deliberate break.** HT-F1 replayed, uncommitted: the Acme client's
`node_modules/@microsoft/signalr` link and its `.angular` cache moved aside, the check fails with
`Failed to resolve import "@microsoft/signalr" from ".angular/vite-root/acme/chunk-FRKWQCSY.js"`
(and the server logs "Failed to resolve dependency: @microsoft/signalr"); both were put back.
With only the link moved and the dependency cache kept, the server still served signalr from its
cache and the check passed: a warm cache can hide the break locally, and CI always starts cold.

### Deviations

1. PC-F234 is fixed by pinning the runners' Node.js (24.23.0) rather than in test support or the
   host: the cause is a Node.js regression, and the agent at fault is Playwright's internal one.
   The pin skips 24.24.0's security fixes on CI runners until a fixed 24.x ships.
2. PC-F163's check does not sign in or run the web host (HUMAN-TESTING §4.1 runs both): it serves
   the app on the development server alone and reads every script file of the build instead of
   rendering a signed-in page. Rendering one would need a database, the web host and an emailed
   code; reading every file covers what a page load would resolve, lazy chunks included.
3. PC-F163 also changes the product's dependencies: `echarts` in the Acme client (the live break
   the check found).

### Open risks

- The Node pin must be lifted once nodejs/node#68144 is fixed in a 24.x release; until then a
  developer on 24.24.0 can see the same hang-ups locally (the E2E README says so).
- PC-F224's fix rests on Chromium placing a page-opened tab in its opener's window, which is how
  Chromium has always worked but was not observed on the Windows runner itself (no local
  reproduction of the split). `newTab` fails loudly if the tabs ever land apart.
- PC-F258 did not reproduce locally before the fix (see the runs below), so the evidence is the
  sightings' shape and the binding's timing, not a local red-to-green.
- The dev-server walk parses imports with patterns for the build's own output (line-start static
  imports, quoted dynamic imports); text that the build writes differently would be missed, not
  misreported.

### What reviewers should examine hardest

- The PC-F234 causal chain: the line-1219 match, and whether any sighting predates 2026-12-09.
- That removing every `maxRetries: 1` is safe with the pin (no other reset source is known).
- `pickByKeyboard`'s wait: that the id always changes per ArrowDown in these lists (no wrap stop).
- warm-launch: that `outputMayLead` cannot weaken the Chromium skeleton timing or the no-shift checks.
- ci.yml: the `acme-dev-server` job's `if:`, its absence from `needs`, and `NODE_VERSION`'s reach.

### Local checks

All on Windows 11, Node 24.18.0, against the e2e host over the slot's `Tellma.e2e.pc3.acme.*`
(no database dropped), with `TELLMA_E2E_WEBROOT` set to the slot's client build. Logs are in the
session scratch as `PC-FB29-*.log`.

- E2E package: `typecheck` passed, `lint` passed (prettier, the new `dev-server/` glob included),
  `test` (host unit tests) passed. Acme client `lint` passed. `pnpm install` updated the lockfile
  for `echarts` only. ci.yml and nightly-tier.yml parse as YAML; `all-checks-passed.needs` is the
  same ten jobs, and `acme-dev-server` has no `needs`.
- PC-F234: the three affected flows (`pinned bar reaches|Sara assigns|a role change reaches an
  idle tab`, chromium, repeat 4) before any change: 0 `socket hang up`, 0 handshake resets in
  host.log (its 7 failures were the flows colliding with their own repeats: passkey enrolment,
  shared invoice). The specs whose `maxRetries` went, whole files (chunk-retry, home-transfer,
  launch, outgoing-emails, service-worker, support, tenant-shell), chromium and chromium-ar,
  repeat 3, `--grep-invert @quarantine`: 220 passed, 2 failed (support:277 at 1440 px, the
  Account menu; support:92 in Arabic, the search grid's rows), 0 `socket hang up`; both passed 6
  of 6 on one worker (repeat 3, both projects). The un-quarantined tenant-shell:168 passed 6 of 6.
- PC-F258: admin-keyboard:274 (now :280), chromium and chromium-ar, repeat 10, retries 0, before
  and after: 14 passed and 6 failed each time, every failure in chromium and none in the pick
  (passkey enrolment left on RegisterPasskey, five times; a save answered 503 stale-context once),
  the parallel repeats sharing the steward. After the fix on one worker: 20 of 20 passed.
- PC-F259: warm-launch's report-page tests, chromium and chromium-ar, repeat 3: 22 passed, 2
  failed on the skeleton's one-second median (1060 and 1004 ms) under six workers; on one worker
  24 of 24 passed. The coded page's no-shift test in Firefox and WebKit, repeat 3: 6 of 6 passed.
- PC-F224: multi-tab-polling:89 and hidden-leader-soak:45 (chromium; neither runs in
  chromium-ar), repeat 3: 6 of 6 passed. A probe of the launch (20 runs of Playwright's
  `newPage`, 6 of `window.open`) kept every tab in one window locally.
- PC-F163: the check failed on the tree as found (echarts unresolved), passed after `echarts` was
  added (1 passed, 60 s), failed on the deliberate HT-F1 replay (signalr link and cache moved
  aside) and passed again once restored.
- No .NET or `client/` source changed, so no dotnet build, format, client gate or size check ran.

## Review 1

### Findings

Reviewed by reading only (D-424: no builds, tests or e2e run). Evidence read: the diff, the
scratch CI logs (nightly-1218/, fb27-nightly/, fb27-nightly2/, PC-FB29-win1's trace), the
`setup-node` step of every Acme job in seven runs (`gh run view --log`), nodejs/node#68144 and the
v24.24.0 release notes. Ranked: 0 blocking, 3 major, 3 minor.

Checked with no finding:

- **PC-F234 cause.** The one stack the scratch holds (PC-FB29-win1/t1/2-trace.trace, call@316)
  ends `Error: socket hang up at onSocketNT (node:_http_client:1219:29)`. v24.24.0's `onSocketNT`
  has the `else if (Agent.hasPendingRead(socket))` branch that fails the request with
  `ConnResetException('socket hang up')`, and #68144 (opened 2026-12-10, open) describes exactly
  this: the check peeks the server's TLS handshake bytes on a fresh socket handed over before
  `secureConnect`; it reproduces on 24.24.0, 22.24.0 and 26.15.0, not on 24.23.0. The runners'
  Node versions settle it:

  | Run | Job (Node) : hang-ups |
  |---|---|
  | 49901369067 (PC-FB16) | ubuntu 1 (24.24.0): 1; ubuntu 2 (24.22.3): 0; windows (24.24.0): 0 |
  | 49925251247 (PC-FB15) | ubuntu 1 (24.22.3): 0; ubuntu 2 (24.24.0): 1; windows (24.23.0): 0 |
  | 50015918163 (PC-FB18) | ubuntu 1, 2 (24.22.3): 0; ubuntu 3 (24.24.0): 1; windows (24.23.0): 0 |
  | 50144965612 (PC-FB23) | ubuntu 1 (24.24.0): 1; ubuntu 2 (24.24.0): 0; ubuntu 3 (24.22.3): 0; windows (24.24.0): 0 |
  | 50242183857, 50258697605 (FB27 dispatches) | every Acme job 24.24.0: windows 23 and 17, quarantine 5 and 4, Linux 0 and 0 |
  | 50257306911 (nightly) | every Acme job 24.24.0: windows 1, quarantine 2, Linux 0 |

  Every hang-up is on a 24.24.0 runner; the six jobs on 24.22.3 or 24.23.0 (same commits, same
  shards' neighbours) have none. Since 24.23.0 sits in the Windows toolcache, the pin is a known
  good release on both OSes.
- **The pin's reach.** Every `setup-node` step in ci.yml (6, the new job included) and
  nightly-tier.yml (7) reads `${{ env.NODE_VERSION }}`. The jobs without one (build-test,
  integration, design-e2e, identity-e2e, nightly `dotnet`, `dotnet-windows`,
  `integration-windows`, nightly.yml) never had one and run no Node Playwright; identity-e2e's
  Playwright .NET drives its own bundled Node driver. `.npmrc`, `.nvmrc` and `pnpm-workspace.yaml`
  set no Node version that could override it.
- **D-544 removed in full.** All nine `maxRetries` call sites at cab40ec0 (six `route.fetch`, three
  `request.get`) lose it with their comments, and `git grep maxRetries` at a1c82b5e finds only
  `rm(...)` options. No retry is added anywhere. tenant-shell:168's lift is justified: its only
  failure was this hang-up, it passed 20 of 20 in nightly 50257306911's quarantine job, and the
  integrate CI's PR tier runs it, so the pin is proven on it there.
- **PC-F258 helper mechanics.** A list whose first active option already matches skips the loop
  and goes to the final poll. Each ArrowDown waits for the active id to change, so an end without
  wrap fails after the poll's 5 s rather than hanging, and the 40-step cap bounds the loop. Enter
  is pressed only after a fresh read matches. The search-picker branch keeps its old poll through
  the shared final one.
- **PC-F259 strictness in Chromium.** `warmReportPage(..., browserName === 'chromium')` passes
  `outputMayLead = false` in Chromium and chromium-ar, and the tabs-menu test passes `true` for
  `workerRouted`, so Chromium's wait is byte-for-byte the old one. `settledBoxMoves`, `moreInset`
  and `settledShifts` and their expectations are unchanged, and the Firefox/WebKit run still
  proves what the comment at :504-509 says it is for (the action bar's swap). `holdNetwork` uses
  `context.route`, which does see a Chromium worker's requests.
- **PC-F224.** The leader is `context.pages()[0]`, the same page `newTab` opens from, so leader,
  follower and blank share its window by construction; the window check throws on a split, and
  `bringToFront` still drives real visibility (no emulation). `context.waitForEvent('page')` fails
  at its timeout if a popup is ever blocked.
- **PC-F163 job shape.** Same draft/integrate `if:` as the gated jobs; core-tools' `prepare`
  builds the `tellma-client` CLI on install; `--port` is a valued option of `serve`; the spec uses
  only `request`, so no browser install is needed; step and job timeouts sit above the 20-minute
  global timeout; the report upload carries `include-hidden-files`. The main config's `testDir`
  (`./specs`) does not pick up `dev-server/`.
- **echarts.** `catalog:` resolves to 6.1.0, which satisfies `@tellma/core-ui`'s `^6.1.0`; the
  lockfile gains the importer entry only (the package snapshot was already there). The Acme client
  now lists every non-peer dependency of `@tellma/core`, `@tellma/core-ui` and their peers
  (`@internationalized/date`, `echarts`, `lucide`, `tslib`, `@microsoft/signalr`).
- No PC ids, decision ids, `plans/` or `docs/` paths, specs or § in the non-plans diff.

**R1-1 (major): `acme-dev-server` is not non-blocking under this repository's CI rules.**
`.github/workflows/ci.yml:542-576, 583`. Leaving the job out of `all-checks-passed`'s `needs`
keeps it out of branch protection only. A failed job still makes the workflow run's conclusion
`failure`, and this project judges CI by the run: PROCESS §5.3 reads `conclusion` from
`gh run list`, §4.3's watch is `gh run watch <id> --exit-status`, a red integrate run is a CI fix
under D-517, and "A red PR run on platform-core still stops the line". So the first time a
dependency break lands (the job's whole point), every batch's integrate CI goes red and PR #18's
run stops the line: it blocks harder than a gated job, since no one can merge past it either.
The new comment at :541 also misstates the alternative: the repository already uses job-level
`continue-on-error` for exactly this (nightly-tier.yml:641 says the job's "own conclusion is
honest, but `continue-on-error` keeps it out of the run's verdict"), as distinct from the
step-level form. Suggested fix: job-level `continue-on-error: true`, a job-summary line or
`::error::` annotation on failure so it stays visible, and the comment corrected; or, if the
orchestrator prefers the current shape, PROCESS §4.3/§5.3 and the watch commands must judge
`all-checks-passed` rather than the run, a process change to record.

**R1-2 (major): three of the five fixes have no CI run planned, and none reproduced locally.**
admin-keyboard:280 is `@nightly`; warm-launch's WebKit/Firefox test is `@cross-engine`;
multi-tab-polling and hidden-leader-soak are `@nightly` and PC-F224 is a Windows-runner shape. The
integrate CI's PR tier runs none of them. Locally: PC-F258 failed 6 of 20 both before and after
(none in the pick), so there is no red-to-green; PC-F259's failure was Linux WebKit and the local
check ran Windows Firefox/WebKit; PC-F224 cannot reproduce off the runner, and `newTab`'s Linux
path (now used by the Linux nightly too) has run nowhere. The pin's effect on the 17-23 hang-ups
per run in acme-e2e-windows is likewise nightly-only, and `acme-dev-server` has never run on Linux
(the pc push's run was skipped). Failure scenario: the batch lands green on the PR tier and the
next nightly shows a fix that does not hold, or `newTab` broken on Linux. Suggested fix: as D-553
did for PC-FB27, dispatch nightly-tier once on pc/PC-FB29 and make landing need, in it,
admin-keyboard:280 (both OSes, both projects), warm-launch's coded no-shift test in Linux WebKit
and Firefox, multi-tab-polling and hidden-leader-soak on Windows and Linux, and no `socket hang
up` in any Acme job.

**R1-3 (major): PC-F258's root cause does not fit the sightings, and a product cause is left
unexamined.** `specs/admin-keyboard.spec.ts:192-199`;
`client/projects/core/tellma-core/admin/src/roles/tm-permission-editors.ts:144`. The stale-read
theory has Enter take "the option after Customers" in a fixed list, so each language would show
one neighbour. The ar sightings show two: "العملاتacme.Currency" on Windows (50257306911 and
50258697605) and "الإسناداتcore.Assignment" on Linux (50257306911); en shows
"Dashboardscore.Dashboard". So the list's order differs between runs, which is the re-sort the
helper's own comment describes (labels arriving after the list opens). The helper waits for
Customers' label only. And the editor renders groups with `@for (group of groups(); track
$index)`: when a feature's label arrives and the features re-sort (`tm-role-securables.ts:229-230`),
the group view at each index receives another feature's choices, its inner `track choice.value`
loop destroys and re-creates every `tm-option`, and the row under the user's active option is
replaced. If the listbox keeps its active position, a user who arrowed to Customers would see the
highlight jump to another resource and Enter would pick it: that is the row's "fix it in the
product if the picker is at fault" case. The new helper turns the test's wrong pick into a loud
timeout at :199, which is better, but the flake can persist. Suggested fix: a unit test on the
permission choice editor (open, activate a value, change a feature label so the groups re-sort,
assert `aria-activedescendant` still names that value); if it fails, track groups by a stable
feature key rather than `$index`. In the helper, also wait until no option still shows a fallback
label before stepping. Record the finding either way.

**R1-4 (minor): PC-F259's stated mechanism contradicts the app, and Firefox's relaxation is not
evidenced.** `specs/warm-launch.spec.ts:215-217, 728-731`. The comments say the worker carries the
report run, which Playwright cannot route outside Chromium. But the run is a read
(`tm-report-host.ts:2159-2174`, `#api.read(..., { signal })`), and every abortable read carries
`ngsw-bypass` (`tm-http-api.ts:816-820`), so Angular's worker declines it and the browser fetches it
from the page. Whatever let WebKit's run escape the hold, the comment's reason is not it as
written. Firefox passed the old strict wait in the same dispatch (154957158344:656, 5.6 s), so
Firefox may hold fine, and the relaxation there removes a check for nothing. Failure scenario: a
real output-before-skeleton regression in Firefox, or in WebKit on a run the hold did catch,
passes unseen. Suggested fix: decide per run, not per engine: accept a drawn output first only
when `hold.held()` holds no request for the run's path (the hold missed it), and keep the skeleton
wait otherwise; reword both comments to the observed fact.

**R1-5 (minor): the pin's cost and lift are not tracked.** `.github/workflows/ci.yml:31-38`,
`nightly-tier.yml:72-79`. 24.24.0 is a security release (16 CVEs, several client-side TLS/HTTPS
fixes such as CVE-2026-144276 and CVE-2026-143943). CI's exposure is small: Node talks to
localhost servers, and pnpm's registry fetches are checked against the lockfile's integrity
hashes. But the comment does not say the pin skips them, and nothing will notice when a fixed
24.x ships. The lift condition ("until a 24.x release fixes the check") is right, since #68144
also affects 22.24.0 and 26.15.0. Suggested fix: name the skipped security release in the comment,
and have the orchestrator open a watch row (nodejs/node#68144) to lift the pin.

**R1-6 (minor): the dev-server check never runs the code it reads.**
`dev-server/dev-server.spec.ts:124-149`; deviation 2. Reading every script file catches the
HT-F1 class (an import the server cannot resolve answers 500), and the deliberate break proved it.
But the LEDGER row asks for a check that "loads a page", and a text walk misses breaks that exist
only when the browser evaluates the modules, for example a prebundled CommonJS package that "does
not provide an export named" what the app imports, or a missing export from a workspace package.
The sign-in and web host can rightly stay out. Suggested fix: also open `/` in Chromium (installed
as acme-client installs it) and fail on any `pageerror` or module-load console error before the
app's first server call, or record this gap with deviation 2.

### Responses

- **R1-1 fixed.** `acme-dev-server` now carries job-level `continue-on-error: true`, as nightly-tier's quarantine jobs do, and stays out of `all-checks-passed`'s needs; a last step writes an `::error::` annotation on failure beside the report upload, so the job shows red on the run and the pull request while the run's conclusion stays green. The comment that called `continue-on-error` hiding is replaced, and the `needs` comment says why the job is absent.
- **R1-2 no change here.** The orchestrator dispatches nightly-tier on pc/PC-FB29 after this push (D-553); I dispatched nothing.
- **R1-3 fixed in the product.** A new unit test, `tm-permission-editors.spec.ts`, opens the picker, arrows to Currencies, re-sorts the features as a late label does, and asserts the active descendant still names Currencies and that the next ArrowDown goes on from it. On the tree as found it failed: the highlight fell back to "All resources", with Angular's NG0956 warning that every option was re-created. `TmPermissionChoiceGroup` gains a stable `key` (the feature's key; empty for the wildcard's run), the editor tracks groups by it instead of `$index`, and the test passes. The helper keeps both waits: the wait for the option's label, because the match reads the label, and the per-step wait for a new active id, which guards a separate test-side race (reading the box's active descendant before it re-renders). Only its comment changed. admin-keyboard:281 passed 10 of 10 on chromium and chromium-ar on one worker.
- **R1-4 fixed.** The engine switch is gone. `reportShownAt` now reports whether the skeleton or the drawn output held the place. A drawn output first passes only when the page's resource timing shows a server request answered that `hold.held()` never held: the hold demonstrably missed it, and the missed paths go in an annotation. Otherwise the test fails, in every engine and step. Both comments now state the observed fact. Locally, in one WebKit run of the coded no-shift test (of 5 that reached the hold), the hold intercepted none of the warm page's requests: `/bff/user`, `/api/distribution-info`, the inbox and assignments summaries, the hub's negotiate and the run were all answered under it, and the output drew first. Bypass and non-bypass requests alike, so the worker carrying the run was the wrong explanation. Why WebKit's interception lapses is not found: it lives in Playwright's patched WebKit. Firefox held every run (7 of 7 skeleton first), so it gets no relaxation beyond the same per-run check.
- **R1-5 fixed.** The pin's comment in both workflows now says that 24.24.0 is a security release whose fixes, among them Node's own TLS and HTTPS client, CI forgoes. It explains why CI's exposure is small: its Node processes talk to localhost servers, and pnpm's registry fetches are checked against the lockfile's integrity hashes. It gives the lift condition: a 24.x release with the check fixed (nodejs/node#68144; 22.24.0 and 26.15.0 have it too). The watch row is the orchestrator's.
- **R1-6 fixed.** The check now also loads `/signed-out`, which needs no session or server request, in Chromium. It fails on an uncaught error, on a console module error (missing export, failed fetch or resolution of a module), and on a script request that failed or was answered with 400 or above, before it requires the page to render. The job installs Chromium through `install-browsers.sh` and its timeout rises to 40 minutes. Proof: a deliberate `import { tmNotAnExport } from '@microsoft/signalr'` in the app's `main.ts` passed the text walk and failed the new test, with "SyntaxError: The requested module '…/vite/deps/@microsoft_signalr.js' does not provide an export named 'tmNotAnExport'". With the file restored, both tests pass (52 s for the whole check, the server's start included).
- **Seen, not fixed (pre-existing).** The same WebKit test also failed locally in 2 of 7 runs with this fix and in 1 of 5 at a1c82b5e, before any hold. The first warm-up visit to the report page lands on the identity sign-in (`/bff/login?returnUrl=/1/reports/acme-credit-exposure`), right after `/1` loaded signed in. This is a separate WebKit session loss, outside PC-F259's wait; it is reported for a LEDGER row.

## Integrate

Merged origin/platform-core at c25b1ad7 (PC-FB25 65c30f72 and PC-FB28 a0fc711c) into the fix1 head
8e6cd076, as the train leader with no follower. There was one conflict: the E2E package's
`package.json` scripts. The merge keeps both sides: `dev-server/**/*.ts` stays in `lint` and
`format`, and `test` gains PC-FB28's `host/container-reaper.test.mjs`. Everything else merged
cleanly. platform-core adds no `maxRetries` call site and no `setup-node` step, so every
workflow's Node still reads `NODE_VERSION`. The new and changed specs fit `openTab`'s widened
parameter as they are.

Checks on the merged tree (Windows, local; E2E `--workers 1 --retries 0`):

- Client: lint, typecheck, library build, api:check, size:check (gate OK). Core unit roles files
  (permission editors, securables, role details) 3 files, 39 of 39.
- Acme client Release build: initialJs 245.13 KB gzip (warn 245.5, error 260).
- Acme E2E: lint, typecheck, host tests 16 of 16; workflows parse as YAML.
- admin-keyboard:281 on chromium and chromium-ar, `--repeat-each 3`: 6 of 6. warm-launch's report
  pages on chromium, quarantine left out: 4 of 4. multi-tab-polling, tenant-shell:168 and
  tenant-languages (2 tests) on chromium: 4 of 4. No `socket hang up` in any log.
- The nightly tier on pc/PC-FB29 is the orchestrator's dispatch, not repeated here.
