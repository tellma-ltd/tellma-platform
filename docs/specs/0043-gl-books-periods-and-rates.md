# Spec: GL Books, Periods and Rates

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

A ledger needs four facts before its first entry:

- whose books these are;
- the currency they are kept in;
- the months that accept entries;
- the rate that turns a foreign amount into the currency of the books.

Every posting reads these facts, so they must be exact, hard to change by accident, and cheap to read. This
spec defines their tables and pages, the two rules that pick a rate and a posting date, and how a month is closed
and opened.

The ledger itself is in three other specs. Spec 0047 keeps the entries, spec 0048 rounds the amounts, and spec
0049 closes documents and posts their entries, with the questions that a user answers first.

## Goals / Non-goals

**Goals**

- One rule picks the rate for a currency on a date. Nobody types a rate on a document.
- One rule tells whether a posting date is good, and proposes another when its month is closed.
- Whoever closes a month sees first what is unfinished in it. None of it stops the closing.
- Reading the company, a rate or a month costs no round trip on a warm process, that is, one that has already
  loaded them.

**Non-goals**

- several companies in one database;
- calendars other than the Gregorian one;
- a status per module: a month is open or closed for all of them;
- downloading rates from their publishers;
- revaluation and closing entries;
- a list of the steps that come back every month, such as depreciation, with reminders at set dates.

## 1. Placement and vocabulary

The books are a part of the GL module, with a namespace and a client entry point of their own.

- **Entities, contracts, codes:** `src/module/gl/Tellma.Module.Gl.Abstractions`, namespace
  `Tellma.Module.Gl.Books`.
- **Services, store, job, strings:** `src/module/gl/Tellma.Module.Gl`.
- **Pages and `TmGlBooks`:** `client/projects/module/tellma-module-gl`, entry point `@tellma/module-gl/books`.

In the C# sketches, names and shapes are normative; XML documentation, cancellation tokens and bodies are
omitted. Table names are plural: the entity `gl.Company` is stored in `gl.Companies`.

**Currencies and rates**

- **Functional currency** — the currency the books are kept in. For Acme Trading it is the dirham, AED.
- **Rate** — units of the functional currency for **one** unit of the foreign one, never the inverse. A rate of
  4.0500 for the euro means that one euro is worth 4.05 dirhams.
- **Source** — the publisher of a rate, such as the central bank `cbuae`.
- **Peg** — a declared rate that holds from a date until the next peg row. A currency without one **floats**:
  its rate comes from a source.
- **Standing rate** — one that no other rate replaces.
- **Used rate** — one that a posted entry or the register of §5.4 names. Draft entries do not use a rate.
- **Fixed rate** — a used rate, or one that replaced another. It is neither edited nor deleted (§5.3).

**Dates and periods**

- **Document date** — the day of the event. **Posting date** — the day of its entries in the ledger.
- **Period** — a part of a fiscal year that is open or closed as a whole. A year has thirteen. Twelve are its
  **months**. The thirteenth is the **auditor's period**, which has only the year's last day and takes the entries
  of the audit.
- **Today** — `RequestContext.Today`, the date in the tenant's time zone (spec 0013).

**Months and documents** are both closed and opened. A closed **month** takes no entries, until somebody opens it. A
closed **document** is final, and its entries are in the books (spec 0041 §5.1).

The diagram shows the records of this spec, and the ledger's entries that link to them.

```mermaid
erDiagram
    Company ||--o{ CompanyRateSource : "uses"
    Company |o--|| Currency : "keeps books in"
    Currency ||--o{ CurrencyPeg : "has"
    Currency ||--o{ ExchangeRate : "has"
    ExchangeRate |o--o{ Entry : "is used by"
    ExchangeRate ||--o{ RateUse : "is used by"
    FiscalYear ||--|{ Period : "has 13"
    Period ||--o{ PeriodEvent : "records"
    Period ||--o{ Entry : "takes"
```

## 2. What a distribution writes

A distribution names the publishers of rates that its companies choose from, and the books that a new company
starts with. Users maintain the rest.

```csharp
// Acme.Books
contribution.ValueSet(RateSources.Of(RateSources.CentralBankOfTheUae));
contribution.Singleton<IBooksSeed, AcmeBooks>();

public sealed class AcmeBooks : IBooksSeed
{
    public IReadOnlyList<CurrencySeed> Currencies =>              // every company, new and old (§12)
        [new("USD") { Peg = new("AED", new(2025, 1, 1), 3.6725m) }, new("EUR")];
    public CompanySeed For(TenantDescriptor tenant) => new()      // read once, for a new company
    {
        CountryCode = "AE", FunctionalCurrency = "AED", FirstMonth = 1, BooksStart = new(2026, 1, 1),
        RateSource = new RateSourceSeed(new(2025, 1, 1), RateSources.CentralBankOfTheUae),
    };
}
public sealed record CurrencySeed(string Code) { public PegSeed? Peg { get; init; } }
public sealed record PegSeed(string Against, DateOnly From, decimal Rate);   // for companies that keep books in Against
```

- **`RateSources`** has constants for `cbuae`, `sama` and `ecb`. Any other publisher is a `ValueSetEntry`.
- **`Of(…)`** builds the value set `gl.RateSource`, and adds `peg`, the source of every pegged rate (§4).

A distribution may add two more things (§7.3):

- **an `IClosingPoints`,** what the company wants to be reminded of before a month is closed;
- **an `IPeriodCheck`,** a stricter rule of one company about closing or opening a period.

## 3. The company

One record says whose books these are: the legal names, the functional currency, and the day on which the books
start. Its child list names the source of the company's exchange rates.

`gl.Company` is a `TopLevelEntity` with one row, named by `LegalName`. It is temporal with `[ShowAsOf]`, so its
page can show it as it stood at an earlier moment (spec 0039 §9). Its operations are Query, Details and Save.

| Column | Type | Null | Rules |
|---|---|---|---|
| `LegalName1..3` | nvarchar(255) | 1 no, 2–3 yes | one per language; printed on papers |
| `CountryCode` | char(2) | no | value set `gl.Country` (ISO 3166-1), registered by this module |
| `TaxNumber`, `RegistrationNumber`, `Phone` | nvarchar(50) | yes | tax registration; commercial registration |
| `Address1..3`, `Email` | nvarchar(500), nvarchar(255) | yes | address: one per language, on several lines |
| `FunctionalCurrencyId` | int | no | FK `gl.Currency`; fixed once an entry, a peg or an exchange rate exists |
| `FirstMonth` | tinyint | no | 1–12, first month of a fiscal year; fixed once a fiscal year exists |
| `BooksStart` | date | no | no posting date before it |
| `Slot` | tinyint | no | `[Computed("1")]`, unique, never shown: a second row answers `Unique` |

`gl.CompanyRateSource` is its dated child (spec 0039), with a from date only:

| Column | Type | Null | Rules |
|---|---|---|---|
| `CompanyId`, `From` | int, date | no | parent key; unique together |
| `Source` | varchar(32) | no | value set `gl.RateSource`, not `peg`; holds until the next row |

**Without a source,** only pegs give a rate. The set-up check then reports a currency that floats
(`RateSourceMissing`, spec 0046 §11.2).

**Moving `BooksStart`.** The new day may be later or earlier, and lies in a fiscal year that exists.

- **Later:** allowed unless an entry stands before the new day. Entries loaded from an earlier system (spec 0047
  §9) do not count, and stay where they are.
  - The same save closes every period that ends before the new day, auditor's periods included.
  - When one of them is open, the save asks first and names them.
- **Earlier:** the periods before the old day stay closed. Those that end on the new day or after it can then be
  opened.

**Example —** Acme Trading has loaded its documents of 2023 to 2025 from an earlier system, and moves
`BooksStart` from 1 January 2023 to 1 January 2026. The loaded entries do not stop it. One window names the
open periods of the three years, and the save closes them. For a document of 20 June 2025 that is entered
later, the posting date 1 January 2026 is proposed (§8.1).

**On the server,** `ICompanyReader` answers from memory (§9.1):

```csharp
public interface ICompanyReader
{
    ValueTask<CompanyInfo> GetAsync();
    ValueTask<CurrencyInfo> CurrencyAsync(int currencyId);
}
public sealed record CompanyInfo(Company Company, CurrencyInfo FunctionalCurrency);
public sealed record CurrencyInfo(int Id, string Code, byte Decimals, decimal WarnAbove,
    decimal RefuseAbove, short MaxRateAgeDays, bool IsFunctional);     // §4's defaults filled in
```

**On the client,** `TmGlBooks` gives every page the answer of `company/books` (§10). It reads it once per tab,
and again:

- on a reconnect;
- for an unknown currency id;
- on the client event `gl.books.changed` (spec 0021 §6.3), which each save of `Company` or `Currency` publishes.

## 4. Currencies and pegs

On any day a currency either floats or is pegged. A floating one takes its rate from a source (§5). A day need
not have a rate of its own: §6.1 says which earlier one then applies, if any does. A pegged currency has a rate
that is declared once, and holds until the next peg row.

`gl.Currency` is a `TopLevelEntity` and `IActivatable`, named by its `Code`, and temporal with `[ShowAsOf]`. It
has all operations except delete-by-query.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | char(3) | no | natural key, write-once; a code of the module's ISO 4217 table |
| `Name1..3` | nvarchar(255) | 1 no, 2–3 yes | proposed from the ISO table |
| `Decimals` | tinyint | no | 0–4; proposed: the official number of the ISO table; never above it; fixed once used |
| `WarnAbove`, `RefuseAbove` | decimal(9,6) | yes | while it floats: change of a rate that asks, and change that is refused (§5.2); empty = 0.01 (1%) and 0.10 (10%); the second is not below the first |
| `MaxRateAgeDays` | smallint | yes | 1–3660; age that warns (§6.1); empty = 30 |
| `IsActive` | bit | no | server-owned; inactive = hidden from pickers |

`gl.CurrencyPeg` is its dated child, with a from date only:

| Column | Type | Null | Rules |
|---|---|---|---|
| `CurrencyId`, `From` | int, date | no | parent key; unique together; may lie in the future |
| `Rate` | decimal(24,12) | yes | above zero (§5.1); empty = the currency floats from this day |

**Rules of a currency**

- **Decimals** are fixed from the first entry in that currency. Those of the functional currency are fixed from
  the first entry in any currency.
- **`RefuseAbove` is not below `WarnAbove`,** with the defaults in place of empty values. So 0.005 beside an empty
  `WarnAbove` is refused. The service checks it, and the database holds the same rule as the last defence:

  ```csharp
  [Check("Limits", "coalesce(RefuseAbove, 0.10) >= coalesce(WarnAbove, 0.01)",
      Code = "Gl.Currencies.LimitsReversed", ErrorOn = nameof(RefuseAbove))]
  ```

- **The functional currency** is never pegged and never inactive.
- **Deleting a currency** deletes the exchange rates of its pegs with it. The delete is refused when one of
  these is fixed, when the currency has any other rate, or when another record names the currency.

**Rules of a peg**

- **A peg is typed once,** on its currency. The save of the currency enlists an exchange rate for each peg row
  with a rate, with source `peg` and `RateDate = From`. So an entry links to a pegged rate as to any other.
- **The peg row and its exchange rate are paired** by the row's old `From`. A new peg row inserts the exchange
  rate, a changed one updates it, and one that is removed or emptied deletes it.
- **Any change of a peg asks for a yes,** however small: a peg row that is added, changed, emptied or removed, and the
  action `correct-peg`. A peg decides every document of its currency, and a small slip is hard to see.
  - One window shows each such row: its day, and the rate on that day before and after the change.
  - For example, somebody types 3.67 for 3.6725. The window says: USD, 1 July 2026, 3.6725 → 3.6700 (−0.07%).
- **A peg may start in the past,** also over days that have rates of a source. Those rates stay, and posted entries
  keep them. What is posted later takes the peg on these days (§6.1).
- **A peg row whose rate is fixed** is neither changed nor removed. **Correct** changes its figure: the action
  `correct-peg` of §5.3.

**Example —** the riyal is pegged to the dollar at 3.75, and one dollar is AED 3.6725. The peg of the riyal is
3.6725 / 3.75 = 0.979333333333. So SAR 10,000,000.00 is AED 9,793,333.33.

## 5. Exchange rates

An exchange rate is one row: the rate of one currency on one day from one source. Posted entries link to it, so
every converted amount can be explained later. Two rules follow: an unlikely figure is caught before it is
saved (§5.2), and a rate in use is replaced and not edited (§5.3).

### 5.1 `gl.ExchangeRate`

It is a `TopLevelEntity` with all operations except delete-by-query. It also has `Enlist`, through which the
save of a currency writes the rates of its pegs (§4).

| Column | Type | Null | Rules |
|---|---|---|---|
| `Name` | varchar(64) | no | server-owned; the display name: `EUR 2026-03-10 cbuae` |
| `CurrencyId` | int | no | write-once; FK `gl.Currency` |
| `RateDate` | date | no | not after `LatestDay` (§8.1), which is tomorrow, as some banks publish in the evening; any day for a peg |
| `Source` | varchar(32) | no | write-once; value set `gl.RateSource`; proposed: the company's source on `RateDate` |
| `Rate` | decimal(24,12) | no | above zero |
| `OverrideReason` | nvarchar(500) | yes | why an unlikely rate was accepted (§5.2); it marks the rate |
| `ReplacesId`, `ReplacementReason` | int, nvarchar(500) | yes | server-owned; the rate that this one replaced (FK `gl.ExchangeRate`), and the reason |
| `IsReplaced` | bit | no | server-owned |

**Key.** `UX_ExchangeRates_CurrencyId_Source_RateDate`, unique where `IsReplaced = 0`: a currency has one
standing rate per source and day.

**Above zero** is a rule about one value, so an attribute states it, here and on the rate of a peg. The save checks it
first, for all rows at once, and answers `Range` at each wrong one:

```csharp
[Range(typeof(decimal), "0", "999999999999", MinimumIsExclusive = true)] public decimal Rate { get; set; }
```

A save also refuses a rate:

- for the functional currency;
- for a currency that is pegged on that day;
- from a source that the company never names;
- of source `peg`, outside the save of its currency.

A closed month refuses no rate, so one may be entered for a day of it.

### 5.2 Unlikely rates

A mistyped rate, such as 40.500 for 4.0500, would spoil every document that uses it. So a save compares each
rate with the one before it, and asks or refuses when the change is large.

- **What is tested:** each rate of a floating currency that is new, or whose `RateDate`, `Rate` or
  `OverrideReason` changed.
- **What it is compared with:** the **previous rate**. This is the standing rate of the same currency and source
  with the latest `RateDate` before it.
  - A rate of the same save counts unless it is itself refused, so one mistyped day does not refuse the next.
  - Rates from before the end of the last peg do not count.
  - Without a previous rate there is no test.
- **What follows** depends only on the change, relative to the previous rate. The age of that rate makes no difference:

| Change | What the save does |
|---|---|
| up to `WarnAbove` | saves the rate |
| above it, up to `RefuseAbove` | asks. One window asks about all the rates of a save or an import |
| above `RefuseAbove` | refuses the rate |

**Accepting an unlikely rate.** Only a user with the right `AcceptUnlikely` on exchange rates (§10) can save a refused
rate, and must give a reason. The rate keeps the reason in `OverrideReason`, and the list of rates has a filter for all
such rates, with reason, user and time (§11).

**Example —** the euro stood at 4.0000 the day before. 4.0400 (1.00%) is saved. 4.0500 (1.25%) and 4.4000 (10.00%)
ask. 4.4100 (10.25%) is refused, unless accepted with a reason.

**Example —** the euro stands at 4.1000 on 9 March. Farah pastes 40.500 for 10 March and 4.1100 for 11 March. Only
the rate of 10 March is refused. That of 11 March is compared with 9 March, and a change of 0.24% needs no
question.

**Example —** the last rate of the pound is 4.6000, of January 2025. In June 2026 Farah enters 5.1000. The change is
10.87%, so the rate is refused, although the last one is old. If it is right, somebody with `AcceptUnlikely` saves it.

### 5.3 Changing, deleting, replacing

What a user may do with a rate depends on whether something relies on it.

- **A rate that is not fixed** is edited and deleted freely. The delete calls `ClearRates` (spec 0047 §6.1), so
  draft entries that showed the rate lose it. They get one again when their document is saved or closed.
- **A fixed rate** can be neither edited nor deleted, and the message offers **Replace**.
- **A used rate stays used.** Opening a document leaves its entries in the books. Canceling it adds their reversals and
  removes nothing. So neither frees the rate.

The diagram shows the life of a rate. A successor is fixed from the start, so the chain of replacements stays
complete.

```mermaid
stateDiagram-v2
    state "Not fixed: edited and deleted freely" as Free
    state "Fixed: only replaced" as Fixed
    state "Replaced: kept for what used it" as Replaced
    [*] --> Free: saved
    Free --> [*]: deleted
    Free --> Fixed: first use
    [*] --> Fixed: saved as a successor
    Fixed --> Replaced: replace
```

| Action | From → To | Right | What it does | Refusals |
|---|---|---|---|---|
| `replace` (`RateDate`, `Rate`, `Reason`, `OverrideReason?`) | standing → replaced | `gl.ExchangeRate/Save` | marks the row, inserts its successor, and answers the successor's id | not fixed; already replaced; source `peg`; empty reason |
| `correct-peg` on a currency (`From`, `Rate`, `Reason`) | – | `gl.Currency/Save` | changes the rate of the peg row, and replaces its exchange rate; always asks (§4) | no pegged row on `From`; not fixed; empty reason |

- **The currency and the source stay;** the date may change.
- **The successor is checked** by §5.1 and §5.2 like any new rate. The replaced row is not its previous rate.
- **The old row is marked first,** then the successor is inserted, so the key of §5.1 always holds (spec 0037
  §B.2). `correct-peg` enlists both rows in one group.
- **Nothing posted is worked out again** by itself. The page of the replaced rate lists what used it (§11). To
  take the new rate, the user opens a document for changes, presses **Work out again** and closes it (spec 0049 §5.3).

**Example —** the euro rate of 10 March is entered as 4.0500 instead of 4.1500. Farah has closed a purchase
invoice of EUR 1,000.00 of that day (AED 4,050.00), and saved a draft of 12 March.

1. She replaces the rate. The previous rate is 4.1000 of 9 March, so the change is 1.22%, and one window asks.
2. The invoice stays at AED 4,050.00. The draft takes 4.1500 when it is closed.
3. She opens the invoice, presses Work out again and closes it. It stands at AED 4,150.00.

### 5.4 The register of rates used

An entry names its rate itself. An issued statement, or another result that is not an entry, does not. The
register records the rates behind such a result, so they are fixed as well.

`gl.RateUse` is an insert-only `Entity<long>` (spec 0037 Part A):

| Column | Type | Null | Rules |
|---|---|---|---|
| `ExchangeRateId` | int | no | FK `gl.ExchangeRate` |
| `Resource`, `RecordId` | varchar(128), bigint | no | entity name and id of the result; unique with the column above |

```csharp
public interface IRateRegister   // for the module that owns the result
{
    void Record(IDataBatch batch, string resource, long recordId, IReadOnlyCollection<int> exchangeRateIds);
    ValueTask<ILookup<long, ReplacedRate>> ReplacedAsync(string resource, IReadOnlyCollection<long> recordIds);
}
public sealed record ReplacedRate(
    int CurrencyId, DateOnly RateDate, decimal Rate, DateOnly NewRateDate, decimal NewRate);
```

- **`Record`** joins the batch that seals the result, that is, makes it final. The batch runs under the lock of
  §9.2.
- **`ReplacedAsync`** gives the rates replaced since, whatever the caller's rights, so that the result's page can
  say **Rate replaced**.

## 6. Which rate applies

Every foreign amount on a document is converted at a rate that one rule picks. The rule needs only a currency and
a date, so two users get the same rate for the same paper.

### 6.1 The rule

For a currency `C` and a date `D`, the first line that applies decides:

1. **`C` is the functional currency** → 1, with no link to an exchange rate.
2. **A peg with a rate is in force on `D`** → that rate, linked to its `peg` row. It never gets old.
3. **Otherwise** → the standing rate of the company's source in force on `D`, with the latest
   `RateDate` on or before `D`. If a peg ended on or before `D`, only rates dated from its end count.
4. **None found** → missing. A save lists it under what is missing. The document cannot be closed.

The diagram shows the same decision, with the warning for an old rate.

```mermaid
flowchart TD
    B{{"Is C the functional currency?"}} -->|"yes"| F["Rate 1"]
    B -->|"no"| P{{"Is a peg with a rate in force on D?"}}
    P -->|"yes"| Q["The rate of the peg"]
    P -->|"no"| R{{"Has the source a rate that counts, on or before D?"}}
    R -->|"no"| M["Missing: the document cannot be closed"]
    R -->|"yes"| S{{"Is the latest one older than MaxRateAgeDays?"}}
    S -->|"no"| L["That rate"]
    S -->|"yes"| W["That rate, and a warning"]
```

- **`D` is the document date,** never the posting date. A posting rule may ask for a line's own date instead
  (`EntryValue.OfDay`, spec 0048 §10).
- **Old rates.** Under rule 3, `D − RateDate` above `MaxRateAgeDays` makes the choice **stale**. The
  document warns with both dates, and never refuses.
- **A nearer rate entered later** changes no posted entry. It applies to what is posted after it.

### 6.2 Examples

The functional currency is AED.

- **USD** is pegged at 3.6725 from 1 January 2025, and floats from 10 May 2027. The source has 3.7100 on 12 May
  2027.
- **EUR** floats. The source has 4.0000 on 27 February 2026, 4.1000 on 9 March and 4.1600 on 12 March.

| Currency, date | Rate | Age | Why |
|---|---|---|---|
| USD, 9 May 2027 | 3.6725 | – | the last day of the peg |
| USD, 10 May 2027 | missing | – | the peg has ended, and no rate follows it yet |
| USD, 12 May 2027 | 3.7100 | 0 days | rule 3 |
| EUR, 4 March 2026 | 4.0000 | 5 days | the latest one before that day |
| EUR, 20 April 2026 | 4.1600 | 39 days | stale: the document warns |

### 6.3 `IRateReader`

Server code asks for rates here. The answers come from memory (§9.1).

```csharp
public interface IRateReader
{
    ValueTask<RateChoice> ChooseAsync(int currencyId, DateOnly date);
    ValueTask<IReadOnlyList<RateChoice>> ChooseManyAsync(IReadOnlyList<RateRequest> requests);  // in request order
    void Guard(IDataBatch batch, IReadOnlyCollection<RateChoice> used);
}
public readonly record struct RateRequest(int CurrencyId, DateOnly Date);
public enum RateOutcome { Functional, Pegged, Found, Missing }
public sealed record RateChoice(int CurrencyId, DateOnly Date, RateOutcome Outcome, decimal? Rate,
    int? ExchangeRateId, string? Source, DateOnly? RateDate, int AgeDays, bool IsStale);
```

- **`Source`** is filled for a missing rate too, and says where to look. It is empty when the company has no source
  in force on that day.
- **`Guard`** protects a posting whose rates were chosen before it took the lock. It adds to the posting batch the
  comparison of its rates that spec 0047 §6.4 names. When a rate used is gone or replaced, or its `Rate` or
  `RateDate` has changed, the posting is worked out again (spec 0037 §F.2).

## 7. Fiscal years and periods

A closed month takes no entries, so its reported figures stay as they are. This section says how years are added,
how a period is closed and opened, and what the user sees before each.

### 7.1 Entities

`gl.FiscalYear` and `gl.Period` are `TopLevelEntity` with Query and Details, and no Save. Years and their periods are
added by `fiscal-years/add`, the daily job (§7.2) and provisioning (§12). A status changes by `close`, by `open`, and
when `BooksStart` moves later (§3).

| `gl.FiscalYear` | Type | Null | Rules |
|---|---|---|---|
| `Code` | varchar(9) | no | natural key; `2026`; `2026-27` for April 2026 to March 2027 |
| `StartDate`, `EndDate` | date | no | first day of `FirstMonth`; twelve months later, less a day |

| `gl.Period` | Type | Null | Rules |
|---|---|---|---|
| `FiscalYearId`, `Ordinal` | int, tinyint | no | FK `gl.FiscalYear`; 1–12 the months, 13 the auditor's period; unique together |
| `Code` | varchar(12) | no | natural key; `2026-03`; `2026-A` or `2026-27-A` for the auditor's period |
| `Kind`, `Status` | varchar(8) | no | `Month`, `Auditor`; `Open`, `Closed` |
| `StartDate`, `EndDate` | date | no | the Gregorian month; for the auditor's period, both the year's last day |

`gl.PeriodEvent` tells who closed or opened a period, when, and what the window showed. It is an insert-only
`Entity<long>`, so nobody can change it later. One is written with each change of `Status`, and for a period that is
created closed:

| Column | Type | Null | Rules |
|---|---|---|---|
| `PeriodId`, `Action` | int, varchar(8) | no | FK `gl.Period`; `Opened`, `Closed` |
| `At`, `ById` | datetimeoffset(3), int | no | `[StampedAtInsert]`; FK `core.User`, the system user in the daily job and in provisioning |
| `Shown` | nvarchar(max) | yes | JSON of what the window showed for this period: the id of each document and whether it was a draft or open for changes, the counts, the points, the warnings. For a period opened on the spot (§7.3), the ids of the documents that needed it |

### 7.2 Adding a year

`fiscal-years/add` takes the calendar year in which the fiscal year starts, and writes that fiscal year with its 13
periods. When `FirstMonth` is April, 2026 gives the fiscal year `2026-27`.

- **Years are adjacent.** A year follows the last one or precedes the first. The first year of all
  contains `BooksStart`.
- **New periods are open.** One that ends before `BooksStart` is closed instead, and cannot be opened.
- **The next year comes by itself.** The daily job `gl.fiscal-years` adds years until the last one ends more
  than 60 days after today. With calendar years, 2027 is added on 1 November 2026.
- **A lost connection does no harm.** When it is lost during the commit, the job cannot tell whether the year was saved.
  It then runs again and does not fail (spec 0020 §3.4). Each run reads the last year afresh, so no year comes twice.

### 7.3 Closing and opening

A user closes a month when its work is done, and may open it again. Before each, a window shows what is unfinished, so
that nobody closes a month without knowing what it lacks. These are reminders. None of them stops the closing.

| Action on a period | From → To | Right | What it does | Refusals |
|---|---|---|---|---|
| `close` | Open → Closed | `gl.Period/Close` | closes it; for a month without `onlyThis`, also every earlier open month, oldest first | not ended; nothing to close; a company's own check |
| `open` | Closed → Open | `gl.Period/Open` | opens it alone | already open; ends before `BooksStart`; a company's own check |

- **Only a period that is over closes:** its `EndDate` is before today. So today and tomorrow are always possible
  posting dates (§8.1), once their year exists and the books have started.
- **Closing up to a month** reaches back over every fiscal year, in one transaction under the lock of §9.2. It
  never closes an auditor's period.
- **One person is enough.** Neither action waits for a second person. The event keeps who did it and when.
- **Certain periods for certain people.** `Close` and `Open` take a filter, as every right does (spec 0015 §9). A
  period outside the filter is refused with 403 `forbidden`.
  - Closing up to a month then reaches back only as far as the last open month outside the filter. That month and those
    before it stay open, and the window names them.
  - For example, Acme's months to June 2026 were loaded from an earlier system, and only Omar may close them. His role
    has `Close` without a filter. The roles of all others have it with `StartDate >= '2026-07-01'`.
- **On the spot.** When a user closes a document and its period is closed, the window of the document also offers "Open
  March 2026" «فتح مارس 2026» to a user who may do so (spec 0049 §4.3).
  - When the document needs several closed periods, the window offers to open those that this user may open. It asks for
    a day for the entries of the others.
  - One transaction opens the period and closes the document, through `IPeriodOpener` (§8.2).
  - The right, its filter and the company's own check are those of `open`. The user's choice in that window is the yes,
    so the window of `open` does not come.
  - The event has in `Shown` the documents for which the period was opened.
  - The period stays open until somebody closes it.

The diagram shows one closing, from the preview that fills the window to the events.

```mermaid
sequenceDiagram
    participant P as Page
    participant S as Server
    participant D as Database
    P->>S: periods/preview
    S->>D: read periods, documents, points
    S->>S: run the checks
    S-->>P: what would close, what to show, keys, any stop
    Note over P: the user confirms
    P->>S: close, with the keys
    S->>D: read again
    S->>S: run the checks again
    alt the keys cover every question
        S->>D: lock, test again, close, write events
        S-->>P: closed months, and any stop
    else a figure has changed
        S-->>P: 409 with the new figures
    end
```

**Unfinished documents** are those with `State = 'Draft'`, of every type that posts entries. The windows count two sorts
apart (spec 0041 §5.1):

- **Drafts** were never closed: `PostedAt` is empty. The books lack their entries.
- **Documents open for changes** were closed before: `PostedAt` is filled. The books have their entries as they were
  last closed.

For both, these rules hold:

- **Their month** is that of their document date. One dated on a year's last day also counts for the auditor's
  period.
- **When such a document is closed after its month,** what it adds to the books goes to the next open month (§8). The
  window says so.
- **So the window that closes that next month shows it too,** with its own date, below the line "Of earlier, closed
  months" «من أشهر سابقة مقفلة». It asks for the same yes. A forgotten draft therefore comes up at every closing until
  somebody finishes it.
- **They are read** through `IDocumentDirectory.UnfinishedAsync(from, to, types)` (spec 0041 §3.2), with the
  types that post entries (`IPostingTypes`, spec 0049 §3.4). One call serves a window, or a fiscal year on the page
  Months.
  - **To close months,** it reads to the end of the last month that would close. Each document stands under the first of
    these months that ends on or after its date.
  - **It starts** on the day after the last earlier month that stays open. What is dated before that day goes to the
    earlier month. When no earlier month stays open, it starts at `DateOnly.MinValue`.
  - **To open a period, or to close an auditor's period,** it reads the days of that period.
- **The windows** of both actions list the `Rows` of the answer by month: the first 200 that the user may read.
  They say how many more there are, and how many the user may not read: `hiddenCount` (§10), the sum of `Hidden`.
- **The counts per period,** in the windows and on the page Months, add up the `Days` of the answer. So the call
  for a fiscal year also serves its auditor's period.

**Example —** March is closed. Omar has saved an invoice of 28 March as a draft. Farah has opened another invoice of
that day for changes, and its entries stand on 1 April. The window that closes April lists both, each with its date of
28 March.

**The two windows** differ in what they show, and in when they ask (checks and points are explained below):

| In the window | Closing | Opening |
|---|---|---|
| unfinished documents | shown | shown |
| warnings of a company's own check | shown | shown |
| other points | shown | – |
| who closed the period, and when | – | shown |
| number of findings of the set-up check | – | shown |
| a yes is asked | once, when there are unfinished documents or warnings | always |

- **Closing asks** about unfinished documents and warnings, and is never refused because of them. The button **Close** of
  the window is the yes.
- **The keys of the yes** come from the preview. It answers what the action would ask, each question with its key
  (spec 0037 §I.1), and the page sends these keys with the action. When a figure has changed since, the action
  answers its 409, and the window shows the new figures.
- **The findings** come from `ISetupCheck` (spec 0046 §11.2). Whoever may see them on the page Company gets a link
  to it.
- **Opening moves nothing back.** Entries that went to a later month stay there.

**A company's own check.** The platform itself has no check that stops a closing. A company that needs a stricter rule
gets it from its distribution, as an `IPeriodCheck` that refuses or warns. One example is a check that keeps a finished
year shut.

```csharp
public interface IPeriodCheck { Task CheckAsync(PeriodCheckContext context); }   // collection service
public sealed class PeriodCheckContext
{
    public PeriodAction Action { get; }                  // Close, Open
    public IReadOnlyList<PeriodInfo> Periods { get; }    // all that would change, oldest first
    public IContextLoader Loader { get; }
    public void Refuse(PeriodInfo period, string code, object? arguments = null);
    public void Warn(PeriodInfo period, string code, object? arguments = null);
}
```

- **The action calls it once** for the whole run, before the lock.
- **The preview calls it too.** So the window shows its warnings, and the month at which it would stop the run,
  before the user confirms.
- **A warning asks for a yes** under the check's own code, which the distribution declares with
  `contribution.Confirmation`. One 409, and one window, holds it together with the platform's own question.
- **A refusal stops the run at its month:** the months before it are closed, and the answer names the month and
  the reason. When Sara closes up to May and a check refuses March, January and February are closed.

**Points** are the reminders in the window of `close`. The platform's own points are the unfinished documents above, and
of all points only these ask for a yes. A module or a distribution adds other points, such as services that nobody has
recorded yet:

```csharp
public interface IClosingPoints   // collection service; called once, for all months that would close
{
    Task<IReadOnlyList<ClosingPoint>> CountAsync(IReadOnlyList<PeriodInfo> months, IContextLoader loader);
}
public sealed record ClosingPoint(int PeriodId, string LabelKey, int Count, ReportLink Link);   // spec 0037 §M.2
```

These rules hold for the other points:

- **The window of `close`** shows each under its month: label, number, and a link to the list or report behind
  it. A point of zero is left out.
- **They stop nothing** and raise no 409. So a month that has only such points is closed at the first request.
- **The number counts all,** whatever the user may read. The link follows the user's rights.
- **Kept with the closing.** `close` counts again before the lock, and `Shown` has each label key and number.
- **There are none** for an auditor's period, or when a period is opened.

**Example —** March has "Services of this month not yet received: 2" (spec 0053 §10.3). Sara closes it all the
same, and its event keeps the 2.

## 8. The posting date

Entries usually stand on the document date. They cannot when its month is closed, and then the rule proposes the
next open day. The user may also type a later day.

### 8.1 The rule

**No document is dated later than tomorrow.** `LatestDay` is the last day that a document may carry: one day after
today. It is defined once, and every rule of this kind uses it:

```csharp
public static class PostingCalendar   // Tellma.Module.Gl.Abstractions
{
    public const int DaysAhead = 1;
    public static DateOnly LatestDay(DateOnly today) => today.AddDays(DaysAhead);   // today: RequestContext.Today
}
```

- **Why tomorrow.** Today is the day in the time zone of the company, and a colleague further east may be a day ahead. At
  20:00 in Dubai it is 01:00 of the next day in Tokyo, and a sale made there has that date.
- **It limits** the document date, the posting date, the day of a receipt or a delivery, the day on which a paper was in
  hand (specs 0054 and 0055) and the date of an exchange rate (§5.1).
- **A draft may have a later date.** Closing refuses it.
- **What is proposed** stays today. Whoever needs tomorrow types it.
- **In the browser** `TmGlBooks.latestDay()` gives the same day.

**How a posting date is judged.** `D` is the document date. `W` is the wished posting date: the one typed on the
document, else `D`. The first line that is true decides:

1. `D` or `W` is after `LatestDay` → refused, `Future`.
2. `W` is before `D` → refused, `BeforeDocument`.
3. `W` is before `BooksStart` → closed, whether or not a fiscal year holds it.
4. No fiscal year holds `W` → refused, `NoYear`.
5. The document asks for the auditor's period, and `W` is not the year's last day → refused, `AuditorDate`.
6. The period is closed: the auditor's if asked for, else the month → closed.
7. Otherwise → accepted: `W` and its period.

**Line 2 refuses a Save too,** as soon as both dates are typed (spec 0049 §3.1). It is one rule and one code for every
type of document.

**When the answer is "closed",** it comes with a proposal:

- **The proposed day** is the first day of the next open month, or `BooksStart` when that is later. It is never
  in an auditor's period.
- **The user confirms it** when closing the document, or picks any other open day, for each document separately (spec
  0049 §4.3). The document date never moves.
- **Or the user opens the closed period** on the spot, with the right to do so. The document then keeps its day (§7.3).
  When it needs several closed periods, only the entries of those that this user may not open take another day.
- **No day to propose** is a refusal: `BeforeBooks` when the books start after `LatestDay`, and `NoYear` while the year
  of today is missing. The message of `NoYear` names that year.

### 8.2 `IPeriodReader` and `IPeriodOpener`

Server code asks the first whether a date is good, and which period holds it. The second opens a period as a part of
another operation.

```csharp
public interface IPeriodReader
{
    ValueTask<PostingDateChoice> ChooseAsync(DateOnly documentDate, DateOnly? postingDate, bool inAuditorPeriod);
    ValueTask<PeriodInfo?> MonthOfAsync(DateOnly date);
    ValueTask<PeriodInfo?> FindAsync(int periodId);
    ValueTask<IReadOnlyList<PeriodInfo>> OpenMonthsAsync(DateOnly from, DateOnly to);  // those with a day in the range
    ValueTask<PeriodOpening> MayOpenAsync(int periodId);   // for the caller, and each period by itself
}
public interface IPeriodOpener
{
    void Open(IDataBatch batch, int periodId, IReadOnlyList<int> documentIds);   // before the entries are written
}
public sealed record PeriodOpening(bool Allowed, IReadOnlyList<PeriodWarning> Warnings);   // of a company's own check
public sealed record PeriodWarning(string Code, IReadOnlyDictionary<string, object?> Arguments);
public enum PostingDateOutcome { Accepted, Closed, Refused }
public sealed record PostingDateChoice(PostingDateOutcome Outcome,
    DateOnly? PostingDate, PeriodInfo? Period,    // the accepted day, or the proposed one
    PeriodInfo? ClosedPeriod,                     // null when W is before BooksStart
    string? Code, IReadOnlyDictionary<string, object?>? Arguments);   // of a refusal (§10)
public sealed record PeriodInfo(int Id, int FiscalYearId, string Code, PeriodKind Kind,
    DateOnly StartDate, DateOnly EndDate, PeriodStatus Status);
```

- **The answer is advice,** because a month may be closed a moment later. The ledger tests the period again under the
  lock, and refuses a day before `BooksStart` as `BeforeBooks` (spec 0047 §7).
- **`OpenMonthsAsync`** gives the open months between two days, oldest first. The window for a closed month offers their
  days, from the document date to `LatestDay` (spec 0049 §4.3).
- **`MayOpenAsync`** says whether the caller could open this one closed period: the right `Open` covers it, and §7.3 has
  no reason to refuse. The warnings of a company's own check come with the answer, for the window of the document.
- **`Open`** changes the status and writes the event, under the lock `gl.posting`, which the closing of the document
  holds (§9.2). When somebody else has opened the period meanwhile, it does nothing.

### 8.3 Examples

The books start on 1 January 2026. An empty cell repeats the one above it.

| Today | Closed | Document date | Asked for | Answer |
|---|---|---|---|---|
| 10 Apr 2026 | January to March | 28 March | – | closed; proposes 1 April |
| | | 28 March | 5 April | accepted: 5 April; the rate stays that of 28 March |
| | | 28 Dec 2025 | – | closed, though no year holds it; proposes 1 April |
| | | 11 April | – | accepted: 11 April, the day after today |
| | | 12 April | – | refused: later than 11 April |
| | | 8 April | 3 April | refused: before the document date |
| 20 May 2027 | months to March 2027 | 31 Dec 2026 | – | closed; proposes 1 April 2027 |
| | | 31 Dec 2026 | auditor's period | accepted: 31 Dec 2026, `2026-A` |
| | the same, and `2026-A` | 31 Dec 2026 | auditor's period | closed; proposes 1 April 2027 |
| 5 Jan 2027 | 2026; no year 2027 | 20 Dec 2026 | – | refused: add the year 2027 |

## 9. The books in memory

Every posting reads the company, its rates and its periods, so each process keeps them in memory (§9.1). A change
that could spoil a running posting waits for the same lock as the posting (§9.2).

### 9.1 The store

`BooksStore`, a singleton, keeps two parts per company. `ICompanyReader`, `IRateReader` and `IPeriodReader` answer
from it, whatever the caller's rights. `MayOpenAsync` alone asks for a right (§8.2). Each part has a version tag (spec
0013 §2), a value that every write of its rows changes.

| Part | Holds | Tag |
|---|---|---|
| books | the company, its sources, all currencies and pegs, all years and periods | `gl.books` |
| rates | standing rates of the last 400 days, and the last one before them per currency and source | `gl.rates` |

- **Fresh per request.** The first round trip of a request brings the tenant's tags (`IVersionTagSnapshots`),
  and a part is good while its tag is unchanged. A reader that is called before that makes the round trip itself.
- **Loading.** One load runs at a time per company and part. It is kept under the tag that its own batch
  read (`BatchOutcome.VersionTags`).
- **Two cache kinds** (spec 0037 Part V), `gl.books` and `gl.rates`, hold one part each. `CachedCompanies` (§13) is
  the limit of each.
- **Dates before the window** of 400 days cost one round trip.
- **Postings** depend on another tag, `gl.settings` (spec 0047 §6.4), which only `Company` and `Currency` bump
  here. So a new rate or a new year does not force a posting to be worked out again.

### 9.2 The lock

`GlFeature` declares the company's posting lock, `gl.posting`, with the message key `Gl_Lock_Posting` (spec
0037 §E.1). One transaction per company holds it at a time. These operations take it, and test their rules again
under it, with three attempts (spec 0037 §F.2):

- `close`, `open`, `replace`, `correct-peg`, and every delete of a rate, also with its currency;
- a save that holds an existing rate, that changes or removes a peg row, or that changes `Decimals`,
  `FunctionalCurrencyId` or `BooksStart`.

Two cases differ:

- **A save that only adds rates** takes no lock.
- **A delete** makes its tests only before the lock. When the rate comes into use after them, the foreign key
  stops the delete (`Fk.InUse`). It takes the lock for the sake of a running posting: no rate that the posting uses
  disappears between the comparison of `Guard` (§6.3) and the entries.

How the tests are made:

- **"Is it used"** is one seek on `gl.Entries`, by `ExchangeRateId` or `CurrencyId` (spec 0047 §5), and one on
  `gl.RateUses`.
- **A later `BooksStart`** looks for entries before the new day, loaded ones aside, before the lock. It also
  reads the last sequence of those days with `ILedgerReader.LastSequenceAsync`. Under the lock, `AssertUnmoved`
  proves that nothing was added there since (spec 0047 §11).

These are the targets for the store and the lock:

| What | Target, 95% of calls |
|---|---|
| 500 rates chosen by a warm reader | 1 ms |
| the same after a tag moved | one round trip, 50 ms |
| 100 rates saved | two round trips, 200 ms |
| the lock held to close twelve months | 50 ms |

## 10. Rights, routes and refusals

This section says who may call what, and lists the codes that this spec adds. A caller can also meet codes of
the platform, such as `Unique` (§3), `Fk.InUse` (§9.2) and `forbidden`, and the codes that a company's own
`IPeriodCheck` gives (§7.3).

| Resource | Rights |
|---|---|
| `gl.Company`, `gl.FiscalYear` | `Read`, `Save` |
| `gl.Currency` | `Read`, `Save`, `Delete`, `Activate` |
| `gl.ExchangeRate` | `Read`, `Save`, `Delete`, `AcceptUnlikely` |
| `gl.Period` | `Read`, `Close`, `Open` |

- **`contribution.Securables`** declares `AcceptUnlikely`.
- **A filter on `Close` or `Open`** limits the right to certain periods (§7.3).
- **`gl.RateUse` and `gl.PeriodEvent`** have no stack, that is, no operations of their own. The first is read with
  the rate, the second with the period. One `[TableWriter]` class writes each (spec 0037 §A.1).
- **Assistants (MCP)** have the rights of their user, within these limits:
  - They only read `gl.Company`, `gl.Currency` and `gl.FiscalYear` (`McpExposure.ReadOnly`). So `correct-peg` and
    `fiscal-years/add` are refused to them.
  - They may change exchange rates. `replace` is destructive, so it asks for a yes.
  - `close` and `open` are hidden from them.

These routes come beside the standard operations:

| Route | Right | Takes → answers |
|---|---|---|
| `company/books` | any member | → functional currency, `firstMonth`, `booksStart`; every currency's id, code, decimals, `isActive`, and rate of today's peg |
| `currencies/iso` | `gl.Currency/Save` | → the currencies of the ISO table that the company lacks: code, names, decimals |
| `exchange-rates/month` | `gl.ExchangeRate/Read` | `month` → per day and floating currency: source, own rate, `isFixed`, and the `RateChoice` that applies |
| `fiscal-years/add` | `gl.FiscalYear/Save` | `year` → the fiscal year |
| `periods/year` | `gl.Period/Read` | `fiscalYearId?` (default: of today) → all years; the posting `types` that the user may read; per period: last event, drafts, open for changes, `canClose`, `canOpen` (the right and its filter, and every refusal) |
| `periods/preview` | `gl.Period/Read` | `periodId`, `action`, `onlyThis` → the periods that would change, `leftOpen` and `stoppedAt` as below, `points` (only those of `IClosingPoints`), and `confirmations`: the items of the 409 that the action would give, with their keys; the unfinished documents are only there |
| `periods/{id}/close` | `gl.Period/Close` | `onlyThis` → `closed` (codes), `leftOpen` (codes of the earlier months that the user may not close), `stoppedAt` (`period`, `code`, `arguments`) |

The five reads, all but `fiscal-years/add` and `close`, have `Mutation = false` and `Idempotent = true`. So they
also answer in a read-only company.

How to read the table of codes:

- **422** is an error at the property. **409** is a warning that the user may confirm. None of these warnings asks for a
  value.
- **Several codes in one row** have their conditions and arguments in the same order, separated by semicolons.
- **No argument** names a record that the user may not read.

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Range` (the platform's) | 422 | a rate, or the rate of a peg, that is not above zero (§5.1); a `FirstMonth`, `Decimals` or `MaxRateAgeDays` outside its range | `property`, `minimum`, `maximum` |
| `Gl.Books.Fixed` | 422 | a fixed functional currency, first month or `Decimals` changes | `property`, `since` (`posting`, `year`, `rates`) |
| `Gl.Company.BooksStart` | 422 | an entry stands before the new day, or no year holds it | `earliest`, `latest` |
| `Gl.Company.ClosesPeriods` | 409 | a later `BooksStart` closes open periods | `booksStart`, `periods` |
| `Gl.Currencies.UnknownCode`, `.TooManyDecimals` | 422 | not in the ISO table; above the official number | `code`; `official` |
| `Gl.Currencies.IsFunctional` | 422 | the functional currency gets a peg or a rate, or is inactive | – |
| `Gl.Currencies.LimitsReversed` | 422 | `RefuseAbove` is below `WarnAbove` (§4) | `property` |
| `Gl.Currencies.ConfirmPeg` | 409 | any change of a peg (§4) | `currency`; per peg row: `from`, `previousRate` (empty: there was none), `rate` (empty: it floats from this day), `change` |
| `Gl.ExchangeRates.Pegged` | 422 | the currency is pegged on that day, or the rate is a peg's | `from`, `rate` |
| `Gl.ExchangeRates.SourceNotUsed`, `.TooFarAhead` | 422 | the company never names the source; the day is after `LatestDay` (§8.1) | `source`; `latestDay` |
| `Gl.ExchangeRates.LargeChange` | 409 | a large change that asks (§5.2) | per rate: `currency`, `date`, `rate`, `previousDate`, `previousRate`, `change` |
| `Gl.ExchangeRates.Unlikely` | 422 | a large change that is refused (§5.2) | the same, `limit`, `canAccept` |
| `Gl.ExchangeRates.Fixed` | 422 | a fixed rate, or its peg row, is edited or deleted | `date`, `rate`, `reason` (`used`, `replacement`) |
| `Gl.ExchangeRates.CannotReplace` | 422 | the rate cannot be replaced, or the peg cannot be corrected (§5.3) | `reason` (`notFixed`, `replaced`, `peg`, `notFound`), `successorId` of a replaced one |
| `Gl.Rates.Missing` | 422 | closing a document finds no rate (§6.1) | `currency`, `date`, `source`; the last is empty when the company has none on that day |
| `Gl.Rates.Stale` | 409 | closing a document uses an old rate | `currency`, `date`, `rateDate`, `rate`, `ageDays` |
| `Gl.FiscalYears.WrongYear` | 422 | the year exists, or breaks a rule of §7.2 | `allowed` |
| `Gl.Periods.NotEnded`, `.NothingToDo`, `.BeforeBooks` | 422 | the period is not over; nothing to close, or already open; it ends before `BooksStart` (§7.3) | `period`, `endDate`; `period`, `status`, and `by` and `at` of its last event; `booksStart` |
| `Gl.Periods.UnfinishedDocuments` | 409 | closing, when there are unfinished documents | `documents`, `hiddenCount`; per period: `drafts`, `open` |
| `Gl.Periods.Opening` | 409 | every opening | the same, `period`, `closedBy`, `closedAt`, `findings` |
| `Gl.PostingDate.Future`, `.BeforeDocument` | 422 | a day after `LatestDay`; a posting date before the document date (§8.1) | `date`, `latestDay`; `postingDate`, `documentDate` |
| `Gl.PostingDate.AuditorDate`, `.NoYear` | 422 | the day is not the year's last one; a fiscal year is missing (§8.1) | `lastDay`; `year` |
| `Gl.PostingDate.BeforeBooks` | 422 | the day is before `BooksStart`: the ledger always refuses it (§8.2), the reader only when the books start after `LatestDay` (§8.1) | `booksStart` |

The readers answer `Gl.Rates.*` and `Gl.PostingDate.*`, and the document raises them (spec 0049). Six codes have
their texts here. Those of the two codes of rates stand in the card "Before closing" (spec 0042 §5.1), in the error
summary and in the window of §11:

| Code | English | Arabic |
|---|---|---|
| `Gl.Currencies.ConfirmPeg` | The fixed rate of USD changes on 1 July 2026: 3.6725 becomes 3.6700 (−0.07%). Documents dated from that day on take the new rate. | يتغيّر السعر الثابت للعملة USD في 1 يوليو 2026: من 3.6725 إلى 3.6700 (−0.07%). تأخذ المستندات المؤرخة من ذلك اليوم فصاعدًا السعر الجديد. |
| the same, `previousRate` empty | USD gets a fixed rate from 1 July 2026: 3.6700. | يصبح للعملة USD سعر ثابت من 1 يوليو 2026: 3.6700. |
| the same, `rate` empty | USD has no fixed rate from 1 July 2026 on. Documents dated from that day on take the rate of the company's source. | لا سعر ثابتًا للعملة USD من 1 يوليو 2026 فصاعدًا. تأخذ المستندات المؤرخة من ذلك اليوم فصاعدًا سعر مصدر الشركة. |
| `Gl.Currencies.LimitsReversed` | This limit can't be lower than the limit "Ask when a rate changes by more than". | لا يجوز أن يكون هذا الحد أقل من حد «طلب التأكيد إذا تغيّر السعر بأكثر من». |
| `Gl.Rates.Missing` | No rate of JPY was entered for 22 December 2026 or any day before it. Source: Central Bank of the UAE. | لم يُدخل أي سعر للعملة JPY ليوم 22 ديسمبر 2026 ولا لأي يوم قبله. المصدر: مصرف الإمارات العربية المتحدة المركزي. |
| the same, `source` empty | The company has no source of exchange rates on 22 December 2026, so there is no rate of JPY. Add a source on the page Company. | ليس للشركة مصدر لأسعار الصرف في 22 ديسمبر 2026، لذا لا يوجد سعر للعملة JPY. أضف مصدرًا في صفحة الشركة. |
| `Gl.Rates.Stale` | The latest rate of EUR for 20 April 2026 is 39 days old: 4.1600 of 12 March 2026. | أحدث سعر للعملة EUR ليوم 20 أبريل 2026 مضى عليه 39 يومًا: 4.1600 بتاريخ 12 مارس 2026. |
| `Gl.PostingDate.Future` | Choose a day up to 2 January 2027. | اختر يومًا لا يتجاوز 2 يناير 2027. |
| `Gl.PostingDate.BeforeDocument` | The posting date is before the document date, 8 January 2027. Change one of the two dates. | تاريخ الترحيل يسبق تاريخ المستند، وهو 8 يناير 2027. غيّر أحد التاريخين. |

**The Arabic follows the gender of the reader** (spec 0037 Part W). Where a text tells the reader to do something, the
table gives the form for a man. The string pack holds the form for a woman beside it, such as «غيّري أحد التاريخين.»

## 11. Pages

Company and Currencies are settings. The other three are the work of every month: rates come in, and months are
closed.

| Page | Route | Section, order |
|---|---|---|
| Company | `/{t}/company` | `administration`, 26 |
| Currencies | `/{t}/currencies` | `administration`, 28 |
| Exchange rates | `/{t}/exchange-rates` | `financials`, 90 |
| Enter rates | `/{t}/exchange-rates/by-day` | `financials`, 91 |
| Months | `/{t}/months` | `financials`, 95 |

**On Company and Currencies,** a fixed field is read-only and says why: "Fixed: the books have entries.",
"Fixed: a fiscal year already exists." or "Fixed: an exchange rate already exists." The details extra `fixed`
(spec 0015 §5.3) names these fields and the fixed peg rows, each with its reason.

**Who changed what.** Every column that a user types on a company, a currency or an exchange rate is `[Tracked]`, and so
are the rows of pegs and rate sources (spec 0039 §6.1). The card Activity, last in the aside of these pages, shows the
changes (spec 0040).

**Company**

- The country is found by typing, as a time zone is (spec 0032 §4.2).
- The refusal of a `BooksStart` that no year holds links to Months.
- A card shows the set-up check (spec 0046 §11.2).

**Currencies**

- **The list** has the peg of today, or "Floats", beside code, name and limits.
- **A new currency:** the user finds its code by typing. The codes come from `currencies/iso`, which also proposes
  the names and decimals.
- **The page of a currency** shows no limits and no pegs for the functional one. While a currency is pegged, the page
  says of the limits: "They count once the currency floats." Any change of a peg asks (§4).
- **The two limits** are labelled "Ask when a rate changes by more than" «طلب التأكيد إذا تغيّر السعر بأكثر من» and
  "Refuse when it changes by more than" «رفض السعر إذا تغيّر بأكثر من». The refusal `Gl.Currencies.LimitsReversed`
  stands at the second and names the first.
- **Pegs and rate sources** are lists of `tm-dated-list` (spec 0039 §5). Its input `locked` gives the reason
  of a fixed peg row. **Correct** is in the menu of such a row, in view only, because it saves at once.

**Exchange rates**

- **The list** is newest first, without the replaced ones.
  - The filter **Replaced** lists the replacements: old rate, new rate, reason, user, time.
  - The filter **Accepted although unlikely** adds reason, user and time.
- **One exchange rate** is titled "EUR, 10 Mar 2026". It links to the rate it replaced and to its successor.
- **Its page also shows** the rate before it, and the change. These come from the details extra `previous`, and for a
  new rate from `exchange-rates/month`. A rate that was accepted although unlikely says by whom, when and why.
- **A fixed rate** offers **Replace**, and says why it is fixed: "Entries use this rate." or "It replaced
  another rate."
- **The tab Used by** lists the entries with their documents, and the results of §5.4. It reads `gl.LedgerLine` with
  `IsDraft = false`, under the user's right to entries (spec 0047 §12).
  - Standing entries (spec 0047 §1) come first, also those of documents that are open for changes. Below them, under
    "Taken back", come the reversed entries and their reversals. When 20 of 50 invoices at a wrong rate are worked out
    again and closed at the new one, the other 30 stand on top.
  - The column **Status** says what happened to an entry, in the words of spec 0051 §3.5. As there, an entry and its
    reversal in the same period are folded into one line.
  - Of what the user may not read, the tab says only: "Entries that you may not see use this rate."
- **A refused rate** asks a user with `AcceptUnlikely` for the reason, in the window of Replace too. Others read:
  "If the rate is right, ask a colleague who may accept unlikely rates to save it."
- **From a document:** one component shows `Gl.Rates.Missing` and `Gl.Rates.Stale` in the window of the platform (spec
  0037 §I.3), with the texts of §10. It is registered for both codes with `refusal: true`, and has links and no fields.
  So a missing rate stays a refusal, and an old one takes a plain yes.
  - It links to Enter rates at the month of the date, for a user who may save rates.
  - When the company has no source on that day, it links to the page Company instead, for a user who may save that page.
- **Excel** (spec 0019): a sheet without ids only adds rates. One with the ids of an export can change them.

**Enter rates** shows one month, with a row per day and a column for each active floating currency, by code. The
rates are typed or pasted from Excel, and one save takes them all.

```text
Exchange rates   [< March 2026 >]              [Cancel] [Save]
Day     | Source | EUR              | GBP            |
Tue 10  | cbuae  | 4.0500  -1.22% L | 4.7950  +0.31% |
Wed 11  | cbuae  | 10 Mar  4.0500   | 10 Mar  4.7950 |
```

- **A cell** shows its rate and the change from the previous one. `L` marks a fixed rate, and its cell offers
  Replace.
- **A day without a rate of its own** shows the one that applies, after the day it comes from.
- **An old rate** (§6.1) is marked: "A document of this day asks before it uses the rate."
- **A stored rate cannot be cleared here.** The cell offers **Open the rate**, where it is deleted or moved.
- **A pegged day** shows the rate of the peg, also when a rate of the source is stored for it. It takes no input,
  nor does a day after `LatestDay` (§8.1).
- **Errors** stand on their cells.
- **Typed rates are not lost by accident:** the arrows of the month ask first, as the page does when it is left
  (spec 0031 §11.3).
- **Below 992 px** the source stands above the days, unless it changes within the month. **Below 768 px** the page
  shows one currency at a time.
- **Empty:** "No floating currency."

**Months** shows one fiscal year, chosen in a menu of the years. A row per period has:

- its name ("November 2026", "Auditor's period of 2026"), code, dates and status;
- its last change, and its unfinished documents ("3 drafts, 1 open for changes");
- the button **Close** or **Open**.

The rules of the page:

- **Adding a year:** a button adds the one after the last (**Add 2028**), and the menu the one before the first
  (**Add 2025**). Both ask first, because a year is never deleted.
- **The periods of an earlier year** are added closed, and can be opened once the books start earlier (§3).
- **Unfinished documents** are counted in the period of their document date (§7.3), also when it is closed. The count
  links to the list across types (spec 0042 §10.2), filtered by the dates of the period and by the types that post
  entries.
  - For example:
    `/42/documents?tab=unfinished&f.DocumentDate=between:2026-03-01,2026-03-31&f.Type=in:gl.JournalVoucher,…`.
  - The types are `types` of `periods/year`. Without any, there is no link.
- **A row opens** to its events, each with what was shown. Documents that the user may not read are only counted
  there. The system user is named "Tellma" on this page and in its windows.
- **Close** opens one window: "Up to March 2026" (default) or "Only March 2026", and what §7.3 shows and asks. The
  choice is left out when no earlier month is open.
- **Months that stay open** because the user may not close them are named there: "January and February 2026 stay open.
  You may not close them." Without any earlier month that the user may close, the choice is left out too.
- **The auditor's period** stands last and closes alone. Its row says that its documents count in the last month
  too.
- **When a check stops a run,** or somebody else was faster, the page reads the year again. A window names the
  month and the reason, or who did it and when.
- **Buttons** that the user may not press, or that a rule or a check would refuse, are absent, not disabled,
  because they would repeat on every row.
- **Narrow screens:** the dates show from 1200 px, the code from 992 px. Below 768 px each period is a card, folded
  unless it can be closed. When two or more closed months stand before the first open one, they are one card, folded at
  first: "January to September 2026", with the number of months and of their unfinished documents.

## 12. Provisioning

The step `gl.books` (order 105) gives a new company its books, and gives every company the currencies that a
release adds. It runs in every environment.

Its `ContentKey` (spec 0037 §U.3) is a hash of `IBooksSeed.Currencies`, so it runs again when a release changes
them. It never changes a stored row.

1. **Currencies:** the functional one and the listed ones, with their pegs. A code that the table ever held,
   its history included, is not added again. So a currency that a user deleted does not come back.
2. **The company,** when there is none: its facts from `For(tenant)`, its legal names from
   `TenantSettings.Names`, and the fiscal years from the one of `BooksStart` to the one of today.

**The seed decides for good.** The first year fixes `FirstMonth`, and the first peg or rate fixes the functional
currency. A company that was created with a wrong value of either is created again, as it has no entries yet.

## 13. Options, telemetry, composition

| Option (`Tellma:Gl:Books`) | Default | Range | Meaning |
|---|---|---|---|
| `RateWindowDays` | 400 | 31 to 3,660 | the days of rates in memory |
| `CachedCompanies` | 100 | 1 to 10,000 | the companies in memory, about 1 MB each |

- **Counters,** meter `Tellma.Module.Gl`: `tellma.gl.books.loads` (`part`), `tellma.gl.rates.choices`
  (`outcome`, with `stale` as a value) and `tellma.gl.periods.changes` (`action`).
- **Logs** (Information, ids only): `RateReplaced`, `UnlikelyRateAccepted`, `PeriodClosed`, `PeriodOpened`,
  `FiscalYearAdded`.
- **`GlFeature`** registers the client event, the two cache kinds of §9.1, the 409 codes as confirmations, and the job
  `gl.fiscal-years` with the built-in schedule 100, `30 1 * * *`.
- **Startup check** `gl.books-seed`: exactly one `IBooksSeed`.

## 14. Testing

**Unit** (`test/module/gl/Tellma.Module.Gl.Tests/Books/`):

- **Examples.** Every row and example of §4, §5.2, §6.2 and §8.3, with those figures.
- **Rates.** The day a peg starts and ends; a source that changes on 1 July; ages of 30 and 31 days.
- **Unlikely rates.** Two rates of one currency in one save; a mistyped day, after which the next is saved; the dollar
  rate 3.7100 of 12 May 2027, which is not tested because it is the first one after the end of the peg. A change above
  `RefuseAbove` is refused when the last rate is 1 day, 30 days and 500 days old.
- **Above zero.** Of three rates in one save, 0 and −4.0500 are refused with `Range`, each at its own row.
- **Limits.** `RefuseAbove` 0.005 beside an empty `WarnAbove`, and `WarnAbove` 0.20 beside an empty `RefuseAbove`, are
  both `Gl.Currencies.LimitsReversed`.
- **Open months.** `OpenMonthsAsync` over a closed and two open months, across two years.
- **The latest day.** A document date, a posting date and a rate of tomorrow are accepted, and those of the day after
  tomorrow are refused. The day is that of the company: at 20:30 UTC on 1 January it is 2 January in Dubai, so 3 January
  is accepted there.
- **Years.** `FirstMonth` 1 and 4; a `BooksStart` in mid-month; the job 61 and 60 days before the last year ends.
- **Closing.** Across two years; `onlyThis`; the auditor's period left open; a month that somebody else closed
  first, with who and when.
- **Certain periods.** With `Close` filtered by `StartDate >= '2026-07-01'` and May to August open, closing up to August
  closes July and August. `leftOpen` names May and June, whose documents are not in the window.
- **Checks and points.** A check that refuses the third of five months, and one that refuses an opening. Points of
  two `IClosingPoints` over three months, one of them zero.

**Integration** (`Category=Integration`, SQL Server):

- **Rates.** §5.3's example; `replace` on the same day, on another, and of a successor; a successor deleted; a
  rate moved, and its day given to a new one, in one save; a deleted rate that a draft shows; an import.
- **A rate of an open document.** Its only invoice is opened for changes: the rate can be neither edited nor deleted.
- **The tab Used by** of a replaced rate, with four invoices. One was not worked out again, and stands on top, also
  while it is open for changes. The other three stand under "Taken back":
  - one worked out again and closed, and one canceled, both while their month was open: each folded into one line;
  - one worked out again and closed after its month was closed: not folded.
- **Pegs.** A peg row added, changed, emptied and removed, the first peg of a currency, and a correction from 3.6725 to
  3.6700: each asks. A save that touches no peg row does not. A currency deleted with its peg, and one whose peg is
  fixed. The riyals of §4 give AED 9,793,333.33 after a save and a read.
- **Pegs in use.** `correct-peg`, after which `as-of` the moment before shows the old figure. A peg from a past day
  over stored rates: they stay, and the next posting takes the peg.
- **`BooksStart` moves later,** from 1 January 2023 to 1 January 2026, over loaded entries. One question names the
  open periods before it, and they are closed. A new document of 20 June 2025 that adjusts a loaded one proposes
  1 January 2026.
- **The same move is stopped** by one entry that was not loaded, posted while the save waits for the lock.
- **`BooksStart` moves earlier,** back to 1 January 2023. The periods stay closed, and can then be opened (§3).
- **Rights and refusals.** Each row of §10 that no other test covers, with the texts that §10 gives; `close`,
  `open` and `AcceptUnlikely` without the right; `close` and `open` on a period outside the filter; what §10 says of
  assistants (MCP); the five reads in a read-only company.
- **An accepted rate** has its reason, and stands in the filter **Accepted although unlikely** with the user and the
  time.
- **Who did it.** One user closes March and opens it again alone. Two events name that user and the times.
- **Opening on the spot.** `MayOpenAsync` allows it to a user who may open March. It does not without the right, outside
  its filter, for a period before `BooksStart`, and when a check refuses. The warning of a check comes with the answer.
  `Open` leaves March open with one event that names the documents. When their closing fails, March stays closed. With a
  filter on `Open`, the answers for two closed periods differ.
- **Unfinished documents.** A new draft counts as a draft, and a document that was closed and opened again as open for
  changes. `hiddenCount`; 201 drafts in one month, of which 200 are listed and 201 counted. The preview has them in
  `confirmations`, and none in `points`.
- **Unfinished documents of a closed month.** March is closed. A draft of 28 March, and an invoice of 28 March that was
  posted on 1 April and is open for changes, stand under April when April is closed, and ask for the yes.
  - Left unfinished, they stand under May when May is closed. Once both are closed, May does not show them.
  - While April is open, closing only May does not show them.
  - The page Months counts them in March.
- **The yes.** `close` with the keys of the preview closes at once. After one more draft, the same keys bring the 409
  with the new figures. The warning of a check stands in the same 409, under its own code.
- **Points of a module.** A month that has them and no unfinished document is closed at the first request, and
  `Shown` has their keys and numbers. A user who may not open the report reads the number without a link. None come
  for `2026-A`, and none at an opening.
- **Races.** Closing March against 8 postings in March: each is committed first, or answered "closed". Editing,
  moving or deleting a rate while a posting uses it: the change is refused, or the posting works with what the
  change left. Of two parallel replacements, one succeeds.
- **Two hosts.** A rate saved through one is chosen by the next request on the other.
- **The daily job** loses its connection while it commits a year, once before and once after the database has saved it.
  It runs again and succeeds, and the year is there once.
- **Plans.** The readers' queries and "is it used" are index seeks, over 10 million entries.
- **Provisioning** twice gives one result. A second release of the seed adds GBP to an existing company, but not
  EUR, which its user deleted.

**Playwright** (four widths; English and Arabic; axe):

- paste a month of rates with a large and an unlikely one;
- close up to March while a draft and an open document are left in it, then open February;
- the count of March opens the list of its documents;
- a currency added in one tab is known in another.

## 15. Definition of done

- §3 to §13 implemented and documented, with English and Arabic strings, and pinned by §14 on Windows and
  Linux. The races run 50 times a night.
- **Acme** registers an `IBooksSeed` as in §2. Its sample `acme.Currency` has an address of its own (spec 0037
  Part S), because `gl.Currency` takes `currencies`.
- ARCHITECTURE.md names the books and their store.
- SQL statements that read entries land with spec 0047, and those that read documents with specs 0041 and 0049.

## Decisions record

1. **A used rate is replaced, and nothing is recomputed** — the linked row always explains a posted figure (§5.3).
2. **The document date picks the rate** — the event has one rate, whatever month its entries stand in (§6.1).
3. **Rates from before a peg ended do not count after it** — a missing rate is safer than a wrong one (§6.1).
4. **First month and functional currency stay as created** — every period and rate rests on them (§12).
5. **What is unfinished is a reminder, never a refusal** — its entries have a place in the next open month (§7.3).
6. **Points other than unfinished documents need no yes** — a list that is seldom empty would teach people to say yes
   unread (§7.3).
7. **Any change of a peg asks** — a limit would let the smallest slips through, which are the hardest to see (§4).
8. **One constant for the latest day** — a sale of tomorrow can be closed only when its delivery may have that day too
   (§8.1).

## Review flags

1. **Closing up to a month stops at a month that the user may not close** (§7.3). The months after it are closed, and
   the window names the ones that stay open.
