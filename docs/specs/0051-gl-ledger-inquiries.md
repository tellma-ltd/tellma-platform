# Spec: GL: Ledger inquiries

- **Author:** Ahmad Akra
- **Date:** 24 December 2026

**Status:** Proposed. Not implemented yet.

## Context

The ledger (spec 0047) holds every entry of a company. People and assistants ask it what happened, what is owed and
what was earned. They read it in one shape, the view `gl.LedgerLine` (spec 0047 §4), through one list and seven
reports. This spec describes these eight pages.

Four things make them harder than an ordinary report:

- A statement has a running balance, and may have a million lines.
- A corrected document leaves entries that take each other back.
- A reader may see only a part of the entries.
- A reader may want drafts beside the posted entries.

So the seven are coded reports: a C# method works out each of them (spec 0033 §11). They use what spec 0037 Part M
offers for a ledger, such as notices, folded rows, links and pages.

## Goals / Non-goals

**Goals**

- Every figure leads, click by click, to the document behind it.
- Two reports of the same documents agree.
- Line 500,000 of a statement comes as fast as line 50.
- A distribution adds reports of its own with a few lines.

**Non-goals (explicitly out of scope)**

- **Ageing and open invoices** — spec 0052.
- **Balance sheet, cash flows and other statements; consolidated figures; budgets.**
- **Printed reports** — spec 0036.

## 1. Placement and vocabulary

A distribution calls the contracts. The reports and the page of the list are in the module itself.

| Piece | Location |
|---|---|
| `ILedgerReports`, argument records, options | `Tellma.Module.Gl.Abstractions`, namespace `Tellma.Module.Gl.Inquiries` |
| The class `LedgerReports`, its SQL | `Tellma.Module.Gl`, the same namespace |
| The page Entries (§4) | `@tellma/module-gl/inquiries`, lazy |

In the C# blocks, names and shapes are normative. Documentation comments and cancellation tokens are left out.

| Word | Meaning |
|---|---|
| **pair** | A transaction and its reversal, both in one period: `IsCorrected` is true on both (spec 0047 §4). When they lie in two periods, they are no pair. |
| **replacement** | The transaction posted in place of a reversed one: `ReplacesId` is filled. |
| **column of a card** | The entry's column that the card's kind fills: `CardId`, `EmployeeId`, … (spec 0044 §6.1). |
| **draft entry** | An entry that Post would add (spec 0047 §3.3). For a posted document open for changes, these are reversals and replacements. |
| **closing entry** | An entry that moves the result of a year to equity. Its `Role` is `closing` (spec 0048 §3.2); a journal that "Closes the year" makes it (spec 0050 §5.4). |
| **balance-sheet side, income side** | The GL accounts of assets, liabilities and equity are the one side, those of income and expenses the other (spec 0046 §1). |

**Terms of other specs:** period, auditor's period and functional currency (spec 0043); card and record "0" (spec
0044); center and top center (spec 0045); detail, statement line and movement type (spec 0046); reversal, adjusted
document and generating document (spec 0047 §1, §8).

In the examples, Acme Trading keeps its books in AED, and its fiscal year is the calendar year. §3.3 says what a figure
in parentheses means.

The eight pages stand together in the section `financials` of the menu. Each has a right of its own:

| Page in `financials` | Order | Key | Securable to open it, action `Read` |
|---|---:|---|---|
| Entries | 60 | the list `/42/ledger-lines` (§4) | `gl.Entry` |
| Journal | 61 | `gl-journal` | `gl.JournalReport` |
| GL account statement | 62 | `gl-statement` | `gl.StatementReport` |
| Statement | 63 | `gl-card-statement` | `gl.CardStatementReport` |
| Trial balance | 64 | `gl-trial-balance` | `gl.TrialBalanceReport` |
| Income statement | 65 | `gl-income-statement` | `gl.IncomeStatementReport` |
| Exchange differences | 66 | `gl-exchange-differences` | `gl.ExchangeDifferencesReport` |
| Late entries | 67 | `gl-late-entries` | `gl.LateEntriesReport` |

A reader goes from a sum to its entries, and from an entry to its document. These are the main links between the pages:

```mermaid
flowchart LR
    TB["Trial balance"] -->|"earlier years"| IS["Income<br/>statement"]
    TB --> G["GL account<br/>statement"]
    IS --> G
    J["Journal"] --> G & C["Statement<br/>(of a card)"]
    X["Exchange<br/>differences"] --> E["Entries"]
    E --> G & C
    G <--> C
    G & C & E --> D["Document"]
    L["Late entries"] --> D
```

## 2. What a distribution writes

A distribution's own documents and kinds of card appear in the list and the seven reports without any code. It writes a
few lines only when it wants more.

**To change the stock reports,** it adds a column, leaves out a document type (§3.6) or adds a notice (§3.7):

```csharp
contribution.LedgerReports(reports => reports
    .Column(LedgerReport.Journal | LedgerReport.Statement, "InvoiceCard.Code", "Acme_Invoice", after: "Document")
    .LeaveOut<VanHire>(LedgerReport.IncomeStatement)   // the type of spec 0049 §2
    .Notice<FuelNotices>(LedgerReport.IncomeStatement));   // an ILedgerReportNotices: "A month of fuel is missing."
```

**For its own version of a report,** with its own right and place in the menu, it calls the method of the stock report
with options. Here Acme has a trial balance without van hires, to compare its months:

```csharp
[ApiRoute("acme-ledger-reports")]
public sealed class AcmeLedgerReports(ILedgerReports ledger)
{
    [ApiAction("trial-balance-without-van-hires", Resource = "acme.TrialBalanceWithoutVanHires", Action = "Read",
        Mutation = false, Idempotent = true, Long = true)]
    [CodedReport("acme-trial-balance-without-van-hires", "Acme_Report_TrialBalanceWithoutVanHires", ReportKind.List)]
    public Task<ReportResult> TrialBalanceWithoutVanHiresAsync(TrialBalanceArguments arguments) =>
        ledger.TrialBalanceAsync(arguments, new() { LeaveOut = [typeof(VanHire)] });
}
contribution.ApiService<AcmeLedgerReports>();   // in AcmeFeature
```

The client gives it a place in the menu:

```ts
export const trialBalanceWithoutVanHires = tmCodedReport('acme-trial-balance-without-van-hires',
  { section: 'financials', order: 69 });
```

**For a statement of its own,** it adds a method to the same class. `StatementOfAsync` brings the folding, the drafts,
the pages and the notices. Here the statement of a bank account has a column for the payment channel:

```csharp
// [ApiAction] as above
[CodedReport("acme-bank-statement", "Acme_Report_BankStatement", ReportKind.List, Paged = true)]
public Task<ReportResult> BankStatementAsync(BankStatementArguments a) => ledger.StatementOfAsync(
    new([new LedgerScope(CardId: a.BankAccount)], a.From, a.To, a.WithDrafts, a),
    new() { Columns = [new("PaymentChannel", After: "Document")] });
```

**For a statement in a tab** of a customer, it fills the place `tabs` of the customer's page (spec 0044 §13.3):

```ts
// declared with tmEntity('gl.Customer', { places: { tabs: () => import('./statement-tab') } })
@Component({ selector: 'acme-statement-tab', imports: [TmDetailsKit, TmReportHost], template: `
  <tm-details-tab id="statement" labelKey="Acme_Statement"><ng-template tmDetailsTabContent>
    <tm-report-host [report]="{ key: 'gl-card-statement' }" [parameters]="{ Card: details.id() }" />
  </ng-template></tm-details-tab>` })
export default class StatementTab { readonly details = injectTmDetails(); }
```

**Any other figures** come in one of two ways:

- **without code,** from a stored report or pivot over `gl.LedgerLine` (spec 0033);
- **with its own SQL,** from a coded report that applies the reader's right with `batch.Where<Entry>` (spec 0037 §M.4).

## 3. Rules of all reports

These rules hold for all seven reports, so that a date, a sign or a correction means the same in each. §5 to §9 say
only what is particular to one report.

### 3.1 Contracts

Each report is one action of the route `gl-reports`, and each action calls one method of `ILedgerReports`. A report of
a distribution calls the same methods, with options of its own:

```mermaid
flowchart TD
    B["LedgerReportsBuilder:<br/>columns, types, notices"] --> S["LedgerReports:<br/>the seven stock actions"]
    P["Page, export<br/>or assistant"] --> S
    P --> O["A distribution's<br/>own report"]
    S --> I["ILedgerReports: checks<br/>the right to entries"]
    O -->|"its own options"| I
    I --> L["The ledger"]
```

These are the contracts:

```csharp
[ApiRoute("gl-reports")]
public sealed class LedgerReports(ILedgerReports reports)   // one such action for each key of §1
{
    [ApiAction("card-statement", Resource = "gl.CardStatementReport", Action = "Read",
        Mutation = false, Idempotent = true, Long = true)]
    [CodedReport("gl-card-statement", "Gl_Report_CardStatement", ReportKind.List, Paged = true)]
    public Task<ReportResult> CardStatementAsync(CardStatementArguments arguments);
}

public interface ILedgerReports   // scoped; checks the right to entries (§3.2) in every method
{
    Task<ReportResult> JournalAsync(JournalArguments arguments, LedgerReportOptions? options = null);
    // the same for StatementAsync, CardStatementAsync, TrialBalanceAsync, IncomeStatementAsync,
    // ExchangeDifferencesAsync and LateEntriesAsync, each with its own record
    Task<ReportResult> StatementOfAsync(LedgerStatement statement, LedgerReportOptions? options = null);
}
public sealed record LedgerStatement(
    IReadOnlyList<LedgerScope> Scopes,   // spec 0047 §11; 1 to 1,000, all with the same details filled
    DateOnly? From, DateOnly? To, bool? WithDrafts, PagedReportArguments Arguments)
{
    public StatementMoney Money { get; init; } = StatementMoney.Original;   // Original, Functional (§6.1)
    public bool OnlyBalances { get; init; } = true;   // only the GL accounts of §6.3
}
public sealed record LedgerReportOptions
{
    public IReadOnlyList<Type> LeaveOut { get; init; } = [];          // document types
    public IReadOnlyList<LedgerColumn> Columns { get; init; } = [];   // on reports with a row for each entry
}
public sealed record LedgerColumn(string Path, string? LabelKey = null, string? After = null);   // of gl.LedgerLine
[Flags] public enum LedgerReport { Journal = 1, Statement = 2, CardStatement = 4, LateEntries = 8,
    TrialBalance = 16, IncomeStatement = 32, ExchangeDifferences = 64 }

public static FeatureContribution LedgerReports(this FeatureContribution contribution,
    Action<LedgerReportsBuilder> configure);
public sealed class LedgerReportsBuilder   // for the stock reports; the calls of several features add up
{
    public LedgerReportsBuilder Column(LedgerReport on, string path, string? labelKey = null, string? after = null);
    public LedgerReportsBuilder LeaveOut<TDocument>(LedgerReport from) where TDocument : PostingDocumentEntity;
    public LedgerReportsBuilder Notice<TNotices>(LedgerReport on) where TNotices : class, ILedgerReportNotices;
}
public interface ILedgerReportNotices   // scoped; called once for each run, on page 1
{
    Task<IReadOnlyList<ReportNotice>> GetAsync(DateOnly from, DateOnly to);   // the effective range
}
```

**Arguments and labels**

- **The argument records** have the parameters listed with each report, in that order. Those of a paged report derive
  from `PagedReportArguments` (spec 0037 §M.3).
- **Kinds.** The report Exchange differences is of the kind `Pivot`, the other six are of the kind `List`.
- **`StatementOfAsync`** echoes the parameters of the record `Arguments` in its result (spec 0033 §11.1). Those named
  `From`, `To` and `WithDrafts` get the defaults of §3.3 and §3.4.
- **Labels of parameters** have fixed keys, such as `Gl_ReportParameter_From`. So another report with one of these
  records has the same labels. The table below gives those that say more than the name.

| Parameter | Label | Choices, in the order of the values in §6 to §9 |
|---|---|---|
| `WithDrafts`, `WithAuditorPeriod`, `WithClosing` | "With drafts", "Auditor's period", "Closing entries" | "Yes", "No" |
| `NoMovementType` | "Only without a movement type" | "Yes", "No" |
| `Measure` | "Measure" | "Amount", "Quantity", "Second quantity" |
| `Money` | "Amounts in" | "Each currency", "Company's currency" |
| `Layout` | "Layout" | "By code", "By statement line" |
| `GroupBy` | "Group by" | "Statement line", "Line and movement", "Movement type" |
| `Compare` | "Compare with" | "None", "Period before", "Last year" |
| `By` | "By" | "Posting date", "Event date" |

**Settings of the stock reports, and options**

- **What `LedgerReportsBuilder` sets** holds for the seven stock actions only. A call of `ILedgerReports` takes what its
  `options` say, and nothing else.
- **A report that counts what the stock one leaves out** may add a notice of its own to the `Notices` of the result
  (spec 0037 §M.1).
- **A `Column`** also works for a column that a distribution added to `gl.Entry` and `gl.DraftEntry`.
- **The startup check `gl.ledger-reports`** refuses:
  - a `Column` on the trial balance, the income statement or the exchange differences, which have no row for each
    entry;
  - an unknown path or `after`;
  - a path that leaves the `[RelatedSelect]` columns of a record it passes (spec 0015 §9.4), because it would close the
    report to some readers.

### 3.2 Rights

A report asks for two rights. One opens the page, the other shows the figures in it:

| To | The user needs |
|---|---|
| open a report | `Read` on its securable (§1); without it: no menu item, no link, 403 |
| see figures in it | `Read` on `gl.Entry` (spec 0047 §12); without any grant 403 `forbidden`, "You may not see entries." |

- **Neither gives the other.** The menu follows the right to the report. The figures follow the right to entries alone:
  codes and names on an entry need no other right.
- **A link** that the reader may not follow is plain text.
- **A transaction** shows, as a head or a line of its own, only to whoever may see one of its entries. Its totals add
  up only those that the reader may see.

**A filtered right** shows a reader some of the entries, such as those of customers only (§7.1 has an example):

- The report always brings the notice `Report.FilteredRows` (§3.7), also when nothing was hidden. It never says how much
  was hidden.
- Debits and credits may then differ. The trial balance has a line for that (§7.1).

### 3.3 Dates, signs, texts and links

These rules say from which day a figure counts, how it is written, and where a click on it leads.

**Dates and balances**

- **Dates are posting dates,** and a range includes both `From` and `To`. When they are not given, `To` is today in the
  company's time zone, and `From` is the first day of the month of `To`.
- **On the balance-sheet side** a balance counts from the first entry.
- **On the income side** it counts from the first day of a fiscal year: the opening balance from the start of the year
  in which `From` lies, the closing balance from the start of the year in which `To` lies. So a closing balance depends
  on `To` alone.
- **A range over the start of a fiscal year** takes what the income side earned before that day out of its balances.
  The trial balance shows this in the column "To earlier years", a statement in the line "Moved to earlier years".
  §7.2 has an example.
- **The figures always add up:** Opening + Debits − Credits + To earlier years = Closing.

**Entries of the end of a year**

- **The auditor's period** counts on its day, the last of the fiscal year. `WithAuditorPeriod` = No leaves out only the
  auditor's periods whose day lies in the range. Earlier ones always count: in opening balances, and in the row of §7.2.
- **Closing entries** count in the trial balance, the journal and the statements. The income statement, the exchange
  differences and Late entries leave them out of every figure, because they move a result and earn none. Where a report
  has the parameter `WithClosing`, the reader may turn this around.
- **The statement of a card,** like one of `StatementOfAsync`, has neither parameter and always counts both (§6.3).

**Signs and texts**

- **Balances:** debit is positive, and credit stands in parentheses. So (210.00) is a credit balance of 210.00.
- **A reversal** stands in the debit or credit column of its original, in parentheses (`Negative`, spec 0037 §M.4). A
  debit of 1,050.00 that is taken back shows (1,050.00) under Debit.
- **An empty detail** reads "(None)".
- **Decimals** are those of the currency (spec 0043 §4). The choices Thousands and Millions of the page (spec 0037
  §M.4) never apply to quantities.

**The document of a row**

- **The document of an entry** is its adjusted document, the one whose entries it belongs to (spec 0047 §1). A row
  opens it at the line that the entry came from, `?line=3` (spec 0042 §9).
- **When another document generated the entry,** the row opens the adjusted document without a line. The column Entry
  names the other one, such as "by PI-0046".

**Columns that most reports share**

- **Entry** has the title of the transaction. For a journal that is the name of its category (spec 0050 §5.1).
- **Every title,** also that of a head (§4), comes from `ITransactionTitles` (spec 0049 §7). It is read once for a whole
  page, in the batch that reads its transactions.
- **`Details`** is one text column, such as "Label · 40 EA". It is in the reader's language, so the result is
  `Localized` (spec 0033 §9.1). It holds:
  - the filled details without a column of their own;
  - each quantity with its unit;
  - an amount in another currency that no column shows.
- **Center** stays empty on the balance-sheet side, which always has the top center (spec 0045 §3.2).

### 3.4 Drafts

Draft entries show what the books will hold once the unfinished documents are posted. Every report but Late entries can
show them, by the parameter `WithDrafts`: Yes or No, at first No.

**Never mixed in.** Nobody should take a draft for a posted entry:

- **The trial balance and the income statement** show them in columns of their own, Draft and With drafts. The pivot of
  exchange differences shows them under Drafts, beside Posted (§9.1).
- **Statements and the journal** show them, marked Draft, below the posted entries and their closing balance or sums.

**Which ones count** depends on the report:

| Kind | Reports | Draft entries that count, by posting date |
|---|---|---|
| Reports of balances | trial balance, statements | up to `To` |
| Reports of movements | journal, income statement, exchange differences | from `From` to `To` |

In a report of balances, draft entries on the income side from before the fiscal year of `To` count in the row of §7.2
only.

**How they are read and shown**

- **They are read** from the view, with `batch.Where<LedgerLine>(decision, alias)` (spec 0037 §M.4), never from the
  table of drafts. So a draft that lacks what the reader's filter reads is left out (spec 0047 §12).
- **A card that only Post opens,** such as the invoice card of a new invoice (spec 0047 §3.3), reads as on the tab
  Entries (spec 0049 §7): `IsOwnInvoice` shows the code of the draft document, `IsOwnPurchase` and `IsOwnSale` show
  "New".

**Unfinished drafts.** What the reports show of a draft depends on what it lacks:

| What is missing | What the reports show |
|---|---|
| an amount, the party or the currency of the draft | Nothing of the draft, not even its complete lines: it has no entries yet (spec 0049 §4.1). The notice on drafts says so (§3.7). |
| the GL account of an entry | No balance holds the entry. The trial balance shows it in the row "No GL account yet", which opens the list of these entries. |
| the exchange rate of an entry | The entry has no value yet (spec 0047 §3.3). Sums count it as 0. Its own row reads "No rate" as debit or credit. |

### 3.5 Corrections

When a document is corrected, the ledger keeps the original transaction and adds its reversal and a replacement. When
it is canceled, there is no replacement (spec 0047 §8). The column **Status** says which is which, in the same words
everywhere:

| Case | Status | Shown as |
|---|---|---|
| A pair | "Corrected"; "Canceled" when it has no replacement | One line at the place of the original, without debit and credit. It opens to both. §4 has the pair on two pages. |
| A reversal in a later period than its original | "Corrected on 1 April 2026" or "Canceled on …"; the reversal "Reverses 10 March 2026" | Two separate lines, each with its figures. |
| A replacement that was not taken back | "Correction of 10 March 2026" | An ordinary line. |
| Any of these, by a one-time correction (spec 0049 §9) | The words above, then "Program correction" | As above. |

**Example —** the invoice `INV-0023` of 10 March 2026 is corrected from 1,050 to 840 (spec 0047 §8.2). What the reader
sees depends on whether March is open at that time:

| Transaction | March is open | March is closed, April is open |
|---|---|---|
| The original, 1,050.00 | 10 March: "Corrected", one line for both halves, without figures | 10 March: "Corrected on 1 April 2026", 1,050.00 |
| Its reversal, (1,050.00) | in the same line | 1 April: "Reverses 10 March 2026", (1,050.00) |
| The replacement, 840.00 | 10 March: "Correction of 10 March 2026", 840.00 | 1 April: "Correction of 10 March 2026", 840.00 |

- **A replacement that was itself taken back** says only what happened to it last, such as "Corrected". So an invoice
  corrected three times in March has three lines "Corrected" and one "Correction of 10 March 2026".
- **The words are links** to the journal of that document (§5). Their days are posting dates.
- **An opened pair** says above each half who did it and when: "Posted, Farah, 10 Mar 2026, 16:02" and "Taken back,
  Farah, 14 Mar 2026, 09:05". In a statement these words stand on the two entries themselves, under Entry.
- **Folding changes no figure.** A pair has one posting date (spec 0047 §8.1), and its two entries add up to zero on the
  same side. So days, totals and running balance are the same, folded or not.
- **When the reader may see only one half of a pair,** it stands alone, with its figures and the word of the pair.
- **A page** that starts inside a pair, a transaction or a month repeats its header rows (spec 0037 §M.3).
- **An export never folds:** it writes the header of a pair without figures, then all its entries.

### 3.6 Leaving out a document type

A distribution may leave a document type out of a report, such as van hires out of the income statement (§2).

- **Whole transactions** are left out, posted and draft: those whose *adjusted* document (spec 0047 §1) has the type. So
  debits still equal credits.
- **This is not a right.** It holds for every reader of that report, and the other reports still show the entries to
  whoever may see them.
- **A row may open a statement with another figure,** because the statement counts these entries. That statement has no
  notice of it, only the rows that its reader may see.
- **The report says so,** also when there are no such entries: "Van hires are left out of this report."

### 3.7 Notices

A notice is a sentence above the result that says what the figures cover and what they do not (spec 0037 §M.1).

| Code | Tone | When | Text |
|---|---|---|---|
| `Report.FilteredRows` | info | the right to entries has a filter (spec 0037 §M.1) | "This report covers only the entries you may see." (§3.2) |
| `Gl.Reports.DraftsIncluded` (`count`, `at`) | info | drafts were asked for and there are some | "Includes 14 draft entries. …", in full below |
| `Gl.Reports.OlderDrafts` (`count`) | info | drafts were asked for in a report of movements, and some are dated before `From` | "2 older draft entries are not included." |
| `Gl.Reports.DraftsWithoutGLAccount` (`count`) | warning | drafts were asked for, and some have no GL account | "1 draft entry has no GL account yet." |
| `Gl.Reports.TypesLeftOut` (`types`) | info | a type is left out | "Van hires are left out of this report." (§3.6) |
| `Gl.Reports.OutOfBalance` (`amount`) | warning | the posted columns of an unfiltered trial balance do not add up to zero; also logged as an error | "Debits and credits differ by 0.02 AED. Tell your administrator." |

The notices of an `ILedgerReportNotices` (§2) come after all six of these, with the author's codes and texts.

- **`DraftsIncluded` in full:** "Includes 14 draft entries. The oldest was worked out on 31 March 2026, 17:40. A draft
  without its amounts has no entries yet and is not included."
- **The notices on drafts** count and date only draft entries that the reader may see and that the report does not leave
  out. `DraftsIncluded` and `DraftsWithoutGLAccount` lead to these entries in the list (§4).

### 3.8 Wrong arguments

A report that cannot use an argument refuses it and says which one. The answer is 422 at the parameter. The page shows
the text in place of the rows, under the label of the parameter (spec 0037 §M.5).

| Code | When | Text |
|---|---|---|
| `Gl.Reports.FromAfterTo` | `From` lies after `To` | "The first day lies after the last." |
| `Gl.Reports.TooManyMonths` | more than 12 months as columns; shown at Columns | "Choose at most 12 months, or show totals." |
| `Gl.Reports.NoStatement` | the card is the record "0" (spec 0044 §9) | "This card stands for nobody in particular." |
| `Gl.Reports.NotFound` | no such GL account, card, …; a `Dealer` not offered; a card that the reader may not read and that none of their entries names | "Not found." |

## 4. The list of entries

In the list a reader searches and filters single entries. `/42/ledger-lines` is the search page of `gl.LedgerLine`
(spec 0030) with a result region made for transactions.

```text
Entries  [Posted | Drafts | Both]                                                                   [Search…]  [Filters]
[Export]                                                                                         [Refresh]  1–50 / 3,746
  GL account                              Card                        Details                 Center      Debit   Credit
v 10 Mar 2026 · INV-0023 · Customer wallet                            Farah, 14 Mar 2026, 09:05            0.00
    …
v 10 Mar 2026 · INV-0023 · Sales invoice  Correction of 10 March 2026 Farah, 14 Mar 2026, 09:05          840.00
    …
v 10 Mar 2026 · RV-0007 · Receipt                                     Omar Haddad, 10 Mar 2026, 16:20  1,050.00
    Bank                                  Acme main bank                                               1,050.00
    Trade receivables                     Noor Stores                 INV-0023                                  1,050.00
> 10 Mar 2026 · INV-0023 · Sales invoice  Corrected                   Farah, 10 Mar 2026, 16:02
```

The picture shows the invoice of spec 0049 §5.4 after its correction. The last line is a pair (§3.5), folded.

**What it shows**

- **The columns** are the six of the picture; below 992 px the center stands in Details. Every other column stands in
  "All details" and in the export. The region is a component of its own (`search`, spec 0030 §2.5), so there is no
  choice of columns.
- **Heads.** The entries of one transaction stand under its head. It shows posting date, document, title (§3.3),
  status, who posted it and when, and total debits.
  - Draft entries have one head for each document that generates them, with the title of its part `main`.
  - When a filter hides some entries, "2 more entries" opens those that the reader may see.
- **Order:** newest posting date first, then the last posted first. There is no other order.
- **A pair cut by the end of a page** stands on both pages: on one in the place of its reversal, on the other in that of
  its original. Each time it is one line that opens to both. It has no figures, so nothing counts twice.

**Finding entries**

- **Tabs:** Posted, Drafts (`IsDraft = true`), Both (`IsDraft in (true, false)`). Posted names no `IsDraft`, so it reads
  one table (spec 0037 Part D). The page knows a draft by its negative id.
- **Filters:** date, GL account, card, center, item, document type and number, who posted; any other column in the
  advanced filter.
- **The filter Card** finds every entry that names the card in the column of its kind, on the income side too.

**From an entry**

- **A click** opens the document as in §3.3, at its tab Entries when no line is known.
- **The menu of an entry** has:
  - "All details", a drawer with every column;
  - "Statement of …" for its GL account, and for its card on that GL account;
  - "Open INV-0023".
- **Export** writes one row for each entry with all its columns.

**States** are those of spec 0030 §5.3, with these texts:

- Without entries it says "Entries appear here with the first document that is posted.", on the tab Drafts "There are no
  draft entries."
- A filtered right always brings the notice "This list holds only the entries you may see."

**Loading** takes two round trips: `ledger-lines/query` gives the entries, and `ledger-lines/transactions` their heads,
up to 200 in one call. An id without an entry that the reader may see is left out, as if it did not exist.

```csharp
[ApiAction("transactions", Action = "Read", Mutation = false, Idempotent = true)]
public Task<IReadOnlyList<LedgerHead>> TransactionsAsync(LedgerHeadsRequest request);

public sealed record LedgerHeadsRequest(IReadOnlyList<long> TransactionIds, IReadOnlyList<int> DraftDocumentIds);
public sealed record LedgerHead(long? TransactionId, int DocumentId, string Title, DateTimeOffset At, string? By,
    LedgerCounterpart? Counterpart, DateOnly? CorrectionOf,   // both filled: Counterpart gives the status (§3.5)
    bool ByProgram,   // "Program correction" (§3.5)
    decimal Debits, int EntryCount);   // of the entries they may see
public sealed record LedgerCounterpart(   // its reversal, or what it reverses
    long? Id,   // null when they may see none of its entries
    bool IsReversal, bool InOnePeriod, bool IsReplaced,   // InOnePeriod: the two are a pair
    DateOnly Date, DateTimeOffset At, string? By);
```

## 5. Journal

`gl-journal` lists whole transactions in the order of the books. It is paged, which means read page by page (§6.5). It
differs from the list of entries like this:

| | Entries (§4) | Journal |
|---|---|---|
| Shows | the entries that the filters let through | all entries of a range of dates, or of one document |
| Order | newest first | by posting date, then by order of posting |
| Totals | debits of each transaction | debits and credits of the whole range |

Its parameters and rules:

| Parameter | Type | At first |
|---|---|---|
| `From`, `To` | date | §3.3; empty when `Document` is given |
| `Document` | `core.Document` | empty |
| `WithDrafts` | Yes/No | No |

- **Rows:** a header without figures for each transaction, by posting date and order of posting, then its entries by
  `Ordinal`. Above them stand total debits and credits of the whole range.
- **Columns of a header:** Date, Document, Entry and Status. On the screen they stand only there, in one line across the
  table.
- **Columns of an entry:** GL account, Card, Details, Center, Currency and Amount (only on entries in another
  currency), Debit and Credit.
- **Drafts** stand last, in the same form, below the line "Drafts, not posted yet" with their own debits and credits.
- **With `Document`** it shows the entries that the document generated, and those that other documents generated under
  it, however many they are. The tab Entries of the document (spec 0049 §7) links here for readers with both rights of
  §3.2.
- **Links:** GL account and Card open their statements for the same dates and draft switch.
- **The cursor** says where the next page starts (§6.5). It holds posting date, transaction, last entry, whether that
  entry is in the reversal, and `@Last`, the highest entry id at the moment page 1 was read.

## 6. Statements

A statement shows what happened on one GL account or one card between two dates, with a running balance.

### 6.1 One form for all

A statement has one section for each currency, the functional one first, then by code. With `Money` = `Functional` it
has one section in all, and with a quantity one for each item and unit (§6.2). Each section reads:

```text
AED    Opening 0.00  +  Debits 840.00  −  Credits 1,050.00  =  Closing (210.00)

Date      Document  Entry            Status                       GL account            Debit   Credit     Balance
                    Opening balance                                                                           0.00
> 10 Mar  INV-0023  Sales invoice    Corrected                    Trade receivables                           0.00
  10 Mar  RV-0007   Receipt                                       Trade receivables            1,050.00 (1,050.00)
  10 Mar  INV-0023  Sales invoice    Correction of 10 March 2026  Trade receivables    840.00             (210.00)
  10 Mar  INV-0023  Customer wallet                               Trade receivables            (210.00)       0.00
  10 Mar  INV-0023  Customer wallet                               Customer wallets               210.00   (210.00)
                    Closing balance                                                                       (210.00)
  31 Mar  INV-0047  Sales invoice    Draft                        Trade receivables  2,100.00             1,890.00
                    With drafts                                                                           1,890.00
```

This is Noor Stores for March 2026, with drafts. It continues the example of spec 0049 §5.4:

- Noor Stores paid `INV-0023` in full, and the invoice was then lowered from 1,050 to 840. The 210 paid above it went to
  the customer's wallet. So the closing balance is (210.00), which Acme owes Noor Stores.
- `INV-0047` is a draft of 2,000 plus 5% VAT.

**What it contains**

- **The title** has the name and code of what was chosen, such as "Statement of Noor Stores (C0032)".
- **Rows** stand by posting date, then by order of posting; there is no other order. Which payment settled which invoice
  stands on the invoice card (spec 0052 §9.3).
- **Nothing in the range:** "No entries from 1 to 31 March 2026" stands between opening and closing balance.
- **A currency without entries** up to `To` has no section. When no currency has any, one section in the functional
  currency shows zeros.

**In which currency.** The parameter `Money` decides:

| `Money` | Sections | Figures |
|---|---|---|
| `Original` | one for each currency | Each currency in itself. A section in another currency has two more columns after Balance: Value and Value balance, in the functional currency. |
| `Functional` | one, with all entries | The book value of each entry. |

**A revaluation** changes only the value: in the section of its currency it shows 0.00, and its amount under Value.

**From one statement page to the other.** "GL account statement" and "Statement", which takes a card of any kind, each
offer the other under "More actions" (`related`, spec 0037 §M.2):

- What was chosen for the dates, GL account, card, currency, "Amounts in" and drafts goes along.
- The other page asks for its GL account or card when none was chosen.

### 6.2 The statement of a GL account

`gl-statement`, paged, shows the entries of one GL account. A row of the trial balance and a figure of the income
statement open it.

| Parameter | Type | At first |
|---|---|---|
| `GLAccount` | `gl.GLAccount`, required | – |
| `From`, `To` | date | §3.3 |
| `Card` | `gl.Card`, in the column of its kind | all |
| `Center` | the center and all below it | all |
| `WithDrafts` | Yes/No | No |
| `Measure` | `Value`, `ValueQuantity`, `ControlQuantity` | `Value` |
| `Item` | `gl.Item` | all |
| `MovementType` | the movement type and all below it | all |
| `NoMovementType` | Yes/No: only entries without a movement type | No |
| `Money`, `Currency` | choice; `gl.Currency` | `Functional`; all |
| `WithAuditorPeriod`, `WithClosing` | Yes/No | Yes |

- **Columns:** Date, Document, Entry, Status, Card, Details, Center, Debit, Credit, Balance.
- **With a quantity** as `Measure`, it has one section for each item and unit, by the item's code, then the unit's.
  Entries without an item come last, under "(None)"; entries without that quantity are left out. All figures are
  quantities, and `Money` changes nothing.
- **It equals the trial balance** to the last decimal, when both have the same documents (§3.6), dates, switches,
  measure and item.

### 6.3 The statement of a card

`gl-card-statement`, paged, shows what a customer, a supplier, a bank account, a till or any other card did. It serves
every kind of card, those of a distribution included, and reads the column of the card (§1).

| Parameter | Type | At first |
|---|---|---|
| `Card` | `gl.Card`, required; the picker offers inactive ones too | – |
| `From`, `To` | date | §3.3 |
| `Money` | choice | `Original` |
| `WithDrafts` | Yes/No | No |
| `Currency`, `GLAccount` | `gl.Currency`; `gl.GLAccount` | all; empty |

- **Without `GLAccount`** it covers all GL accounts on the balance-sheet side that keep a balance for each value of the
  detail (`SplitsBalance`, spec 0046 §5.4). They are the rows of the box "Balances" (spec 0044 §12), so its closing
  balances are the sums of that box, by currency.
- **With `GLAccount`** it covers that one alone, whichever it is, such as Sales for a sales card.
- **The auditor's period and closing entries** always count, as they do in the box "Balances". "About this report" (spec
  0034 §10.1) says so, for a reader who left them out of the GL account statement.
- **Columns:** Date, Document, Entry, Status, GL account, Details, Due date (not for a bank account or a till), Debit,
  Credit, Balance.

**Example, two currencies —** Gulf Paper LLC, March 2026. The company owed EUR 1,000 with a book value of AED 4,000, and
also AED 200. It pays the EUR with AED 4,060 (spec 0048 §7.6, example 2).

| Section | Opening | Debits | Credits | Closing |
|---|---:|---:|---:|---:|
| AED | (200.00) | 0.00 | 0.00 | (200.00) |
| EUR | (1,000.00) | 1,000.00 | 0.00 | 0.00 |
| EUR, value in AED | (4,000.00) | 4,000.00 | 0.00 | 0.00 |

The payment took AED 60 more than the book value. That is a loss on exchange. The entries of this loss do not name the
supplier (spec 0048 §7.5), so they stand in the report of §9.1 and not here.

### 6.4 Balances on the page of a card

In the box "Balances" (spec 0044 §13.2), **Open statement** on a row leads to the same figures, for whoever may open
the statement. The address carries the card, GL account, currency, dates and drafts of the row. A box with one date
sends only `To`:

`/42/reports/gl-card-statement?p.Card=1012&p.GLAccount=1010&p.Currency=1&p.To=2026-03-31&p.WithDrafts=true`

### 6.5 Pages and their SQL

A page of a statement must come equally fast wherever it lies. So the search for its rows starts after the last row of
the page before, and never counts from the top. Each page takes two round trips: the first finds the rows, the second
reads their columns.

```mermaid
sequenceDiagram
    participant P as Browser
    participant S as Server
    participant D as Database
    P->>S: Page 1
    S->>D: Highest entry id, sums, first rows
    S->>D: The columns of these rows, by id
    S-->>P: Totals, rows and a cursor
    P->>S: Page 2, with the cursor
    S->>D: Rows after the last, up to that id
    S->>D: The columns of these rows, by id
    S-->>P: Rows and the next cursor
```

This is how the first round trip finds the rows. `{readable e}` stands for the reader's right to the entry (spec 0037
§M.4), and `{ids}` for the GL accounts of the statement:

```sql
-- a card in one currency, after the last row (@Date, @Id) of the page before; on page 1 @Date = @From, @Id = 0
INSERT INTO @Page SELECT TOP (@Take - @Found) e.[Id], e.[PostingDate], e.[SignedAmount], e.[SignedValue]
FROM [gl].[Entries] AS e JOIN [gl].[Transactions] AS t ON t.[Id] = e.[TransactionId]
WHERE {readable e} AND e.[CardId] = @Card AND e.[CurrencyId] = @Currency AND e.[GLAccountId] IN ({ids})
  AND e.[PostingDate] BETWEEN @Date AND @To AND (e.[PostingDate] > @Date OR e.[Id] > @Id) AND e.[Id] <= @Last
  AND NOT EXISTS (SELECT 1 FROM [gl].[Transactions] AS o   -- a reversal folded into an original that the reader sees
    JOIN [gl].[Entries] AS m ON m.[TransactionId] = o.[Id] AND m.[Ordinal] = e.[Ordinal]
    WHERE o.[Id] = t.[ReversesId] AND o.[PeriodId] = t.[PeriodId] AND {readable m})
ORDER BY e.[PostingDate], e.[Id];
```

**The first round trip**

- **The order is that of the index,** such as `(CardId, PostingDate)`, which ends with the entry's id. Ids follow the
  order of posting (spec 0047 §6.3). So a page is one seek and a few reads for each of its rows, wherever it lies.
- **On page 1** the batch first reads `@Last`, the highest entry id, and the sums of each section, from the index
  alone.
- **Sections.** A loop in T-SQL takes one section after the other until the page is full.

**The second round trip**

- **It reads the columns,** those of §2 included, by id through the stack of `gl.LedgerLine`.
- **It folds an original** only when the reader may see the mirror entry in its reversal, and that entry has an id up to
  `@Last`. The index `UX_Transactions (ReversesId)` finds the reversal.
- **Corrected or canceled.** `IX_Transactions (GeneratingDocumentId)` says whether a replacement exists.

**From page to page**

- **The cursor** carries the sections still to come, date, id, balance and `@Last`. So an entry posted while someone
  scrolls changes no total and no balance.
- **Drafts** follow the closing row, by date and id, as they stand at that moment.

**What costs more.** Looking for one currency, GL account, center or movement type passes over other entries inside
the index. A column outside it, such as `Item` or one that a right reads, costs one more read for each of these entries
(§12).

## 7. Trial balance

The trial balance lists the balances of all GL accounts and what moved them between two dates. When the books are
right, its total is zero.

### 7.1 Parameters and columns

`gl-trial-balance` has one page, of at most 10,000 rows.

| Parameter | Type | At first |
|---|---|---|
| `From`, `To` | date | §3.3 |
| `Layout` | `List`: by code; `Tree`: the tree of statement lines, with their GL accounts folded below them | `List` |
| `Columns` | `Totals`, `Months` | `Totals` |
| `Measure` | `Value`, `ValueQuantity`, `ControlQuantity` | `Value` |
| `WithAuditorPeriod`, `WithDrafts` | Yes/No | Yes; No |

**Columns**

- **`Totals`:** Opening, Debits, Credits, Closing. "To earlier years" (§3.3) stands before Closing when a fiscal year
  starts inside the range.
- **`Months`:** Opening, the net movement of each month within the range, Closing. After the last month of a year stand
  the auditor's period, `2026-A`, and "To earlier years".
- **With drafts** both end with the columns Draft and With drafts, for the whole range.

**Rows**

- **A row opens** the statement of its GL account with the same dates, measure, item and switches.
- **Rows of zeros.** A row is left out when all its figures, and those of every row below it in the tree, are zero.
- **The last row** is the total.
- **A balance on the unusual side,** such as a customer's credit on Trade receivables, stays on its own GL account, in a
  `Tree` too. Only a balance sheet shows it on another line (spec 0046 §3.1). So each row equals its statement, when
  both count the same documents (§3.6).

**Example —** Acme Trading, March 2026, with drafts. The books start on 1 January 2026.

| GL account | Opening | Debits | Credits | Closing | Draft | With drafts |
|---|---:|---:|---:|---:|---:|---:|
| Bank | 20,000.00 | 1,050.00 | 7,160.00 | 13,890.00 | | 13,890.00 |
| Trade receivables | 0.00 | 840.00 | 840.00 | 0.00 | 2,100.00 | 2,100.00 |
| Trade payables | (4,200.00) | 4,000.00 | | (200.00) | | (200.00) |
| VAT payable | 0.00 | | 40.00 | (40.00) | (100.00) | (140.00) |
| Customer wallets | 0.00 | | 210.00 | (210.00) | | (210.00) |
| Share capital | (10,000.00) | | | (10,000.00) | | (10,000.00) |
| Sales | (12,000.00) | | 800.00 | (12,800.00) | (2,000.00) | (14,800.00) |
| Office rent | 6,200.00 | 3,100.00 | | 9,300.00 | | 9,300.00 |
| Exchange losses | 0.00 | 60.00 | | 60.00 | | 60.00 |
| **Total** | **0.00** | **9,050.00** | **9,050.00** | **0.00** | **0.00** | **0.00** |

Trade receivables and Customer wallets are the statement of §6.1, split by GL account. Trade payables and Exchange
losses are the payment of §6.3.

**Under a filtered right** the rows that the reader sees may not add up to zero. The row "Entries you may not see", in
Arabic «قيود لا يمكنك الاطلاع عليها», then stands before the total, so that the report balances:

- **What it holds:** in each column, what the rows above lack. Debits and Credits share one difference, which stands on
  the smaller side.
- **It is worked out from these columns.** No hidden entry is read, and the row opens nothing.
- **For a quantity** there is no such row, as there is no total.

**The same for Omar Haddad,** who may read only the entries of customers (spec 0047 §12):

| GL account | Opening | Debits | Credits | Closing | Draft | With drafts |
|---|---:|---:|---:|---:|---:|---:|
| Trade receivables | 0.00 | 840.00 | 840.00 | 0.00 | 2,100.00 | 2,100.00 |
| Customer wallets | 0.00 | | 210.00 | (210.00) | | (210.00) |
| Entries you may not see | 0.00 | 210.00 | | 210.00 | (2,100.00) | (1,890.00) |
| **Total** | **0.00** | **1,050.00** | **1,050.00** | **0.00** | **0.00** | **0.00** |

**What it does not offer**

- **No choice of a center.** The balance sheet stands on the top center (spec 0045 §3.2), so a part of the company does
  not balance.
- **No comparison.** `Months` puts up to 12 months side by side.

### 7.2 Earlier years, not closed

The income side starts at zero each year (§3.3). What it earned before must stand somewhere, or the total would not be
zero. So one computed row under equity holds what the income side earned in earlier years, as far as no closing entry
has moved it. The row is called "Earlier years, not closed", in Arabic «سنوات سابقة لم تُقفل».

The diagram shows where an entry on the income side counts, by its posting date:

```mermaid
flowchart TD
    A["Before the fiscal<br/>year of From"] --> R["The row: Earlier<br/>years, not closed"]
    B["In the fiscal year of<br/>From, before From"] --> O["Opening"]
    C["Between From<br/>and To"] --> M["Debits, Credits"]
    O --> Y{"In the fiscal<br/>year of To?"}
    M --> Y
    Y -->|"no: moved under<br/>To earlier years"| R
    Y -->|"yes"| K["Closing of its<br/>GL account"]
```

What was earned before the fiscal year of `From` is the opening balance of the row. What moves into it within the range
stands under "To earlier years".

The examples count no drafts. They assume that nothing is posted but the entries of §7.1.

**Example, the first day of a year —** 1 January 2027. Sales, Office rent and Exchange losses open at zero, and the row
reads (3,440.00), a profit of 12,800.00 − 9,300.00 − 60.00. After the closing entries of 2026, equity holds this amount,
and the row is left out.

**Example, a range over two years —** 1 October 2026 to 31 March 2027:

| Row | Opening | To earlier years | Closing |
|---|---:|---:|---:|
| Sales | (12,800.00) | 12,800.00 | 0.00 |
| Office rent | 9,300.00 | (9,300.00) | 0.00 |
| Exchange losses | 60.00 | (60.00) | 0.00 |
| Earlier years, not closed | 0.00 | (3,440.00) | (3,440.00) |

**The row opens** `gl-income-statement`, from the day of the first entry that the trial balance counts to the last day
before the fiscal year of `To`. With drafts, that first entry may be a draft entry.

- **The link passes** `WithDrafts` as on the trial balance, and always Yes for `WithAuditorPeriod` and `WithClosing`.
- **The result there equals the row's closing balance,** posted and with drafts, where a profit is a credit. There are
  two exceptions:
  - One of the two reports leaves out a document type that the other counts (§3.6).
  - The trial balance leaves out an auditor's period of an earlier year, with the closing entries in it. This happens
    with `WithAuditorPeriod` = No and a range that holds the last day of that year (§3.3).

**Example of the second exception —** `2026-A` holds an audit expense of 400.00 as well, and 2026 is not closed. The
trial balance has `WithAuditorPeriod` = No:

| Range of the trial balance | The row, closing | Profit in the income statement that it opens |
|---|---:|---:|
| 1 to 31 March 2027 | (3,040.00) | 3,040.00 |
| 1 October 2026 to 31 March 2027 | (3,440.00) | 3,040.00 |

### 7.3 Quantities

With `ValueQuantity` or `ControlQuantity` as `Measure`, the trial balance says how much came in, went out and is left.

- **The rows** are the GL accounts whose entries carry the quantity, one for each item and unit, in the order of §6.2
  and in the same columns.
- **The income side** shows too, such as Sales by item.
- **GL accounts of the section `Statistical`** (spec 0046 §3.1) show here only.
- **There is no total,** because units differ.
- **What went out** stands under Credits. What a reversal took back stands there too, in parentheses.

**Example —** 200 prepaid postage labels were bought, and 40 of them used:

| GL account | Item | Unit | Opening | Debits | Credits | Closing |
|---|---|---|---:|---:|---:|---:|
| Prepaid postage | Label | EA | 0 | 200 | 40 | 160 |

### 7.4 SQL

- **One statement** over `IX_Entries (GLAccountId, PostingDate)`, grouped by GL account, and by period for `Months`.
  Drafts add one statement (§3.4).
- **Names, codes and the tree** come from `IChart` in memory (spec 0046 §10).
- **For quantities** it scans `gl.Entries`.

## 8. Income statement

`gl-income-statement`, one page, shows income, expenses and the profit or loss between two dates, beside another range
if asked.

| Parameter | Type | At first |
|---|---|---|
| `From`, `To` | date | §3.3 |
| `GroupBy` | `StatementLine`: a line opens to its GL accounts; `LineAndMovement`: these open to their movement types; `Movement`: movement types in place of lines | `StatementLine` |
| `Compare` | `None`, `PreviousPeriod`, `LastYear` | `None` |
| `Center` | the center and all below it | all |
| `WithAuditorPeriod`, `WithClosing`, `WithDrafts` | Yes/No | Yes; No; No |

**Rows and signs**

- **Rows:** Income, Expenses, then **Profit** or **Loss** = income − expenses. Each statement line is a subtotal,
  folded at first.
- **Signs:** income is positive on the credit side, an expense on the debit side. An amount on the other side stands in
  parentheses, and so does a loss.
- **Rows of zeros.** A statement line, GL account or movement type at zero is left out as in §7.1. A figure under
  Compared or in a column of drafts keeps the row. Income, Expenses and the result stay, also at 0.00, as long as one
  of these rows does.

**Comparison.** What stands beside the range depends on whether it is made of whole months:

| Range | `PreviousPeriod` | `LastYear` |
|---|---|---|
| Whole months | as many months before `From` | the same months a year earlier |
| Any other | as many days before `From` | the same dates a year earlier, 29 February as 28 |

So March 2026 stands beside February 2026 or March 2025, and 10 to 19 March beside 28 February to 9 March or beside 10
to 19 March 2025.

- **Columns:** Compared, Change, Change %. The percentage is empty when the compared figure is zero or in parentheses.
- **The auditor's period** counts in both ranges or in neither. Drafts count in none of the three columns.

**Example —** March 2026 beside February, by `PreviousPeriod`:

| | March 2026 | February 2026 | Change | Change % |
|---|---:|---:|---:|---:|
| **Income** | 800.00 | 6,000.00 | (5,200.00) | (86.7) |
| Revenue › Sales | 800.00 | 6,000.00 | (5,200.00) | (86.7) |
| **Expenses** | 3,160.00 | 3,100.00 | 60.00 | 1.9 |
| Occupancy › Office rent | 3,100.00 | 3,100.00 | 0.00 | 0.0 |
| Finance costs › Exchange losses | 60.00 | 0.00 | 60.00 | |
| **Loss / Profit** | (2,360.00) | 2,900.00 | (5,260.00) | (181.4) |

With `Movement`, the expenses read Administration 3,100.00 and (None) 60.00. For the range from 1 January to 31 March
2026 the profit is 3,440.00.

**How it fits the other reports**

- **A figure of a GL account opens** its statement (§6.2) with the same dates, center, switches and movement type;
  "(None)" sends `NoMovementType` = Yes.
- **It equals a trial balance of the same documents.** From the first day of a year that is not closed, the profit is
  the sum of all income-side closing balances with the opposite sign. In §7.1 these add up to (3,440.00).
- **The results of the lowest centers** add up to that of the company. A stored pivot over `gl.LedgerLine` (spec 0033)
  puts them side by side, with `Role != 'closing'` in its filter.
- **Months** stand side by side in the trial balance (§7.1).

**SQL:** one seek for each income-side GL account and date range in `IX_Entries (GLAccountId, PostingDate)`. A second
statement finds the closing entries, all in auditor's periods, and takes them off.

## 9. Exchange differences and late entries

These two reports explain figures of the income statement: what currency exchange has cost, and which months hold the
income and expenses of another one.

### 9.1 Exchange differences

`gl-exchange-differences` splits the cost of currency exchange by kind (spec 0048 §7.1), and by the bank or money
changer that took it.

| Parameter | Type | At first |
|---|---|---|
| `From`, `To` | date | §3.3 |
| `Dealer` | `gl.Card`; the picker offers bank accounts, and other parties whose type has `IsDealer` (spec 0044 §8.5) | all |
| `WithDrafts` | Yes/No | No |

**Example —** March 2026. The bank took AED 4,060 for EUR 1,000 (§6.3): 50 is the move of the rate, 10 the bank's part.

| Kind | Dealer | Gains | Losses | Net | Entries |
|---|---|---:|---:|---:|---:|
| Exchange variance, dealer's part | | | 10.00 | (10.00) | 1 |
| | Acme main bank | | 10.00 | (10.00) | 1 |
| Exchange variance, rate's move | (None) | | 50.00 | (50.00) | 1 |
| **Total** | | | **60.00** | **(60.00)** | **2** |

**Its form**

- **A pivot** over `gl.LedgerLine`, built in code and run with `IReportResults.RunAsync` (spec 0033 §11.3). Its rows are
  the `ExchangeKind`s, and below each the dealers.
- **Its measures** are Gains, Losses, Net and number of entries. With drafts they stand once under Posted and once under
  Drafts.
- **In a narrow window** the measures scroll sideways, and the names stay in view (spec 0034 §6.2).
- **A cell opens** the list of its entries (spec 0033 §9.4).

**What it reads**

- **Entries with an `ExchangeKind`,** by an index of their own (spec 0047 §5).
- **Entries without a kind** on the GL accounts of `gl.exchange-gain` and `gl.exchange-loss`, such as a loss that a
  journal moves from one GL account to another (spec 0048 §7.4). They stand under the kind "(None)".
- **So its net** is that of these GL accounts in the income statement, a loss in parentheses.
- **Dealers** stand only on the dealer's part, `DealersPart` (spec 0048 §7.5). "(None)" there is cash changed at someone
  unnamed, or a journal whose line names no card.

**Open balances in other currencies** stand in the statements, with their book value (§6.1). No report values them at
the rate of another day.

### 9.2 Late entries

`gl-late-entries`, paged, lists transactions whose event lies in another month than their posting. So a reader sees by
how much a month earned more or less than its books say.

| Parameter | Type | At first |
|---|---|---|
| `From`, `To` | date | §3.3 |
| `By` | `PostingDate`: posted in the range for another month; `EventDate`: belongs to the range, posted in another month | `PostingDate` |

**Example —** April 2026, after March was closed. `VH-0010`, a van hire of 400.00 on 30 March, is posted on 1 April. It
stands under March 2026, "1 transaction", with an effect on profit of (400.00).

- **Rows:** a subtotal for each month in which the events lie, below it the transactions by posting date, and folded
  below each its entries. The subtotal covers the whole month, on whichever page it stands.
- **Columns:** Belongs to, Posted on, Entry, Status, Debit, Credit, Effect on profit, Event date, Posted by. Effect on
  profit = income-side credits − debits.
- **Belongs to, Entry and Status** say something else on each kind of row. Their headers name what stands on a
  transaction and what stands on an entry, such as "Status, details":
  - on a month its name and how many transactions;
  - on a transaction its document, title and status;
  - on an entry its GL account, card and details.
- **A correction** has two lines. A March invoice of 1,000 corrected to 800 in April gives (1,000.00) and 800.00, so
  March earned 200.00 less than its books say.
- **Months** are Gregorian. The auditor's period counts as the last month of its year.

**SQL:** a scan of the index `UX_Transactions (Sequence)`, 2.5 million narrow rows with both dates, finds the
transactions. Seeks in `IX_Entries (TransactionId, Ordinal)` then read their entries without the closing ones, and the
reader's filter decides which remain.

## 10. The pages

The page of a report, its table and its states are those of specs 0034 and 0037 Part M, on a dashboard too. Above its
table the trial balance shows:

```text
Trial balance                                                       [Full v] [Refresh] [Export] [...]
From [1 Mar 2026]  To [31 Mar 2026]  Layout [By code]  Columns [Totals]  Measure [Amount]
Auditor's period [Yes]  With drafts [Yes]  [Reset]
(i) Includes 3 draft entries. The oldest was worked out on 31 March 2026, 17:40.
    A draft without its amounts has no entries yet and is not included.
```

**Without a row** a report has no total and shows "No data for these parameters" (spec 0034 §3.3). The paged reports
say it in a line of the table instead:

- the statements and the journal: "No entries from 1 to 31 March 2026" (§6.1);
- Late entries: "Nothing was posted for another month in these days."

**Folded rows** are buttons with `aria-expanded`:

- Enter and Space open them, Left closes, Right opens (mirrored in Arabic).
- For parentheses a screen reader hears "credit" in a balance, and "minus" in a debit or credit column.

**Below 768 px** each row is a block of two lines (`Narrow`, spec 0037 §M.2). It opens to its other columns, and then to
the rows folded under it. The totals above the rows stand one below the other. Exchange differences scroll sideways
instead (§9.1).

| Below 768 px | First line | Second line |
|---|---|---|
| Statements | date, document; balance | entry, status; amount |
| Journal: a header | date, document | entry, status |
| Entries: a head | document, entry; total debits | date, status |
| Journal, Entries: an entry | GL account; amount | card; on Entries also details |
| Late entries | belongs to, event date; effect on profit | status or details; amount |
| Trial balance, income statement | name; closing balance or amount, without drafts | in quantities the item and unit |

An amount has "Dr" or "Cr" behind it. In Late entries, a month and a transaction show both a debit and a credit.

## 11. Assistants

An assistant reads the same reports under the same rights. `tellma_describe` lists the seven actions of `gl-reports`,
and `tellma_action` runs one (spec 0037 Part M):

```json
{ "entity": "gl-reports", "action": "card-statement", "input": { "card": 1012, "to": "2026-03-31", "pageSize": 100 } }
```

- **Descriptions** say when to use a report: "What a customer, supplier, bank account or till did between two dates,
  with a running balance. For a balance alone use card-balances/get."
- **The description of `WithDrafts`** says: "Drafts are not in the books. Say so when you give a figure with them."
- **Long reports.** An answer holds as many rows as fit, and ends with the way to read on (spec 0037 §M.5):
  - In a paged report `nextCursor` goes back as `cursor`.
  - In the trial balance, the income statement and the exchange differences the same call goes on with `skip`, beside
    `input`. The total of the trial balance is in the last answer.
- **All other questions** go to `tellma_query` and `tellma_aggregate` over `gl.LedgerLine`, under the same right.

## 12. Options, telemetry, composition

- **Composition.** `GlFeature` contributes the seven actions, their securables, `ILedgerReports` and the page. There are
  no options.
- **Telemetry.** The metrics are those of coded reports (spec 0033 §14). `LedgerReportEvents.OutOfBalance` (error) is
  logged with the notice of §3.7. It holds no name and no figure.
- **Locks.** Reports take no lock and never wait for a posting.

**Performance,** with 10 million entries in 2.5 million transactions over five years, warm caches. Where a row names
several cases, the targets stand in the same order:

| Operation | Round trips | Target, p95 |
|---|---:|---:|
| Statement, first page, 100,000 or 1 million entries up to `To`; later pages | 2 | 150 ms; 600 ms; 150 ms |
| Statement, first page, when a filter leaves 10 of 1 million entries: by a column in the index; by any other | 2 | 600 ms; 5 s |
| Journal, first page of a month (170,000 entries) or a year (2 million); later pages | 2 | 300 ms; 1.5 s; 150 ms |
| Trial balance: value, totals or months; quantity | 1 | 3 s; 6 s |
| Income statement of a year, with last year | 1 | 1.5 s |
| Exchange differences of a year | 1 | 300 ms |
| Late entries of a month, any page | 2 | 500 ms |
| Entries, 50 on a page, newest or of one card | 2 | 200 ms |
| Export of 100,000 lines of a statement | 200 | 20 s |

- **The totals of the journal** take one seek for each GL account in `IX_Entries (GLAccountId, PostingDate)`.
- **A filtered right** on a column outside the index reads the entries themselves: a trial balance may take 10 s.
- **A type left out** costs one more statement. It adds up the entries of that type, by `UX_Documents_Type_Code` and
  `IX_Transactions (AdjustedDocumentId)`, and the report subtracts these sums.

## 13. Testing

**Figures,** on the ledger of the examples. The labels of §7.3 and `VH-0010` of §9.2 are posted in April 2026.

- **Trial balance.** It gives the figures of §7.1, by months too.
- **Statement of Noor Stores.** It gives the figures of §6.1, also with 2 rows on a page. With `GLAccount` = Trade
  receivables it has debits and credits of 840.00 and closes at 0.00.
- **The box "Balances"** of spec 0044 equals the statement for each kind of card.
- **Statement in two currencies.** It gives the figures of §6.3. A revaluation of 30.00 shows under Value only.
- **A card on an income-side entry.** The filter Card of the list finds the 10.00 on Exchange losses that names Acme
  main bank; the bank's statement does not.
- **Earlier years.** Without the postings of April 2026, the figures are those of §7.2. After the closing entries the
  income statement of 2026, and `LastYear` in 2027, still give 3,440.00. The trial balance of 1 January 2027 then adds
  up to zero without the row.
- **Loaded years.** With entries of source `Load` (spec 0047 §9) of 2023 to 2025, before `BooksStart`, the row of §7.2
  and what it opens agree.
- **Auditor's period,** with an audit expense of 400.00 in `2026-A`:
  - A trial balance of March 2027 is the same with `WithAuditorPeriod` Yes and No.
  - Without the postings of April 2026, the row of §7.2 and what it opens give the figures of the last table there. With
    Yes, both give 3,040.00 in both ranges.
- **Quantities.** The row of §7.3 opens a statement that closes at 160. When the 40 are taken back on 1 May, that month
  shows (40) under Credits and closes at 200.
- **Income statement.** The loss of §8 is (2,360.00) in all three groupings.
  - On a GL account with 160.00, of which 60.00 have no movement type, the row "(None)" opens a statement of 60.00.
  - February 2029 beside February 2028 counts an entry of 29 February 2028.
- **Rows of zeros** in §8:
  - A GL account at 0.00 in both months has no row, and one with a figure in the compared month alone has one.
  - A statement line at 0.00 stays above two GL accounts of 100.00 and (100.00).
- **Exchange differences.** The net of §9.1 is (60.00), the loss that Exchange losses has in §7.1.
- **Late entries.** Both values of `By` find `VH-0010` of §9.2. The correction there shows (1,000.00) and 800.00. A
  journal dated 30 November 2026 that closes the year on 31 December is in neither.
- **Arguments.** When only `To` = 31 March 2026 is given, the range is March 2026. Each code of §3.8 shows its text
  under the label of its parameter.
- **Random ledgers.** In 1,000 random ledgers with corrections, each row of the trial balance equals the closing balance
  of its statement, on folded pages and in the export alike.

**Corrections**

- The cases are an original and its reversal in one month, in two months, and in the auditor's period; three corrections
  of one document, with the words of §3.5; a canceled document; a one-time correction.
- For a reader who may see only one of the two, whichever it is, running balance and closing balance agree.
- A pair, and a month of late entries, are right when they fall on two pages, on the screen and in the export. In the
  list the pair stands on both pages and opens to the same entries.

**Titles**

- A journal of the category Accrual reads "Accrual" in the list, the journal, the statements and late entries. A draft
  of it does too, wherever drafts are shown.
- A draft journal without a category reads "Journal".
- A draft with the parts `main` and `wallet` has one head, with the title of `main`.
- Titles add no round trip.

**Rights:** Omar Haddad may read entries where `Card.Kind = 'gl.Customer'`.

- His trial balance has Trade receivables and Customer wallets only. It balances with the line of §7.1, by months too,
  and has the notice on page, tile, export and tool.
- A filter that hides whole transactions brings the notice without that line.
- Drafts add the 2,100.00 of `INV-0047` alone, and the notice counts 1.
- A filter on `Transaction.Type` shows no draft.
- Ids that are not his give no head, and late entries leave them out.
- With only one of the two rights of §3.2 he gets 403.

**Links**

- An entry of line 3 opens its document at line 3. An entry without a line, or one that another document generated,
  opens the document alone, and from the list its tab Entries.
- A document of 1,500 entries is whole in the journal.
- The statement of Noor Stores on Trade receivables, March with drafts, opens that of the GL account with the same
  values, and back.
- From the statement of Bank for all cards, "Statement" keeps the dates and asks for a card.
- From the statement of Trade receivables without the auditor's period, that of Noor Stores counts this period and says
  so under "About this report".

**Pages**

- An entry posted between page 1 and page 2 changes no total and no balance.
- A cursor of another card is refused.
- An assistant reads pages 1 and 2 of `card-statement`, and a trial balance of 1,000 GL accounts in several calls with
  `skip`.

**Drafts**

- The cases are a posted document open for changes, a draft without a GL account and a draft without a rate.
- The draft without a rate brings no `Gl.Reports.OutOfBalance`.
- While `WithDrafts` is No, no draft is in any figure.
- A rent draft of 15 February counts in the trial balance of March. The reports of movements only say that older drafts
  exist.
- A rent draft of 2026 is dated before the first posted entry. In the trial balance of January 2027 with drafts, the row
  of §7.2 and what it opens agree.

**Extensions:** the samples of §2.

- The van hire `VH-0010` (§9.2) is in the stock trial balance of April 2026 and not in the one without van hires. Both
  add up to zero.
- The row Bank of the second one opens a statement that shows `VH-0010` and has no notice of it.
- The stock income statement leaves `VH-0010` out, on screen and in the export: a GL account and a statement line that
  only van hires fill have no row. `IncomeStatementAsync` without options counts it.
- A `Column` with an unknown path, or with `InvoiceCard.PartyId`, stops the start (§3.1).

**Plans**

- No page of a statement or the journal scans `gl.Entries`.
- A page at line 500,000 of 1 million takes at most 2,000 logical reads for its rows.
- The table of §12 is measured with 10 EUR entries among 1 million, and for Omar Haddad on the GL account Sales.

**Browser,** English and Arabic, at 390, 768, 992 and 1440 px, with axe:

- trial balance → statement → document and back;
- a folded pair by keyboard;
- each empty, loading and error state.

## 14. Definition of done

- §13 passes, and the table of §12 is measured each night.
- The box of spec 0044 links to the statement.
- The reference distribution has the samples of §2.

## Decisions record

| # | Decision | Reason |
|---:|---|---|
| 1 | Reports sum entries; no balances are stored. | One truth, and nothing to rebuild. |
| 2 | One statement report for every kind of card. | A distribution's own kind gets its statement without code. |
| 3 | Pages go by date and entry id, up to a fixed last id. | The same cost at any depth; totals stay true while others post. |
| 4 | Drafts stand in their own columns or below the closing balance. | Nobody can take them for the books. |
| 5 | Earlier years are one computed row. | The trial balance adds up before and after a year is closed. |
| 6 | A left-out type is named, and goes with whole transactions. | The report still balances, and its reader knows what it is not. |

## Review flags

1. **A statement has one section for each currency,** not one list by date. Flips if most cards move in several
   currencies each day.
2. **The auditor's period counts at first,** not only when asked. Flips if managers mostly compare December before and
   after the audit.
3. **The trial balance has no choice of a center.** Flips if companies split the balance sheet by center.
4. **Late means another month,** not a number of days. Flips if a month is judged before it ends.
