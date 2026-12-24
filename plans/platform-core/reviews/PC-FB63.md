# PC-FB63: PC-F384 and PC-F385

## Item 1, PC-F384: where the cold launch's time goes

Measured on an Acme Release publish with the nightly test's own flow and throttling (Slow 4G, 562.5 ms and 188.7 KB/s down;
CPU 4 times slower), Chromium, before any change. Each figure is the median of three runs. The machine was at full load, so
the CPU's part is higher than on a quiet one. All times are ms from the start of the navigation.

**The published output is compressed; the test's was not.** The publish holds a `.br` and a `.gz` beside every script and
style, and the published host serves them: `br`, `immutable`, every one of them. The browser host ran the web project from
source with `--webroot`, where the publish's endpoint manifest does not apply, so the nightly measured **plain** JavaScript
and CSS. The owner's target is "against production-equivalent delivery", so both are given.

| | EN, as the nightly ran it | EN, as production serves | AR, as the nightly ran it | AR, as production serves |
|---|---:|---:|---:|---:|
| Document in | 653 | 626 | 626 | 633 |
| Main bundle in | 8,465 | 4,562 | 8,712 | 4,710 |
| Main's first own request (it was evaluated) | 9,816 | 7,174 | 9,804 | 6,195 |
| `/bff/user` | 11,031–11,638 | 8,891–9,519 | 12,261–12,869 | 7,784–8,549 |
| First contentful paint | 12,860 | 11,452 | 13,744 | 9,300 |
| `client/sync` | 13,054–13,771 | 12,220–12,858 | 14,388–15,139 | 9,505–10,853 |
| **Largest paint** | **14,064** | **13,380** | **15,860** | **11,280** |
| The three runs | 12,060 14,064 16,640 | 11,852 13,380 13,832 | 14,748 15,860 15,908 | 9,692 11,280 16,488 |
| KB before the largest paint | 1,396 | 601 | 1,636 | 659 |
| Requests before it, and those of scripts and styles sent plain | 94, 80 | 104, 0 | 111, 96 | 108, 0 |
| Of the KB, JavaScript / fonts | 1,076 / 219 | 341 / 219 | 1,282 / 219 | 379 / 219 |
| Long tasks before it (longest) | 3,452 (1,131) | 6,605 (2,371) | 3,144 (1,138) | 3,180 (1,279) |

The main bundle is 184,869 bytes on the wire of 693,983.

**The largest paint** is the pinned bar's line "Nothing pinned yet…" (`p.tm-pinned-bar__empty`) in both languages. It shows
once `client/sync` has answered. Before it the largest is the user's name in the app bar, at the first paint.

**What must finish one after another:**

| Step | Waits for | About |
|---|---|---|
| Document | – | 0.6 s |
| Main bundle and its static chunks, the styles, the preloaded fonts, all at once | the document | 3.5–4 s for 0.6 MB on one line |
| Evaluation and the app's start | the main bundle | 1.5–2.5 s on this machine at 4 times slower |
| `/bff/user`, for the launch redirect at `/` | the start | 0.6 s and its queue |
| First render of the shell and the home | `/bff/user` and the route's chunks | 1.5–2 s |
| `client/sync` | the first render (spec 0024 §14) | 0.7 s |
| The pinned bar's text | `client/sync` | – |

The lazy chunks load beside `/bff/user` and are not on this chain.

**My reading.** With the network throttled and the CPU left alone, the same launch takes 6,640 ms (6,220, 6,640, 6,880). So
about half of the ten seconds and more is this machine's CPU at a quarter of its speed, and half is the network: six round
trips in a row (3.5 s) and 0.6 MB. Of those 0.6 MB, 219 KB were fonts, preloaded at the highest priority beside the main
bundle, of which the first paint needs one face of 35 KB.

**The service worker** takes no part in it: it registers after the first render, and no request of the launch before the
largest paint is its own. What PC-FB60 saw (no chunk answered from about 5 s to 11 s) is a different matter, which nothing here changes.

## Item 2, PC-F385: every language's strings loaded whole, at the start

### What was wrong

`TmLanguageDefinition.strings()` was the only loader. `tmArabic()` therefore loaded its thirteen tables together before
the first render, the report studio's and the administration's included, on every page.

### The fix

- **The definition.** `strings` is now optional, and `featureStrings` holds a loader per feature, with `shared` for what
  every page shows. A language with `strings()` alone works as before, whole. One with both loads both.
- **Arabic.** `strings()` loads the library's, the platform's, the shell's and the pinned bar's tables, and ten features
  load by themselves. (The pinned bar began as a feature. The waterfall then showed its table asked for only once the
  router reached the shell, a round trip after `/bff/user`, with the first paint behind it; every tenant page shows the
  bar, so its table is a shared one.) The texts that show before their feature loads (page titles, the emails' attention filter, the studio's
  Preview) moved to the shell's table; a spec holds every text of the platform's first-frame English to the shared tables.
- **Code and strings in parallel.** Each `import()` that leads into a feature goes through `ɵtmWithStrings(load,
  'search')`, which starts both and settles once both are in. So nothing of the feature renders before its texts, on a
  cold entry, a direct link, a first use or a click. A table that fails to load fails the call as a lost chunk does, so
  the route's error view and Try again work unchanged, and the next call tries again. A loaded table costs nothing more:
  the call returns the code's own promise.
- **Code that comes by a load that named no feature** (a distribution's page that uses a platform component): the feature
  registers its English as it always did, which now also starts its table. Its texts are empty until the table lands,
  never English and never a key. If the table fails, they fall back to English and telemetry records it. A text that the
  shared strings hold already, such as a page's title or the studio's disabled Preview, shows throughout. (My first
  version hid those too while their feature loaded; the browser suite caught it as a shift of the studio's title row.)
- **A switch.** A language becomes the active one only with the shared strings and those of every feature used since the
  app started. That covers all that is on screen, open dialogs and overlays too. A feature first used during the switch
  joins it. If any part fails, the language stays as it was, as today, and the next try loads what is missing.
- **The service worker** is unchanged: the tables are chunks of the `shell` group, prefetched in the background as every
  other chunk, so an offline launch and an offline first use have them.
- The tables' code is a chunk of its own, `tm-feature-tables`, which only a language with `featureStrings` loads.

A lint rule and a guard keep it so: `tm/lazy-layouts` accepts the wrapped form, and `tools/tests/feature-strings.spec.mts`
fails for an `import()` of a feature's entry point that names no feature, for a registered scope that belongs to no
feature and no shared table, and for an Arabic table that holds another feature's scope.

### Bytes won back in the first frame

The new code cost Acme's first frame 0.13 KB over its limit (56.61 of 56.5). Won back, with no limit raised:

- The merge of the declarations recorded every problem and who patched what in production too, which only the
  configuration's check reads. It now records them outside production builds, and an app asks it for the declarations
  alone (`tmMergedDeclarations`). The spec runs every merge a second time as a production page does and compares.
- The localization service writes the boot record in one place instead of two, and builds a switch's queue more simply.
- The message "This isn't valid JSON." ships with the rule that shows it, in its own chunk.

## Item 3, PC-F384: the changes for the cold launch

### What changed

1. **Fonts.** The document preloaded all the faces of Latin and of every offered language: 219 KB at the highest
   priority, beside the main bundle, for a first paint that needs one or two. It now preloads Latin's text face alone
   (35 KB). A launch in Arabic fetches the Arabic face through a rule of the locale package's own stylesheet
   (`tm-app:empty:lang(ar)::before`, one unseen letter), so also before the app runs. The monospaced faces load on use.
2. **What the test measures.** The browser host now runs the published web host when the app under test was published
   with one, as CI's is. So the nightly's figure is of what production sends, and the nightly checks that every script
   and style of the launch arrives compressed. The budget, the throttling and the warning are as they were.

### Tried and left out

- **Prefetching the home page's and the session's chunks from the document.** No gain by itself (6,560 against 6,640 ms)
  and slower than the fonts alone when joined with them (6,068 against 5,656). On a slow line even the lowest priority
  takes its share from the main bundle.
- **Dropping the prefetch of the tenantless pages** (43.7 KB): 0.3 to 0.5 s faster for a launch into a tenant, but spec
  0027 Decision 1 asks for it, for the launches to the picker and the signed-out page. A decision of the owner's.

### What the changes gave

Both publishes ran on this machine in alternating rounds, against the same database, by the published host. ms from the
start of the navigation, median of three, the three runs in brackets. "#59 alone" is the new publish with the old font
preloads put back in its document, so the fonts' effect is the last column less the one before. English loads no table,
so #59 has no column for it. The new publish was the one before the last fix, which changed one condition of a lazy chunk.

| Largest paint | Before | #59 alone | All |
|---|---:|---:|---:|
| EN, network throttled alone | 6,664 (6,124 6,664 6,668) | – | **5,268** (5,268 5,276 5,228) |
| AR, network throttled alone | 7,020 (7,064 7,020 6,992) | 6,832 (6,832 7,148 6,792) | **6,588** (6,532 6,832 6,588) |
| EN, and the CPU 4 times slower, as the nightly | 12,332 (12,332 12,504 11,944) | – | **11,548** (11,940 11,548 10,716) |
| AR, and the CPU 4 times slower, as the nightly | 12,712 (12,712 13,228 11,944) | 12,820 (13,464 10,688 12,820) | 12,776 (13,304 11,884 12,776) |

| First contentful paint | Before | #59 alone | All |
|---|---:|---:|---:|
| EN, network alone | 5,700 | – | **4,512** |
| AR, network alone | 6,344 | 6,100 | **5,864** |
| EN, CPU 4 times slower | 10,220 | – | **9,228** |
| AR, CPU 4 times slower | 10,268 | 10,408 | 10,184 |

**Arabic with the slow CPU.** Those three runs show no gain, and one build's own runs lie up to 2.8 s apart, more than the
gain the network shows. So I ran six more pairs of that row, in the order old, new, new, old, so that a drift of the
machine's load falls on both: before 12,188 (12,692 12,328 12,048 11,768 12,652 11,852), after **11,762** (12,168 11,620
11,708 11,816 12,412 11,652); first paint 10,038 and 9,506. Over all nine, 12,328 and 11,884. I added these runs after
seeing the first three.

**Each by itself.** Fonts: about 1.4 s in English, 0.25 s in Arabic, whose own face is 162 KB and is still needed first.
#59: about 0.2 s in Arabic on the network, and no effect I can tell from the noise with the slow CPU.

| Before the largest paint, network alone | Requests | KB | JavaScript | Fonts |
|---|---:|---:|---:|---:|
| EN before, after | 90, 85 | 594, 401 | 357, 348 | 219, 35 |
| AR before, #59 alone, all | 102, 94, 95 | 626, 609, 592 | 389, 372, 378 | 219, 219, 197 |

**The 4,000 ms target is not met**: 5.3 s in English with the network alone, 11.5 s with the CPU slowed on this loaded
machine. The nightly still warns. CI's own runner gives the figure to compare with the target.

### The warm launch is no slower

The browser suite, run in full on the busy machine, passed one second in three warm launches (see the checks). So I paired
the two builds: one browser context warmed on each, every server request held, and the pages loaded in turn, 40 samples a
side, so that a burst of load falls on both. ms; the difference is the median of the pairs, new less old, with its 95 %
interval.

| Page | Before | After | Difference |
|---|---:|---:|---:|
| My settings, EN, three pairings | 391, 374, 407 | 379, 383, 396 | +2 (−21 to 9), −8 (−34 to 19), −13 (−40 to 0) |
| Language & region, EN, three pairings | 951, 538, 494 | 1,056, 548, 470 | **+42 (15 to 119)**, −1 (−43 to 27), −23 (−32 to −2) |
| My settings, AR | 584 | 568 | −3 (−38 to 23) |
| Language & region, AR | 526 | 497 | −33 (−71 to 5) |
| Home, EN, CPU 4 times slower (the nightly's warm gate), four pairings | 2,735, 1,439, 2,393, 2,522 | 2,824, 1,427, 2,183, 2,486 | **+187 (41 to 337)**, −7 (−74 to 31), −90 (−164 to 6), −11 (−63 to 45) |
| Home, AR, CPU 4 times slower | 1,907 | 1,785 | −42 (−152 to −6) |

Two pairings read slower, and I repeated each. The +42 came while the machine was busy (both sides at twice their usual
time) and did not come back in two more pairings, nor against the same build with the old font preloads (−4, −33 to 28).
The +187 did not come back in three more, two of them with the order in which the builds were warmed swapped.

The reports page and a dashboard I compared only in alternating runs of nine samples: 654 and 647, 555 and 573 in Arabic.
In English the machine's load decided the figures (902 and 709, 524 and 656), so I claim nothing from those.

### What remains, with what I estimate each is worth

I stopped here: each of these is a large change or needs a decision. The gains are read off the waterfalls, not measured,
unless the row says so, and do not simply add up.

| What | Estimate | What it takes |
|---|---:|---|
| The main bundle, 185 KB on the wire | up to 1 s | moving framework and platform code out of the start; every KB is about 5 ms |
| Evaluating it, and the first render | 0.3–0.5 s with the network alone, several times that at 4 times slower | less code run at the start; a large restructuring |
| `/bff/user` before the first render, at `/` | about 0.6 s, one round trip | the server puts the user in the document, or the boot script asks early; both touch the session's design |
| `client/sync` after the first render, before the largest paint | about 0.7 s, one round trip | asking before the render, which spec 0024 §14 forbids |
| The Arabic face, 162 KB | up to 0.8 s, in Arabic | a smaller subset of the face |
| The tenantless pages' prefetch, 43.7 KB | 0.3–0.5 s, measured | spec 0027 Decision 1 |

## The tests

Except where a row says otherwise, I took each rule out, ran its file, saw the test fail, and put the rule back.

| Rule taken out | Tests that failed |
|---|---|
| The code waits for its strings | `tm-feature-strings.spec.ts`: "starts in a language with its shared strings alone…", "fails a feature's code when its strings fail…", "reuses a feature's strings…" |
| A switch waits for every feature in use | "loads what a language left earlier lacks of the features used since…" |
| A feature first used during a switch joins it | "takes a feature first used during a switch another tab made into the switch"; while a calendar still loads, `tm-localization.spec.ts`: "takes a feature first used while the calendar still loads…" |
| A text whose table is loading is empty, not English | "shows nothing for a feature whose code came by a load that named none…", "falls back to English, and reports it…" |
| A text the language already holds shows while its feature loads | "keeps showing a feature's text that the shared strings hold while the feature's own strings load"; in the browser, `warm-launch.spec.ts`: "the studio of a new report draws its title row and its problems badge with no shift", in Arabic, 6 of 6 |
| A registered scope counts its feature as used | the same two |
| A loaded table is reused | the file did not finish: the loads never ended |
| A failed table is tried again | eleven, "keeps the language when a switch cannot load a feature in use, and switches on the next try" and the overtaking switch among them |
| A failure of code already in is reported | "falls back to English, and reports it…" |
| The shared part loads with the language | "starts in a language with its shared strings alone…", "switches only once the shared strings…" |
| A feature brings the strings of the features its views are built from | "loads with a feature the strings of the features its views are built from, and waits for them too" |
| The boot record keeps the language | four of `tm-localization.spec.ts` |
| Production merges as development does, and records no problem | `tm-merge.spec.ts`: four for the problems, "lets the platform feature fill a reserved slot…" for the key a production page still reads |
| An `import()` names its feature; each Arabic table holds its feature's scopes | `tools/tests/feature-strings.spec.mts`, one each |
| The document preloads Latin's text face alone | `output.spec.ts`: "preload Latin's text faces only…"; in the browser `launch.spec.ts`, which failed in both languages against a publish with the old four preloads |
| A launch in Arabic fetches the Arabic face before the app runs | `launch.spec.ts`, which failed in Arabic against a publish without the stylesheet's rule |
| A published app runs on its own host | `web-host.test.mjs`: "is the published one…" |
| The scripts and styles arrive compressed | `nightly.spec.ts`. I did not see this check itself fail: it runs only on a published host, which always compresses. The host the suite ran before sent 80 of 94 requests of the launch plain (item 1) |

"ends in the last language chosen when a switch overtakes one that still loads, each shown whole" covers a switch that
overtakes another; "switches only once the shared strings…, an open dialog included, all in one pass" records every frame
and finds none with the new language and an old, empty or raw text.

## Deviations, and the spec sentences to complete

| What I chose | Sentence to complete |
|---|---|
| The names `strings?`, `featureStrings`, `TmFeatureStrings` and `TmStringsFeature` (ten features and `shared`). A pack of a distribution's own has no part of its own: its texts are server strings | 0024 §7.3, which states the target: name the parts |
| "Every visible feature" is every feature used since the app started. It is a superset, needs no register of what is on screen, and costs a switch the tables of features visited earlier, each once | 0024 §7.3, the switch |
| Code that comes by a load that named no feature shows empty texts until its table is in; if the table fails, English, with `tm.l10n.strings` in telemetry | 0024 §7.3, failures |
| The support tools open in English when their table fails, since that is where a user reports that something failed to load | 0024 §7.3, failures |
| The document preloads Latin's text face alone; a locale package's stylesheet fetches its script's face in a launch in its language; the monospaced faces load on use | 0024 §2.6 step 3, "injects preloads: fonts for Latin and each offered language's script…", and §7.6, "`build` preloads them (§2.6)" |
| The browser host runs the published web host for a published app | none; `README.md` of the suite says it |
| The new chunk `tm-feature-tables` has a ceiling of its own, 1 KB, born at its measure rounded up. No existing limit moved | none |
| `tmJsonTextSchema`'s message loads with its rule | none: 0032 §9 keeps its wording |

ARCHITECTURE.md already says that translations load with their features; nothing there needs a change.

## Sizes

KB, gzip. No limit was raised. `initialJs` does not warn.

| Acme Release | Before | After | Limit |
|---|---:|---:|---:|
| `initialJs` | 243.90 | 243.88 | 244 warns, 260 fails |
| `searchRoute` | 121.81 | 121.74 | 122 |
| `detailsRoute` | 86.18 | 86.12 | 94.5 |
| `corePrimaryFirstFrame` | 56.48 | 56.47 | 56.5 |
| `bootScript` | 3.45 | 3.45 | 3.55 |

| Package entry points and chunks that moved | Before | After | Limit |
|---|---:|---:|---:|
| `@tellma/core` | 57.83 | 57.90 | 58 |
| `@tellma/core (cap, gzip 9)` | 57.73 | 57.79 | 58 |
| `@tellma/core (tm-zone-check chunk)` | 2.49 | 2.48 | 2.5 |
| `@tellma/core (tm-zone-doc chunk)` | 0.61 | 0.60 | 1 |
| `@tellma/core (tm-json-text-rules chunk)` | 0.29 | 0.34 | 0.5 |
| `@tellma/core (tm-core-entity-parts chunk)` | 2.10 | 2.08 | 2.5 |
| `@tellma/core (tm-feature-tables chunk)` | new | 0.84 | 1 |
| `@tellma/core/admin` | 32.16 | 32.19 | 32.5 |
| `@tellma/core/admin (tm-role-members chunk)` | 3.74 | 3.75 | 4 |
| `@tellma/core/admin (tm-user-preferences-dialog chunk)` | 3.37 | 3.39 | 3.5 |
| `@tellma/core/admin (tm-export-details chunk)` | 2.18 | 2.19 | 3 |
| `@tellma/core/attention` | 6.10 | 6.12 | 6.5 |
| `@tellma/core/dashboards (tm-dashboard-page chunk)` | 7.29 | 7.31 | 15 |
| `@tellma/core/dashboards (tm-report-widget chunk)` | 2.90 | 2.92 | 3.1 |
| `@tellma/core/dashboards (tm-dashboard-editor chunk)` | 12.15 | 12.16 | 12.2 |
| `@tellma/core/entity-editing` | 13.41 | 13.43 | 13.5 |
| `@tellma/core/report-studio (tm-studio-definition chunk)` | 11.11 | 11.14 | 11.15 |
| `@tellma/core/search` | 32.03 | 32.05 | 32.5 |
| `@tellma/core/search (tm-search-export-run chunk)` | 1.36 | 1.37 | 1.5 |
| `@tellma/locale-ar` | 0.53 | 0.54 | 0.55 |
| `@tellma/locale-ar/admin-strings` | 5.49 | 5.43 | 5.5 |
| `@tellma/locale-ar/dashboards-strings` | 0.99 | 0.98 | 1 |
| `@tellma/locale-ar/shell-strings` | 2.52 | 2.65 | 3 |
| `@tellma/locale-ar/studio-strings` | 3.01 | 3.00 | 3.05 |

The studio's definition chunk moved with the merge of `platform-core`, not with this batch. `shell-strings` took the texts
that show before their feature loads.

## Checks

On this branch's last code, merged with `platform-core` 197b0c5b6, one step after another:

| Check | Result |
|---|---|
| `pnpm run lint`, `typecheck`, `typecheck:emitted`, `build`, `size:check`, `api:check` | exit 0 each |
| `pnpm run lint:test`, which holds `core-tools`' tests and the fixture's real build | 633 passed, before the last fix (the texts already on the device); its feature guard and `output.spec.ts` again after it |
| Unit tests, once in full: `core` 5,480, Acme client 42 | passed |
| Unit tests, `locale-ar` 14 | passed, before the last fix, which touches no file of it |
| Acme Release publish with its budgets | 0 errors, 0 warnings |
| The browser suite's own `test`, `typecheck`, `lint` | exit 0 |
| Browser, EN and AR, `TELLMA_E2E_SQL=container`, the published host, two workers | 204 of 207 passed |

The browser specs: `launch`, `warm-launch`, `recovery-reload`, `session`, `language-errors`, `entity-language-switch`,
`tenant-languages`, `store-boot`, `service-worker`, `prefs-apply`, `rtl-boot`, `chunk-retry`, `cold-deep-link`,
`layout-shift`, `launcher`, `pins`, `support-dialog` and the `feedback` specs of the shell, routes, search, details,
reports, dashboards and administration. The offline launch is in `warm-launch.spec.ts`.

**What failed.**

- Three warm launches went over one second in that run: Language & region in English (1,055 ms), the reports page
  (1,201) and a dashboard (1,034) in Arabic. All three passed alone, with one worker.
- `nightly.spec.ts`, alone: the cold launch passed with its compression check, and the app is installable. The warm gate
  with the CPU 4 times slower failed: 2,497 ms against 500. This machine under load cannot meet that bound, and the build
  before my changes takes as long (the pairings above). CI's nightly decides it.
- `language-errors.spec.ts`, "language-switch: no request, and under 100 ms", failed twice in Arabic in earlier runs, on
  a `client/sync` in the measured window, and passed in the last full run. The test races the hub's catch-up sync after
  a relaunch, which lands 1.3 to 2.3 s after the navigation; the measured window is about 0.3 s, inside that. The old
  build does the same: it failed 1 of 10, with the sync in the window in 3 of 10. I left the test as it is, since it is
  not this batch's; it should wait for that sync before it measures.

**Not run.** The .NET tests (no .NET code changed). Firefox and WebKit. The other browser specs, among them the axe and
keyboard ones, which the full gate runs. Linux.

## What to examine hardest

1. `ɵtext` and `TmFeatureTables.loading`: which texts are empty while a table loads, and that none stays empty.
2. A switch against uses that start meanwhile: `#loadLanguage`'s loop in `tm-localization.ts` ends only when nothing is missing.
3. `NEEDS` in `tm-feature-tables.ts` is kept by hand. A feature that starts to show another's views without a line there
   shows empty texts for the time of one load, not a wrong one.
4. The production merge without its problem records, `tm-merge.ts`: that no page reads what is no longer recorded.
5. The fonts: a first use of a monospaced face or, in English, of an Arabic name now swaps in its face when it lands.

## Review 1

### Findings

### Responses
