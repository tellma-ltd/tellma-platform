# Spec: GL: Posting and correcting documents

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

An invoice is a document (spec 0041). What it does to the books is a set of transactions (spec 0047), which declared
shapes describe and check (spec 0048). This spec says what Save, Close, Open, Discard changes and Cancel do to the
entries of a document.

A mistake is often found only after a document was closed. The user then corrects it in place: open it, change it and
close it again, under the same number. Until then the books keep the old figures. After it they show the new ones, and
still hold the old. Nothing is ever added to a closed month.

To post, a document type needs one class that works out its entries, the *posting rule*. It may add others, such as a
rule for later dates or a check of its own (§2). What surrounds them is built once, for all types.

## Goals / Non-goals

**Goals**

- A document type posts with one class of about twenty lines (§2).
- A draft shows what closing it will add to the books, and what is missing (§4.1).
- A correction moves only what changed (§5).
- A document that falls in a closed month is closed in one window, which asks for another day or opens the month (§4.3).
- A document that came from an earlier system can be corrected (§5.6).
- A corrected posting rule can reach documents that were closed before it (§9).

**Non-goals**

- Columns, checks and writing of entries — spec 0047.
- Shapes, rounding and exchange — spec 0048.
- Reports — spec 0051.
- Limits on invoices and wallets — spec 0052.

## 1. Placement and vocabulary

| Piece | Location |
|---|---|
| Entities and base classes; `PostingDocumentService<T>`; the registration calls of §3.4; the contracts of §3, §7, §8 and §9 | `Tellma.Module.Gl.Abstractions`, namespace `Tellma.Module.Gl.Posting` |
| The components behind the service, which work the entries out and write them; the jobs; the stacks of §9 | `Tellma.Module.Gl`, the same namespace |
| `tm-entries-tab`, the components that show the questions and warnings of §4.3 and §4.4, `tmGlCenterFunction` | `@tellma/module-gl`; all but the last are lazy chunks |
| `PostingDocumentConformanceTests<T>`, `PostingSuite<T>` (§13) | `Tellma.Testing.Distribution` (spec 0038 §8) |

In the C# blocks, names and shapes are normative. Documentation comments and cancellation tokens are left out.

**The classes that work entries out**

- *Rule* — the class that works out the entries of one document type.
- *Extension* — a class that adds parts to one or many document types, such as the wallet entries of every invoice.
- *Step* — a rule or an extension.

**The documents** (spec 0041 §5.1)

- *Closing* a document makes it final and posts its entries, which means that they are written to the books.
- *Draft* — a document that was never closed.
- *Open* document — a document that was closed, and is unlocked for changes.
- *In force* — closed, or open for changes. The books hold the entries of such a document.
- *Last closed version* — the content of a document when it was closed last (spec 0041 §5.4).

**The entries**

- *Part* — one transaction of a document, with a stable part key such as `main` (spec 0047 §1).
- *Standing entries* — what the books hold of the document at this moment.
- *Draft entries* — what closing would add to the books. For an open document this includes what it would take back.
- *Booked for* — the document to whose entries a transaction belongs.
- *Booked by* — the document that posted the transaction, when that is another one. This is so when one document
  corrects another (§6).
- *Loaded document* — one that came from an earlier system together with its entries (§5.6).
- *Posting date*, or *day in the books* — the day on which entries count. It is the document date, unless the user typed
  a later day (§3.1), the month is closed (§4.3), or a part has a day of its own (`PartHead.PostingDate`).

**Terms of other specs**

- *Stack* — one entity with its service, operations and rights (spec 0015 §1.3).
- *Missing list* — what Close would refuse or ask. It comes with each Save, and with "Check again" (spec 0041 §6.2).
- *Shape* — what one kind of transaction looks like. *Role* — the name of one of its lines, such as `money`
  (spec 0048 §1).
- *Builder* — what a rule calls to add its entries. It completes them with GL accounts, rates and values
  (spec 0048 §10).
- *Purpose* — what a rule books, such as rounding. The company sets the GL account for it (spec 0046 §7).
- *Period* — a month, or the auditor's period, which has only the last day of a fiscal year. It is open or closed as a
  whole (spec 0043 §1).
- *Latest day* (`LatestDay`) — tomorrow, the last day that a document may carry (spec 0043 §8.1).
- *Wallet* — money paid that closes no invoice yet (spec 0052).
- *Feature* — the unit in which a module or a distribution adds its parts to the application (spec 0011 §2.1).
- *Round* — one round trip to the database that answers what several callers asked for (spec 0015 §7.2).
- *Moved* — something that the server worked from has changed, so it runs the whole operation again (spec 0037 §F.2).
- *The lock `gl.posting`* — lets one posting of a company write at a time (spec 0043 §9.2).

In the examples, Dr is a debit and Cr a credit, and a figure in parentheses is negative.

## 2. What a distribution writes

A distribution writes a document type as in spec 0041 §2, and one class more: its posting rule.

Acme hires vans and pays each hire from the bank at once. The shape `AcmeShapes.VanHire`, which says what such a
transaction looks like, is in spec 0048 §2.

```csharp
[Table("VanHires", Schema = "acme"), DocumentType("VH")]
[ApiResource(Description = "Vans hired by the day.")]
public class VanHire : PostingDocumentEntity
{
    [References(typeof(BankAccount))] public int? BankAccountId { get; set; }
    [References(typeof(Currency))] public int? CurrencyId { get; set; }
    [MaxLength(255)] public string? HiredFrom { get; set; }
    [MaxLength(50)] public string? PaperNumber { get; set; }
    [NotMapped] public List<VanHireLine>? Lines { get; set; }
    [NotMapped] public decimal Total => Lines?.Sum(l => (l.Net ?? 0) + (l.Tax ?? 0)) ?? 0;
}
[Table("VanHireLines", Schema = "acme")]
public class VanHireLine : DocumentLineEntity
{
    [ParentKey] public int VanHireId { get; set; }
    [References(typeof(Item))] public int? ItemId { get; set; }
    [References(typeof(Center))] public int? CenterId { get; set; }
    [Column(TypeName = "decimal(19,4)")] public decimal? Net { get; set; }
    [Column(TypeName = "decimal(19,4)")] public decimal? Tax { get; set; }
    [References(typeof(TaxCode))] public int? TaxCodeId { get; set; }
    [MaxLength(255)] public string? Text { get; set; }

    public TaxLine ToTax(VanHire doc) => new(TaxCodeId!.Value, Net!.Value, Tax!.Value, doc.DocumentDate)
    {
        ItemId = ItemId, PartyName = doc.HiredFrom, PaperNumber = doc.PaperNumber,
        PaperDate = doc.DocumentDate, ReceivedOn = doc.DocumentDate,
    };
}
public class VanHireFields : DocumentFields<VanHire> // spec 0041 §2.2
{
    protected override void Define()
    {
        Needed(x => x.BankAccountId); Needed(x => x.CurrencyId);
        Needed(x => x.HiredFrom); Needed(x => x.PaperNumber);
        DocumentLineFields<VanHireLine> lines = Lines(x => x.Lines);
        lines.Needed(l => l.Net); lines.Needed(l => l.Tax); lines.Needed(l => l.TaxCodeId);
    }
}
public class VanHirePosting : PostingRule<VanHire>
{
    public override IReadOnlyList<TransactionShape> Shapes => [AcmeShapes.VanHire];
    protected override void Define() => Lines(x => x.Lines).Ignored(l => l.Text); // §5.2
    protected override Task WorkOutAsync(VanHire doc, PostingContext context)
    {
        int currency = doc.CurrencyId!.Value;
        TransactionBuilder t = context.New(AcmeShapes.VanHire);
        foreach (VanHireLine line in doc.Lines!)
        {
            // books the VAT, and gives back the part that joins the cost because it cannot be recovered
            decimal toCost = t.AddTax(EntryRoles.Tax, currency, line.ToTax(doc), line);
            t.Add("acme-hire", currency, line.Net!.Value + toCost, e => e.From(line)); // its line and details, §3.3
        }
        t.Add(EntryRoles.Money, currency, doc.Total, e => e.CardId = doc.BankAccountId);
        return Task.CompletedTask;
    }
}

contribution
    .PostingDocument<VanHire, VanHirePosting>() // a third argument names a service of its own
    .DocumentFields<VanHire, VanHireFields>();
```

What remains to write is texts, a migration, a page layout (spec 0042) and a test class (§13).

**`Needed` is declared only** for what the paper states and the sums cannot do without. The center and the item are not
declared here, because the GL account and the shape ask for them.

**Example —** `VH-0012` has two lines: 800 plus 40 VAT for the center `SHOP-DXB`, and 200 plus 10 VAT for `WH`. Farah
saves it. The tab Entries (§7) shows:

| GL account | Line | Debit | Credit |
|---|---:|---:|---:|
| Recoverable VAT | 1 | 40.00 | |
| Van hire, for `SHOP-DXB` | 1 | 800.00 | |
| Recoverable VAT | 2 | 10.00 | |
| Van hire, for `WH` | 2 | 200.00 | |
| Bank | | | 1,050.00 |

A type that needs more adds one of these:

| What the type needs | What the distribution writes |
|---|---|
| Other entries from a date on | a rule with a later `InForceFrom`, and `.PostingRule<VanHire, VanHirePosting2027>()` |
| Other entries for a document of a module | a class derived from its rule, and `.PostingRule<SalesInvoice, AcmeInvoicePosting>()` |
| A balance that the rule reads, or a table of its own that it fills | an override of `Load`, or of `AddRows` (§3.2) |
| One more part under many types, or a stop that looks at the entries | a `PostingExtension<T>` (§8.2) |
| A stop at Save, Close, Open or Cancel | an `IDocumentCheck<T>` (§8.1) |

## 3. The contracts

### 3.1 The document

Every document type that posts derives from `PostingDocumentEntity`. This class adds the day in the books and two
marks to the columns of a document.

```csharp
public abstract class PostingDocumentEntity : DocumentEntity; // the columns below; never mapped itself
public interface IAuditorPeriodDocument { bool InAuditorPeriod { get; set; } } // true: into the auditor's period
public interface IJournalDocument : IAuditorPeriodDocument; // a journal: gives IsJournal of spec 0047 §6.1
```

| Column | Type | Null | Rules |
|---|---|---|---|
| `PostingDate` | `date` | yes | `[Tracked, NotCopied]`. The day in the books. Empty = the document date. Set by the answer of §4.3, or typed. |
| `WorkOutAgain` | `bit` | no | `[ServerOwned]`. An open document will be worked out again although nothing changed (§5.3). |
| `IsLoaded` | `bit` | no | `[ServerOwned]`. Its entries came from an earlier system (spec 0047 §9). |

- **When a Save changes the document date** and sends the stored `PostingDate` unchanged, it empties `PostingDate`,
  because that day belonged to the old date.
- **A posting date is never before the document date,** because nothing counts in the books before it happened. Every
  type refuses it with the same code, `Gl.PostingDate.BeforeDocument` (spec 0043 §8.1), at `PostingDate`:
  - at Save, when both dates are filled. A posting date that this Save empties, as above, is not judged;
  - at Close again, after the answer about a closed month (§4.3).
- **While the document is editable,** the user may change the field or empty it. It stands on the tab Entries, or in
  the header where the layout places it there (§7). Close refuses a change of this day alone once the entries stand in
  a closed month (§4.3).
- **The auditor's period** is open to a type that implements `IAuditorPeriodDocument`. Spec 0050 §5.4 has the rules of
  its tick. Every journal is such a type, but not every such type is a journal. A document for the corporate tax of a
  year, for example, has the tick and is no journal. So a GL account that is closed to journals takes its entries (spec
  0046 §4.1).

**Example —** an invoice of 28 March counts on 1 April, because March was closed. The month is opened again, and April
is still open. Farah opens the invoice, empties the posting date and closes it. Its entries then count on 28 March.

**Example —** the same invoice gets the document date 10 April instead. The Save empties the posting date 1 April. Had
Farah typed 5 April as posting date, the Save would be refused.

### 3.2 The rule

Rules and extensions share one base class, `PostingStep<T>`. The platform first gathers what all documents of the call
need. Then it works them out in memory, one by one.

```csharp
public abstract class PostingStep<T> where T : PostingDocumentEntity // a new instance for each attempt
{
    public abstract IReadOnlyList<TransactionShape> Shapes { get; }
    public virtual IReadOnlyList<Type> Adjusts => []; // the types that it corrects, §6
    public virtual IReadOnlyList<string> Writes => []; // members of T that the step fills, see below
    protected virtual Task PrepareAsync(IReadOnlyList<T> documents, PostingLoad load); // writes other stacks
    protected virtual void Load(IReadOnlyList<T> documents, PostingLoad load); // asks for balances and rows
    protected abstract Task WorkOutAsync(T document, PostingContext context); // in memory, one by one
    protected virtual Task JudgeAsync(T document, DocumentPlan plan, PostingContext context); // §8.2
    protected virtual void AddRows(PostingRows<T> rows); // rows of a table of its own, in the posting batch
}
public abstract class PostingRule<T> : PostingStep<T> where T : PostingDocumentEntity
{
    public virtual DateOnly InForceFrom => DateOnly.MinValue; // first document date
    protected virtual void Define(); // calls Ignored and Lines, §5.2
    protected void Ignored<TValue>(Expression<Func<T, TValue>> field);
    protected PostingLineFields<TLine> Lines<TLine>(Expression<Func<T, List<TLine>?>> lines);
}
public sealed class PostingLoad
{
    public DocumentStage Stage { get; } // as in PostingContext
    public IContextLoader Loader { get; } // rows; keep the ContextRef in a field of the step
    public IWriteHost Host { get; } // for PrepareAsync
    public void Ask(PostingDocumentEntity document, BalanceQuery query);
    public void AskStanding(PostingDocumentEntity document, IReadOnlyList<LedgerScope> scopes); // StandingOf
    public void Facts(IEnumerable<int> cardIds, IEnumerable<int> itemIds); // of those that no document names
    public TService Get<TService>() where TService : notnull; // a module's own scoped service
}
public sealed class PostingContext // one for each document and attempt
{
    public DocumentStage Stage { get; } // Save, Close or Cancel; Save also in work-out, missing and the night job
    public bool IsCorrection { get; } // §9; Stage is Close
    public bool MayPropose { get; } // may the step fill its Writes? Not in work-out, the night job and §9
    public DateOnly PostingDate { get; } // §4.3
    // IRateReader Rates, IPurposeResolver Purposes, IUnitConverter Units, IChartReader Chart, ICompanyReader Company;
    // Get<TService>() as above
    public void Refuse<TRow, TValue>(TRow row, Expression<Func<TRow, TValue>> at, string code,
        object? arguments = null); // row: a line, or the document itself for a field of its header
    // Missing(row, at, …) likewise; Refuse(code, …) and Warn(code, figures) as in spec 0041 §6.1
    public TAnswer? Require<TAnswer>(string code, object figures, TAnswer? proposed) where TAnswer : class;
        // asks for a value, for this document; null: nobody has answered yet (spec 0037 §I.2)
    public TransactionBuilder New(TransactionShape shape, PartHead? part = null);
    public void Add(TransactionDraft transaction);
    public IReadOnlyList<BalanceRow> Balances(BalanceQuery query);
    public IReadOnlyList<StandingRow> StandingOf(IReadOnlyList<LedgerScope> scopes); // spec 0047 §6.5
    public IReadOnlyList<TransactionDraft> WorkedOut { get; } // finished parts of the steps before
    public IReadOnlyList<StandingTransaction> Standing { get; }
}
public sealed record PartHead(string PartKey = "main")
{
    public DateOnly? EventDate { get; init; } // null = the document date
    public DateOnly? PostingDate { get; init; } // null = the document's; a day of its own: §4.3
    public int? BookedForId { get; init; } // null = the document itself; another one: §6
    public int? EmployeeId { get; init; }
}
public sealed record StandingTransaction(long Id, string Type, string PartKey, int BookedForId,
    DateOnly EventDate, DateOnly PostingDate, bool InAuditorPeriod, IReadOnlyList<EntryDraft> Entries);
public sealed record PostingRows<T>(IReadOnlyList<T> Documents, IDataBatch Batch);
```

A step overrides the methods that it needs, and always `WorkOutAsync`:

| Method | When it runs | What it is for |
|---|---|---|
| `PrepareAsync` | at Close and Cancel, in the round of `Load`, once for all documents | to write into other stacks, such as the card of a new invoice |
| `Load` | before the documents are worked out, once for all of them | to ask for balances and rows |
| `WorkOutAsync` | in memory, document by document | to add the transactions |
| `JudgeAsync` | after the checks, at Save, Close and Cancel, document by document | to look at what will be taken back and added, and refuse, warn or ask (§8.2) |
| `AddRows` | in the batch of a Close or Cancel, also when no entry is written (§5.2) | to fill a table of its own |

**Writing a step**

- **A constructor without parameters.** The public members of a step and its `Define` are read once from an instance,
  when the composition is built. They use no service.
- **`Writes`** names the members of the document that the step fills: with an answer, with proposed lines, or in
  `PrepareAsync`. The Save or the action stores them with the document (spec 0037 Part G).
- **The order of reading.** One batch reads what `Load` asks for, the balances of `Ask` first and then the requests to
  `Loader`. When somebody posts between the two, the balance differs under the lock, and the documents are worked out
  again (spec 0047 §6.4). So a step may rely on rows of its own that it reads beside a balance.
- **`WorkOutAsync` reads** the document, what `Load` asked for, and the services of its context, which answer from
  memory. A request to the loader throws `InvalidOperationException`.
- **`WorkOutAsync` changes the document** only while `MayPropose` is true, and only in members that `Writes` names, such
  as proposed wallet lines.
- **A question** is asked with `Require`. The step that asks also applies the answer, before it adds the entries that
  depend on it. So a question whose answer changes entries is asked in `WorkOutAsync`, not in `JudgeAsync`.
- **One code asks once for a document.** When it concerns several lines, they stand together in the figures of the one
  question (spec 0037 Part I).
- **A step calls no other system,** because it also runs at every Save and at "Check again".
- **`context.New` finds the shape by its name** among those registered at startup. So the builder also knows the slots
  that a distribution added to it (spec 0048 §4.4).
- **`context.New` needs no `await`.** The posting service has loaded what the builders need before the first rule runs
  (`ITransactionBuilders.LoadAsync`, spec 0048 §10).
- **A document whose steps add nothing** is closed without entries.
- **A part key** keeps one meaning for good (spec 0038 §7.1), also between two rules of one type.

**`PrepareAsync`** runs before the day in the books is judged (§4.3). It sees the posting date that the user typed or
answered.

- **To open a card there,** a step implements `IEnlists<InvoiceCard>` and enlists the write through `load.Host` (spec
  0015 §13.3).
- **These rows are written** before the entries. A row that the document refers to, such as a new trade card, is
  written before the document (`EnlistOrder.BeforeHost`). One that refers to the document, such as an invoice card, is
  written after it. The checks take the facts of a new card, such as its kind and currency, from its row.
- **At Close it may also change** a property of the document that `Writes` names.

**Which rule holds.** A module and a distribution may both have rules for one type, each from a date on. The document
date picks one:

1. The last feature, in feature order, that has a rule in force on the document date decides.
2. Of its rules, the one with the latest `InForceFrom` on or before that date holds.

So a distribution's rule stays in force when a module brings a newer one. Extensions run after the rule, in feature
order.

**Example —** a module has one rule for all dates, and brings a second one from 1 January 2028. Acme has a rule from 1
July 2027. A document of June 2027 takes the module's first rule. Every document from 1 July 2027 on takes Acme's,
also in 2028.

**Under `UseEntity`** (spec 0015 §2.1) a distribution replaces a module's entity by a class derived from it, the
*leaf*. The steps of the leaf and of the bases that it replaced all count. Each of them receives the leaf's rows as the
type that it was written for.

**What a rule can count on**

- **Complete data.** A rule runs only when no data is refused and the needed fields (spec 0041 §7) are filled. Two kinds
  of needed fields may still be empty: a text, and a field that feeds no entry (§4.1).
- **No gaps in collections.** They are never null, and a line without any value is left out.
- **Ids and order.** Each line has its `Id` and its `Ordinal`, also in the first Save. Only a line that a check or a
  step has just added gets its `Id` later (§4.2, point 4).
- **The document's own number** is not known in the first Save. `Code` is empty, and the mark `IsOwnPaper` stands for
  the number (spec 0047 §3.3).
- **Balances** leave out the document's own entries. At Close and Cancel, and in the run of a correction (§9), they also
  hold what the documents before it in the call add and take back. Everywhere else, as in `work-out` and in the night
  job, each document stands alone.

### 3.3 Helpers

A rule names roles, amounts and lines. These helpers fill in the rest:

- **The builder** (spec 0048 §10) adds GL accounts, rates, book values, rounding, exchange lines and tax facts.
- **`e.Line = line`** says which line of the document an entry comes from. An entry of the whole document, such as the
  money of a van hire, names none. For an entry booked for another document see §6.
- **`e.From(line)`,** an extension of `EntryDraft`, sets `Line`, and fills empty columns of the entry from properties of
  the line with the same name. It copies only these: `CenterId`, `MovementTypeId`, `ItemId`, `InvoiceCardId`,
  `PurchaseCardId`, `SalesCardId`, `EmployeeId`, `ServiceFrom`, `ServiceTo`.
  - **On an entry of the balance sheet** the rule empties the center again: `e => { e.From(line); e.CenterId = null; }`.
    Tellma then fills in the top center. It never replaces a given center (spec 0046 §9.3), and the ledger refuses any
    other than the top center there (`Ledger.CenterNotAllowed`).
  - **Any other detail of the line** that this GL account forbids is emptied in the same way. The ledger refuses an
    entry that still has it (`Ledger.DetailForbidden`).
  - **On an entry of income or expense** the center stays. Its purpose names the sections `Income` or `Expense` (spec
    0046 §7.2), as Acme's purpose for van hire does, so no setting can lead it to the balance sheet.
- **`await context.Units.ConvertAsync(asks)`** (spec 0045 §4.3) converts the quantities of all lines in one call. When
  an answer has a `Code`, the rule passes it to `context.Refuse(line, l => l.UnitId, …)`.

**Example —** a rule warns when the bank account does not hold enough. It asks for the balance in `Load` and uses it
in `WorkOutAsync`:

```csharp
private static BalanceQuery InBank(VanHire doc) => new()
    { Scopes = [new(CardId: doc.BankAccountId, CurrencyId: doc.CurrencyId)], By = BalanceDetails.Card };
// in Load
foreach (VanHire doc in documents) load.Ask(doc, InBank(doc));
// in WorkOutAsync; the code is registered with .Confirmation("Acme.VanHires.BankTooLow")
if (context.Balances(InBank(doc)).Sum(r => r.Amount ?? 0) < doc.Total)
    context.Warn("Acme.VanHires.BankTooLow", new { total = doc.Total });
```

The warning reads "The bank account does not hold AED 1,050.00." It gives only the total of the document, because a
message names a balance only to a user who may read its entries.

### 3.4 The service

A document type uses `PostingDocumentService<T>` as it is, or derives from it.

```csharp
public class PostingDocumentService<T>(…) : DocumentService<T>(…) where T : PostingDocumentEntity, new()
{
    [TakesLock("gl.posting"), EntityAction("close", …)]
    public override Task CloseAsync(ActionContext<T, int> context);
    [EntityAction("cancel", …)] // takes the lock only for a document in force, see below
    public override Task CancelAsync(ActionContext<T, int> context, CancelArguments arguments);
    protected override DocumentLimit? LimitOnRecord(T document); // §8.1
    [EntityAction("work-out", Action = "Save", LoadChildren = true, MaxIds = 100, Attempts = 3)] // §4.1, §5.3
    public Task WorkOutAsync(ActionContext<T, int> context);
    [EntityAction("entries", Action = "Read", SingleTarget = true, Mutation = false, Idempotent = true)] // §7
    public Task<DocumentEntries> EntriesAsync(ActionContext<T, int> context, EntriesArguments arguments);
}
public sealed record PostOnDay(DateOnly? PostingDate, bool OpenPeriod = false); // Ledger.PeriodClosed, §4.3

public interface IPostingTypes { IReadOnlyList<PostingType> All { get; } } // singleton
public sealed record PostingType(string Name, Type Entity, IReadOnlyList<PostingStepInfo> Steps);
public sealed record PostingStepInfo(Type Step, DateOnly? InForceFrom, // null for an extension
    IReadOnlyList<TransactionShape> Shapes);
```

**Registration.** `PostingDocument<T, TRule>()` includes `Document<T>()`. It registers the rules of this spec as
platform components (spec 0015 §3.2), outside the service, so no override of a service can lose one of them.
`PostingDocument(Type document, Type rule, Type? service = null)` serves registrations that are built on it, such as
`Journal<…>()` (spec 0050).

**Two of these components do the work:**

- **A validator** works the entries out, in the rounds of the checks. It runs after all other validators of the type,
  so it sees what they fill in, such as a locked detail of a journal line.
- **A persist effect** writes the entries.

What they do depends on the action:

| Action | Runs | Writes |
|---|---|---|
| Save, `work-out` | rule and extensions | `WriteDrafts` and what was shown (§4.4), without the lock `gl.posting` |
| `missing`, and `save-and/missing` for the document as it stands on the page (spec 0041 §6.2) | rule and extensions | nothing, not even what was shown |
| `close` | rule and extensions | the opening of a month (§4.3), `WritePosting`, `IRateReader.Guard`, `AddRows` |
| `open` | nothing | nothing |
| `cancel` of a document in force | extensions | the opening of a month, `WritePosting`, `AddRows` |
| `discard`, `cancel` of a draft, `cancel-draft` | nothing | `WriteDrafts` with an empty plan, without the lock `gl.posting` |

- **A loaded document** is the exception: its rule never runs, and its extensions run as §5.6 says.
- **The lock `gl.posting`.** `close` always takes it. `CancelAsync` takes it with
  `ICompanyLock.Take(context.Host, "gl.posting")` (spec 0037 §E.1) when at least one document of the call is in force.
- **Hooks of the type** (`OnCloseAsync`, spec 0041 §5.3) run beside the steps, in no fixed order. So whatever a step
  relies on is done in `PrepareAsync`, not in a hook.
- **`IPostingTypes`** lists the document types that post. The closing of a month (spec 0043 §7.3) and `IShapeRegister`
  (spec 0048 §4.4) read it.

### 3.5 Which date decides what

A document may be dated in March, be closed in May and count in April. Each of these days decides something else:

| What | Decided by |
|---|---|
| Rule, shapes, needed fields, checks, rows of purposes | the document date |
| The day's rate | the document date, or a line's own date where the rule asks for it (spec 0043 §6.1) |
| The rate of a tax | the supply date |
| What a GL account requires, and whether it takes entries | the moment of posting, whatever the dates |
| The month in which entries count | the posting date |
| A reversal | none of these: it mirrors what was posted, in an open month |

**Example —** Farah closes an invoice of 28 March on 14 May. The month of March is closed, and she chooses 1 April as
its day in the books. The rule and the rate are those of 28 March. The GL accounts require what they require on 14 May.
The entries count in April.

## 4. Save and close

A Save works the entries out and shows them. Closing the document works them out once more and writes them to the books.
It asks first when they have changed since they were shown (§4.4), and when some of them fall in a closed month (§4.3).

### 4.1 Draft entries

Every Save works the entries out and replaces the draft entries. An open document has draft entries only when something
that feeds the entries has changed (§5.2). Draft entries only inform; nothing relies on them. A loaded document is the
exception: there they follow from what the user typed (§5.6).

**How they are stored.** Draft entries stand in draft transactions, shaped like those of the books (spec 0047 §3.3). For
an open document they hold the reversals to come and their replacements, each as a transaction of its own. So an invoice
of AED 1,050 that is lowered to AED 840 has two draft transactions: (1,050) and 840.

**While something is empty,** the entries are worked out all the same, or not at all. When they are worked out, the
missing list does not stop at what is empty. It also holds the *findings of posting*, which are what Close would refuse
or ask about the entries:

- the findings of the steps, and of the checks of specs 0047 §7 and 0048 §4;
- a missing or an old rate;
- the day in the books (§4.3).

What is empty decides:

| What is empty | Draft entries | The missing list holds |
|---|---|---|
| A needed text, such as the number of the paper | worked out | the text, and the findings of posting |
| A needed field that feeds no entry (§5.2), such as the driver of a van hire | worked out | the field, and the findings of posting |
| Any other needed field, such as the supplier or an amount | none | the empty fields, but no findings of posting |
| The GL account, the center or the rate of an entry | worked out, and stored with that gap | the line of the entry, and the other findings of posting |

The findings of the document's own checks (spec 0041 §6.2) are listed in every case.

**Example —** a purchase invoice has its supplier, items and amounts. The number of the paper is empty, and two of its
lines find no GL account. The draft entries are there, two of them without a GL account. The missing list names the
number and both lines at once.

**Special cases**

- **An empty text is listed once.** While a needed text that feeds the entries is empty, `Ledger.TaxFactIncomplete` is
  left out for the party name and the paper number.
- **In a closed month** the draft entries take the day that §4.3 proposes.
- **A rule that throws** does not stop a Save. The draft entries are cleared, and the missing list has
  `Gl.Posting.RuleFailed`: "The entries could not be worked out. Send this reference to support: 7F3A91C2." At Close
  it is a 500.

**"Check again"** brings the missing list up to date while the user is still typing (spec 0042 §5.1). The page sends the
document as it stands there to `save-and/missing` (spec 0041 §6.2). The server works the entries out as a Save would,
answers the missing list, and writes nothing. So the draft entries stay those of the last Save, and so does what was
shown (§4.4).

**Worked out again without a Save.** A rate or a purpose may be entered after the Save. The draft entries take it up
in two ways:

- **By a button.** The action `work-out` takes up to 100 drafts and open documents, on the tab Entries and in the
  list. A document in any other state is refused with `Document.NotEditable`. A loaded document is passed over.
- **By a job every night.** `gl.draft-entries` (built-in schedule 101, `0 2 * * *`, in the company's time) takes all
  drafts and open documents except the loaded ones, 100 at a time.

Both write only where entries changed, and change no version and no history, except as §5.3 says. Somebody may save a
document while they work. So they first lock the documents' rows, by id, and compare `ModifiedAt` and state. A
difference is *moved* for the button (spec 0037 §F.2), and the job skips that document.

**When the job cannot tell whether a batch was saved,** because the connection was lost during the commit, it runs again
(spec 0020 §3.4). It writes only where entries differ, so a repeat does no harm.

### 4.2 Closing, step by step

While one posting holds the lock `gl.posting`, all others of the company wait. So the server works everything out before
it takes the lock, and only compares and writes under it:

```mermaid
sequenceDiagram
    participant P as Page
    participant S as Server
    participant D as Database
    P->>S: close
    loop until nothing moved, at most 3 attempts
        S->>D: read documents, what stands, balances
        S->>S: day, rule, extensions, checks
        break something is refused or asked
            S-->>P: 422 or 409, nothing written
        end
        S->>D: one batch: lock, compare, write, commit
        D-->>S: committed, or moved
    end
    S-->>P: closed, or 503 when the third attempt moved too
```

1. **Round 1** loads the documents, their last closed versions, their standing entries, and what was shown (§4.4). One
   statement in it, at Save too, brings the facts of all cards and items that a `[References]` column or a standing
   entry names.
2. **Round 2** runs only when a step or a check asks for something. When a Save comes in the same request, `Load` joins
   round 1.
3. **Each document in turn,** in the order given below, after one call of `LoadAsync` (§3.2):
   - its day in the books is chosen (§4.3);
   - the rule runs, then each extension, and `ITransactionBuilders.CompleteAsync` finishes the parts of each;
   - `ILedgerSession.Plan` (spec 0047 §6.1) hands the result to the ledger.
4. **The checks.** Lines that a check or a step has added first get their ids (`AssignIdsAsync`, spec 0037 Part G),
   because an entry names its line by the id. Then come, in this order:
   - `ILedgerSession.CheckAsync` compares with the books and checks the entries;
   - `ITransactionRules.CheckAsync` (spec 0048 §4) checks the shapes;
   - `JudgeAsync` of each step runs, for the documents in the same order as in point 3. So a step may count what the
     documents before it add and take back.
5. **The answer.** Every refusal comes in one 422. Without a refusal, one 409 has every question, which asks for a
   value, and every warning, which asks for a yes (spec 0037 Part I).
6. **One batch** for all documents (spec 0041 §5.6) does the writing:
   - it takes the lock, and compares versions and all that was relied on (spec 0047 §6.4);
   - it opens a closed month, when the user chose that (§4.3);
   - it stores the documents, writes the entries and deletes the draft entries;
   - it judges the right (§10) and commits.
7. **When a figure moved** in the meantime, the server starts again at point 1 (spec 0037 §F.2). After 3 attempts in
   all, the answer is `Core.FiguresMoved`.

**The order of several documents** never follows the request, because a list may send the latest document first.

- **Close** takes them by document date, then by number. Each counts those before it (spec 0047 §6.5), and their
  entries are written in this order.
- **Cancel** takes them the other way round. So a document that used money is taken back before the one that brought it.
- **The path of an error** still has the place in the request, such as `ids[2]`.

**Example —** a voucher of 3 March puts AED 500.00 into a wallet, and one of 5 March takes it out. Farah can close both
in one step, and later cancel both in one step, however the list shows them.

**Cards, items and balances that only a step knows of**

- **Cards and items:** the step announces them with `load.Facts`, so that their facts come in time.
- **What point 3 of the list above still misses,** also a balance that no `Load` asked for, is loaded for all documents
  in one more round. Point 3 then runs once more, on the documents as they were.
- **Only the last run counts.** What the first run has refused, warned of or asked is forgotten. So nobody is asked a
  question that came up only because a balance was still missing.

**Transactions that are not finished, or made by hand**

- **A transaction that a step adds with `context.Add`** is one that the step has built itself. No builder completes it,
  so the step gives each entry its GL account, rate and book value. It passes the same checks as any other
  (`BuiltTransaction.ByHand`, spec 0048 §10).
- **An unfinished transaction,** such as one without a rate, shows its own problem. `Ledger.GLAccountMissing` and
  `Ledger.NotBalanced` are left out, because they would only repeat it.

**Where a problem of an entry shows.** The checks report each one as a `LedgerProblem` (spec 0047 §6.1), with the line
of the document and the name of a field, as far as they are known:

| The problem has | It shows |
|---|---|
| a line of the document, and a `Field` with the name of a property of that line | at that property of the line |
| a line, and no such property | on the whole line |
| no line, and a `Field` with the name of a property of the header | at that property of the header |
| neither, as on an entry that Tellma adds for rounding or an exchange (spec 0048 §3.3) | at the top |

**Example —** a payment settles two invoices, each with an exchange loss, and no center is found for the loss. The
problem stands once, at the top. No line of the payment is marked, because none of them can mend it.

### 4.3 The day in the books, and the closed month

The entries of a document count on its document date, or on a later day that the user typed. When the month of that day
is closed, nothing can be added to it. Close and Cancel then ask for another day. Whoever may open the month can also
open it in the same window.

`IPeriodReader.ChooseAsync(DocumentDate, PostingDate, InAuditorPeriod)` (spec 0043 §8) judges the day of each document
whose entries are worked out. An open document without a change that feeds them is not judged (§5.2). There are three
answers:

- **Accepted:** the entries take that day.
- **Refused:** Close is refused with the code of the answer, also when no entry would change. The refusal stands on
  `PostingDate` when the document has one, else on `DocumentDate`. A posting date before the document date is refused at
  Save already (§3.1).
- **Closed:** new entries need another day.

**What may fall in a closed month.** Three sorts of entries may need another day. In the examples March is closed, April
is open, and today is 10 May:

| Sort | Their own day | Example |
|---|---|---|
| New entries of the document | its posting date | An invoice of 28 March is closed. |
| Those of a part with a day of its own (`PartHead.PostingDate`) | that day | A supplier's invoice of 2 May corrects a receipt of 20 March (§6). The invoice itself counts on 2 May. |
| Entries that are taken back | the day on which they stand | An invoice of 10 March is canceled. |

In one case the third sort needs no other day: when the replacement of these entries, or the document itself, moves to
a later day. They are then taken back on that day, and nobody is asked. The end of this section has an example.

**The question `Ledger.PeriodClosed`** is asked once for a document. Its answer holds for all entries of these three
sorts.

- **It is asked only when such an entry would be written,** which is known after the comparison with the books. A
  document whose entries stay is closed without a question, however old it is. When its posting date alone was changed,
  Close may refuse it (below).
- **It proposes the first open day** after the closed month: in all three examples, 1 April. When the entries fall in
  several closed months, it is the first open day after the last of them.
- **A late paper does not wait for its own date.** In the second example the correction counts on 1 April, a month
  before the invoice itself.
- **It offers every open day** from there up to the latest day (`OpenMonthsAsync`, spec 0043 §8.2).
- **It offers to open the month** to a user who may do so. When the entries fall in several closed months, it offers to
  open those that this user may open. It then asks for a day for the entries of the others.

```mermaid
flowchart TD
    A{"Would an entry be written<br/>in a closed month?"} -->|"no"| B["No question"]
    A -->|"yes"| F["Question<br/>Ledger.PeriodClosed"]
    F -->|"a day"| G["These entries<br/>take that day"]
    F -->|"open the month,<br/>or all months"| H["Every entry<br/>keeps its own day"]
    F -->|"open some of the months,<br/>and a day for the rest"| I["Those of the opened months keep<br/>their own day, the rest take that day"]
```

**The answer** is one `PostOnDay` for each document (spec 0037 §I.2):

| The user | The answer | What follows |
|---|---|---|
| accepts the proposal | `true` | The entries take the proposed day. |
| chooses another day | `{ "postingDate": "2026-05-04" }` | They take that day. |
| opens the month, or all closed months | `{ "openPeriod": true }` | They are opened, and every entry takes its own day. |
| opens the months that this user may open, and chooses a day for the rest | `{ "openPeriod": true, "postingDate": "2027-01-01" }` | The entries of the opened months take their own day, and those of the other months take that day. |

- **`openPeriod` opens every closed period** that the document needs and the user may open. The answer names none of
  them, because the window has shown them.
- **A missing day** gets `Required` at `answers.postingDate`. A day is needed without `openPeriod`, and also with it
  when a month stays closed.
- **The day proposed beside `openPeriod`** is the first open day after the last month that stays closed. The months to
  be opened count as open.
- **A day that the question does not offer is refused,** with the code of `ChooseAsync`, or with `Ledger.PeriodClosed`
  (spec 0047 §7) when its month is closed.

**Where the day is kept**

- **When the month of the document's own day stays closed,** the chosen day becomes its `PostingDate`, and is stored
  with it. The document date never moves, so rule and rate stay the same.
- **When that month is open or is opened, and at every Cancel,** the posting date stays as it was. Only entries of the
  second and the third sort take the chosen day.
- **A part with a day of its own keeps the day that it was given,** as long as its own month is closed and that day is
  open. So the user is not asked again when the document is closed a second time.

**How the service applies the answer**

- **It looks for one first,** with `IConfirmations.Answered` (spec 0037 §I.2), which asks nothing. It then sets
  `PostingDate`, takes the months to be opened as open, or does both. This comes before anything judges the document:
  the checks, the steps, the ledger and the filter of the right. The checks of a Save in the same request see it too.
- **Without an answer** the entries are worked out for the proposed day.
- **After the comparison** it calls `Require` for each document that needs another day, with the same figures and the
  same proposal. This asks the question, or returns the answer.
- **The second and the third sort** are known only then. When the user chose another day for them than the proposed one,
  the documents are worked out once more in memory.
- **Entries that are taken back** get their day from `DocumentTarget.ReversalFrom` (spec 0047 §8.1). It is the day that
  the user chose for them, else the posting date of the document.
- **When nothing falls in a closed month after all,** the document gets back the posting date that it had.
- **A changed figure asks again.** The answer holds for what the window showed: the closed months, those of them that
  the user may open, the open days and the proposed days.

**Example —** the window proposes 1 April, and Farah agrees. Somebody has closed April meanwhile. Nothing is posted, and
the window comes back and proposes 1 May.

**Opening the month on the spot**

- **The offer.** The platform asks `IPeriodReader.MayOpenAsync` (spec 0043 §8.2) about each closed period that the
  document needs. It offers to open those that the caller may open, and names them. When there is none, there is no such
  choice. Days before the start of the books cannot be opened.
- **It follows the rules of the action `open`** (spec 0043 §7.3): the right `Open` on `gl.Period` with its filter, and
  the company's own check. The user's choice in the window is the yes for which `open` asks. When the company's check
  warns, its warning is asked after this choice.
- **One transaction does everything.** Under the lock, the batch first opens each month and writes its event
  (`IPeriodOpener.Open`), and then stores the document and its entries. Either the months are open and the document
  closed, or nothing has changed. So a closing that is refused leaves every month closed.
- **The event** of the period has the user, the time and the document for which the month was opened.
- **Several documents** of one request open a month once. Its event names all of them.
- **The month stays open** until somebody closes it. The window says so.
- **From a user who may open none of the months,** `openPeriod` is refused with 403 `forbidden`, which names `Open`.

**Example —** Sara closed March on 5 April. On 10 April Farah closes the van hire `VH-0010` of 30 March, and chooses
"Open March 2026". March is open again, the entries count on 30 March, and the posting date of `VH-0010` stays empty.

**Example, several months —** on 12 May 2027 the months up to February 2027 are closed. A supplier's invoice of that day
corrects receipts of November 2026 to February 2027. Farah may open months of 2027, but none of 2026. The window
offers to open January and February 2027, and asks for a day for the entries of November and December 2026. It proposes
1 January 2027. She agrees. The entries of January and February keep their own days, and the others count on 1 January
2027.

**In the window.** The question is one part of the window that holds everything a closing asks (spec 0042 §5.3). When
nothing else is asked, Farah reads:

```text
Please confirm

March 2026 is closed
VH-0010 keeps its date, 30 March 2026. Choose the day on which its entries count.
  (o) Another day  [ 1 April 2026 ]   The first open day. You may choose any open day up to 11 April 2026.
  ( ) Open March 2026                 Sara Ahmed closed it on 5 April 2026. It stays open until somebody closes it.

                         [Back]  [Close document]
```

- **Without the right to open the month** there is no such choice, and the field of the day stands alone.
- **The field** starts with the proposed day. On a day outside the open months it says "This day lies in a closed
  month.", and the button is off.
- **Several closed months.** The choice reads "Open these months" «فتح هذه الأشهر», and beside it stand those that will
  be opened. When others stay closed, a second field below it takes the day for their entries. In the example of several
  months above, Farah reads:

  ```text
    ( ) Another day  [ 1 March 2027 ]   The first open day. You may choose any open day up to 13 May 2027.
    (o) Open these months               January and February 2027. They stay open until somebody closes them.
        The entries of November and December 2026 count on  [ 1 January 2027 ]
  ```

- **Several documents** stand in one list: number, date, and a field of the day for each. The choice to open stands once
  and holds for all of them. The second field stands beside each document that needs it.
- **An auditor's period** has the choice "Open the auditor's period of 2026" «فتح فترة المدقق لسنة 2026».

These are the texts. The first three rows follow the sorts above, and the first one that applies to a document is shown:

| Case | English | Arabic |
|---|---|---|
| New entries of the document | VH-0010 keeps its date, 30 March 2026. Choose the day on which its entries count. | يبقى تاريخ VH-0010 كما هو، 30 مارس 2026. اختر اليوم الذي تُحتسب فيه قيوده. |
| Only parts with a day of their own, or these and entries taken back | PI-0044 itself counts on 2 May 2026. It also books entries of 20 March 2026. Choose the day on which these count. | يُحتسب PI-0044 نفسه في 2 مايو 2026، وله أيضًا قيود تخص 20 مارس 2026. اختر اليوم الذي تُحتسب فيه هذه القيود. |
| Only entries taken back | INV-0023 has entries in March 2026, which stay there. Choose the day on which they are taken back. | لدى INV-0023 قيود في مارس 2026، وستبقى فيه. اختر اليوم الذي تُعكس فيه هذه القيود. |
| The choice of a day | Another day | يوم آخر |
| The choice to open | Open March 2026 | فتح مارس 2026 |
| Beside it | Sara Ahmed closed it on 5 April 2026. It stays open until somebody closes it. | أقفلته سارة أحمد في 5 أبريل 2026. سيبقى مفتوحًا إلى أن يُقفل من جديد. |
| The choice to open several | Open these months | فتح هذه الأشهر |
| Beside it | January and February 2027. They stay open until somebody closes them. | يناير وفبراير 2027. ستبقى مفتوحة إلى أن تُقفل من جديد. |
| The day for the months that stay closed | The entries of November and December 2026 count on | تُحتسب قيود نوفمبر وديسمبر 2026 في |

The heading of this part depends on what is closed:

| Case | Heading |
|---|---|
| One closed month | "March 2026 is closed" |
| More than one | "These months are closed" |
| An auditor's period; the days offered lie outside it | "The auditor's period of 2026 is closed" |
| A day before the books, where `periods` is empty | "The books start on 1 January 2026" |

This part may have two more sentences, which ask nothing:

- **The tick "Auditor's period"** puts the entries of a journal, or of another document that has it, into the auditor's
  period (spec 0050 §5.4). When this period is closed, the window of Close says below the field: "The tick of the
  auditor's period comes off." Among several documents it says so below the document with the tick. While "Open the
  auditor's period of 2026" is chosen, the sentence is not there. The Arabic: «ستُزال علامة فترة المدقق.»
- **Another fiscal year.** While the chosen day lies in another fiscal year than the document date, a sentence below
  the field says so: "This invoice is of 2026. Its entries will count in 2027." The Arabic says "document" for every
  type: «هذا المستند من سنة 2026، وستُحتسب قيوده في سنة 2027.»

The years in these texts follow from `firstMonth` of `TmGlBooks` (spec 0043 §3), and may read 2026-27.

**When only the posting date is changed,** the entries would have to move to another day. Entries of a closed period
cannot move (spec 0047 §6.2). If Close went through, the document would show a day on which it has no entries. So Close
refuses with `Gl.Posting.PeriodIsClosed` at `PostingDate` when all of this holds:

- the posting date (the document date, where it is empty) differs from that of the last closed version;
- nothing else about its entries changes: no part is new, dropped or gets other content;
- a part that has no day of its own stands in a closed period.

The text says: "The entries stand in April 2026, which is closed. Leave the posting date as it was, or open that
period." The Arabic: «قيود المستند في أبريل 2026، وهذه الفترة مقفلة. أبقِ تاريخ الترحيل كما كان، أو افتح الفترة.»

**Example —** an invoice of 28 March counts on 1 April. Since then April was closed, and March was opened again. Farah
empties the posting date and closes the invoice. She is refused until April is open too. When she also lowers the
amount, the new entries count on 28 March. The old ones stand in closed April, so the window asks for the day on which
they are taken back, and proposes 1 May.

**When the user moves a document out of a closed month** by typing a later date, nothing has to be chosen. The new
entries have an open day, and all that stood on the old day is taken back on that day too (spec 0047 §8.1). One sentence
tells the user, the warning `Gl.Posting.ReversedLater`. So the button reads "Close anyway" (spec 0042 §5.3).

**Example —** March is closed, and `INV-0023` of 10 March gets the document date 10 April. The warning says: "March 2026
is closed and keeps the old entries. They are taken back on 10 April 2026."

### 4.4 What else is asked before closing

A document may be closed days after it was saved. Close warns when its entries have changed since, or when something
else about them is unusual:

- **`Gl.Posting.EntriesDiffer`** warns when a document is closed as it was last saved, and its entries are not those
  that were shown. The cause may be a rate, a purpose or another setting, or what another document has posted.
- **`Gl.Rates.Stale`** warns of an old rate among those that the builders used.
- **`Ledger.CurrencyChanged`** warns of a journal that changes one currency into another (spec 0048 §6.3).
- **What steps and checks** warn of or ask comes after these.

**In the window** `EntriesDiffer` says: "The entries are not the ones shown on 22 December 2026, 16:05."

- **A table** has each GL account whose amount changes, with the columns Shown and Now. It holds 20 at most, the largest
  change first, then by code. When there are others, it ends with "and 5 more" («و5 غيرها»).
- **Without such a GL account** a sentence takes the place of the table: "No amount has changed, only other details of
  the entries, such as the function of an expense." The Arabic: «لم يتغيّر أي مبلغ، بل تفاصيل أخرى في القيود، مثل
  وظيفة المصروف.»
- **A yes covers all entries** that were worked out for the window, also those that it does not show. So the arguments
  of the warning hold the fingerprint of these entries (below), in hexadecimal.
- **The warning comes again** when Close then finds another fingerprint (spec 0037 §I.1). Another answer in the same
  window may cause that too.
- **It never comes** when a Save is part of the same request. Whoever wants to see the entries before they are posted
  presses Save first.

**Example, the table —** a purchase of EUR 1,000.00 without tax was saved at the rate 4.05. The rate was then replaced
by 4.15. For the GL account of the cost, Shown has 4,050.00 and Now has 4,150.00.

**Example, what a yes covers —** the amounts of 25 GL accounts have changed. While Farah reads the window, the amount of
one that is not among the 20 changes again. Her "Close anyway" writes nothing, and she is asked once more.

**What was shown** is kept in `gl.ShownDraft` → `gl.ShownDrafts`, and is deleted with the draft entries. The night job
never writes it. So the job may refresh the draft entries, and Close still tells the user what changed.

| Column | Type | Null | Rules |
|---|---|---|---|
| `DocumentId` | `int` | no | → `core.Documents`; unique with `UserId` |
| `UserId` | `int` | yes | who pressed Work out again; empty = the last Save, whoever saved |
| `ShownAt` | `datetimeoffset(3)` | no | |
| `Fingerprint` | `binary(32)` | yes | SHA-256; empty after a gap or a failed rule, and then Shown reads "not known" |
| `Amounts` | `nvarchar(max)` | yes | JSON: the signed value per GL account |

- **The fingerprint covers** GL account, side, currency, amounts and details. It does not cover:
  - the day, and the service dates of income and expense, which may move with it (spec 0047 §7);
  - the link to the rate;
  - a card that only Close opens.
- **Who writes a row.** A Save, and a `work-out` that changes the version (§5.3), replace all rows of the document by
  one without a user. Any other `work-out` writes the row of its user.
- **What Close compares with** is the row of its own user. Without one, it is the row that has no user.

## 5. Open, change, close again

### 5.1 What happens

Opening a document and saving changes to it leave the books as they are. Only closing it again changes them, and it adds
only the transactions that differ. Until then the draft entries show this difference.

**Example —** an unpaid invoice of AED 1,050 is lowered to AED 840:

| Step | What it does | Draft entries | In the books |
|---|---|---|---:|
| Open | Changes nothing in the books | none | 1,050 |
| Save | Writes, as draft entries, what Close will take back and add | (1,050) and 840 | 1,050 |
| Close | Adds the difference to the books, under the same number | none | 840 |
| Discard changes, instead of Close | Deletes the draft entries | none | 1,050 |

### 5.2 When the entries are worked out again

Many changes, such as another file, do not concern the books. So an open document is compared with its last closed
version (spec 0041 §5.4), and only a change that feeds the entries has them worked out again.

**What feeds the entries**

- **Every stored field does,** of the header, the lines and the rows inside lines, except:
  - a field that the rule names with `Ignored`;
  - a field with `[FeedsNoEntry]`. This mark is for a column that a distribution adds to a module's document. With it,
    the module's rule stays in force;
  - `Remark`, files, number, state, audit columns, the `Ordinal` of a line, and server-owned or derived columns.
- **A server-owned column may feed the entries all the same.** An example is the customer's name that closing prints on
  an invoice, because the tax fact holds it too. The component that fills in such a column then sets `WorkOutAgain` for
  that Close (spec 0055 §7.1).

**What follows from the comparison** is the same at Save, at Close and in the job of §4.1:

- **Nothing that feeds the entries differs:** steps and ledger checks do not run, whatever the GL accounts require by
  then.
  - A Save leaves no draft entries. A Close writes no entry, and neither asks for a day nor refuses one.
  - Only `AddRows` still runs. The table that it fills may hold a field that feeds no entry, such as an expected day
    (spec 0053 §7.1).
- **Something differs:** the whole document is worked out, with the present settings for its date. The ledger then
  compares part by part (spec 0047 §6.2):
  - A part that differs is reversed whole and posted anew. All other parts stay.
  - The entries of a part are compared as a set. A mere change of their order posts nothing.
  - When the posting date is changed and the month of the old day is open, every part that stands on the old day is
    reversed, and posted again on the new one.
- **A loaded document** is compared by the entries that the user typed (§5.6).

**A document of many employees** gives each of them a part of their own (`PartHead.EmployeeId`). With 7,000 employees of
20 entries each, leaving one out then adds 20 entries, which take that part back. As one single part it would add
279,980: 140,000 to take the old part back, and 139,980 for the other 6,999 employees.

**Example —** March is closed, and the signed copy of an invoice of March turns up. Farah opens the invoice, adds the
file and closes it again. No entry is written, and she is not asked for another day.

### 5.3 Work out again

Nothing posted follows a corrected rate or purpose by itself. To bring it into a closed document, the user opens the
document, presses **Work out again** and closes it.

- **The mark.** `work-out` sets `WorkOutAgain` on the open document. This changes the version, and stands in the
  history as "Worked out again". The answer has the new version, so a Close that follows meets no conflict.
- **What the tab shows** is what Close will change: for the invoice of spec 0043 §5.3, AED (4,050.00) and AED 4,150.00.
- **Close, Discard changes and Cancel** remove the mark.
- **It counts as a change.** Under the limit `FilesOnly` (spec 0041 §8.1) only files may change. So `work-out` on such
  an open document is refused with the code of the limit. When the limit came after the mark was set, Close is refused
  with the same code, until the changes are discarded.

### 5.4 Example: an invoice of 1,050 corrected to 840

`INV-0023` to Noor Stores is dated 10 March 2026: AED 1,000 plus 5% VAT. Noor Stores paid it in full on the same day,
with `RV-0007`. Farah opens the invoice, lowers the price to AED 800 and closes it again.

| Sequence | Transaction, all of 10 March | Trade receivables | Sales | VAT payable | Customer wallets |
|---|---|---:|---:|---:|---:|
| 5001 | `INV-0023`, part `main` | Dr 1,050 | Cr 1,000 | Cr 50 | |
| 5040 | `RV-0007`, a receipt into the bank | Cr 1,050 | | | |
| 5117 | reverses 5001 | Dr (1,050) | Cr (1,000) | Cr (50) | |
| 5118 | replaces 5001 | Dr 840 | Cr 800 | Cr 40 | |
| 5119 | `INV-0023`, part `wallet` | Cr (210) | | | Cr 210 |

- **The part `main` differs.** So 5117 takes the old one back, and 5118 takes its place.
- **The part `wallet` is new.** An extension of the settlement (spec 0052 §7.4) adds it: 210 was paid above what is
  left of the invoice, and goes to the wallet of the customer.
- **The receivable after it** is 1,050 − 1,050 − 1,050 + 840 + 210 = 0.
- **When March is closed,** Farah is asked once. She accepts 1 April, and all three new transactions stand there.

### 5.5 Cancel

Cancel ends a document and takes its entries back.

- **Every part that the document booked is reversed,** also when the document is open for changes. The rule does not
  run, and the changes made since it was opened never reach the books. Only an extension may add a part, such as the
  wallet that takes the money paid.
- **The reversal has the date of what it reverses** while that month is open. Otherwise the user is asked for the day.
  Tellma proposes the first open day, and whoever may open the month can open it instead (§4.3).
- **Cancel of a draft** deletes its draft entries. It needs the lock only when a document in force is canceled with it
  (§3.4).

**Example —** on 10 May Farah cancels `INV-0023` of 10 March, and March is closed. The window proposes 1 April. She
chooses 4 May, because the customer sent the goods back on that day. The invoice is taken back on 4 May, and March keeps
its figures.

### 5.6 Loaded documents

A loaded document (`IsLoaded`) came from an earlier system together with its entries (spec 0047 §9). No rule of Tellma
made these entries, so no rule can work them out again. Whoever corrects such a document corrects its entries directly,
as in a journal.

**The steps are those of any document:** Open for changes, Save, Close, Discard changes and Cancel. Cancel is the same
in every respect (§5.5). At Save and Close four things differ:

- **The posting rule does not run.** Of an extension only `Load` and `JudgeAsync` run. So it adds no part, but it can
  still refuse. Nobody settles more than is owed, and the tax of a filed return stays, as with any other document (specs
  0052 §7.5 and 0055 §8).
- **An extension may serve loaded documents too.** It says so with `ServesLoaded` (§8.2), and then runs in full.
  `WorkedOut` gives it the entries as the user leaves them. Its own parts are posted beside them, and its `AddRows` runs
  in the batch.
- **The user types the entries.** While the document is open, the section "In the books" of the tab Entries is a grid
  with the columns and the Details cell of a journal (spec 0050 §6.2). The user changes, adds and deletes entries
  there, and sees in the grid what will stand after the closing. In a foreign currency the user types the value too,
  because Tellma applies no rate.
- **Fields and lines change no entry.** The user may change them too, and puts right by hand whatever goes with the
  correction: a total, the VAT, or money that returns to a wallet.

A loaded journal is corrected on its lines instead, because each of its lines is an entry (spec 0050 §7).

**Example, an extension that serves loaded documents —** Acme books what concerns an earlier year on a GL account of its
own. An extension under all purchase invoices adds the entries that move it there. In May 2027 Farah lowers the rent on
a loaded invoice of 2026, whose months are closed. Her change counts in 2027, and the extension adds its part, as on any
other invoice.

**What Close demands of the entries**

| What | The rule |
|---|---|
| A transaction with a changed, added or deleted entry | It is taken back whole and posted again. All others stay. |
| Its balance | It must balance (`Ledger.NotBalanced`). |
| Its day | It keeps its own day. When that month is closed, §4.3 asks for another day. |
| An entry that the user changed or added | It passes every check of a new entry (spec 0047 §9). |
| An entry left as it was, in the same transaction | It passes only the checks of the load (spec 0047 §9). So it may lack a detail that its GL account requires today. |

**Example —** a loaded purchase invoice of 10 March has three entries: Dr Office rent 1,000.00 for the center `WH`, Dr
Recoverable VAT 50.00 and Cr Trade payables 1,050.00. The rent belongs to `SHOP-DXB`, and March is open. Farah opens the
invoice, changes the center of the first entry and closes the invoice. The transaction is taken back and posted again on
10 March. The entry of the VAT has no tax code, which Tellma asks for today. It was not touched, so it stays as it is.

**How the entries travel.** A Save of a loaded document may carry its entries:

```csharp
// on PostingDocumentEntity
[RequestOnly] public List<LoadedEntry>? LoadedEntries { get; set; } // null: the entries stay as they are
public sealed class LoadedEntry // and the columns of a journal line, without Text (spec 0050 §3.2)
{
    public long? EntryId { get; set; } // the entry in the books that it was; empty: a new one
    public string? PartKey { get; set; } // its transaction; empty: that of the entry before it
}
```

- **The list is complete.** A standing entry that it leaves out is deleted by the correction. The parts of an extension
  are neither in the list nor in the grid, because they are worked out each time.
- **An entry with an `EntryId`** keeps what the grid does not show, such as the line of the document that it names.
- **Save stores the difference** as draft entries (§4.1): what will be taken back, and what takes its place. Close posts
  the typed entries exactly so. Discard changes deletes them.
- **On any other document** the list is refused with `Gl.Posting.NotLoaded`.
- **The checks of the document itself,** such as its needed fields, hold as on any other document.
- **The mark `IsLoaded` stays,** also after a correction. So the next one is made in the same way.

A type whose entries come from a calculation for a whole month, such as payroll, brings a rule of its own for its loaded
documents.

## 6. Entries under another document

Some documents correct the entries of others. The usual case is a paper that is entered late, such as the receipt of
goods whose invoice is closed already. The correcting transaction then names two documents (spec 0047 §1):

| On the screen | Column | Names |
|---|---|---|
| Booked for | `BookedForId` | the corrected document, to whose entries the transaction belongs |
| Booked by | `BookedById` | the document that posted the transaction when it was closed |

Every other transaction is booked for the document that posted it. There `BookedById` is empty, and the screen names
neither. Each entry also names its line in each of the two documents (spec 0047 §3.2).

**What is taken back stays on its side,** as a negative amount. What is added is an ordinary entry.

**Example —** goods of AED 1,000.00 arrive on 10 March, and nobody enters their receipt. Their invoice `PI-0031` is
closed on 20 March. It finds no receipt, so it debits the supplier advance. On 5 April, while March is still open,
somebody enters the receipt `PR-0008` with the date 10 March and closes it. This posts the last two transactions of the
table, which leaves out VAT:

| Posting date | Booked for | Booked by | Debit | Credit |
|---|---|---|---|---|
| 20 March | `PI-0031` | – | Supplier advance 1,000.00 | Trade payables 1,000.00 |
| 10 March | `PR-0008` | – | Cost 1,000.00 | Accrued expense 1,000.00 |
| 20 March | `PI-0031` | `PR-0008` | Accrued expense 1,000.00, Supplier advance (1,000.00) | – |

- **The advance is taken back,** because the goods were there on 20 March. So its debit is negative, and it gets no
  credit.
- **The accrued expense** is cleared by an ordinary debit. Afterwards it stands at 0, and so does the advance.
- **The page of the invoice** shows the correcting transaction too, under "By other documents" (§7).
- **When March is closed already,** one question asks for the day of both transactions, and proposes 1 April (§4.3).
- **Not every later paper is a correction** (spec 0047 §8.3). Ordinary entries alone book goods that really arrive after
  their invoice, a receipt or a delivery below zero for days of a service that did not come, and a credit memo. A later
  paper that corrects the memo takes back with negative amounts, as here.

```mermaid
flowchart LR
    I["Invoice PI-0031<br/>of 20 March"] -->|"books"| T3["Its own part"]
    R["Receipt PR-0008 of 10 March,<br/>closed on 5 April"] -->|"books"| T1["Its own part"]
    R -->|"books"| T2["Correcting part<br/>of 20 March"]
    T2 -.->|"for"| I
```

In the code of the rule, `day` is 20 March, `line` a line of the receipt, and `invoiceLine` the `LineRef` (spec 0047
§6.1) of the invoice line that it corrects:

```csharp
public override IReadOnlyList<Type> Adjusts => [typeof(PurchaseInvoice)];
// in WorkOutAsync
TransactionBuilder fix = context.New(shape, new PartHead("division:20260320")
    { EventDate = day, PostingDate = day, BookedForId = invoice.Id });
Action<EntryDraft> lines = e => { e.Line = line; e.BookedForLine = invoiceLine; };
fix.Add("trade-accrued-expense", aed, 1000m, lines, side: EntrySide.Debit); // an ordinary entry
fix.Add("trade-supplier-advance", aed, -1000m, lines, side: EntrySide.Debit); // taken back
```

- **The rule names the corrected document** and the day of the part in the `PartHead` (spec 0053 §7.4).
- **Each entry names two lines:** `Line` in the document that is being closed, and `BookedForLine` in the corrected one.
  Either stays empty where no single line applies. The ledger stores type and `Id` of both (spec 0047 §3.2).
- **A negative amount** fits every slot here, because the transaction is booked for another document (spec 0048 §3.2).
- **`Adjusts` declares the types** that the rule corrects, or an interface for all types that implement it. The types of
  all steps count together. The posting batch compares them with the type in `core.Documents`. A document of any other
  type is a defect of the program (500).
- **The corrected document may be in any state,** also loaded or canceled. It is neither opened nor reversed, and gets
  no new version, history event or state. Its tab Entries shows the transaction under "By other documents" (§7).
- **The user needs no right to it.** Without one, no message shows its figures.
- **Each document takes back only what it booked.** So the correcting part stays when the invoice is closed again or
  canceled. Only the receipt takes it back.

## 7. The tab Entries

Every posting document has the tab Entries, which shows what the document does to the books. The GL module fills two
places on each type that has the extra `draft-entries` (spec 0042 §7.2):

- **`tabs`** with this tab, under the `id` `entries` and the `order` 10. So it stands in the main card of the page,
  after the tabs of lines and before Files;
- **`cancel.note`** with a sentence in the window of Cancel: "Its entries are reversed."

A page of its own may use `<tm-entries-tab type="acme.VanHire" [id]="id()" />`. The tab has these sections:

| Section | Shows |
|---|---|
| What closing will add | "Worked out 14 March 2026, 09:02", **Work out again**, and the draft entries, unfinished ones included. A reversal among them says "Taken back" |
| In the books | The standing transactions that the document booked, by posting date, with title, day, person and time; "Program correction" for `SourceKind.Correction`. On a loaded document that is open, this section is the grid of §5.6 |
| Corrected | A transaction and its reversal in one line, which opens: "Farah corrected it on 14 March 2026 · AED 1,050.00", or "Farah canceled it on …" when nothing replaced it |
| By other documents | Transactions that other documents booked for this one |

**The posting date** (§3.1) is a field above these sections, with the hint "Empty: the document date." In view mode it
shows only when it is filled. The tab leaves it out where the layout places the field in the header, as on a journal
(spec 0050 §6.1), and on a page that is not a document's.

**What a transaction shows**

- **Its title** is the label of its type, such as "Van hire" or "Journal". Draft transactions have a type too.
- **The other document** stands under the title when two are named, with a link. In the example of §6 the correcting
  transaction says "Booked by PR-0008" on the page of the invoice, and "Booked for PI-0031" on that of the receipt.
  On every other transaction there is no such line.
- **The columns** are GL account, Details (only those that are filled), Line, Currency and Amount (when an entry is in
  another currency), Debit and Credit. A total stands under each transaction.
- **A column that a distribution added** to entries (spec 0047 §4.3) stands among the details, under its label, where it
  is filled.
- **A reversal** keeps its side, with figures in parentheses.
- **The day** stands on top when a transaction counts on another day than its event date (spec 0047 §3.1): "Dated 28
  March 2026, posted on 1 April 2026."
- **A transaction that replaces another** says "Correction of 10 March 2026", which opens the pair.
- **The head of a corrected pair** begins with the person, as in the history (spec 0041 §5.2). The Arabic verb follows
  that person (spec 0037 Part W). Its object is the entry (القيد), which is masculine for every type of document:
  - corrected: «عمر صحّحه في 14 مارس 2026», «فرح صحّحته في 14 مارس 2026», and without a known gender «صُحّح بواسطة
    {actor} في 14 مارس 2026»;
  - canceled: «عمر ألغاه في 14 مارس 2026», «فرح ألغته في 14 مارس 2026», «أُلغي بواسطة {actor} في 14 مارس 2026».
- **A corrected pair** also says "Program correction" when the reversal has `SourceKind.Correction`.
- **An original and its reversal in two different months** are not folded. Both are "In the books", with the words of
  spec 0051 §3.5.
- **A card that only Close opens** (spec 0047 §3.3): an invoice card shows the code of the document, any other "New".

**The column Line** names the line of this document that an entry comes from, and leads to it (spec 0042 §9):

- **Its name** is the present `Ordinal` of the line, alone where the document has one kind of line: "3". With several
  kinds the label of the line's entity stands before it: "Material line 3".
- **When two documents are named,** the line of the other one stands below it: "PI-0031, line 2".
- **When the line was deleted since,** the name has no number and no link: "Material line, deleted", or "Line, deleted"
  with one kind of line.

**An unfinished draft entry** shows what it lacks. The missing list says how to mend it (§4.1):

| What is missing | The entry shows |
|---|---|
| The GL account | "No GL account" in its place |
| The center | "No center" among the details |
| The rate | "No rate" in place of its debit or credit, with the tooltip of spec 0050 §6.4; it counts as 0 in the totals |

**Who sees what**

- **Whoever may open the document** sees all that it booked, also for other documents, and its draft entries.
- **The last section,** its count and totals too, holds only what the right to entries admits (`Read` on
  `gl.LedgerLine`, spec 0047 §12). Under a limited right, or none, it has the notice "This section covers only the
  entries you may see." The notice falls away for a filter that is marked as needing none.

**When there is nothing to show, or not all of it**

| Case | The tab says |
|---|---|
| An empty needed field stops the work (§4.1) | "Fill what is missing to see the entries." |
| The document has no entries | "This document makes no entries." |
| A change feeds nothing | "Nothing changes in the books." |
| The page has unsaved changes | "Save to see the entries of your changes." |
| An error | "The entries could not be loaded", with Try again |

**Below 768 px** an entry is a card: GL account and amount with "Dr" or "Cr", the details under them.

**Reading the entries.** The tab calls the action `entries` when it is shown, and after a Save, an action or a
refresh. It gets 1,000 entries, and the next with "Show more". Whoever may also open the journal (spec 0051 §3.2) has
the link "Show in the journal".

The answer has row types of its own, read from the tables of the ledger. `gl.LedgerLine` would not do, because it leaves
out unfinished draft entries (spec 0047 §4).

```csharp
public sealed record EntriesArguments(int Skip = 0); // entries already shown, in the order of the sections
public sealed record DocumentEntries(DateTimeOffset? WorkedOutAt, bool OthersAreLimited, // the notice
    IReadOnlyList<EntriesSection> Sections, RelatedEntities Related); // the records that the entries name
public enum EntriesSectionKind { ToAdd, InBooks, Corrected, ByOthers }
public sealed record EntriesSection(EntriesSectionKind Kind, int EntryCount, decimal Debit, decimal Credit,
    IReadOnlyList<DocumentTransaction> Transactions);
public enum DocumentTransactionKind { Posted, Reversal, Draft, DraftReversal }
public sealed record DocumentTransaction(long Id, DocumentTransactionKind Kind, string Title, decimal Debit,
    decimal Credit, EntriesDocument BookedFor, EntriesDocument? BookedBy, // no BookedBy: BookedFor booked it itself
    IReadOnlyList<DocumentEntry> Entries); // and the columns of spec 0047 §3.1; a draft leaves some empty
public sealed record DocumentEntry(EntriesLine? BookedForLine, EntriesLine? BookedByLine,
    IReadOnlyDictionary<string, JsonElement>? Added); // the filled columns of a distribution (spec 0047 §4.3)
    // and the columns of spec 0047 §3.2; GL account, center and value may be empty
public sealed record EntriesDocument(int Id, string Type, string Code);
public sealed record EntriesLine(string Type, int Id, int? Ordinal, string Name); // no Ordinal: deleted since
```

**What else belongs to the page**

- **The details extra `draft-entries`** (spec 0015 §5.3) holds the draft entries alone, in the same shape. A page may
  ask for it with a Save.
- **`tmGlCenterFunction`** on `tm-document-lines` replaces an older function of the center when editing starts, and
  marks the line as changed (spec 0045 §3.3).
  - Its inputs `tmGlCenter` (`'Center'`) and `tmGlFunction` (`'MovementType'`) name the two properties.
  - A value under another movement root than the center's function stays, because the center does not lock it (spec
    0046 §3.2).

## 8. Checks and extensions

A module or a distribution can add rules of its own to a document type. A *check* looks at the document. An
*extension* looks at its entries, and may add some.

### 8.1 Checks registered by modules

An `IDocumentCheck<T>` (spec 0041 §6.1) is registered for one type, or for all that fit. At Open and Cancel it judges
the last closed version, and at Close the document that will be closed.

**The files of a closed month** are evidence for figures that are final. A built-in check protects those of an open
document while any transaction that it booked lies in a closed period:

- **Files may be added,** but none of the last closed version may be removed or get another caption.
- **A transaction that was taken back since** counts too, because the closed month still holds it.
- **The check sets** `Limit(KeepFiles, "Gl.Posting.FilesKept")`: "It has entries in a closed month. The files of the
  last closed version stay as they are."
- **For the page,** `LimitOnRecord` answers the same (spec 0041 §5.3). `ContributeDetails` looks for such a transaction
  in the round trip of the page.

**Example —** a sales invoice of 14 April also reports a delivery of 31 March (spec 0053 §7.4). Once March is closed,
its files stay, although April is open.

### 8.2 Extensions

An extension is a step like the rule (§3.2), but may serve many document types.

```csharp
public abstract class PostingExtension<T> : PostingStep<T> where T : PostingDocumentEntity
{
    public virtual bool ServesLoaded => false; // true: runs in full for loaded documents too, §5.6
}

contribution.PostingExtension(typeof(SettlementLimits<>)); // every type that meets its constraint
contribution.PostingExtension<VanHire, DeclaredTaxStop<VanHire>>(); // one type
```

- **It runs after the rule,** and sees in `WorkedOut` what the steps before it made.
- **It runs at Cancel too.** There `WorkedOut` is empty, and what the extension adds is all that will stand.
- **It has part keys of its own.** One that the document already has is a defect of the program (500).
- **`JudgeAsync`** sees what will be reversed and added, and may refuse, warn or ask. A Save lists what it finds
  (§4.1). It runs also when a check has found a problem, so an entry may lack its GL account.

**Example, a stop on the entries —** `DeclaredTaxStop<T>` (spec 0055 §8) refuses to change the tax of a filed quarter.
Its `JudgeAsync` compares the tax facts that `plan.Reverse` takes back with those of `plan.Add`. A change that only
adds a wallet part passes.

## 9. A one-time correction

A new release changes nothing that is posted. When a release corrects a posting rule, the documents closed before it
keep the old entries. So such a release brings a *correction*: it lists these documents, somebody reviews the list,
and lets it run.

```csharp
public sealed class VanHireCostCorrection : CorrectionJob<VanHire> // implements ICorrectionJob
{
    public override string Key => "acme.van-hire-cost-2026"; // kept for good
    public override string Filter => "DocumentDate >= '2026-07-01' and DocumentDate < '2027-01-01'";
    // to leave out a document whose entries differ for another cause, override this and return false:
    // protected virtual bool Includes(DocumentPlan plan) => true;
}
contribution.Correction<VanHireCostCorrection>();
```

- **`Filter`** says which documents are compared.
- **`Includes`** may leave out documents whose entries differ for another cause.
- **Three kinds of documents are always passed over** (§9.2): those that are open for changes, those whose tax in a
  filed return would change, and loaded ones.
- **The title and the reason** of the correction are the resources `Correction_acme_van-hire-cost-2026` and
  `…_Reason`.

### 9.1 What is stored

One table has a row for each correction, and the other a row for each document that a correction found.

**`gl.Correction` → `gl.Corrections`** is a stack that is read only. The provisioning step `gl.corrections` (order
180, after the chart) adds one row per declared key. Its `ContentKey` is a hash of the keys.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Key` | `varchar(64)` | no | `[NaturalKey, WriteOnce]` |
| `State` | `varchar(8)` | no | `New`, `Listing`, `Listed`, `Running`, `Done` |
| `ListedAt`, `RunAt` | `datetimeoffset(3)` | yes | when the latest list, and the latest run, was started |
| `ListedById`, `RunById` | `int` | yes | → `core.Users` |
| `JobId` | `int` | yes | the latest job; no foreign key, because old jobs are cleaned up |

**`gl.CorrectionDocument` → `gl.CorrectionDocuments`** is a read-only stack too. Index: (`CorrectionId`, `Outcome`,
`Moved`).

| Column | Type | Null | Rules |
|---|---|---|---|
| `CorrectionId`, `DocumentId` | `int` | no | unique together; `[References(typeof(Document))]` |
| `PostingDate` | `date` | yes | first day on which it would add entries |
| `Moved` | `decimal(19,4)` | yes | half the sum of the absolute changes per GL account, in the functional currency |
| `Fingerprint` | `binary(32)` | yes | SHA-256 over reversals, additions, days, warnings and answers |
| `Outcome` | `varchar(9)` | no | `Listed`, `LeftOut`, `Corrected`, `Skipped` |
| `Reason` | `varchar(64)` | yes | why it was left out or skipped: a code of §9.4, or that of a refusal |

`PostingDate`, `Moved` and `Fingerprint` are empty only where the entries could not be worked out.

**Example of `Moved` —** the entries of §5.4 change Sales by 200, VAT payable by 10 and Customer wallets by 210. Trade
receivables end where they were. So `Moved` is (200 + 10 + 210) / 2 = 210.00.

### 9.2 What it does

Between the list and the run, a person leaves out what should stay as it is:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> New
    New --> Listing: list
    Listing --> Listed: finished
    Listed --> Running: run
    Running --> Done: finished
    Listed --> Listing: list
    Done --> Listing: list
    Listing --> New: failed or canceled
    Running --> Listed: failed or canceled
```

The rights are those of `gl.Correction` (§10). The codes begin with `Gl.Corrections` (§9.4).

| Action | From → To | Right | What it does | Refusals |
|---|---|---|---|---|
| `list` | `New`, `Listed`, `Done` → `Listing` → `Listed` | `Run` | A job lists the documents of the filter whose entries would change | `.Busy` |
| `preview` | `Listed`, `Running`, `Done` | `Read` | Answers for one row its present `Outcome` and `Reason`, its `DocumentEntries` (§7) and its findings (spec 0041 §6.2) | `.Busy`, `.NotListed`, `.WrongState` |
| `leave-out`, `take-in` | `Listed` | `Run` | Moves up to 1,000 rows between `Listed` and `LeftOut` | `.Busy`, `.NotListed`, `.WrongState` |
| `run` | `Listed` → `Running` → `Done` | `Run` | A job corrects the rows still `Listed` | `.Busy`, `.NotListed`, `.WrongState` |

- **`.Busy`** is the refusal while the correction lists or runs. `preview` gets it only while the correction lists.
- **`.NotListed`** is the refusal when there is a newer list than the one that the user saw. For that, every action but
  `list` sends the `ListedAt` that the user saw.
- **`.WrongState`** is the refusal when neither of these holds and the table does not allow the action in the present
  state. So `run` gets it in `New`, and `leave-out` in `Done`.
- **`preview` of a corrected row** is not refused, also when the run corrected it after the page was loaded. It works
  nothing out: `Outcome` is `Corrected`, and there are no entries and no findings.

**How the jobs work a document out**

- **It is worked out as at Close,** with `IsCorrection` set. No `IDocumentCheck` runs.
- **A question** takes its proposed answer. No month is opened.
- **A document that is open for changes** is judged by its last closed version. It is skipped, and a later `list` finds
  it again.
- **The list and `preview` judge each document alone,** against the books as they stand.
- **The run also counts the documents that it has corrected before.** So a document that depends on one of them may get
  other entries than those listed. It is then skipped with `.Changed`.
- **A new list** finds such a document with its new figures. It also finds one whose entries differ only since the run.

**Example —** two invoices bill one purchase, and the second adjusts what the first left (spec 0053 §7.4). The run
corrects the first one and skips the second. After "List again", the next run corrects the second one.

**What the list holds**

- **Only documents in force** (§1) are listed.
- **Loaded documents are never listed,** because no rule made their entries (§5.6). The page tells their number (§9.3).
- **A new list keeps what a person left out or took in,** and the corrected rows. Rows that it does not find are deleted
  when it ends.
- **A row that a person took in** keeps the reason for which it had been left out. So a `Listed` row with a reason is
  one that somebody took in.
- **Such a decision is about the document,** so it stands also when the entries of the row have changed since, for
  example by another rate. The row shows the new figures, and a run takes only the list that its user saw.

A row that is left out or skipped has a reason:

| Case | Outcome | Reason |
|---|---|---|
| Its rate was replaced since it was closed | `LeftOut`, at first | `.RateReplaced` |
| Its purposes changed since it was closed | `LeftOut`, at first | `.PurposeChanged` |
| A person left it out | `LeftOut` | `.ByHand` |
| It is open for changes, or was opened since the list was made | `Skipped` | `.Open` |
| A step or the ledger refuses it | `Skipped` | the code of the refusal |
| A question has no proposed answer | `Skipped` | `.Asks` |
| At the run its fingerprint differs from the list | `Skipped` | `.Changed` |

**Left out at first** are documents whose entries may differ for another cause than the corrected rule. So the list does
not take them by itself, but a person may take them in.

**Filed tax.** `DeclaredTaxStop<T>` (§8.2) is a step that refuses. So a correction skips each document whose tax in a
filed return it would change, with `Trade.TaxDeclared`. A document of a filed quarter whose tax stays as it is can be
corrected.

**The run**

- **It takes 100 documents at a time,** in the order of Close (§4.2). Each batch is one transaction under the lock, with
  `SourceKind.Correction`, posted by whoever started the run. A document that is skipped does not stop the rest.
- **When a batch would hold too many entries** (`Ledger.TooManyEntriesTogether`, spec 0047 §7), the document that does
  not fit goes to the next batch. One that alone passes this limit gets a batch of its own.
- **Closed months stay closed:** the entries go to the first day of the next open month.
- **Only entries change.** A document keeps its version, its history and its prints. So an invoice that was sent to a
  tax platform can be corrected too.
- **A job that was interrupted,** by a restart of the server for example, goes on where it stood.
- **When a job cannot tell whether a batch was saved,** because the connection was lost during the commit, it runs again
  (spec 0020 §3.4). The listing writes nothing but the list. The run saves the `Outcome` of a row in the same
  transaction as the entries of its document, so it corrects no document twice.
- **After a job that failed or was canceled,** `Listing` counts as `New` and `Running` as `Listed`. What is corrected
  stays so.

**A key that the release does not declare** keeps its row. Its actions are refused with `.Retired`. The page has that
text as a notice, and its buttons are off.

The jobs `gl.correction-list` and `gl.correction-run` have `CommitsInSteps`, and report how many documents of all are
done.

### 9.3 The pages

**The list "Corrections"** (`financials`, order 96) has the columns Correction, State, Listed on and Run on, and a
filter on State. An empty list says "No corrections in this release."

**The page of one correction** begins with a card, which shows:

- Reason;
- Listed and Run, each with time and person, and with the label Started while that job works;
- how many documents are open for changes, which also stand under Passed over, and how many were loaded.

What stands around the card depends on the state:

| State | Buttons | Below the card |
|---|---|---|
| `New` | List the documents | "Not listed yet. Nothing changes until you let the correction run." |
| `Listing` | Stop | a bar: "200 of 512 documents compared" |
| `Running` | Stop | a bar: "100 of 151 documents corrected"; the tabs |
| `Listed` | Correct 151 documents; List again | the tabs, or "No document needs this correction" without the first button |
| `Done` | List again | the tabs |

**The rows**

- **Tabs,** each with its number: To be corrected, until it is done; Corrected, once it ran; Left out; Passed over,
  for `Skipped`.
- **Columns:** Number, Document date, Posting date, then Reason on the last two tabs, and Moved on all but the last. A
  `Moved` of 0 reads "No amount": only details or quantities change.
- **Order:** the largest amount first, then the latest date. The last row has the sum.
- **Below 992 px** a reason stands under its row.
- **On a phone** a row shows Number and Moved, or on the tab Passed over Number and Document date. It unfolds to the
  rest.

**The window of one document**

- **The number of a row** opens the `preview` in a window: reason, dates, `Moved`, warnings, and the entries under
  "What the correction will add", or what stops the document. The menu of every row does the same.
- **Previous and Next** go through the page.
- **A corrected row** leads to its document instead. For one that was corrected since the page was loaded, `preview`
  answers `Corrected`, and the page then opens the document.

**The buttons**

- **Leave out and Take in** show in the state `Listed` only. They stand in that window, in the menu of the row, and
  above the table for the ticked rows, with their number and sum.
- **Correct** asks first: "Correct 151 documents? Their entries are taken back and posted again. AED 7,287.70 moves to
  other GL accounts." Below it stand:
  - "92 documents from closed months: the new entries count on 1 October 2026.", or "on later days" when they differ;
  - "The documents themselves stay as they are.";
  - "This can't be undone."
- **Stop** cancels the job, and shows to whoever may do that (spec 0020 §11.2). In a run it asks: "Stop the
  correction? What is corrected stays corrected. You can correct the rest later."

**While a job works, and after it stopped**

- **Under the bar** stands "You can leave this page. The bell shows how far it is."
- **After a listing that did not end,** a notice says "The listing stopped at 10:14 before it was complete. List the
  documents again."
- **After a run that did not end,** it says "The run stopped at 10:22. 100 documents are corrected and stay so.
  Correct the others to finish."
- **After a failure** the notice adds the reference for support.

### 9.4 Texts

All codes begin with `Gl.Corrections`. The first four refuse an action, and the first sentence of each is the title
of its window. The others are the reasons that a row can have. Where an Arabic text names a person, the verb follows
the person's gender (spec 0037 Part W): «بدأته سارة», «بدأه عمر».

| Code | English | Arabic |
|---|---|---|
| `.Busy` | It is already running. Sara Ahmed started it at 10:20. Wait until it is done. | التصحيح قيد التشغيل بالفعل. بدأته سارة أحمد الساعة 10:20. انتظر حتى ينتهي. |
| `.NotListed` | There is a newer list. Sara Ahmed listed the documents again at 10:20. Look at the new list first. | توجد قائمة أحدث. أعادت سارة أحمد حصر المستندات الساعة 10:20. راجع القائمة الجديدة أولًا. |
| `.Retired` | This correction is no longer offered. It is not part of this release. What it corrected stays corrected. | لم يعد هذا التصحيح متاحًا. فهو ليس جزءًا من هذا الإصدار. ويبقى ما صُحّح كما هو. |
| `.WrongState` | The correction is in another state now. Reload the page. | تغيّرت حالة التصحيح. أعد تحميل الصفحة. |
| `.Open` | It is open for changes. | المستند مفتوح للتعديل. |
| `.RateReplaced` | Its exchange rate was replaced after it was closed. | استُبدل سعر صرفه بعد إقفاله. |
| `.PurposeChanged` | The setting that chooses its GL accounts changed after it was closed. | تغيّر بعد إقفاله الإعداد الذي يحدد حسابات الأستاذ لقيوده. |
| `.ByHand` | Left out by hand. | استُبعد يدويًا. |
| `.Asks` | Its new entries raise a question that only a person can answer. | تثير قيوده الجديدة سؤالًا لا يجيب عنه إلا شخص. |
| `.Changed` | Its entries changed after the list was made, perhaps because another document was corrected first. Choose List again. | تغيّرت قيوده بعد إعداد القائمة، ربما لأن مستندًا آخر صُحّح قبله. اختر «إعادة الحصر». |
| any other | Its new entries are refused. Choose its number to see why. | رُفضت قيوده الجديدة. اختر رقمه لمعرفة السبب. |

## 10. Rights and assistants

The rights of a document type also cover its entries: posting needs no right to entries.

**On a document type**

- **`Read`, `Save` and `Post`** are those of spec 0041 §9. `Post` covers `close`, `open`, `discard` and `cancel`. Its
  filter is judged on the document as the action leaves it. A loaded document needs no further right (§5.6).
- **No right of its own limits the days.** Without a filter, whoever may close a document may let its entries count on
  any open day. A filter on `Post` may compare the dates of the document (spec 0041 §9). It does not look at the entries
  that closing takes back or books for another document.
- **To open a closed month** from the window of a document takes the right `Open` on `gl.Period` besides (§4.3).

**On entries** there is one right, `Read` on `gl.LedgerLine` (spec 0047 §12). It decides what the section "By other
documents" shows, and who has the link to the journal (§7).

**On `gl.Correction`**

- **`Read` and `Run`** are its rights. A row shows only to whoever may open its document. A notice counts the others:
  "This list covers only the documents that you may open. 7 more are not shown."
- **`Run` needs `Read`** on the type without a filter. Without it the buttons of §9.3 are off, with the reason:
  "Whoever runs it must be allowed to see all van hires. Ask your administrator."

**An assistant** has the tools of spec 0041 §10, and also `entries`, `work-out` and `preview` (§9.2), which only reads.
The transitions and the other actions of §9 are hidden from it. It reads draft entries with `entries`, because its Save
answers no extras (spec 0016 §11.5).

## 11. Errors

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Ledger.PeriodClosed` | 409 | the question of §4.3; its answer is `PostOnDay`. For the refusal with the same code (422) see spec 0047 §7 | `document`, `documentDate`, `postingDate`, `what` (`new`, `parts`, `takenBack`), `dates` of these entries, `booksStart`; in `periods` per closed one: `name`, `mayOpen`, and for a user who may open it `closedBy`, `closedAt`; per open month: `from`, `to`; `dayForOthers`, the day proposed beside `openPeriod` where a month stays closed |
| `Gl.Posting.ReversedLater` | 409 | a warning of §4.3 | `document`, `period`, `date` |
| `Gl.Posting.EntriesDiffer` | 409 | the warning of §4.4 | `document`, `shownAt`, `fingerprint`; per GL account with another amount, 20 at most: `glAccount`, `before`, `after`; the number of the others: `more` |
| `Gl.Posting.PeriodIsClosed` | 422 | §4.3: only the posting date changed, and the entries stand in a closed period | `document`, `period` |
| `Gl.Posting.NotLoaded` | 422 | §5.6: entries are sent for a document that was not loaded, at `loadedEntries` | `document` |
| `Gl.Posting.FilesKept` | 422 | the reason of the limit of §8.1 | – |
| `Gl.Posting.RuleFailed` | – | in the missing list of a Save only | `traceId` |
| `Gl.Corrections.Busy`, `.NotListed` | 422 | an action of §9.2 | `correction`, `by`, `at` |
| `Gl.Corrections.Retired`, `.WrongState` | 422 | an action of §9.2 | `correction` |

The text of `Gl.Posting.NotLoaded` is "The entries of PI-0031 follow from its lines. Change the lines." The Arabic:
«قيود PI-0031 ناتجة عن بنوده. غيّر البنود.»

Also raised here: `Gl.Rates.*` and `Gl.PostingDate.*` (spec 0043 §10), `Core.Busy` and `Core.FiguresMoved` (spec 0037
§E.4), and the codes of specs 0047 §7 and 0048 §4. A Save lists these codes, but `Gl.PostingDate.BeforeDocument` refuses
the Save too (§3.1).

## 12. Startup, telemetry, performance

**What is registered**

- **`GlFeature`:** the 409 codes of §11, the three jobs, the schedule, and the stacks of §9 with their provisioning
  step and rights.
- **`tmGlFeature()`:** the fills of places of §7, the pages of §9.3, and with `tmQuestions` (spec 0037 §I.3) the
  components for `Ledger.PeriodClosed` and `Gl.Posting.EntriesDiffer`.

**The startup check `gl.posting-documents`** refuses a wrong declaration and names the class:

- **Document types:** a mapped `PostingDocumentEntity` without `PostingDocument<…>()`; a service that is not derived
  from that of §3.4.
- **Rules:** two rules of one feature with the same first day; a type without a rule for every date.
- **Steps:**
  - a constructor with parameters;
  - a member of `Writes` that is no settable property, or an `Ignored` that is no stored field;
  - an `Adjusts` that fits no document type.
- **Corrections:** two with one key, a `Filter` that does not compile, or a missing text.

**Telemetry** uses the meter `Tellma.Module.Gl`.

- **Histogram** `tellma.gl.posting.work` in ms, by `document.type` and `stage` (`save`, `close`, `cancel`, `job`).
- **Logs,** without amounts and names: `PostingRuleSlow` (over 500 ms), `PostingRuleFailed`, `CorrectionRun`.

**Performance** at the 95th percentile, with 10 million entries and warm caches:

| Operation | Round trips | Target |
|---|---|---|
| What the draft entries add to a Save of 50 lines | none | 20 ms |
| Close, also of an open document, up to 10 entries | 2, and 1 for each round of questions (§4.2) | 150 ms; lock held 15 ms |
| Close of 100 documents, 1,000 entries | the same | 3 s; lock held 300 ms |
| `entries`, 50 entries | 1 | 50 ms |
| `preview` | 2 | 150 ms |
| `gl.draft-entries` and the jobs of §9, 100 documents | 3 | 6 s |

## 13. Testing

**Conformance.** `PostingDocumentConformanceTests<T>` extends `DocumentConformanceTests<T>` (spec 0041 §12.4). A test
class for a type gives what that section names: its harness, `NewCompleteDocument(ordinal)` and what these documents
stand on. Its cases stand in the two layers of that section.

**In every pull request** each type goes through its *short life*. All types share one company, and no month is closed
there. For a type that posts, the same case also asserts:

- the draft transactions of the Save equal those that Close posts;
- after Cancel, every GL account and every detail is back where it was.

The `PostingSuite<T>` of the type (below) runs in every pull request too.

**The deep cases** run once a week for all types, and every night on the level `strict`. The platform runs them in full
for its own types and for `acme.VanHire`. A case that closes a month has a company of its own. They assert:

- **A batch equals one by one:** 20 documents are closed together, in the round trips of one, and canceled. Then 20
  new ones with the same ordinals are closed singly, in the same company. Both times the entries are the same, apart
  from the ids and numbers of the documents and of the cards that they open.
- **Draft equals posted:** the draft transactions of a Save equal those that the next Close posts, with the lines that
  their entries name, apart from the id of a card that Close opens. For an open document they include the reversals and
  what each replacement replaces. None is left after Close, Discard changes, `cancel` and `cancel-draft`.
- **Opening moves nothing:** after Open, and after a Save of each changed amount, the books hold what they held before.
- **A reversal nets to zero:** after Cancel, every GL account and every detail is back where it was.
- **An empty text stops no draft:** with each needed text emptied in turn, a Save has the same draft entries, and the
  missing list names the text.
- **Unchanged posts nothing:** Open followed at once by Close writes no entry. Neither does a Close after the lines were
  put in another order, or after a change of each field that feeds nothing, `Remark` included where the type shows it. A
  Save of such a change leaves no draft entries.
- **Closed month:** each document gets one question, which proposes the first open day. A `true` takes this day, and
  another open day is taken as well. The document date stays, and the entries stand on the day that was answered. With
  `openPeriod` the month is open afterwards, and the entries stand on their own day.
- **"Check again" writes nothing:** it lists what the Save that follows lists, and the draft entries and what was shown
  stay as they were.
- **A posting date before the document date** is refused at Save, with `Gl.PostingDate.BeforeDocument` at `postingDate`.
- **Files of a closed month:** a document opened after its month closed has the limit `KeepFiles` in the extra
  `document` and in `missing`.

**`PostingSuite<T>`** compares documents of a distribution with entries that are written down beforehand. It reads
them from `Postings/*.json` (spec 0038 §8). Each file is for a document that needs no other before it, and that closes
without a question.

A file has `type`, `document` (the body of a Save, with records as `@` and their code) and `entries`. An entry names
records by code, and has:

- `part`, `role`, `glAccount`; `line` where it names one, as collection and ordinal, such as `lines:2`;
- `postingDate` and `eventDate` where they are not the document date;
- `debit` or `credit`, the value in the functional currency; `currency` and `amount` where the entry is in another
  currency, an amount of 0 included;
- `valueQuantity` with `valueUnit`, `controlQuantity` with `controlUnit`, `exchangeKind`, `tax` and every detail that
  is filled, named like the columns of spec 0047 §3 without `Id`.

Any difference fails the test, also a value of the entry that the file does not name.

**Unit** (`test/module/gl/Tellma.Module.Gl.Tests/Posting/`)

- the rule in force on 31 December and 1 January, of a distribution and a module, and under `UseEntity`;
- which fields feed the entries, also in rows inside lines and with `[FeedsNoEntry]`;
- one step that asks one code twice for a document throws;
- `e.From(line)`, with the line that it names, also on an entry of the balance sheet;
- where a problem shows (§4.2), also one of an exchange line;
- each refusal of the startup check (§12).

**Integration** (`test/core/Tellma.Core.IntegrationTests/Gl/`): posting and correcting

- **The examples** of §2 and §5.4 come out to the figure, with March open and with March closed. A test extension
  frees the money.
- **Requirements that came later.** On 1 June a GL account begins to require an employee. An open document of May closes
  after a file was added, and is refused with `Ledger.DetailRequired` after its amount was changed.
- **Work out again.** After a rate was replaced, a closed document is opened and worked out again. It is then closed,
  and in a second case its changes are discarded. Under `FilesOnly` the refusals of §5.3 come.
- **Another posting date.** An open document gets a later posting date in an open month. All that stood on the old day
  is reversed and stands on the new one. A part with a day of its own stays.
- **One part per employee.** One of three employees is left out of an open document. Closing it adds the reversal of
  that employee's part and nothing else.
- **Entries under another document** (§6): the example comes out to the figure, with the negative debit on the advance
  and both lines on each entry. `BookedById` is filled on the correcting transaction alone. The receipt is then
  corrected, and at last canceled. In a second case the invoice is canceled, and the correcting part stays.
- **Loaded documents** (§5.6). The example comes out as written, with the entry of the VAT as it was loaded. Then:
  - Only the transaction with the change is taken back. A second transaction of the document stays.
  - An entry that is changed without its needed detail is refused with `Ledger.DetailRequired`, and so is an added one.
    A transaction that does not balance is refused.
  - A field and a line are changed, and no entry: nothing is posted.
  - Save keeps the typed entries, `work-out` and the night job pass them over, and Discard changes deletes them.
  - The document is canceled. Another is opened after a correction, and has the grid again.
  - Its month is closed: the window of §4.3 comes, with both choices.
  - A change that takes an invoice below what was settled is refused, and so is one of the VAT of a filed quarter.
  - Entries sent for a document that was not loaded answer `Gl.Posting.NotLoaded`.
  - A test extension with `ServesLoaded` adds its part and its row at the first correction, and works both out again at
    the second. Its part is not in the grid. The same extension without `ServesLoaded` adds nothing.
- **Many documents.** When one of 100 is refused, nothing is written. 100 new documents with 100 cards take the round
  trips of §12.
- **The lock at Cancel.** A draft and a closed document are canceled together, under the lock. A draft alone is canceled
  while somebody else holds the lock.
- **The order of several documents.** One document brings money and a later one uses it. Both are sent with the latest
  first. They are closed together, their transactions are numbered by document date, and they are canceled together.
  `JudgeAsync` gets them by document date at Close, and the other way round at Cancel.
- **Each draft alone.** Two drafts take money that is enough for one. A Save, `work-out` of both and the night job list
  nothing. A Close of both is refused.

**Integration:** days, on 10 May with March closed

- `INV-0023` is lowered. The window proposes 1 April and offers each day from there to 11 May, which is tomorrow. The
  user chooses 1 May. All three transactions of §5.4 stand there.
- The answer is applied first. In one request with a Save, checks and steps see 1 May as posting date, and so does a
  filter on the right.
- While the window is open, somebody closes April, or opens March. The old answer writes nothing, and the window comes
  again: with 1 May as its proposal after the first, and not at all after the second.
- An answer is refused, and nothing is written, when it names a day of March, a day before the document date or the day
  after tomorrow. So is one without a day and without `openPeriod`.
- Three open documents of March are closed together. One only got a file, one a change that leaves its entries the same,
  and the amount of the third was changed. The question names the third alone. After a yes the other two have the
  posting date that they had before.
- Two documents of 28 March with the same figures are closed together. Each has a question of its own: an answer for the
  first leaves that of the second open. Each then gets another day.
- A document of 28 March with the posting date 1 April gets the date 10 April. The Save with the stored posting date
  empties it. One with the posting date 5 April is refused.
- `INV-0023` is canceled: the window proposes 1 April, the user chooses 4 May, and the reversals stand there. The
  posting date of the document stays empty. In a second case the user opens March, and they stand on 10 March.
- The invoice of 2 May corrects the receipt of 20 March, and the user is asked for the day of the correction only. The
  window proposes 1 April. The user chooses 15 April. The invoice counts on 2 May and the correction on 15 April. Its
  text is changed and it is closed again: nobody is asked, and the correction stays on 15 April.
- `INV-0023` gets the new document date 10 April. The warning and the new entries are those of the example in §4.3.
- A clerk without the right `Post` saves a document of March: the draft entries take the first open day (§4.1).
- A van hire is saved with the date 28 March before March is closed. Close asks for the day and does not warn of other
  entries, also when a later day than the proposed one is chosen.
- A document of 28 March that counts on 1 April, after March is opened again: it stays in April, and comes back to 28
  March once its posting date is emptied.
- The same with April closed: the emptied posting date, and one of 5 May, are listed at Save and refused at Close with
  `Gl.Posting.PeriodIsClosed`. With a lower amount too, the new entries stand on 28 March and the reversal on 1 May.
- The limit `KeepFiles` holds for a document with parts in March and in April, and for one whose entries of March were
  taken back in April.
- A document dated 11 May, tomorrow, is closed. One dated 12 May is refused with `Gl.PostingDate.Future`.

**Integration:** a month opened from the window of a document, on 10 May with March closed

- A user with `Open` on the period chooses it: March is open, its event names the document, and the entries count on 28
  March. A user without the right is offered no such choice, and `openPeriod` answers 403. So it is for a user whose
  filter of `Open` leaves March out.
- A step refuses the closing in the same request: March is closed as before, and has no event.
- Three documents of March and one of February are closed together. Each month is opened once.
- The example of several months in §4.3: `openPeriod` with 1 January 2027 opens January and February alone, and every
  entry stands on the day that the example gives. Without a day the answer gets `Required` at `answers.postingDate`.
  With a day and without `openPeriod`, all entries of the four months take that day, and no month is opened.
- Somebody else opens March while the window is open. The choice to open it then closes the document, and March has the
  event of the other user alone.
- The company's check warns of the opening: this is asked after the choice, and not when another day is chosen. When the
  check refuses, the choice is not offered. Neither is it for a document before the start of the books.

**Integration:** what was shown, and races with the write held back

- A purchase of EUR 1,000.00 is saved at 4.05. The rate becomes 4.15, the job runs, and another user works the document
  out again. Close asks, with 4,050.00 and 4,150.00. It also asks after a draft without a rate.
- The same with "Check again" before Close: the page lists nothing of it, and Close still asks.
- A center gets another function after the Save. Close asks, with the sentence in place of the table. With another Save
  in the same request it does not ask.
- A yes to other entries than those of the window. The amounts of 25 GL accounts differ, and the window shows 20 and
  "and 5 more". While nothing changes, a yes closes the document. In each of these cases it writes nothing, and Close
  asks again:
  - one of the other 5 amounts changes while the window is open;
  - the window says that only details have changed, and the center gets a third function while it is open;
  - another answer, given in the same window, changes a detail of an entry.
- `work-out` and the night job run while a Save, a Close or a Cancel of the same document is under way (§4.1).
- The connection is lost while the night job commits a batch: the job runs again, and each document has its draft
  entries once.
- A balance moves during each of the three attempts: the answer is 503, and no entry is written.
- Two users close many documents that use the same balance, at the same time: the second request works its documents
  out again.

**Integration:** steps and the tab Entries

- A step throws: a Save goes through and lists `Gl.Posting.RuleFailed`, and a Close answers 500.
- A Save without the number of the paper and with two GL accounts missing has draft entries and lists all three gaps.
  Without an amount there are no draft entries. An empty needed field that feeds no entry does not stop them.
- A step opens a card for the rule, and asks a question with a value, on a type without a service of its own. It fills a
  member of `Writes` with the answer, and the member is stored. One that `Writes` does not name throws.
- An answer at Close adds a line, in one case through a step and in another through a check. The line is stored, and
  its entry has the id of the line.
- A step reads a balance that no `Load` asked for, and proposes lines. A Save stores these lines once, and `work-out`
  never stores them.
- A step asks a question while such a balance is missing, and not once it is there. Close does not ask it.
- A step refuses in `JudgeAsync`, as in the example of §8.2: a changed amount is refused, and listed at Save. A changed
  wallet passes.
- The tab of a type with two kinds of line names "Material line 3". After the lines were put in another order it names
  the new number, and after the line was deleted no number. With one kind of line the number stands alone.
- The correcting transaction of §6 has "Booked by" on the page of the invoice and "Booked for" on that of the receipt,
  each with the lines of both documents. A transaction that a document booked for itself has neither.
- Draft entries without a GL account, without a center and without a rate stand in the tab with what they lack.
- A column that a distribution added to entries stands in the tab with its value, on a draft entry and on a posted one.
- Draft and standing transactions have the label of their type as title. `entries` takes one round trip.

**Integration:** corrections

- A correction is listed and run over these documents:
  - some of closed months;
  - an open and a canceled one, and a loaded one, which the list does not have and the card counts;
  - two of a filed quarter: one whose tax would change is skipped with `Trade.TaxDeclared`, and the other is corrected;
  - one that is opened, and one that is closed again, after the review;
  - one with a replaced rate, one without its center, and one that a step refuses;
  - two of which the second depends on the first: the run skips the second with `.Changed`, and a new list and run
    correct it.
- A new release adds one key and drops another: the first has a row, and the actions of the second are refused with
  `.Retired`.
- A reader who may open only some of the documents sees their rows, and the notice of §10 counts the others.
- A row left out and one taken in stay so in the next list, also after a listing that was stopped, and with a rate that
  was replaced between the lists.
- The process is killed between two batches: the run goes on where it stood. A run is stopped between two batches: the
  correction is `Listed` again, and what was corrected stays so.
- The connection is lost while the listing commits: it runs again, and each document stands in the list once.
- The connection is lost while the run commits a batch, once before and once after the database has saved it: the run
  goes on, and each document is corrected once.
- With `MaxEntriesTogether` = 1,000, a run over documents that write 600, 600 and 1,400 entries, reversals included,
  corrects all three, in three batches.
- A run on an older list is refused with `.NotListed`, and a second run at the same time with `.Busy`. Each action is
  refused with `.WrongState` in a state in which §9.2 does not allow it.
- During a run, `preview` of a row still to come answers `Listed` with its entries. Of a row that the run has corrected
  it answers `Corrected`, without entries or findings.

**Integration:** rights

- To a user without a right to entries, the tab looks the same whether it hides entries or has none to hide. The entries
  that the document booked itself are all there.
- A document with 2,500 entries shows 1,000, and the others with "Show more".
- Of the actions of §9, only `preview` is among an assistant's tools.

**Browser** (English and Arabic; four widths; axe)

- A van hire from the first Save to Cancel, and the example of §5.4. In Arabic the head of its corrected pair has the
  form for a woman.
- One document of a closed month, and two, each with another day than the proposed one. A day of a closed month keeps
  the button off. The posting date is then emptied on the tab Entries.
- The same window for a user who may open the month, with both choices, by keyboard alone.
- A loaded document is corrected in the grid of the tab Entries.
- A document of 10 November 2026: the day 1 January 2027 brings the sentence on the year, and 1 December does not.
  With April as the first month of the year, neither does.
- A journal of a closed auditor's period, alone and in a list, with the sentence on its tick.
- Several closed months, of which the user may open some: both fields of a day, and the names of the months.
- A correction listed, stopped and finished.

## 14. Definition of done

- §2 to §12 are built and pinned by §13; the figures of §12 are measured each night.
- The reference distribution has `acme.VanHire`, a correction and both test classes.

## Decisions record

| # | Decision | Reason |
|---:|---|---|
| 1 | Every field feeds the entries unless the code says no. | When the code forgets to say no, entries are worked out needlessly, but the books stay right (§5.2). |
| 2 | What was shown is kept apart from the draft entries. | The night job may refresh the drafts, and Close still tells the user what changed (§4.4). |
| 3 | Opening a document takes nothing back. | A large document would otherwise add its entries twice more, and a paid invoice would look overpaid until it is closed again (§5.1). |
| 4 | A loaded document is corrected on its entries. | Nobody can say by which rule the earlier system made them (§5.6). |

## Review flags

1. **One day for all entries of a document whose months stay closed** (§4.3). The alternative is a day for each of
   these months. Flips if a company often corrects entries of several closed months with one document.
