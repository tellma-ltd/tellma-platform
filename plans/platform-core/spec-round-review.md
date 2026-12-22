# Spec round: review report

Branch pc/PC-SPECS. Only `docs/specs/` and `ARCHITECTURE.md` were edited. No build or test was run.

## 1. What was checked

Six checkers each read the whole diff of one spec group; their reports, with row lists and every correction, are
`rev/g1.md` to `rev/g6.md`. I did section 1 of the brief and the checks across specs, read all their edits, and
checked 14 random D-596 rows again myself; all 14 were in the text.

| Group | D-596 rows, checked / wrong | Older rows, checked / wrong | Diff hunks read | Losses restored |
|---|---|---|---|---|
| 0002-0010 | 30 / 2 | 63 / 4 | 259 | 0 |
| 0011-0014 | 35 / 3 | 69 / 6 | 243 | 1 |
| 0015-0018 | 66 / 6 | 78 / 1 | 213 | 3 |
| 0019-0022, 0033-0035, ARCHITECTURE.md | 81 / 0 | all read / 0 | 349 | 0 |
| 0023-0028 | 76 / 4 | 113 / 1, and 19 / 2 of D-549 | 284 | 0 |
| 0029-0032 | 51 / 2 | all read / 1, and 9 / 0 of D-549 | 250 | 1 |

- A row that names specs of two groups is counted in both. "Wrong" includes incomplete.
- Every D-596 row is in some checker's list. The older rows were all checked, not one in five.
- Round 3: three items were wrong or incomplete (68, 71, 73). Items 11, 21, 22, 25 and 58 are in no checker's list. I found
  11, 22 and 25 in the text (0031 §6, 0029 §4 and §12.2); 21 and 58 are fixes with no spec text, and I did not look further.
- Mechanical, over all specs: no ruling or checkpoint ids, issue numbers, plans/ paths, names or ruling dates in added lines;
  fences and table columns balanced; no section renumbered; links and section citations between specs resolve.
- Across specs: old forms searched by the checkers' lists and by a script that compares every code name, key and figure
  before and after the round. The script finds only forms written as code, keys or figures, not reworded prose.
- The merge of origin/platform-core lost nothing from ARCHITECTURE.md.

## 2. What I corrected

**Section 1 of the brief**
1. Text direction: 0006 §3 and §9, 0023 §6.2. The time field's exception and its reason: 0023 §6.4; the number field's was
   already in 0005 §5. 0024 §7.9 now names both. By the same rule, 0026's support message and 0034 §4's text parameter
   lose `dir="auto"`.
2. One status line in all 35 specs. 0010: introduction, non-goals, how to read, vocabulary, Part F decision 1. "Frozen
   specs" is also gone from the introductions of 0011 to 0017, 0020 and 0021, and from 0012 §11.2.
3. 0033 §8.6: Head office has 2 lines. 52,000 / 8 = 6,500; 2,000 / 2 = 1,000; (1,000 + 7,500 + 10,000) / 3 = 6,166.67. The
   shares and the `having` sentence still hold.
4. Budgets: `/realtime` 16, `/support` 15, `avatar` 1.9, `confirm` 1.99, `search-field` 1.75, `description-list` 0.78; `kbd` 1,
   `relative-time` 1 and `drag-drop` 2 were right. All 36 rows of 0023 §1 now equal package.json. **Beyond the brief,** by the
   same rule: 0034 `/reports` 20.5 and `/chart` 6.87, and 0035's 1 KB scheduler chunk.
5. 0008: §10.4 (the sentence is there, not in §10.3), the non-goal and decision 14 now point to 0010 §F.11 and §F.19.
6. 0019 §8.2 already states the warning. Unchanged.

**Losses restored:** 0013 §2.5 (when a second cacheable save fails), 0015 §5.1 (a re-run validator's writes are ignored), 0016 §11.5
(display names in the content language), 0018 §3.3 (`Unique` at `Subject`), 0031 §4.1 (`refresh`'s note on `quiet`).

**Contradictions between specs**
- 0024 §10.5, §10.6, §11, §13: `commit-unknown` was missing, so the client would have offered Try again on a write that may have committed.
- 0025: the `me` format is 2, so its tags are `2.`. 0029 §9 and 0032 §5.3: `Permissions.FilterLocalized`.
- 0032 §1 and 0035 §1.1: `/attention-rows`. 0030 §10.1 and 0034 §6: `keys`, not `kbd`. 0034 §5: no stable gutter.
- 0011 §2.3: check names. 0016 §3.9: when a 413 or 422 names a `/start` route. 0013, 0018: settings categories, not tabs.
- ARCHITECTURE.md: a note that a ruling was pending on the dashboard editor's budget, which is settled.

The other corrections are in section 2 of each group report.

## 3. Rules without a figure or a name

Left as worded. Each quotation was checked against the text.

- **0011 §3.4:** "The exception lasts for a further bounded period, counted from the snapshot's last confirmation." (no length, no option name)
- **0020 §5.2:** "within the further bounded period of spec 0011 §3.4" (the same period)
- **0015 §11.2:** "run under a bounded server timeout and no longer observe the request's cancellation" (no option name, no value)
- **0018 §3.3:** "the write-back completes under the bounded server timeout of spec 0015 §11.2, whatever becomes of the request" (the same timeout)
- **0016 §8.2:** "`ConcurrentBlobReadsPerUser` 8 concurrent, queue `BlobReadQueuePerUser` oldest-first" (no default queue length (also `BlobReadQueuePerUser` in §1.3))
- **0014 §3.7:** "An administrator confirms the filter explicitly." (no route, action or request member)
- **0032 §5.3:** "Confirm validates the filter under the current version on the server." (the same missing contract)
- **0015 §7.4:** "Unrestricted lookup needs an explicit declaration scoped to the use: it names the referring property, and it opens the target to nothing else." (the declaration has no name)
- **0020 §3.4:** "A separate, larger limit applies to the row's `Interruptions`: the interruption that reaches it is `Failed` with `Jobs.InterruptionsExhausted` instead." (no figure; one constant or one per handler not said)
- **0019 §12.4:** "only spec 0020 §3.4's separate, larger interruption limit ends an import that is always interrupted" (the same limit)
- **0019 §12.2:** "with a message saying that the operation requires interactive authentication" (no error code)
- **0021 §2.3:** "a channel's link goes to the page of the app the type names, such as `/{t}/assignments` for a summary of assignments, else to the tenant's home" (no descriptor member; `ITellmaLinks` (0011 §5.10) has no method for it (0022 §4 repeats the rule))
- **0010 §F.24:** "It refuses a localized field anywhere inside, so a criterion wrapped in it fails closed and never resolves by language." (no diagnostic code)
- **0010 §C.15:** "While an entity draft is pending on that load, the grid retries it by itself: a bounded number of attempts with backoff, one at a time, the typed text kept." (no count, no delays, no string key for its error)
- **0010 §C.6:** "The token is a subtle tint that stands apart from the zebra stripe in both themes; a dense report may set the row off with a thin top separator." (no colour value; the separator has no name)
- **0010 §C.10:** "A link with `current` renders `aria-current="page"` and a visible mark that does not rely on colour alone." (the mark is not described)
- **0003 §6.2:** "When a distribution moves to a new origin and no other distribution uses the old one, the old origin is retired." (neither the record nor the operation that makes it is named)
- **0003 §11.4:** "all three take the tenant id" (no parameter name)
- **0003 §7.3:** "The mark is throttled and best effort" (the interval is in the code only)
- **0004 §16:** "The probes start in reporting mode while the runners' baselines are established, and a probe becomes a gate once it is stable." (no measure of stable)
- **0017 §3.6:** "walks it first against caps on its side, its images and its object count" (the caps have no figures)
- **0033 §15:** "One cold run is timed and reported on its own, with an alert on a material regression." (no figure)
- **0024 §4.4:** "removed once browsers with the bug are rare and the telemetry shows the reload firing for a negligible share of sessions." (no threshold)
- **0024 §12:** "Their levels come from measured application builds and follow the raise rule below." (four interactions with no figures yet)
- **0025 §7.2:** "A load that fails is tried again with capped exponential backoff and jitter, when connectivity returns, and at the end of the next navigation, never two attempts at once." (no delays, no cap)
- **0025 §8.1:** "A load that fails is tried again with capped exponential backoff and jitter, one attempt at a time, cut short when `TmApi.online` turns true or a probe arrives." (no delays, no cap)
- **0026 §8.4:** "When the panel is too narrow for all five columns, Time and Outcome fold into the Duration cell's second line." (no width)
- **0027 §9.8:** "Both hold for warm runs, as a median or an upper percentile, never the fastest run." (which percentile not said)
- **0029 §14.4:** "Otherwise the modal stays, says why it cannot recover, and offers Close, which returns the user to their work." (no message text)
- **0030 §13.3:** "Without `AtomicAllowed` it returns to the Check step, which says that a background import of this size is saved in parts." (no message text)
- **0030 §13.3:** "A file above the synchronous limits, whether the check or the import finds it, is refused with the explanation that it must be split and imported here in smaller files." (no message text)
- **0031 §12:** "a load that fails or does not settle never keeps Refresh from the user." (no time after which Refresh shows)

## 4. For the owner

**Decisions**
1. 0032 §10.2: the line under the email frame, and whether a link with no target may open a new tab, as built.
2. `tenant-schema-behind`: 0016 §5.5 answers it to active members only; 0011 §3.3 and 0012 §4.3 raise it at the head of every
   round trip, before membership is known.
3. 0014 §3.7 and 0032 §5.3: what does Review and confirm call?
4. 0020 §3.4: does a row that a host stop releases untouched count toward the interruption limit?
5. 0015 §7.4: what do Excel lookups and validators' `Visible` loads name, having no referring property?
6. 0018 §3.3: the bare code `Unique` against the invite dialog's dotted codes; and whether gone and taken invites count as `Error`.
7. Stored formats: the naming design bumps tenants, me, entity, inbox and assignments. Only `me` is 2 in the specs. The others?
8. The client kind of `commit-unknown`: I kept `unavailable`.
9. 0003 §7.3: a global sign-out without the server's cookie. The spec says what is built.
10. 0024 §12: nothing ends the interim 500 ms warm-launch gate but reaching 300 ms.

**The code and the text differ, and no row settles it**
- 0011 §5.5: the code also backs off 20 s once the retries are spent.
- 0012 §6.4: the code treats a client failure while reading results as a defect.
- 0011 §4.5: the code also forgets a tenant's id buffers when it leaves the registry.
- 0013 §2.5: one `UPDATE` in the spec, name by name in the code.
- 0018 §3.7: `access/check` and `access/holders` are `Mcp = Hidden` in the code.
- 0019 §12.3: row 187 wants labels on every refusal code; the code and the spec give them to `Forbidden` only.
- 0021: `INotifier.WithdrawEach` is in no spec.
- 0024 and 0028: `tmJobOwner` and `tmFollowJob` are exported with a `ɵ` prefix.
- 0025 §10: `keepStale` is in the code and the spec, with no row behind it.
- 0032 §1: `/admin` also imports `/drafts`, `/search-normalize` and `/expression-editor` statically.
- 0005 §15 keeps the date placeholder's directional marks; 0010 §D.14 strips them.

**Names the editors chose,** to approve or replace: `SlotColumns`, `ContentSlot`, `ContainsLocalized`, `LanguageNeutral`,
`Permissions.FilterLocalized`, `BeginExternalOperation()`, `localized`, `commit-unknown`, `Entity.NotFound` for a deleted invitee,
`Interruptions`, `Jobs.InterruptionsExhausted`, the outcome `interrupted`, the `tm.report.run` trigger `language`.

**Code to change so that it matches**
- `dir="auto"` is still set by the launcher's two inputs and the support dialog's message at origin/pc/PC-HT03, beside the
  picker and the search field.
- The text of `Excel.Import.TooLargeForSynchronous` still sends the user to a background import.
- distributions/acme/README.md needs the human-testing section that ARCHITECTURE.md names.
