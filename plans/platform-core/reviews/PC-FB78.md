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

The cause is SQL Server compiling the query, not running it: the audience query holds about 30 statements, which take about a second to compile
on a development machine (up to 3 s under load) and about 50 ms to run. The reader's language was written into the query's text, as the
name column to sort by, so each language compiled the whole query again.

The language is now a parameter. The first read in a second or third language takes as long as any later read. The answers are the same, compared
over 360 reads. The very first read on a server still compiles the query once; making that faster needs fewer statements, and is not part of
this change.
