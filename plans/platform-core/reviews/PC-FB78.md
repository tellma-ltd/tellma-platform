# PC-FB78: the first read of a share's audience in each language (PC-F412; #161)

## Implementer notes

Base platform-core b95e54cac. One statement of `AudienceResolver`, one new integration test, and a test helper moved to a file of its own.

### The cause, measured

An integration harness (not committed) read audiences on a SQL Server 2022 container: about 400 users, 20 roles, 8 reports and 4
dashboards with shares. Before each cold round it dropped the plans of this statement alone, by handle. The server is a container on a loaded machine, so the milliseconds move by a factor of three between runs.

One first read of a dashboard's audience, before the change (three languages, three cold rounds each; medians of the nine):

| Step | Time |
|---|---|
| The whole read | 1,202 ms |
| of which the first round trip's command | 1,153 ms |
| of which the second round trip (filtered permissions) | 16 ms |
| of which our own code (composing, reading, merging) | about 30 ms |
| The same command warm | 142 ms |

- **SQL Server's compile is the cost.** The plans' own `CompileCPU` for that command, one per language: 850, 1,195 and 1,141 ms, against
  45 to 59 ms the statements then took to run. The batch has 32 compiled statements, connect prologue included. No single one dominates: the
  largest is 136 to 242 ms, and the ten largest are joins of the permissions, roles, memberships and shares.
- **Why once per language.** `ORDER BY COALESCE([u].[Name2], [u].[Name1])` was written into the text. The server keeps plans by the
  text of the whole batch, so one column's name compiled all 32 statements again for each language.
- **JIT and model building** cost only the process's very first read: about 360 ms of 2,178 (820 of 4,240 in an earlier run), then about 30.
- The recorded 3.6 to 4.5 s fits: under this evening's load a cold read took up to 3.5 s, of which 2.7 s was compile.

### The change

The batch's text no longer differs by language. The language is a parameter, and `IF`/`ELSE` picks one of three inserts of the first users
by name. Each insert names table variables, so it compiles only when it first runs. Three inserts rather than one `ORDER BY CASE`: the
first language still reads in the order of the index on (`IsActive`, `Name1`).

First read in a language after another language has read the same thing, first round trip's command in ms, against the median of the nine warm
reads that follow it. Before: the medians of three rounds. After: one round of the shipped build, on a machine two to three times slower
at that moment, so compare each figure with the warm one beside it:

| | Before: first / warm | After: first / warm |
|---|---|---|
| Dashboard, second language | 1,359 / 144 | 337 / 333 |
| Dashboard, third language | 1,126 / 125 | 344 / 385 |
| Report seen through three dashboards, second language | 748 / 114 | 226 / 302 |
| Report seen through three dashboards, third language | 881 / 117 | 310 / 286 |

A second language's first read now costs what a warm read costs.

**Warm reads** are not slower: 30 rounds of old and new side by side gave medians of 227 and 224 ms, minima of 113 and 114.

### What it does not fix

The very first read of a server, or after its plan has left the cache, still compiles the batch once. In the same 30 side-by-side rounds
its command took 2,007 ms before and 1,900 after (medians): no difference. So the test `dashboard-axe` can still meet a slow read once per
run, no longer once per language. A text also differs by the caller's own filter on the row and by how many data securables have to be counted
(each adds three statements), and each such text compiles once.

I built a wider variant that matches the permissions once and splits the unions into plain inserts. It gave the same answers, but the first
read's cost against its warm read did not move (7.9 times, against 8.3 before and 7.8 for the small change), so I left it out.
What would help the first read is fewer statements in the batch, or one set-based statement for all data securables. The latter needs a
table type of (index, name), so a migration. That is a decision, not part of this batch.

### Proof that the answer is the same

- The harness wrote the whole answer (members in order, reasons, grants, counts, related rows) of 360 reads: three callers (one reads
  everything, one reads the roles and filtered dashboards, one does not read the roles), three languages, 8 reports with and without
  dashboards seen through and 4 dashboards, before and after three roles became public. The old and
  the shipped build's files are identical, byte for byte. 180 of the 360 are full audiences; the other 180 are reads the caller may not make,
  answered "not found" by both.
- New test: `The_members_listed_are_the_first_by_name_in_each_content_language_and_every_language_sends_the_same_text`. It cuts the list at
  one member, a different one per language. On the old resolver it fails on the text (three texts, not one).

### Deviations and risks

1. `CommandCounter` of `DashboardTests` moved to `Infrastructure/SentCommands.cs` and records the texts, so both suites use one.
2. The `access/holders` read (`AccessHoldersResolver`) orders in C# and sends one text for all languages, so it is unchanged.

### Examine hardest

The three inserts against the one they replace, and that no other hole of the batch carries the language.

### Checks

- `ReportAudienceTests` and `DashboardTests` on the shipped build: 33 pass. The test project and what it references build with no warning.
- `dotnet format whitespace` on the four C# files: nothing to change.
- The new test fails on the old resolver, as said above. I did not swap the sort columns of the inserts to see its order checks fail.
- Not run: the browser suite (`dashboard-axe` included), the other integration and unit suites, `dotnet format` on the solution, Linux. CI has them.

## Spec sentences to change

None.

## GitHub comment

Partly fixed on `platform-core`. The cause is SQL Server compiling the query, not running it: the audience query holds about 30 statements, which take about a second to compile on a development machine (up to 3 s under load) and about 50 ms to run.

**Fixed.** The reader's language was written into the query's text, so each language compiled the whole query again. It is now a parameter. Once someone has read an audience in one language, the first read in another took about as long as a repeated read, in one noisy round of measurements. The answers are the same, compared over 360 reads.

**Not fixed.** The first read of each form of the query, in each tenant's database, still compiles it, and does so again after a server start or once SQL Server drops the plan. That read is as slow as before: a median of about 1.9 s under load, and up to 6.6 s at worst. The `dashboard-axe` test can still meet it, once per run instead of once per language. Making it faster needs fewer statements in the query, or a new table type and so a migration.

A report's dialog also runs a small query first whose text still follows the language. Its cost was not measured.

## Review 1

### Findings

Read only; nothing was run. No blocking finding, one major, two minor.

**R1-1 (major): the GitHub comment claims more than was measured, and does not say that the issue's second "done when" is unmet.**
`plans/platform-core/reviews/PC-FB78.md`, "## GitHub comment", and "What it does not fix" above it.

- "The very first read on a server still compiles the query once" is wrong. SQL Server's plan cache key includes the database, and
  each tenant has its own (ARCHITECTURE.md:553). So the first read in every tenant database pays the full compile. Within one tenant,
  so does every other text: a report or a dashboard, with or without rows seen through, each number of data securables not open to
  everyone (`AudienceResolver.cs:361-393`), and the caller's filter. The notes name the last two; the comment names none, and
  neither names the tenant. Someone on a server with many tenants would still meet the second-long read often, after being told it
  happens once.
- "The first read in a second or third language takes as long as any later read" rests on one round per cell, on a machine two to three
  times slower than the "before" run. In two of the four cells the first read is faster than the warm median, so the noise is larger than
  the effect left. It also holds only once the same text was read in that database in another language.
- The issue asks that "the first read takes about as long as other first reads". By the notes' own figures it does not (2,007 ms before,
  1,900 after), and `dashboard-axe`, the test the issue is about, can still meet it. The notes say so; the comment says neither.

Fix: say in the comment that each tenant database's first read of each form of the query still takes one to three seconds; that
`dashboard-axe` can still meet it once per run; and that the language result comes from one round. Then either keep #161 open for the
first read or name the issue that takes it over. Correct "The very first read of a server" in the notes too.

**R1-2 (minor): a report's audience request still sends one text per language, in a statement nobody measured.**
`src/core/Tellma.Core/Dashboards/DashboardReadThrough.cs:80-83,149`, called by `ReportService.AudienceAsync`
(`src/core/Tellma.Core/Reports/ReportService.cs:148`).

Before it asks the resolver, the report's `audience` route calls `DashboardsUsing`, whose query selects `Title1`, or `Title1, Title2`, or
`Title1, Title3`, by the reader's language. For a tenant with two or three languages, that batch compiles again for each. The table in the
notes times the resolver's first command only, so the row "Report seen through three dashboards" does not include it, and "as long as any
later read" is not shown for the report's dialog. The batch is small, so the cost is probably a fraction of the resolver's; only a run can
say. The dashboard's own route does not call it. The titles are not used by this route at all: `AudienceAsync` keeps the ids alone.

Fix: select every title column the tenant's shape admits, whatever the language, and pick the title in `Read`, which already does so by
column. Or leave it, and limit the comment's sentence to the audience query, naming this one as what remains.

**R1-3 (minor): the shared recorder leaves an identical private copy behind.**
`test/core/Tellma.Core.IntegrationTests/Sharing/ReportSharingTests.cs:844-942` (`CommandCapture`).

`SentCommands` was made so that the suites share one recorder, but `CommandCapture`, in the folder of the new test, already records the
texts through the same event, filter and `AsyncLocal`, and stays. If the client renames the event or its payload, one copy can be fixed
and the other missed. `CapturedAsync` would then return no texts.
Fix: have `CapturedAsync` use `SentCommands` and delete `CommandCapture`.

**Checked, nothing found**

- **The three inserts.** Same filter, cap, visibility and reach test as before; only the sort column differs. For the first language,
  `COALESCE([Name1], [Name1])` became `[Name1]`, the same order. A missing second or third name still falls back to the first. Ties still
  break on the id in all three. A tenant with one or two languages is as before: the columns always exist, and the old code did not look at the
  tenant's languages either. An index outside 1 to 3 cannot be set (`RequestContext.ContentLanguageIndex` throws), and `ELSE` would read it
  as the first, as the old default did.
- **Other holes.** Nothing else in the resolver's batch follows the language: the projections depend on the tenant's shape, every order is
  by id, and a permission's filter may not name a localized field (`LanguageNeutral`).
- **Sniffing.** The language is a plain scalar parameter used only by the two `IF`s. Each insert keeps a plan of its own, compiled at its
  first run with that call's cap and visibility, as each language's text did before. The other statements never depended on the language, so
  sharing their plans adds no new risk.
- **The test.** It fails on a text per language. It also fails on a wrong sort column, since with a cap of one the right user would never be listed,
  and on a lost fallback, since the users without a second name would sort first as `NULL`.
- **`SentCommands`.** Same event, flow and `SqlCommand` check as `CommandCounter`, so `DashboardTests` counts the same commands.
- **AGENTS.md and PLAN.md §7.1.** Every declaration is documented, and no id, `plans/` path or spec number is in XML docs, messages or test names.

### Responses

Written by the coordinator.

- **R1-1:** fixed. The comment names what stays slow (each form, each tenant's database, after a start), the test that can still meet it, and that the language figure comes from one round. #161 stays open for the first read. Where the notes above say "the very first read of a server", read "of each form of the query in each tenant's database".
- **R1-2:** left, and named in the comment. The query is small and its cost is not known.
- **R1-3:** fixed. `ReportSharingTests` uses `SentCommands`; its private copy is gone.
