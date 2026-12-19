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
