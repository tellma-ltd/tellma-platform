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

- **The definition.** `strings` is now optional, and `featureStrings` holds a loader per feature. A language with
  `strings()` alone works as before, whole. One with both gives `strings()` what every page shows.
- **Arabic.** `strings()` loads the library's, the platform's, the shell's and the pinned bar's tables, and ten features
  load by themselves. (The pinned bar began as a feature. The waterfall then showed its table asked for only once the
  router reached the shell, a round trip after `/bff/user`, with the first paint behind it; every tenant page shows the
  bar, so its table is a shared one.) The texts that show before their feature loads (page titles, the emails' attention filter, the studio's
  Preview) moved to the shell's table; a spec holds every text of the platform's first-frame English to the shared tables.
- **Code and strings in parallel.** Each `import()` that leads into a feature goes through `tmWithStrings(load,
  'search')`, which starts both and settles once both are in. So nothing of the feature renders before its texts, on a
  cold entry, a direct link, a first use or a click. The call waits for the features it names and those they are built
  from, never for another's (review 1). A lost table is asked for once more under another address, then fails the call as
  a lost chunk does, so the route's error view and Try again work unchanged. A loaded table costs nothing more: the call
  returns the code's own promise. The function is public, for a distribution's pages (review 1).
- **Code that comes by a load that named no feature**: the feature
  registers its English as it always did, which now also starts its table. Its texts are an ellipsis until the table lands,
  never English, never a key and never empty. If the table fails, they fall back to English and telemetry records it. A text that the
  shared strings hold already, such as a page's title or the studio's disabled Preview, shows throughout. (My first
  version hid those too while their feature loaded; the browser suite caught it as a shift of the studio's title row.)
- **A switch.** A language becomes the active one once the shared strings are in and those of every feature used since the
  app started are in or cannot be had. That covers all that is on screen, open dialogs and overlays too. A feature first
  used during the switch joins it. Only the shared strings can fail it (review 1): a feature whose table is lost shows
  in English, with telemetry, and the next switch asks for the table again.
- **The service worker** is unchanged: the tables are chunks of the `shell` group, prefetched in the background as every
  other chunk, so an offline launch and an offline first use have them.
- The tables' code is a chunk of its own, `tm-feature-tables`, which only a language with `featureStrings` loads.

A lint rule and a guard keep it so: `tm/lazy-layouts` accepts the wrapped form, and `tools/tests/feature-strings.spec.mts`
fails for an `import()` that does not name a feature whose strings the code behind it registers (review 1), for a registered scope that belongs to no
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

**What can be claimed.** English with the network alone: about 1.4 s, all of it the fonts', with no overlap between the runs
before and after. With the slow CPU, English's median went down by 0.8 s, but its three runs a side only just part (the
fastest before is 11,944, the slowest after 11,940), which proves little on this machine. Nothing in Arabic is separated from the noise. There
the medians went down by about 0.2 s for #59 and 0.25 s for the fonts with the network alone, but their runs overlap,
and the slowest run of the row is one of the new build's. The bytes are certain: 34 KB fewer before Arabic's largest paint and 193
fewer before English's. Arabic's own face, 162 KB, is still needed first.

| Before the largest paint, network alone | Requests | KB | JavaScript | Fonts |
|---|---:|---:|---:|---:|
| EN before, after | 90, 85 | 594, 401 | 357, 348 | 219, 35 |
| AR before, #59 alone, all | 102, 94, 95 | 626, 609, 592 | 389, 372, 378 | 219, 219, 197 |

**The 4,000 ms target is not met**: 5.3 s in English with the network alone, 11.5 s with the CPU slowed on this loaded
machine. The nightly still warns. CI's own runner gives the figure to compare with the target. Part of the next
nightly's drop is no gain of the app's: it now measures the compressed files that production sends.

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
| A text whose table is loading is no English | "shows an ellipsis for a feature whose code came by a load that named none…", "falls back to English, and reports it…" |
| A text the language already holds shows while its feature loads | "keeps showing a feature's text that the shared strings hold while the feature's own strings load"; in the browser, `warm-launch.spec.ts`: "the studio of a new report draws its title row and its problems badge with no shift", in Arabic, 6 of 6 |
| A registered scope counts its feature as used | the same two |
| A loaded table is reused | the file did not finish: the loads never ended |
| A failed table is tried again | eleven, the overtaking switch among them |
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
| The names `strings?`, `featureStrings`, `TmFeatureStrings` and `TmStringsFeature` (ten features; what every page shows is `strings()`'s). A pack of a distribution's own has no part of its own: its texts are server strings | 0024 §7.3, which states the target: name the parts |
| "Every visible feature" is every feature used since the app started, since the service cannot tell what is on screen. The switch waits until each has loaded or failed. A lost one shows in English, on screen or not, and only the shared strings keep the app out of a language | 0024 §7.3, the switch |
| A lost feature table is imported again under another address, as the platform's entry points are. The shared tables and the tables' own code are not: a switch that loses those needs a new document | 0024 §7.3, failures |
| `strings()` wins over a feature's table and over the English an entry point registers | 0024 §7.3, which of two texts wins |
| Code that comes by a load that named no feature shows an ellipsis for each text until its table is in; if the table fails, English, with `tm.l10n.strings` in telemetry | 0024 §7.3, failures |
| The support tools open in English when their table fails, since that is where a user reports that something failed to load | 0024 §7.3, failures |
| The document preloads Latin's text face alone; a locale package's stylesheet fetches its script's face in a launch in its language; the monospaced faces load on use | 0024 §2.6 step 3, "injects preloads: fonts for Latin and each offered language's script…", and §7.6, "`build` preloads them (§2.6)" |
| The browser host runs the published web host for a published app | none; `README.md` of the suite says it |
| The new chunk `tm-feature-tables` has a ceiling of its own, 1 KB, born at its measure rounded up. No existing limit moved | none |
| `tmJsonTextSchema`'s message loads with its rule | none: 0032 §9 keeps its wording |

ARCHITECTURE.md already says that translations load with their features; nothing there needs a change.

## Sizes

KB, gzip. No limit was raised. `initialJs` does not warn. "Before" is `platform-core` before this batch; "After" is this
branch with PC-FB60, PC-FB61 and PC-FB62 merged, so it holds their changes too. `@tellma/core/reports` is exactly at its
20.5.

| Acme Release | Before | After | Limit |
|---|---:|---:|---:|
| `initialJs` | 243.90 | 243.80 | 244 warns, 260 fails |
| `searchRoute` | 121.81 | 121.75 | 122 |
| `detailsRoute` | 86.18 | 86.16 | 94.5 |
| `corePrimaryFirstFrame` | 56.48 | 56.39 | 56.5 |
| `bootScript` | 3.45 | 3.45 | 3.55 |

| Package entry points and chunks that moved | Before | After | Limit |
|---|---:|---:|---:|
| `@tellma/core` | 57.83 | 57.98 | 58 |
| `@tellma/core (cap, gzip 9)` | 57.73 | 57.87 | 58 |
| `@tellma/core (tm-zone-check chunk)` | 2.49 | 2.48 | 2.5 |
| `@tellma/core (tm-zone-doc chunk)` | 0.61 | 0.60 | 1 |
| `@tellma/core (tm-json-text-rules chunk)` | 0.29 | 0.34 | 0.5 |
| `@tellma/core (tm-core-entity-parts chunk)` | 2.10 | 2.08 | 2.5 |
| `@tellma/core (tm-feature-tables chunk)` | new | 1.00 | 1 |
| `@tellma/core/admin` | 32.16 | 32.21 | 32.5 |
| `@tellma/core/admin (tm-role-members chunk)` | 3.74 | 3.74 | 4 |
| `@tellma/core/admin (tm-user-preferences-dialog chunk)` | 3.37 | 3.39 | 3.5 |
| `@tellma/core/admin (tm-export-details chunk)` | 2.18 | 2.18 | 3 |
| `@tellma/core/attention` | 6.10 | 6.16 | 6.5 |
| `@tellma/core/dashboards (tm-dashboard-page chunk)` | 7.29 | 7.14 | 15 |
| `@tellma/core/dashboards (tm-report-widget chunk)` | 2.90 | 2.74 | 3.1 |
| `@tellma/core/dashboards (tm-dashboard-editor chunk)` | 12.15 | 12.17 | 12.2 |
| `@tellma/core/entity-editing` | 13.41 | 13.43 | 13.5 |
| `@tellma/core/report-studio (tm-studio-definition chunk)` | 11.11 | 11.14 | 11.15 |
| `@tellma/core/search` | 32.03 | 32.05 | 32.5 |
| `@tellma/core/search (tm-search-export-run chunk)` | 1.36 | 1.36 | 1.5 |
| `@tellma/locale-ar` | 0.53 | 0.54 | 0.55 |
| `@tellma/locale-ar/admin-strings` | 5.49 | 5.43 | 5.5 |
| `@tellma/locale-ar/dashboards-strings` | 0.99 | 0.97 | 1 |
| `@tellma/locale-ar/shell-strings` | 2.52 | 2.65 | 3 |
| `@tellma/locale-ar/studio-strings` | 3.01 | 3.00 | 3.05 |

The studio's definition chunk moved with the merge of `platform-core`, not with this batch. `shell-strings` took the texts
that show before their feature loads.

## Checks

After review 1, on this branch's last code, with `platform-core` 197b0c5b6 and `pc/PC-FB60` 7752efff9 merged:

| Check | Result |
|---|---|
| `pnpm run lint`, `typecheck`, `typecheck:emitted`, `build`, `size:check`, `api:check` | exit 0 each |
| `pnpm run lint:test`, which holds `core-tools`' tests, the feature guard and the fixture's real build | 646 passed |
| Unit tests, once in full: `core` 5,569, `locale-ar` 14, Acme client 55 | passed |
| Acme Release publish with its budgets | exit 0, no budget warning |
| The browser suite's own `test`, `typecheck`, `lint` | exit 0 |
| Browser, EN and AR, the published host, two workers: the launch, language, offline, recovery and customer page specs | 119 of 122 passed; see below |
| Browser, EN and AR: `warm-launch`, `details-*`, `layout-shift`, `support-dialog` | 124 passed |
| Browser, Firefox and WebKit: the `@cross-engine` tests of `launch` and `warm-launch` | 4 passed |

The browser specs of the first of those runs: `launch`, `warm-launch`, `language-errors`, `entity-language-switch`,
`tenant-languages`, `service-worker`, `cold-deep-link`, `chunk-retry` and `recovery-reload`. The offline launch is in
`warm-launch.spec.ts`.

**What failed, in the first of those runs.**

- Two warm launches took over one second: a search page in English (1,130 ms) and My settings in Arabic (1,064 ms). Both
  passed in the second run, and in a third of `warm-launch.spec.ts` alone with one worker (40 passed). They are times,
  on a machine that other work shares.
- `chunk-retry.spec.ts`, "says why Cancel can't ask over an edit…", in Arabic: the details page's title was not up within
  5 s of a direct link, before the test's own part began. It then passed 10 times out of 10, so I could not find
  the cause. If CI shows it again, look at it as a fault.

**Known from before review 1, and not repeated on this code.**

- `nightly.spec.ts`: the cold launch passed with its compression check, and the app is installable. The warm gate with the
  CPU 4 times slower failed, 2,497 ms against 500. This machine cannot meet that bound, and the build before my
  changes takes as long. CI's nightly decides it.
- `language-errors.spec.ts`, "language-switch: no request, and under 100 ms", failed twice in Arabic in earlier runs, on a
  `client/sync` in the measured window, and passed in the last two. The build before my changes failed 1 of 10 the same
  way. The test should wait for the hub's sync before it measures. I left it, since it is not this batch's.

**Not run.** The .NET tests (no .NET code changed). The nightly's launch on this last code. The feedback specs of the
shell and of the other features, which passed before review 1. The axe and keyboard specs outside the details page, which the
full gate runs. Linux.

## What to examine hardest

1. `ɵtext` and `loading` in `tm-feature-tables.ts`: which texts are an ellipsis while a table loads, and that none stays one.
2. A switch against uses that start meanwhile: `#loadLanguage`'s loop in `tm-localization.ts` ends only when every part in
   use has loaded or failed. `lost` in `tm-feature-tables.ts` holds what failed, and `entered` clears another language's when a language takes over.
3. The guard's walk (`tools/tests/feature-loads.mts`): a reference it cannot follow is a name it does not ask for. The
   development warning is the second net, in a language that loads by feature.
4. The production merge without its problem records, `tm-merge.ts`: that no page reads what is no longer recorded.
5. The fonts: a first use of a monospaced face or, in English, of an Arabic name now swaps in its face when it lands.

## Review 1

### Findings

Read, not run: no build or test was run (D-424), and every scenario below comes from reading the code. CI's run for the
branch was skipped, so there is none to cite. Paths under `src/` are `client/projects/core/tellma-core/src/`; the others
start at the repo's root. Counts: 1 blocking, 2 major, 6 minor.

#### Blocking

**R1-1. One lost table fails every later feature load, even of features whose own strings are in.**
`src/l10n/tm-localization.ts:712-718` (`#use`), `src/l10n/tm-feature-tables.ts:99-131` (`load`, `#missing`).
`#use(['search'])` adds the use and returns `tables.load(language)`, which loads what the language lacks of **every** use so
far, not of the ones named. If any other used feature's table is missing, the result is not `null`, and `Promise.all`
rejects with that table's error. `ɵtmWithStrings` then rejects the page's load.
*Scenario:* in Arabic, the support tools load at idle on every launch (`tm-app-init.ts`), and their table is lost.
`src/support/tm-support.ts:197` swallows that failure, so nothing shows. From then on each click on a list, a record, the home page or a
report asks for the support table again. Chromium keeps a failed module failed for the document's life
(`src/app/tm-reimport.ts`), so each fails, and the route shows the error view although its own code and table are loaded.
Online, under a worker and with nothing unsaved, the recovery reload may rescue the first one. Offline, or with no worker, every
page stays broken until the user reloads. The attention calls go the same way (`attention/src/tm-attention.ts:435-444`): a
mark-as-read answers `null` with telemetry alone.
Three lesser effects have the same cause:
- A feature that is ready waits for an unrelated table still in flight, such as the support one on a slow line.
- Every `ɵregisterStrings` of any scope, a shared one included, retries the lost table and reports `tm.l10n.strings` again.
- Texts that fell back to English go empty again during each retry, if they resolve then (`loading` is true).

The spec's "The rest of the app goes on: no other page waits for the lost strings" (`tm-feature-strings.spec.ts`) checks
`ɵready()` alone, so it passes with the fault.
*Fix:* `#use` loads only the parts of the uses it was given (with their `NEEDS`, and English's). Keep "every use" for a
language that is not active yet. Test: lose `support`, then open `search`, once new and once already loaded; both must open.

#### Major

**R1-2. A feature that is not on screen can keep the app out of a language.**
`src/l10n/tm-localization.ts:677-679, 690-702`, `src/l10n/tm-feature-tables.ts:119-131`.
The owner's ruling on #59 has a switch prepare "all visible features". The notes record the superset (every feature used) as a
cost in downloads only. It is also a cost in failures. A use counts before its load succeeds, a link's preload counts
(`src/urls/tm-urls.ts:505`), and so does the support host at idle.
*Scenario:* an Arabic user's support table is lost, and Arabic goes on working. They switch to English and back. `lacks('ar')`
stays true, the failed module stays failed, and Arabic cannot return in this document. The user sees nothing happen: only
telemetry hears of it. A tenant whose language is Arabic, entered from an English one, stays in English in the same way.
"The next try loads what is missing" holds in the spec's fake, not in Chromium.
*Fix:* let a switch fail only for the shared part and the features on screen. For the other uses, try the table, and on
failure let the language become active with that feature's English fallback, which `ɵregisterStrings` already does. If what is
on screen cannot be told, at least do not let a table that already failed in this document block the switch. Test both.

**R1-3. A distribution's page cannot name the features it shows, and Acme's customer page is one.**
`distributions/acme/src/Tellma.Distro.Acme.Client/src/app/customers/customer-details.ts:57-59`, `src/l10n/tm-with-strings.ts:44`,
`src/l10n/tm-localization.ts:548-561`.
The page shows `<tm-report-host>` in a `@defer` block. Nothing names `reports`, so the Arabic table is asked for only when the
host is constructed: after the details page, then after the deferred chunk. The ruling asks for a feature's code and
translations in parallel, and its text only when they are ready.
*Scenario:* the first page of an Arabic launch is a customer. The report card shows with empty texts for one more round trip:
the loading status has an empty `aria-label` (`reports/src/tm-report-host.ts:513`), and any button or message shown then has no
name. The texts then land and may move the card's content.
A distribution's author can do nothing about it. The wrapper is internal, a `@defer` block takes no loader, the guard scans
`tellma-core` alone, and development prints no message for the empty text.
*Fix:* give declarations a public way to name features (a public wrapper, or a member beside `details`, `component` and
`page`), use it for Acme's customer page, and document it. In development, warn once when a feature's scope registers while
its table in the active language has not been asked for by name. If the owner accepts the empty texts, record that as a
deviation from the ruling and name this page.

#### Minor

**R1-4. When both loaders hold a key, which one wins is not defined.** `src/app/tm-app-config.ts` (`TmLanguageDefinition`),
`src/l10n/tm-feature-tables.ts:136-139`, `src/l10n/tm-localization.ts:690-698`.
*Scenario:* a distribution rewords an Arabic text by wrapping the pack: `{ ...tmArabic(), strings: () => ... }` with its own
`tm.search.title`. That worked while `strings()` held everything. Now the search table merges later and puts the pack's text
back. If search was in use before a switch, the two loads race and either may win. The TSDoc says `strings` holds "those no
loader of `featureStrings` holds", but nothing warns of an overlap.
*Fix:* fix the order (for example, a feature's table never replaces a key that `strings()` holds), state it in the TSDoc and
README, and test an override in each order.

**R1-5. The guard misses most of the names that matter.** `client/tools/tests/feature-strings.spec.mts:64-93`.
It matches `import('@tellma/core/…')` only, and checks only the entry point's main feature. Taking the wrapper off
`./tm-search-filters`, `./tm-search-columns`, `./tm-widget-dialog`, `./tm-dashboard-editor`, `./tm-attention-panels` or
`./tm-arrival-toasts` leaves it green. So does dropping an extra name, such as `'queryex'` on the role page or `'search'` on
the import page. `NEEDS` has one test, for `reports`. No other unit test names these. I followed the static imports of each
load by script and found none missing today inside `tellma-core`, so this is about the next change.
*Fix:* derive the features from the scopes registered in the static imports of each `import()`, and compare them with the names
and `NEEDS`.

**R1-6. The browser host does not say which web host it runs, and the nightly's check can switch itself off.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/host/web-host.mjs:25-28`, `host/acme-e2e-host.mjs:290`,
`specs/nightly.spec.ts:40-42, 122-124`.
*Scenario 1:* a developer edits C# and runs the suite with `TELLMA_E2E_WEBROOT` at last week's publish. Until now that ran
today's server over the old app. Now it runs last week's server, over a database that today's Migrator migrated, and the log
only says "starting the web host on …".
*Scenario 2:* the assembly is renamed or CI's publish changes shape. The host falls back to the sources, `PUBLISHED` is
false, the compression check is skipped, and the cold launch is measured on plain files again with nothing red.
*Fix:* log which host runs, with its assembly's build time. In CI's nightly, fail when `TELLMA_E2E_WEBROOT` is set and has no
published host.

**R1-7. The new font test can throw on a slow machine, and no other engine runs it.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/launch.spec.ts:82-88`.
It reads `getEntriesByName('first-contentful-paint')[0]!.startTime` as soon as the heading is visible. Playwright decides that
from layout, and the browser adds the entry only after it has presented the frame, so on a loaded runner the entry can be
missing and the test throws. The test has no `@cross-engine` tag, so whether Firefox and WebKit fetch a font for an unseen
`::before` is checked nowhere, and the notes say neither was run.
*Fix:* poll until the entry exists. Tag the test `@cross-engine`, or state the gap under Deviations.

**R1-8. The Arabic gains are within the noise, and the comment on issue 58 should say so.** This file, "What the changes gave".
English with the network alone is clear: 6,124-6,668 ms before and 5,228-5,276 after, with no overlap. The rest is weaker:
- "#59: about 0.2 s in Arabic" rests on three runs of 6,792-7,148 against 6,992-7,064, and the new build has the slowest run.
- "Fonts: 0.25 s in Arabic" rests on 6,532-6,832 against 6,792-7,148, which overlap.
- With the slow CPU, the nine runs a side overlap almost wholly (11,768-13,228 and 11,620-13,304), and six of the nine were
  added after the first three were seen. The notes do say that.

*Fix:* on the issue, claim the English gain on this machine, and say that Arabic's is small and not separated from the noise.
Say too that part of the next nightly's drop comes from the test now measuring compressed files, not from the app, and that
4,000 ms is not met.

**R1-9. The published fonts module still describes the old preloads.**
`client/projects/core/tellma-core-tools/src/fonts/index.ts:1-32`, and the package's `README.md:10`.
Both say that `tellma-client build` runs this module's step, which preloads Latin and each offered language's script. The build
now preloads Latin's text face alone, through `tmFirstPaintFonts`. An author of another language's pack who reads this would
expect their face to be preloaded, and nothing tells them that their stylesheet needs the `tm-app:empty` rule.
*Fix:* correct both, and point to the locale package's rule.

#### Checked, with nothing to report

- The merge without its records: the check is the only reader of the problems, patchers and members' origins, it runs in Node
  over the published package where `@angular/core` sets `ngDevMode`, and a production page still skips each bad declaration.
- The Arabic shared tables hold the texts that the primary shows before a feature loads. The feature scopes that code outside
  their feature reads are covered by the names on the loads.
- CI's browser suite, its smoke and the nightly each publish the web host in the same job, so all of them run the published one.
- TSDoc, messages and test names cite no spec.

### Responses

**R1-1. Fixed.** Three callers now load by three rules (`src/l10n/tm-feature-tables.ts`):

- `load`, for code that names features: only those, their needs and English's. It returns `null` when they are in, whatever
  else is lost or on its way.
- `register`, for a scope: only its feature, and only a part never tried. A lost part is not asked for again, so telemetry
  hears of it once.
- `prepare`, for a language that is not active yet: every use, as before.

A text that fell back to English keeps it while a named load asks for the table again. My fake succeeded on its second
try. It now has a part that stays lost, and the two tests asked for (new and already loaded) use it.

*Re-import: done, for the features' tables.* The tables' chunk reads the lost file's address from the loader's source, as
`tmReimport` does, and takes the module it finds only if it holds a scope of the feature. It costs the locale packs nothing.
I left the shared tables and the tables' own chunk out: the shared loader imports four files at once, and the
address of the first one says nothing of which was lost.

**R1-2. Fixed.** The service has no way to tell what is on screen: signals do not say who reads them. The rule: a switch
waits until every used feature's table has loaded or failed, and only the shared strings can fail it. So no feature
that could have loaded shows in English, and none that is lost keeps the app out. A lost feature that is on screen shows
in English with telemetry, until the next switch or a load that names it. The tests go to a language, away and back with
a table that stays lost, and take a switch another tab made. "keeps the language when a switch cannot load…" now tests the shared
strings, since a feature's no longer does that.

**R1-3. Fixed with the public wrapper.** `tmWithStrings(load, ...features)` is exported, with TSDoc, an example and the
README. A declaration member would have to exist in every place that takes a loader (`details`, `page`, `create`,
`component`, `display`, `dialog`, a tab), and the wrapper serves them all, `tm/lazy-layouts` included. Acme's customer
declares `details: () => tmWithStrings(() => import('./customers/customer-details'), 'reports')`. I looked at the other
Acme pages, the general ledger's and the showcase: none shows a feature that its opener does not name. Development warns
once per feature, with the call to write. It warns only in a language that loads by feature, since English loads no tables to
miss. A text that waits for its table is now an ellipsis instead of empty, so nothing is without a name; `cold-deep-link.spec.ts` checks that
the customer page never shows one.

**R1-4. Fixed.** `strings()` goes over a feature's table after each merge, so the order does not matter. English had the
same fault from before this batch: an entry point's registered English replaced a distribution's own wording. That is fixed too. Tests:
the feature opened in the language, each of the two first in a switch, and English.

**R1-5. Fixed.** `tools/tests/feature-loads.mts` walks the sources by top-level declaration, through imports, entry points
and the `import()` calls that name nothing, and collects the registered scopes behind each of the 49 named loads and
behind the main bundle. The guard compares them with the names, `TM_FEATURE_NEEDS` and the names of the loads a load comes by, and
prints the way to each missing one. Seen to fail for: the filters' and the panels' wrappers taken off, `'queryex'` off the role page,
`'search'` off the import page, `details` off administration's needs. One load is listed as nameless, with its reason.

**R1-6. Fixed.** The host logs the published host's folder and its assembly's build time, or that it builds the project. The nightly
fails when it is given an app with no published host beside it.

**R1-7. Fixed.** The test polls for the paint's entry, is tagged `@cross-engine`, and passes in Firefox and WebKit.

**R1-8. Fixed.** "What the changes gave" claims English alone. The comments to post are below.

**R1-9. Fixed** in the module's documentation and the package's README, which name the locale package's rule.

**The tables' chunk.** The fixes took it to 1.28 KB against its limit of 1. It is back at 0.99, with the limit unchanged:

- `featureStrings.shared` is gone. It said the same as `strings()`, and Arabic never used it.
- The scopes of a feature are a pattern of how they begin instead of a list. The guard compares Arabic's tables with the
  scopes that the core registers, so a scope that a pattern takes wrongly fails it.
- `strings()` is called again with each feature, and the browser answers its `import()` from memory. Its TSDoc says so. One
  test of this batch counted that call as 1; it now asks only that it was made.
- The class is a function, and the development warning is shorter.

The rules, each taken out to see its test fail (`tm-feature-strings.spec.ts` unless named):

| Rule taken out | Tests that failed |
|---|---|
| A named load loads its own features only | "opens a feature that is new…" and "…already loaded though another feature's strings are lost", "opens a feature without waiting for another feature's strings…" |
| A registration leaves a lost part alone; a text keeps its English meanwhile | "falls back to English, and reports it, when the strings of code that is already in fail", once for each |
| A lost file is imported again | "loads a lost file again under another address…" |
| A lost feature does not fail a switch | "switches to a language that lost a used feature's strings…" |
| Entering a language forgets what the others lost | the same, and "enters a language another tab chose only once…" |
| `strings()` goes last | the three of "keeps a text of `strings()` over the feature's own…" |
| Registered English goes under a language's own | "keeps English's own texts over the English that a feature's code registers" |
| A waiting text is an ellipsis | "shows an ellipsis for a feature…" |
| One warning a feature | "warns in development, once a feature…" |

### PC-F387

A load nobody waits for asks for no recovery reload. The two loads that still did, the attention pages' bodies
(`attention-pages/src/tm-chunk-load.ts`) and the Notifications section of another user's Preferences dialog
(`admin/src/users/tm-user-preferences-dialog.ts`), now report the error and stop there when their owner has ended. One test each, "asks for no
reload when the page went before its body's module was lost, and still reports it" and "…when the dialog closed before
the section's code was lost…". Both failed with the check taken out.

## Review 2

Scope: how the client loads a language's strings by feature and switches languages, the guard, and the two changes of
957b61ac8, at 827d6d9e6. Read, not run (D-424): no build and no test. What only a run can settle is marked. Besides the sources
I read Transloco 8.4.0's service and the Acme output in `distributions/acme/src/Tellma.Distro.Acme.Client/dist` (built
2026-12-23 23:25; its tables' chunk matches the code of 102326d0d). Paths under `src/` are `client/projects/core/tellma-core/src/`.

Counts: 0 blocking, 2 major, 6 minor.

The five claims hold for the shipped configuration (English whole, Arabic by feature) once the languages' shared files and the
tables' own chunk are in. I found no way for a text to stay on "…" for good, and no page that never opens, with loaders that are
`import()`s. The two major findings are about a switch that fails.

### Findings

#### Major

**R2-1. One lost file of 1 KB, the tables' own chunk, keeps the app out of Arabic until a reload, and the user is told nothing.**
`src/l10n/tm-localization.ts:698` (`import('./tm-feature-tables')`), `:474-477` (`setLocale`'s catch), `:593` (`ɵready`).
Claim 2 and the README say that only the shared `strings()` can fail a switch. This chunk can too, and this batch added it.

*Interleaving, Chromium, English active:*
1. The user picks Arabic. `#loadLanguage('ar')` starts `strings()`, Transloco's load and the chunk's `import()`.
2. The chunk is lost: a network blip, or the worker's cache bug that `src/boot/tm-script-recovery.ts` describes, which can lose
   any script the worker answers, on a healthy network.
3. `Promise.all` rejects, `#apply` stops, and `#report` writes telemetry. The menu closes and nothing else happens.
4. Every later press imports the same address, which Chromium answers from memory as failed, with no request. Arabic's
   shared strings are in and the file is available, but the switch fails each time.

*User sees:* choosing Arabic does nothing, for the life of the document. Entering a tenant whose language is Arabic, or following
another tab's switch, stays in English in the same way: `ɵready` tries again on each navigation and fails at once.

*Fix, small:* `readonly #loadTables = tmReimport(() => import('./tm-feature-tables'), 'tmFeatureTables')`, and call it where the
`import()` is. `tmReimport` is already in the primary, and the published chunk keeps that export's name. Measure it: the core has
about 0.09 KB left, which R2-2's fix needs a part of.

*Left open, and older than this batch:* the four shared Arabic files have the same weakness, which the notes list as a
deviation. A switch is a press whose code was lost, and `tmPressFailure` already has the rule for that (one recovery reload, else a
toast). Using it for a failed switch would cover both. I suggest a PC-F item, since silence is the worse half.

**R2-2. A switch that fails while the active language is not English turns every text on the page to English.**
`src/l10n/tm-localization.ts:348-352` (the events subscription), `:505` (`translate` with no language), `:696` (`transloco.load`).
Older than this batch (PC-104). It needs a third offered language. Acme offers two, so Acme does not show it.

*Interleaving, languages `en`, `ar`, `fr`, Arabic active:*
1. The user picks French. Its string pack answers 503, or one of its shared files is lost.
2. Transloco's `handleFailure('fr')` adds `fr` to `failedLangs`. English is in its cache, so it calls `handleSuccess('en', …)`,
   which sends `translationLoadSuccess` with `wasFailure: true`.
3. Transloco's own constructor hears that event and calls `setActiveLang('en')`.
4. `#loadLanguage('fr')` rejects, so `#applyDocument` never runs. `language()` stays `ar`, and so do `<html lang dir>`, the
   formats and `Accept-Language`. The effect that would put Transloco back depends on `#language`, which did not change.
5. `ɵtext`, `displayName` and the library's `TM_UI_TRANSLATE` all resolve in Transloco's active language, now English.

*User sees:* the whole app in English words, right to left, in Arabic's formats, until they pick a language again, change another
regional format, or reload. A tenant or another tab that wants French does it again on each navigation.
The rule "keeps the language when a switch cannot load the shared strings" is tested from English only, where step 3 is harmless.

*Fix, small:* in that subscription, before the bump:
`if (event.wasFailure) this.#transloco.setActiveLang(untracked(this.#language));`. Transloco's own subscriber runs first, so this
puts the language back in the same task, before a render. Test: three languages, Arabic active, French's shared strings lost; a
`tm` text and a library text both stay Arabic. That test would also confirm steps 2 and 3, which I read and did not run.

#### Minor

**R2-3. A table lost in a switch that failed is not asked for again by the next switch.**
`src/l10n/tm-feature-tables.ts:174, 208, 236`, `src/l10n/tm-localization.ts:667`.
`lost` is cleared only by `entered`, when a language becomes the active one. A mark made by a switch that failed, or after the
language was left, stays.

*Interleaving 1, English active, the customers list on screen:*
1. The user picks Arabic. The shared tables and the tables' chunk load. `strings-ar-….json` answers 503, and so do both asks for
   the search table. `lost` = {`ar:search`}. The switch fails; no language is entered.
2. The network is fine again. The user picks Arabic again. The pack is a `fetch`, so it loads this time, in Chromium too.
   `prepare('ar')` skips `ar:search`, and Arabic becomes active without asking for that table.

*Interleaving 2, Arabic active:* the support table is slow. The user switches to English, which is immediate, and `entered('en')`
finds nothing to clear. Then the table fails, and `lost` takes `ar:support`. The switch back to Arabic does not ask for it.

*User sees:* Arabic with the list, or the support dialog, in English although every file can be had. It stays until they switch
away and back, or open something that names the feature.
The README says "the next switch to the language asks for it again".

*Fix:* call `this.#tables?.entered(untracked(this.#language))` first in the `#once` callback of `#loadLanguage` too. That covers
interleaving 1 on every path. For 2, call it at the start of `#apply` as well; a switch by another tab then keeps the gap, which
is rare enough to leave. Test 1: lose the shared strings and a part together, recover both, switch again.

**R2-4. A `strings()` that fetches is called again, and its failure undoes claims 2 and 3.**
`src/l10n/tm-feature-tables.ts:199-203`, `src/l10n/tm-localization.ts:695`.
Arabic's own is safe, since `import()` answers from memory. The TSDoc asks only that it "may be called more than once", so
`strings: () => fetch('/ar.json').then((r) => r.json())` is allowed.

- *Wording lost.* Arabic is active and `strings()` rewords `tm.search.title`. The user opens a list; the table arrives and the
  second `strings()` fails. `.catch(() => undefined)` leaves `strings ?? {}` empty, so the table alone merges over what the
  language held. The platform's wording replaces the distribution's until another feature's table loads.
- *Switch refused.* Arabic was loaded earlier. In English the user first opens the support dialog, then picks Arabic. `lacks('ar')` is
  true, so `#loadLanguage` calls `strings()` again. It fails, and so does the switch, though those strings are in memory.
  The next press works, since the table came in meanwhile.

*Fix:* for the first, `.catch(() => transloco.getTranslation(language))` in place of `undefined`: what the language held goes back
over the table. For the second, run the first `Promise.all` only when `#loadedLanguages()` lacks the code; the loop below it loads
the parts. Or, at no cost in bytes, have the TSDoc require that a repeated call answers from memory.

**R2-5. The second ask for a lost file can take part of a feature's strings, or another language's, as the whole.**
`src/l10n/tm-feature-tables.ts:191-197`, `src/app/tm-reimport.ts:20, 34-38`.
It ignores the loader's own `.then` and merges every tree that the module at the first `import(` in its source exports. One
matching scope is enough to accept it. The part then counts as loaded: no telemetry, and it is never asked for again.
- `search: () => Promise.all([import('./search-am'), import('./search-extra-am')]).then(…)`: when either file is lost, the first
  is imported again and accepted. The texts of the second show in English for the rest of the document.
- A module that exports the table of two languages, of which the loader picks one: the last export wins, so the user reads the
  wrong language.
- A loader that also returns `tmUi`: that half is dropped.

Arabic's ten loaders are safe: in the published output each is `()=>import('./chunk-….js').then(e)` over a module with that
feature's trees alone. *Fix:* state it on `TmFeatureStrings` in `tm-app-config.ts` (one `import()` of a module that exports nothing
but the feature's `tm` trees in that language), as `tmReimport` states its own. A look-ahead in `ADDRESS` that refuses a source with a
second `import(` would close the first case.

**R2-6. A loader that throws instead of rejecting leaves its entry behind, and a later switch then freezes the tab.**
`src/l10n/tm-feature-tables.ts:189, 205-209, 216-219`, `src/l10n/tm-localization.ts:711-713`.
Unlikely, since an `import()` or an `async` loader never throws synchronously, but the result is severe.
1. `load()` (or `own()`) throws in the call. `join` runs its `catch` at once: `loads.delete(key)`, `lost.add(key)`. Only then
   does `start` run `loads.set(part.key, load)`, with the rejected promise.
2. Every later named load gets that promise back, so the feature never opens in this language, even once its loader works.
3. The user switches away: `entered` clears the mark. They switch back: `lacks` is true, `prepare` gets the old promise, reports it
   and settles, and `lost` stays empty. The `while` loop turns on microtasks alone and never ends. The tab hangs, with one
   telemetry error a turn.

*Fix, a few bytes:* `(async () => load())().catch(…)` at line 191, and the same for `own`. The loader still starts in the call, and
the `catch` now comes after `loads.set`.

**R2-7. Two rules have no test, and the guard passes a load it cannot follow.**
- *English by feature.* Claims 1 and 3 include English's own tables, and no spec has an English with `featureStrings`. Taking
  `'en'` out of `[code, 'en']` at `src/l10n/tm-feature-tables.ts:172` should leave every test green (read, not run). Add one: English
  and Arabic both by feature; a named load in Arabic waits for both, and English's table goes over the registered English and
  under English's `strings()`.
- *A failed switch from a language other than English* (R2-2), and *the tables' own chunk lost* (R2-1).
- *The guard.* `client/tools/tests/feature-loads.mts:263, 278-281` finds a named load's code only from an `import()` written inside the
  call, or from a variable of the same declaration. `tmWithStrings(loadPage, 'search')` with a top-level `loadPage`, or
  `tmWithStrings(this.load, …)`, gives no declaration and no scope, so `feature-strings.spec.mts:52-57` passes whatever it
  names. No load is written so today. *Fix:* have `NamedLoad` say whether its code was found, and expect that of every load.
- The guard reads `tellma-core` alone. I followed Acme's and the GL module's loads by hand: none lacks a name today. The
  development warning and `cold-deep-link.spec.ts` are the only net there.

**R2-8. The `chunk-retry` failure: the wait is too short, and nothing in this code explains it.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/chunk-retry.spec.ts:250-252`, `support/details.ts:240-242`.
The test calls `failChunksWith` before `page.goto`, so every chunk of a cold page goes through the test's own process
(`route.fetch`, `text()`, `fulfill`). Then `landed` waits the default 5 s for the title. The file's other three tests that open a page
that way wait 20 s (lines 287, 331 and 369), two of them with the comment "a busy machine takes longer than the usual wait". This one, from
PC-FB60, has no such wait.

What I checked in the code: the page waits for the details code, the `details` table, the entity metadata and `ɵready()`, with no
timer in any of them. The language is Arabic from the start, so no switch runs. The aborted text is in one chunk, which only
Cancel's question imports. This batch asks for fewer Arabic files before the title than before (the four shared, the tables'
chunk and the page's own, against every table). A lost `details` table would show the route's error view, not a page that is slow.
The trace of the failed run would tell the two apart: skeleton or error view. *Fix:* before `landed(page)` at line 252,
`await expect(page.locator(DETAILS.title)).toBeVisible({ timeout: 20_000 })`, with the same comment. If it fails again with 20 s,
treat it as a fault.

### Interleavings checked that hold

1. **Two named loads of one feature at once.** The second finds the promise in `loads`; one request, both settle together. When it
   fails, both reject and the entry is gone before either hears of it, so the next call asks anew.
2. **Named load during the user's switch, before `#loadedLanguages` has the language.** The use is counted, English needs nothing, so
   the code opens at once; the `while` loop finds the part before it marks the language.
3. **The same after `#loadedLanguages` has it, while the calendar or the writer still loads.** `#apply`'s second `#loadLanguage` finds
   it. Between that check and `bootLang.set` lies one microtask, which no press can enter.
4. **The same on another tab's switch or a tenant's settings.** `#use` reads `#language` before it counts the use, so the language
   becomes active first and the load then waits for its table in the new language.
5. **A scope registered before the tables' chunk is in.** It is only counted; `prepare` runs once the chunk lands and reads every use.
   At a boot in Arabic nothing renders before that.
6. **A scope registered while another language is active.** It loads for the active one, and the next switch takes it along.
7. **A part that fails once, then loads.** English meanwhile, never "…" again (`lost` keeps the text while a named load
   asks); Arabic when it lands.
8. **A part that stays lost: away and back, by the user or another tab.** Asked for once on each entry, reported once, and the switch goes
   through (R2-3 has the two exceptions).
9. **Two switches overlapping.** `#applying` runs them in order, each shown whole. Another tab's switch in between shows its
   language first, then the user's own, which is also the one announced.
10. **Torn down during a load.** `forget` takes the loader away unless a later app has set its own, `#report` stays silent, Transloco's
    empty result rejects into a handler, and the loop ends.
11. **"…" for good.** `loading` needs an entry in flight that is not lost. `join` removes or nulls the entry and then bumps, on
    success and failure. Only an `import()` that never settles would keep it, and then the code would not arrive either.
12. **Rejections with nobody listening.** Each stored promise has a handler from the caller that started it (`prepare` and `register` report,
    `load` hands it on), and `Promise.all` holds the late ones. None found.
13. **The loop in `#loadLanguage`.** A failed part leaves `untried`, a loaded one leaves `missing`, and a use can only add a part once, so it ends
    (except R2-6).
14. **Merge order.** Transloco keeps flat keys, so a merge is deep by key and never drops a sibling. `ɵregisterStrings` spreads the held
    keys last, so with `merge: false` nothing held is lost. I compared the first frame's English with the scopes registered
    under the same names: no key has two wordings, so the new order changes no shipped text.
15. **`tmImportAgain` in the published output.** The loaders keep a literal address, the table's module exports its tree under any
    name, and the second address resolves beside the main bundle. It hides the first error only behind another of the same kind, which
    `tmIsChunkError` matches, `#n` included.
16. **Scope patterns.** I matched every registered scope by hand. `attention` itself, `arrivals` and `entityActionLabel_…` stay shared;
    `dashboardEditor` comes before `dashboards`. No pack or distribution registers a scope.
17. **A named load in Arabic, then a switch to English before it settles.** The page still waits for Arabic's table and fails with
    it, though English needs none; Try again opens it. Too rare to spend bytes on.
18. **957b61ac8.** Both early returns come after the telemetry and only once the owner is destroyed. `#loading` then stays true on an
    object nobody reads. Their tests check that no reload is asked after a fixed number of turns, so a slow machine could hide a
    regression there but cannot fail them.
19. **Slow machines.** The spec's waits are on states, with a 4 s limit; its fixed turns only guard "nothing happened yet" or
    follow a step that needs microtasks alone. The guard reads the sources while its file loads, outside any test's time limit.

### Responses

**R2-1. Fixed as proposed.** The service loads the tables' chunk through `tmReimport`, so a lost file is imported again under
another address in the same switch. The loader is a small exported object, `TM_FEATURE_TABLES`, which the test replaces.
Telling the user when a switch fails is left out, as asked.

**R2-2. Confirmed, then fixed.** The three-language test ran first, on the old code: after the failed switch to French,
a platform text and a library text both read English while `language()` was still `ar`. The events subscription now puts
Transloco back to the active language. Transloco retries a load before it gives up, so its move to English comes some
turns after the switch has failed; the test waits for that.

**R2-3. Fixed, both interleavings.** `#forgetLost` runs at the start of `#apply` and first in `#loadLanguage`'s load. The
gap you accept stays: another tab's switch back does not ask again for a table that failed after its language was left.

**R2-4. Fixed, the first half in code and the second by TSDoc.** When the repeated `strings()` fails, what the language
held goes back over the table. For the second I chose the requirement: `strings` must answer a call after one that
succeeded from memory. It costs no bytes, and the core had 0.02 KB left.

**R2-5. Fixed.** `TmFeatureStrings` states the shape, with an example. `tmImportAgain` splits the source at its imports
instead of searching for the first, so it sees a second one and then imports neither.

**R2-6. Fixed as proposed**, for `load` and for `strings()`, through one small `call`.

**R2-7. Done.** The three tests are in: English by feature, the failed switch from Arabic, and the tables' own chunk lost.
`NamedLoad` has `found`, and the guard expects it of every load. All of today's have it.

**R2-8. Done**, with the comment the file's other tests have.

Each fix, taken out to see its test fail:

| Taken out | The one test that failed |
|---|---|
| The tables' chunk through `tmReimport` | "switches though the file that holds the tables' own code is lost…" |
| Transloco put back | "keeps every text in a language other than English when a switch to a third one cannot load" |
| `#forgetLost` in `#apply` | "asks again, on the way back, for the strings of a feature lost after the language was left" |
| `#forgetLost` in `#loadLanguage` | "asks again, on the next try, … one another tab made" |
| What the language held goes back | "keeps a text of `strings()` over the feature's own when the call that comes with the feature fails" |
| The second address refused | "imports neither file of a loader that names two…" |
| A throwing loader made to reject | "fails only the use at hand when a loader throws…" |
| English's own part in a named load | "loads English by feature too…" |
| The guard's `found` | it names a probe load whose `import()` is in a constant outside the call |

**Bytes.** No limit moved. To make room in the tables' chunk, a registered scope counts as a use under its keys' own
prefix, `tm.admin.access` in place of `scope:admin.access`, so one lookup serves uses, keys and scopes. "Sizes" above has the
figures of this last code.

**Checks, on this last code.** `build`, `size:check`, `typecheck`, `typecheck:emitted`, `lint` and `api:check`: exit 0.
`lint:test`: 646 passed. `core` in full: 5,578 passed. The Acme Release publish: 0 errors, 0 warnings. The browser suite's own `typecheck` and
`lint`: exit 0. The browser specs `chunk-retry`, `cold-deep-link` and `launch`, in English and Arabic: 44 passed, the
`chunk-retry` test of R2-8 among them. The fixes were taken out one by one just before the change that made room in the
chunk; the full `core` run came after it. Not run on this code: the other browser specs, Firefox and WebKit, the `locale-ar` and Acme
client unit tests, .NET, the nightly and Linux.

## For issue 58

> The cold launch, measured against what production sends: a Release publish served by its own host, on slow 4G. All
> figures are medians of three launches on one busy machine.
>
> **Two changes.** The page preloaded every offered language's fonts, 219 KB, ahead of the app. It now preloads Latin's
> text face alone (35 KB), and a launch in Arabic fetches the Arabic face itself. And Arabic's strings now load with their
> features (#59).
>
> **English, network alone:** the largest paint went from 6.7 s to 5.3 s, and no run before is as fast as any run after.
> With the CPU slowed four times as well, as the nightly does, it went from 12.3 s to 11.5 s, but three runs a side only
> just part, so take that one as likely, not proven.
>
> **Arabic:** 7.0 s and 6.6 s with the network alone. The runs overlap, so the gain is small and within the noise. An
> Arabic launch still needs its own 162 KB font.
>
> **The nightly's figure will drop by more than this.** Until now it measured uncompressed files, about four times larger
> than what production sends. It now runs the published host and checks that every script and style arrives compressed.
> So part of the next drop is the measure, not the app.
>
> **The 4,000 ms target is not met.** It stays as a warning. What is left, estimated from the waterfalls and not simply additive:
>
> | Option | Estimate | Needs the owner's decision |
> |---|---:|---|
> | Move code out of the main bundle (185 KB compressed) | up to 1 s | no, but it is a large change |
> | Run less code at the start | 0.3–0.5 s, several times that on a slow CPU | no, but it is a large change |
> | Know the user without a round trip before the first render | about 0.6 s | yes: it changes how the session starts |
> | Ask for the tenant's data before the first render | about 0.7 s | yes: the design asks for it after |
> | A smaller Arabic font | up to 0.8 s, in Arabic | yes: which characters it may leave out |
> | Stop prefetching the tenant picker's and signed-out pages in a launch into a tenant | 0.3–0.5 s, measured | yes: the design asks for the prefetch |

## For issue 59

> Every language's strings can now load with their features. A language definition may give a loader per feature
> (`featureStrings`), and one with a single `strings()` loader works as before. Arabic loads only the shared strings at
> startup; each feature's code and strings load in parallel, and its pages render once both are in.
>
> A language switch waits for the strings of every feature used so far, open dialogs included, then switches everything
> together. If one feature's strings cannot be loaded, that feature shows in English instead of blocking the language.
> Distributions use `tmWithStrings` to name the features their own pages show.
>
> Arabic downloads 17 KB less before its largest paint on the home page. The effect on time is within the noise (see #58).
