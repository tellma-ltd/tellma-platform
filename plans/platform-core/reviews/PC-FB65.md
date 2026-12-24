# PC-FB65: The bell's four missing flows, and a preference sent once as the page closes

## Implementer notes

PC-FB65 is a batch of two items: **PC-F391** (#54) and **PC-F392** (#152). Base b18442108. No item was dropped. No `docs/` file
changed. ARCHITECTURE.md's folder tree gained the new test tool.

### PC-F391: the bell's four missing flows

**What was wrong.** Four flows of `specs/attention-jobs.spec.ts` were `test.fixme` placeholders. Two act on a job that still
runs, and a sample job ends within moments. Two read one notice's read state, and shared an inbox with other flows.

**How a job is held.** A new console tool, `distributions/acme/test/Tellma.Distro.Acme.TableLock`, holds an exclusive lock on one
table of a tenant's database until its input ends. A job that writes that table next stands still there, running as the server
and the client see it. Nothing in the product changed. Readers go on, since a tenant's database reads the last committed rows.
The tool says when the lock is held and when a request first waits on it, so no flow sleeps. `support/table-lock.ts` runs it with
the settings the host already writes for the Migrator's `set-state`, and the lock ends with the process, however the flow ends.

- An export waits at `core.Blobs`, its workbook written and its progress at 99%.
- An import waits at `acme.Customers`, in its first chunk of 10,000 rows.

**The inbox.** Two tenants, 14 "Acme Jobs" and 15 "Acme Jobs (Arabic)", with `jobs@localhost` and `jobs-ar@localhost` as their
only individuals, made as the imports tests' tenants are. A lock also holds other writers of the table, so these flows needed a
tenant of their own, not a principal alone. A fixture empties the inbox first, and at the end releases the locks and ends the
flow's jobs.

**The flows**, in English and Arabic:

- An export shows 99% live, is stopped from the bell, leaves it and is stored as `Cancelled`. The lock is released only after
  that, and no notice says the export is ready.
- An import's Stop asks first, in an import's words. Its Import page then says it stopped and lists what it saved. The last row of
  the first chunk is stored and the row after it is not.
- A bell row opened with Ctrl+click opens its export in a new tab. The first tab stays where it is and shows the row read.
- Mark as read, then Clear, act on two of three notices. The third is untouched by each.

**Tests.** The four flows, in both projects, ran ten times in a row with two workers against one host: 120 of 120 passed, the
file's two older flows included. Afterwards no lock tool ran, no transaction was open, and both tenants held no job of a flow
that had not ended. `SampleDataTests` has a fact for each new tenant.

**Shared code.** The start of an import larger than a chunk, and the read of a stored credit limit, moved from
`import-confirmation.spec.ts` to `support/transfer.ts`. The control plane's reading moved from `tenant-state.ts` to
`support/control-plane.ts`. `startBackgroundExport` takes a tenant and a search.

**Two findings in the product, not changed.** Neither breaks a flow, and each needs a decision:

1. **A user's own long save can block all their later requests in that tenant.** Every save holds a shared lock on its user's
   `core.UserStamps` row until it commits. A preference write of the same user must change that row, so it waits; each later
   request of the user then queues behind the waiting write. Seen on SQL Server with an import's chunk held: the bell's Stop
   took 29 s to answer. Without a held lock the wait is as long as the save, for an import as long as a chunk of up to 10,000
   rows takes to save. The import's flow therefore holds its page's preference writes back.
2. **Stop takes up to two minutes on a running export or import.** The worker reads the request at its next lease renewal, a
   fifth of a ten-minute lease (spec 0020 §5.2). The bell says "Stopping…" until then, and an export that ends first succeeds.

### PC-F392: a preference sent once as the page closes

**What was wrong.** A closing page fires `pagehide` and then `visibilitychange`, hidden. `TmPreferences` sent its unsaved keys at
the first by a request that outlives the page, and then again at the second as an ordinary write.

**The fix.** After a `pagehide`, the hidden flush does nothing until a `pageshow`. No answer to the `pagehide` send is read, so the
keys stay unsaved with their timers. A page back from the back/forward cache therefore still knows them and saves them when they
are due. A page that is only hidden flushes as before.

**Why the timers were left alone.** Holding every flush after `pagehide` was tried first. A page fires no timer between its
`pagehide` and its end, so it adds nothing there, and it would stop all saving on a page that gets a `pagehide` and lives on.

**Tests.** `tm-preferences.spec.ts`, under `pagehide`:

- A waiting key is sent once as the page closes.
- The keys no answer confirmed are saved once the page comes back, and the page flushes again when it next hides.
- The unsaved keys are sent again at each close of a page that came back. This one passes without the fix and is kept as a guard.

The first two fail with the hidden flush let through. The second also fails with the `pageshow` listener doing nothing. The page
that is only hidden is held by the older "flushes the write-behind keys at once when the page hides".

**In a real browser** (Chromium, on the e2e host, counting the preference requests the server logged after a view change):

| Page | Before | After |
|---|---|---|
| goes to another page of the origin | 2 | 1 |
| its tab is closed | 2 | 1 |
| goes to `about:blank` | not counted | 1 |
| stays open | not counted | 1 |

**Not seen in a real browser:** a return from the back/forward cache. Playwright's Chromium reports the cache as disabled for it
(`BackForwardCacheDisabledForDelegate`), so the page loaded anew. That case rests on the unit test, which plays the events by hand.

**Bytes.** They came back from the same class: `set` builds the key's new facts once, the `pagehide` list spreads them, and the
reading of a refusal's paths is shorter. Their older tests pass unchanged.

## Deviations and open choices

1. **How the job is held (PC-F391).** The brief offered a gate in the host's composition or a lock in the database. The lock was
   chosen, since the host stays the shipping program. It is held by a small .NET console project, because the browser suite's
   Node code has no SQL client that reaches every server the host can use. New names: the project `Tellma.Distro.Acme.TableLock`,
   tenants 14 and 15, `jobs@localhost`, `jobs-ar@localhost`.
2. **A tenant, not only a principal (PC-F391).** Said above: a table lock reaches every writer of the tenant.
3. **Another job's progress makes the import's Stop be read at once.** A renewal carries every lease of the tenant, so the flow
   starts a one-row export after Stop. Otherwise the flow would wait up to two minutes, longer than the 30 s after which the held
   save gives up.
4. **The new tab is polled.** Playwright sees no end to the document request of a tab that the service worker answers before
   Playwright follows it, and its waits on that tab's elements hang. The page itself is complete, so the flow polls `isVisible()`.
5. **A return saves the keys when they are due, not in the same moment (PC-F392).** The page's timers go on where they stopped.

## Spec sentences to change

- **0025 §9.4, the table, "Write-behind":** "at once on `visibilitychange: hidden`" becomes "at once on `visibilitychange: hidden`,
  unless a `pagehide` came first".
- **0025 §9.4, "On `pagehide`", at the end:** "The hidden flush that follows in the same unload sends nothing, so a closing page
  sends each key once. The keys stay dirty, since no answer is read: a page back from the back/forward cache saves them when they
  are due, and after its `pageshow` a hidden page flushes again."
- **0025's test table, "Preferences":** after "the `pagehide` bodies per tenant and their shared cap", add "one send per key as
  the page closes; the unconfirmed keys saved by a page that comes back".

## Sizes

In KB gzip, on local builds. No limit was raised.

| Chunk | Before | After | Limit |
|---|---|---|---|
| `@tellma/core` | 57.81 | 57.79 | 58 |
| `@tellma/core`, gzip 9 | 57.70 | 57.68 | 58 |
| Acme `corePrimaryFirstFrame` | 56.36 | 56.35 | 56.5 |
| Acme `initialJs` | 243.76 | 243.76 | warns at 244 |

Every other entry of the size gate is as it was, but for `tm-entity-model`, 2.27 to 2.26.

## Checks

All on the pushed code, but for the ten runs in a row, which ran on the same flows before the preference fix was in the host's client.

- **.NET:** the solution built with 0 warnings; format is clean on the four changed files; `SampleDataTests` 25 of 25 on a
  SQL Server container; `Tellma.Distro.Acme.Web.Tests` 81 of 81.
- **Client:** lint, `lint:test` (636), typecheck, `typecheck:emitted`, `@tellma/core`'s unit tests (5,543), Acme's (55), build,
  `size:check`, `api:check`, and the Acme Release build within its budgets.
- **Browser suite's package:** typecheck, lint and test.
- **Browser**, two workers, English and Arabic, a fresh container and the suite's own host: `attention-jobs`,
  `import-confirmation`, `page-watch`, `view-toggle` and `multi-tab` (English only by its project): 52 of 52.
  `search-transfer`, whose helpers moved, passed in both languages on the host started by hand.

In that run by hand, five tests failed for reasons of the setup, not of the code. The four new flows in English met a stored Tiles
view that the preference check had left with `jobs@localhost`, and a `multi-tab` test met a host without tenant 9. All five
pass in the run above.

**Not run:** the rest of the browser suite, the nightly and performance flows, Firefox and WebKit, the .NET suites no change
touches, LocalDB, and Linux, which CI covers.

## What to examine hardest

- `TableLock` and `support/table-lock.ts`: that a lock always ends, also when a flow times out or its worker dies.
- The import flow's 30 s: a machine slow enough to take longer from the held save to its release makes the import retry, and the
  flow then finds nothing saved.
- `tm-preferences.ts`: `left` after a `pagehide` with no `pageshow`. Only the hidden flush stops; the timers and the next
  `pagehide` still save.
- `support/transfer.ts` and `host/acme-e2e-host.mjs`, which PC-FB63 may touch too.

## Review 1

### Findings

### Responses
