# PC-FB36: Quarantine lifts after two clean nightlies, and the Windows nightly rebalance

## Implementer notes

PC-FB36 is a fix batch of three items under D-568: **PC-F223** (the warm-launch lifts), **PC-F267**
(the pivot scroll lift) and **PC-F272** (the Windows nightly rebalance). It has no CHECKPOINTS.md
entry; the LEDGER rows, D-547, D-568, Ahmad's D-477 (2) ruling and the brief scope it. Base
5c781370 (code e0a2a4f3). No product code changes: two test files, one workflow, CONTRIBUTING.md.

### PC-F223: the six warm-launch tests leave the quarantine

The Flaky register's PC-F223 rows and D-547's row name five lines at older numbers (:394, :434,
:507, :558, :831, file order). Matched by title against the quarantine commits (55752964,
1b7d4881, c03330f6, 06083457, 378a3686, 996f5244), they are six tests, because :507 is the loop
that generates the reports page's two tests:

| Test (warm-launch.spec.ts) | Quarantined by | Now |
|---|---|---|
| a role's page and the Invoicing settings tab ... with every server request held | 378a3686 (PC-FB18) | PR tier |
| My settings, showing Profile, and its Language & region section ... | 55752964 (PC-F222) | PR tier |
| the reports page shows its chrome and skeleton within a second ... | 996f5244 (PC-FB23, D-547) | PR tier |
| the reports page draws its output in place of its skeleton with no shift | 1b7d4881 (PC-FB14) | PR tier |
| the reports page, its tabs a menu button, draws its rows ... with no shift | c03330f6 (PC-FB16) | PR tier |
| the studio of a stored pivot draws its panel and its preview ... with no shift | 06083457 (PC-FB17) | PR tier |

- All six were quarantined for the one PC-F141-family signature (a worker-answered chunk lost
  with `net::ERR_ABORTED`, then the offline view), which the recovery reload (65c30f72) now
  answers. Each was PR tier before its quarantine, as every neighbour in the file is (no
  `@nightly` or `@perf` anywhere in warm-launch.spec.ts), so each returns to the PR tier: its
  title loses ` @quarantine` and nothing else.
- Removed with them: the five quarantine comments and the reports loop's `quarantine` constant.
  No diagnostic or skip existed for the quarantine alone: the loop's sample and
  "output before skeleton" annotations predate it (d9f456dc, 8e6cd076) and serve WebKit and every
  run's report, so they stay.
- No warm-launch test stays quarantined: `--list --grep @quarantine warm-launch` lists 0 tests.
  The suite's other 40 quarantined tests (other files) are untouched; Ahmad's ruling lifts them one
  Flaky row at a time, and the brief scopes this batch to warm-launch.spec.ts.
- The PR tier gains 12 runs (6 tests, 2 projects): `--grep-invert "@nightly|@perf|@quarantine"
  warm-launch` now lists 40 tests.

### PC-F267: the pivot scroll test leaves the quarantine

`client/e2e/specs/pivot.spec.ts`: the title becomes `@perf @nightly scrolling the large cube runs
no long task over 50 ms` (its tier before the quarantine; PC-F244 and PC-FB32 kept both tags), and
the comment paragraph that said why it was quarantined goes. The step-time and harness-floor
annotations stay: they were part of D-550's design (R1-4 of PC-FB24: "the pivot test records both
controls"), not quarantine diagnostics.

**Local evidence does not discriminate, and is against the lift on this machine today.** The
lift rests on runner evidence (D-568): 30 of 30 on the CI runners on the current code
(pc/PC-FB32 dispatch 50359290443 and nightlies 50463549089 and 50528813461, 10 of 10 each). Run
locally on the production build (CI=1, `--repeat-each 10 --retries 0`, chromium):

| Run | Result | Long tasks over 50 ms |
|---|---|---|
| `--workers 2` | 0 of 10 | 51-60 ms, 1 to 5 per run |
| `--workers 1` | 4 of 10 | 51-61 ms |
| `--workers 1` again, with the JSON report | 3 of 10 | 50-60 ms |

The second `--workers 1` run's annotations show why: the step median was 58-63 ms per run against
PC-FB32's 47 ms on its quiet machine, and the idle harness floor about 29 ms, so this machine
runs about a quarter slower than PC-FB32's did, while typeperf read 25-43 % total CPU (other slots
were running their own checkpoints; the laptop's clock state is unknown). PC-FB32's review
already showed that the local 10 of 10 does not tell old code from new and that a loaded local
run sees 56-59 ms tasks, which is why R1-1 moved the criterion to the runners. So I kept the
lift, on D-568's runner evidence, and flag it for the orchestrator: if it should wait for a quiet
local 10 of 10 as well, revert the one-line title change and the comment, and the batch stands
without it. The branch's nightly dispatch (D-553) runs it in client-e2e, where it decides the
verdict.

**Fix1 (R1-2): the lift is held.** The branch's nightly dispatch 50538670363 ran the lifted test
in client-e2e and it failed its first attempt with a 51 ms long task (passed on retry), so the
test is `@quarantine` again; see the response to R1-2. PC-F267 stays open.

### PC-F272: the Windows acme-e2e job's long flows get a leg of their own

**Measured** (the per-test durations of both nightlies' job logs, summed per file and per shard
by a scratch script; the shard lists from Playwright's `--list` with the workflow's own
arguments, which reproduce CI's 332/331/331 split exactly):

| Layout | Leg test time (2-worker floor, min), nightly 50528813461 | same, 50463549089 |
|---|---|---|
| 3 shards (today) | 28.9, 14.0, 18.9 (CI wall: 33.4, 16.9, 22.3) | 26.1, 15.3, 18.2 |
| 4 shards | 23.9, 13.0, 10.0, 14.8 | 21.1, 13.2, 10.6, 14.7 |
| 3 shards + long flows leg (built) | 15.1, 14.0, 18.4 + 15.2 | 14.9, 15.1, 18.0 + 15.2 |

The cause is that Playwright shards by count while three files (17 of 994 tests) carry 28.5 of
the 128 minutes of test time: hidden-leader-soak (one 15.2 min test), multi-tab (15 tests, 8.1
min) and multi-tab-polling (one 5.2 min test), all in the English project, all early in its
order, so the first shard takes them all. A fourth shard leaves the soak, multi-tab-polling and
14 of multi-tab's 15 tests on shard 1 of 4, about twice its siblings, and would drift with every
added test. A leg of their own fixes it at the cause: the soak holds one worker for its fixed
15 minutes and the other 16 tests fill the other (13.3 min), and the remaining shards fall to
14-18 minutes. The longest leg's tests go from about 33 to about 18-22 minutes of wall time;
with about 10 minutes of setup and host start, every job should end in about 30 minutes against
the 75-minute limit. It costs one more Windows runner's setup (about 7-10 min).

**Built** (`.github/workflows/nightly-tier.yml`, job acme-e2e-windows):
- The matrix becomes four `include` legs, each with its name (`shard 1/3` ... and `long multi-tab
  flows`, so the job names of the shards are unchanged), its Playwright selection, its artifact
  name (`shard-1` ... unchanged, and `long-flows`) and, on the long leg, `smoke: true`.
- The long files' pattern is written once, in the job's environment:
  `ACME_LONG_FLOWS: '(hidden-leader-soak|multi-tab|multi-tab-polling)\.spec\.ts'`. The shards run
  `--grep-invert "@quarantine|$env:ACME_LONG_FLOWS" --shard=N/3`, the long leg `--grep
  "$env:ACME_LONG_FLOWS" --grep-invert "@quarantine"`; the step names `shell: pwsh` (already the
  Windows default), which expands the variable. Playwright's grep matches the project, the file
  name, the describe blocks and the title, so a file name selects its tests (verified by
  `--list`). Because the shards' filter is the exact complement of the long leg's, every test runs
  on exactly one leg whatever the pattern matches.
- The smoke moves from shard 3 to the long leg: shard 3 is now the longest leg (about 18 min), and
  the long leg's length is set by the soak's fixed 15 minutes, while the shards grow with the
  suite.
- The global timeout (45 min), step limit (50) and job limit (75) stay; the comments at the top of
  the file (the selection list) and on the job, the step and the smoke now say what the legs are
  and why. The guards are untouched.

**Selection proof** (scratch script reading the workflow's YAML, expanding each leg's selection
with the pattern and running `scripts/e2e.mjs --list` with it, no shell between, on this branch's
tests; the slot's untracked `zz-*` spec files, which are not in the repository, are excluded from
both sides):

| Legs | Tests |
|---|---|
| shard 1/3, 2/3, 3/3, long multi-tab flows | 330 + 330 + 329 + 17 = 1006 |
| the old three shards, same tests | 336 + 335 + 335 = 1006 |

The same 1006 tests on both sides, none on two legs; the long leg holds exactly the 17 tests of
the three files. 1006 is the nightly's 994 plus the 12 warm-launch runs this batch lifts. The YAML
parses (PyYAML), and the job's matrix, env and steps read back as written.

**The Linux acme-e2e job** shows no such imbalance and is unchanged: it is one job, not sharded,
whose gates took 24.5 min on two workers for 43 min of test time (the soak on one worker beside
the others) and the cross-engine flows 5.2 min, 34.8 min of job against its 60.

**PC-F263, the shard-1 @perf misses: shard 1's load does not explain them.** nightly.spec:117 ran
on shard 1 in both nightlies, beside the same test on the other worker (multi-tab.spec:1013, a
75 s wait for dropped job events) and after the soak had ended: it passed in 50463549089 (5.5 s)
and missed on both attempts in 50528813461 (medians 760.8 and 764.7 ms). So the same neighbour
gave both outcomes. The rebalance still changes its neighbours (it lands on shard 1 of 3 with
ordinary flows), so PC-FB35 should read the branch's dispatch with that in mind.

### Deviations

None from the specs. Spec 0024 §13 and §14 name warm-launch.spec as a PR-tier pin, which the
lifts restore; no spec names the Windows nightly's legs.

### Open risks

- PC-F267's local evidence (above): the lift stands on runner evidence alone.
- The lifted warm-launch tests rest on the recovery reload: a loss the reload cannot recover (two
  in one tab within its window) still shows the offline view and fails the test, now in the PR
  tier, where a retry-pass fails the run (failOnFlakyTests).
- Windows legs: if the long leg's Windows tabs (PC-F224's shared window) ever make the soak
  overrun, only that leg goes red now, and the smoke still runs after it.

### Process incident

While checking the listings I ran `git stash` by mistake (appended to a `--list` command). It
saved this batch's three edited files as stash entry 9d48f555 ("WIP on pc/PC-FB36: 5c781370") and
reverted them. I ran no other stash command: I restored the files from that commit object with
`git restore --source=9d48f555 --worktree -- <the three files>` and confirmed the tree matched it.
The entry is still on the shared stash list; the orchestrator should drop exactly that entry
(sha 9d48f555), since stashes are shared by every worktree.

### What reviewers should examine hardest

1. The workflow's selection: that pwsh expands `$env:ACME_LONG_FLOWS` inside the matrix strings
   as intended, and that the shards' `--grep-invert` and the long leg's `--grep` stay exact
   complements (the dispatch's per-leg test counts should read 330/330/329/17).
2. The smoke's move and the job-name and artifact-name changes: nothing else reads them (grep
   found no other reference in the repository outside plans/).
3. Whether PC-F267's lift should stand on runner evidence while the local run fails (above).
4. That no warm-launch test was quarantined for a reason other than the PC-F141 signature.

### Local checks

- Acme E2E `run lint` (prettier): warm-launch.spec.ts clean; the run flags only the slot's two
  untracked `zz-*` files, which are not in the repository. `run typecheck` clean.
- Client `lint`, `typecheck` and `typecheck:emitted` pass. (Prettier is not a client gate; HEAD's
  pivot.spec.ts is not prettier-formatted either.)
- warm-launch.spec.ts, the six lifted tests on chromium and chromium-ar, `--retries 0 --workers 2
  --repeat-each 5`, against a SQL Server container (`TELLMA_E2E_SQL=container`), each test's own
  sign-in and `warmUp` (the service worker), with CI's timing multiplier (`TM_PERF_MULTIPLIER=2`,
  what `CI` sets): **60 of 60 passed** (30 per project, 17.1 min).
- pivot.spec.ts's scroll test, production build (CI=1), chromium, `--repeat-each 10 --retries 0`:
  0 of 10 at `--workers 2`, then 4 of 10 and 3 of 10 at `--workers 1` (PC-F267 above).
- The workflow: PyYAML parse, and the `--list` selection proof above.
- No .NET project is touched, so no dotnet build, format or test ran; no client library, entry
  point or route changed, so no build, api:check, size:check or Acme Release build.

## Review 1

Reviewed commit 8850d549 by reading only (D-424: no builds or tests run). Read: the full diff;
warm-launch.spec.ts around every lifted test and its parent's quarantine lines; pivot.spec.ts's
scroll test; the whole acme-e2e-windows job and the file header of nightly-tier.yml; ci.yml's
Acme PR leg; the Acme and client Playwright configs; scripts/e2e.mjs; CONTRIBUTING.md's nightly
section; Playwright 1.61.1's grep and shard code (`_grepTitleWithTags`, `_collectGrepTitlePath`,
`forceRegExp`, the pre-shard filters); the LEDGER rows PC-F223, F267, F272, F262 and the Flaky
rows citing PC-F223 or PC-F141; D-547, D-550, D-553, D-565, D-568; spec 0024 §12-§14, 0025's warm
launch rule and 0004 §16; PLAN.md §6-§7. CI: the push run 50538562994 was skipped; nightly
dispatch 50538670363 on 8850d549 was in progress at review time (client-e2e-quarantine green;
the four Windows jobs running under the expected names `shard 1/3` ... `long multi-tab flows`).

Judgments on the brief's questions (none of these is a finding):

- **PC-F223, which tests.** The parent (5c781370) has exactly six `@quarantine` tests in
  warm-launch.spec.ts: :430, :470, the loop's two `list` tests (:532, the constant was
  `report.kind === 'list'` only) and :592, :856. They match the six Flaky rows citing PC-F223
  (LEDGER :480-482, :485-487) one to one, and every row records the chunk-loss signature
  (ERR_ABORTED or a failed dynamic import, then the offline view or stalled requests). None is
  left quarantined, and none was quarantined for anything else. The recovery reload covers lazy
  section and page chunks as well as boot scripts (every chunk-loading host hands its lost module
  to it), so the lifted tests' failure mode is the one 65c30f72 answers, and both nightlies ran
  them 10 of 10 on both projects.
- **PC-F223, which tier.** No test in the file carries `@nightly` or `@perf`; spec 0024 §14 names
  `warm-launch.spec` as the PR-tier pin for the instant warm launch, and §13's table puts the Acme
  flows in the PR tier. The Firefox and WebKit projects keep their `@cross-engine` grep, so the
  lifted tests do not reach the Linux cross-engine run. Right tier for all six.
- **PC-F223, what went with the quarantine.** Only the five quarantine comments and the
  `quarantine` constant. The `${engines}` suffix still follows the no-shift title, and the coded
  page's `@cross-engine` is unchanged. Nothing removed had another purpose.
- **PC-F267.** The test bounds spec 0004 §16's own rule ("no long task > 50ms" while scrolling),
  with no multiplier, as D-550 rules; it does not bound this machine's speed, though any wall-clock
  long-task rule depends on the hardware it runs on, and no spec names a reference machine. D-550's
  local 10 of 10 was met by PC-FB32 on the new code, and PC-FB32 R1-1's runner criterion is now met
  30 of 30, so the lift follows the recorded criteria. See R1-2 for the margin.
- **PC-F272, selection.** Playwright 1.61.1 builds the grep title from the root, the project name,
  the file suite's title (the path relative to `testDir`, here the bare file name), the describe
  titles, the title and the tags, joined by spaces, and applies `--grep` and `--grep-invert` before
  sharding (`preOnlyTestFilters`). The shards' invert pattern is `@quarantine|<long>` and the long
  leg's is `<long>` with `@quarantine` inverted, so over the non-quarantined tests the two
  selections are exact complements: no test can be dropped or run twice, whatever the pattern
  matches. I checked pwsh's expansion of the two matrix strings with this machine's pwsh 7.7.1
  (`node -e` echoing argv): both reach node as one argument each, `\.` intact; e2e.mjs spawns
  Playwright with `process.execPath` and no shell, so nothing re-parses `|` or `(`. The 17 tests are
  multi-tab's 15, the soak's 1 and multi-tab-polling's 1, all in the English project (chromium-ar's
  `testIgnore` lists the three files). The dispatch's per-leg counts will confirm 330/330/329/17.
- **PC-F272, guards, names, timeouts.** The job's `if:` guard is unchanged and covers every
  matrix leg. Job names keep `shard N/3` and add `long multi-tab flows`; artifact names are
  `...-shard-1..3` and `...-long-flows`, unique in the run, and nothing outside plans/ reads them.
  `matrix.smoke` is null on the shard legs, so the smoke runs on the long leg alone. Worst case on
  the long leg is unchanged from shard 3's before (setup + 45 min global timeout + 15 min smoke <
  75 min job). The header's trampoline and guard notes are untouched and still true; the selection
  notes now describe four legs. CONTRIBUTING.md's two commands are the long leg and shard 1 with
  the pattern written out, and they work as written in bash and pwsh.
- **A leg versus a fourth shard.** Both cost four Windows runners. On the measured times the leg
  gives a longest leg of about 18 min against about 24 for four shards, and it stops the long
  files from following the test count. The leg is the better layout.
- **The stash.** Stash commit 9d48f555's tree for warm-launch.spec.ts and pivot.spec.ts is
  identical to the commit's; nightly-tier.yml differs only by comment rewraps made after the
  restore; CONTRIBUTING.md is new after it. The parent of the stash is 5c781370, so nothing from
  another branch came in. The commit holds no stray edit, and the untracked `zz-*` files are not in
  it. The entry is still `stash@{0}` (for the orchestrator to drop by sha, as the notes say).
- **AGENTS.md and PLAN.md §7.1.** No PC ids, decision ids or plans/ paths in comments, titles or
  messages; no product code. The tests the change touches ran (the six lifted tests 60 of 60 at
  CI's multiplier; the pivot test; the selection listing), as §7.1 item 4 asks.

### Findings

**R1-1 (minor). The long-flows pattern is not anchored to a whole file name.**
`.github/workflows/nightly-tier.yml:470` (and the copies at `CONTRIBUTING.md:384-385`):
`(hidden-leader-soak|multi-tab|multi-tab-polling)\.spec\.ts` matches anywhere in the grep title,
case-insensitively (Playwright compiles a CLI grep with `gi`). A future file such as
`hub-multi-tab.spec.ts` or `report-multi-tab.spec.ts`, or one under a subfolder named
`multi-tab.spec.ts`, joins the long leg silently, and the comments say the leg takes exactly those
three files. Since the shards use the exact complement, no test is ever lost or doubled; the cost
is only an unplanned load on the leg whose length the comments promise is the soak's fixed quarter
hour. The opposite case, a new long file that the pattern does not name, is inherent to a name
list, and the comment on the job does not say to add one. Fix: anchor the file to its own title
element, which Playwright joins with spaces:
`(?:^| )(?:hidden-leader-soak|multi-tab|multi-tab-polling)\.spec\.ts(?: |$)` (no space occurs in
the file names), mirror it in CONTRIBUTING.md, and add one sentence to the job's comment that a
new long-running file is added to this pattern. Settling that the anchored form still selects 17
needs a `--list`, which this review did not run.

**R1-2 (minor). PC-F267's lift cites pass counts on the runners but not their margin.**
`client/e2e/specs/pivot.spec.ts:307`, review file "PC-F267". The local runs here failed 0, 4 and
3 of 10 with tasks of 51-61 ms on a machine about a quarter slower, so how far under 50 ms the
runners stay is what decides whether 30 of 30 holds up. The test records every run's long tasks
in the annotation "long tasks while scrolling (ms, sorted)" for exactly this, and the
client-e2e-quarantine job uploads its report (`nightly-quarantine-e2e-report`, JSON included)
whatever the outcome, so the margin of all 30 runner passes is on record but unread. The
neighbours also change: in the quarantine job the test ran beside its own repeats in one
project, while in client-e2e it runs beside the whole nightly battery on four projects, which is
where it failed at 51 ms on the old code. Failure scenario: the runners' longest tasks sit at
45-49 ms, the lift lands, and the nightly goes red at the next slow runner, re-opening PC-F267.
Fix: read the two nightlies' and 50359290443's quarantine reports and write the per-run longest
task (and the step medians) into the review file; if the longest tasks reach within a few ms of
50, hold the lift for the orchestrator. The branch dispatch 50538670363 adds one run in the
nightly's own neighbourhood. Settling this needs the artifacts, which a read-only review cannot
fetch.

### Responses

- R1-1: fixed in fix1. `ACME_LONG_FLOWS` is now
  `(?:^| )(?:hidden-leader-soak|multi-tab|multi-tab-polling)\.spec\.ts(?: |$)`, a whole file name
  between the grep title's spaces, in nightly-tier.yml and both CONTRIBUTING.md commands; the
  job's comment and CONTRIBUTING.md say a new long-running file joins the leg by adding its name.
  `--list` with each leg's selection read from the YAML: 330 + 330 + 329 + 17 = 1006, the same 1006
  tests the old three shards list, none on two legs; the long leg holds multi-tab's 15, the soak's
  1 and multi-tab-polling's 1. A node check of the pattern: it takes the three names and refuses
  `hub-multi-tab.spec.ts`, `sub/multi-tab.spec.ts` and `sub\multi-tab.spec.ts`.
- R1-2: fixed in fix1 by holding the lift: the pivot scroll test is `@quarantine` again. The
  margin read: in the client-e2e-quarantine reports of 50359290443, 50463549089 and 50528813461
  (`nightly-quarantine-e2e-report`), all 30 runs recorded **no long task at all** (the observer
  reports only tasks over 50 ms, so no longest task below 50 is on record); step medians 46.1-47.8
  ms, step maxima 50.4-78.1 ms, idle floor about 31-32 ms. The branch dispatch 50538670363 had
  completed its client-e2e job, **red on this test alone** (`nightly-client-e2e-report`: 430 tests,
  429 expected, 1 flaky): chromium attempt 1 failed with one long task of **51 ms** (step median
  46.4 ms), the retry passed with none. 51 is within 3 ms of 50, so per the orchestrator's rule
  the quarantine is back, with a comment saying why. The lift, PC-F267, waits on a cheaper frame
  or a ruling; the test's neighbourhood matters (alone in the quarantine job it never reached 50,
  beside the battery it did).
