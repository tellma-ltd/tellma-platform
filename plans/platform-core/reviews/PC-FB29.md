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
