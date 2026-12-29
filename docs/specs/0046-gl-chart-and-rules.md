# Spec: GL Chart and Rules

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

**Status:** Proposed. Not implemented yet.

## Context

Every entry in the ledger names a GL account. This spec holds what a company says about its GL accounts, and
the code that applies it:

- the **chart**: the GL accounts, and the tree of statement lines on which they stand;
- the **rules**: what an entry on a GL account must also name, such as the supplier or a quantity;
- the **purposes**: which GL account a posting rule uses for "trade payable" or "rounding";
- the **movement types**: why a balance changed, and the function of an expense;
- the **tax codes** and their rates.

The company edits all of it. A posting rule, which works out the entries of a document, never holds the code of a
GL account. It asks for a purpose, and the company's own table answers. The GL account that is found then says
what the entry must name:

```mermaid
flowchart LR
  rule["Posting rule"] --> purpose["Purpose:<br/>one row wins"]
  purpose --> gl["GL account"]
  gl --> line["Its line"]
  gl --> details["Its rules"]
  line --> entry["What the entry<br/>must name"]
  details --> entry
```

## Goals / Non-goals

**Goals**

- A few rows on a GL account say which details it asks for, with which names and values (§5).
- A change of the details that a GL account takes, or of what splits its balance, never leaves a balance that the new
  rules could not have made (§6).
- A purpose finds exactly one GL account, and a conflict shows when the table is saved (§7).
- One validator serves the ledger, the journal's form and the pickers (§9).
- A new company starts with a chart, and a check says what it still lacks (§11).

**Non-goals:** any company's own chart; versions of the chart by date; limits on balances; rules that
users write as expressions; withholding tax and reverse charge.

## 1. Placement and vocabulary

| What | Where |
|---|---|
| Entities, attributes and interfaces | `Tellma.Module.Gl.Abstractions`, namespace `Tellma.Module.Gl.Chart` |
| Implementations | `Tellma.Module.Gl`, the same namespace |
| Declarations of the pages | `@tellma/module-gl` |
| Layouts, field groups and everything of §9.4 | `@tellma/module-gl/chart` |

- **Contract blocks** are sketches: names and shapes are normative.
- **Enum columns** have the `[MaxLength]` that the tables give, such as 12 for varchar(12).
- **History.** The five roots are `StatementLine`, `MovementType`, `GLAccount`, `Purpose` and `TaxCode`. They and
  their children are `[Temporal]`, so earlier versions are kept. The roots are also `[ShowAsOf]`: their pages can
  show a record as it stood at a past moment (spec 0039 §9).

| Word | Meaning |
|---|---|
| **detail** | What an entry names besides its GL account and amount: a card, an item, a quantity, … (§5.1). |
| **locked** | A detail with one possible value: Tellma fills it in and nobody changes it (§5.4). |
| **splits** | The GL account keeps one balance for each value of the detail. |
| **top center** | The one center without a parent. It stands for the whole company (spec 0045 §1). |
| **lowest center** | A center with none below it, other than the top (spec 0045 §1). |
| **movement root** | The top row of movement types that a statement line names. Entries on its GL accounts name a row below it (§3.2). |
| **side** | *Income side*: Income, Expense. *Balance-sheet side*: Asset, Liability, Equity. *Statistical* is a side of its own. |

The tables of this spec point to each other like this:

```mermaid
erDiagram
  MovementType |o--o{ StatementLine : "is the movement root of"
  StatementLine ||--o{ GLAccount : "gives the type of"
  GLAccount ||--o{ GLAccountDetail : "has rules"
  GLAccountDetail ||--o{ GLAccountDetailValue : "admits or leaves out"
  Purpose ||--o{ PurposeRow : "has rows"
  PurposeRow ||--o{ PurposeCondition : "applies under"
  GLAccount ||--o{ PurposeRow : "is named by"
  TaxCode ||--o{ TaxRate : "has rates"
```

## 2. What a distribution writes

A distribution adds two things. It declares a purpose for each question that its own posting rules ask, and it
ships the chart that its companies start with.

**A purpose, and a posting rule that asks for it.** Acme books the deposits of its customers. Which GL account
holds them may depend on the customer and the currency, so the rule passes both. The label and the hint of the
purpose are the resources `Purpose_acme_deposits` and `Purpose_acme_deposits_Hint`.

```csharp
public sealed class AcmePurposes : IPurposeCatalog
{
    [Purpose(Deposits, PurposeConditions.Card | PurposeConditions.Currency, StatementSection.Liability)]
    public const string Deposits = "acme.deposits";
}

PurposeAsk deposit = new(AcmePurposes.Deposits, CardId: customerCardId, CurrencyId: currencyId);
PurposeAnswers found = await resolver.ResolveAsync(document.DocumentDate, [deposit]);
int? glAccountId = found.GLAccountId(deposit);   // null: found.Problems says why
```

**The chart** is a set of embedded JSON files, all optional (§11.1).

```csharp
public sealed class AcmeGlSeed : GlSeedFiles { protected override string Folder => "Seed/Gl"; }

contribution.Singleton<IPurposeCatalog, AcmePurposes>().Singleton<IGlSeed, AcmeGlSeed>();   // in AcmeFeature
```

```json
{ "glAccounts": [
    { "code": "1510", "name": { "en": "Equipment, cost" }, "line": "property",
      "details": { "MovementType": { "except": [ { "movementType": "depreciation" } ] } } },
    { "code": "2110", "name": { "en": "Trade payables" }, "line": "payables", "closedToJournals": true,
      "details": { "Card": { "values": [ { "cardKind": "gl.Supplier" } ] }, "InvoiceCard": {} } } ],
  "purposes": {
    "acme.deposits": [ { "glAccount": "2310" },
                       { "glAccount": "2320", "when": { "currency": [ "USD", "EUR" ] }, "from": "2026-01-01" } ] } }
```

This file says:

- **Equipment, cost** admits every movement type of its line but Depreciation.
- **Trade payables** is closed to manual journals, and each of its entries names a supplier and an invoice. A rule
  with nothing in it, such as `"InvoiceCard": {}`, is Required, and it splits the balance where the detail may split
  (§5.1, §5.4).
- **The purpose** `acme.deposits` finds 2310. From 1 January 2026 it finds 2320 for USD and EUR, because that row
  names a condition and the first one names none (§7.3).

Two needs go beyond the files:

- **Another field on GL accounts** takes an entity derived from `GLAccount` (spec 0012 §2.8).
- **A check that no rule of §5 can state** belongs to the document type (spec 0049).

## 3. Statement lines and movement types

Two trees say what the figures of the ledger mean. A statement line says where a balance is reported. A movement
type says why it changed.

Both are `ActivatableTreeEntity`, and both have these columns:

- `ParentId`;
- `Code`, nvarchar(50), the natural key;
- `Name`, nvarchar(255), in each language;
- `Concept`, varchar(255), an element of the IFRS taxonomy, or empty.

### 3.1 `gl.StatementLine` → `gl.StatementLines`

One tree gives the lines of the financial statements, and with them the type of every GL account: one that stands
on a line of the section Asset is an asset.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Section` | varchar(12) | no | `Asset`, `Liability`, `Equity`, `Income`, `Expense`, `Statistical` |
| `MovementRootId` | int → `gl.MovementType` | yes | a top row; entries name a movement type under it. When empty, the nearest line above that has a root gives it |
| `CreditBalanceLineId` | int → `gl.StatementLine` | yes | where a balance sheet shows a balance on the unusual side: for an asset line a liability line, or the reverse. Label: "Line for opposite balances" |

- **Section.** The user picks it on a top row. The service writes it to all rows below, in the same batch.
- **`Statistical`** is for GL accounts that count quantities only, such as days of leave. Their entries
  carry no money (spec 0047 §7).

**A balance on the unusual side** is an asset in credit, as when a customer has paid too much, or a liability in
debit. A balance sheet shows it on the line of `CreditBalanceLineId`.

- The side is judged on the date of the balance sheet, for each currency and each value of the details that split
  the balance.
- No entry is posted. Every other report keeps the balance on its own GL account (spec 0051 §7.1).

**Example —** On "Trade receivables", Noor Stores is 300 in credit and another customer owes 1,000. The balance
sheet shows 1,000 under "Trade receivables" and 300 under "Credit balances of customers", not a net 700.

### 3.2 `gl.MovementType` → `gl.MovementTypes`

A movement type is the cause of a change. A top row names a statement or a note, such as Cash flows. The rows
below it name causes, such as Receipts from customers.

| Column | Type | Null | Rules |
|---|---|---|---|
| `IsAssignable` | bit | no | an entry may name it; off on headings |
| `IsProgramOnly` | bit | no | only posting rules write it, such as the effect of exchange rates on cash |

A statement line names one top row as its movement root, or none. The root decides what an entry on its GL
accounts names:

| GL accounts on lines for | Movement root | An entry names |
|---|---|---|
| Cash and bank | Cash flows | Receipts from customers, Payments to suppliers, … |
| Property; investment property; goodwill; intangible assets | one root for each | Additions, Disposals, Depreciation, … |
| Equity | Changes in equity | Issue of shares, Dividends, … |
| Provisions | Changes in provisions | New, Used, … |
| Operating expenses | Functions of expense | Cost of sales, Administration, … |
| Receivables, payables, tax, revenue, finance costs | none | nothing |

**The function of an expense** is a movement type too. It says what the expense serves. The center of the entry may
give it (spec 0045 §3.3):

- **The center has a function** that stands under the movement root of the GL account's line. It is filled in and
  locked. Another one is refused (`Ledger.MovementTypeNotAllowed`, spec 0047 §7).
- **The center has none,** or one outside that root. The user or the posting rule chooses.

**Example —** Office rent is booked for Head office, whose function is Administration. The entry gets
Administration, and Selling is refused. If the line "Credit losses" has a root of its own, Administration does not
stand under it. So the user picks the movement type of a credit loss, also for Head office.

### 3.3 Changing the trees

A tree changes in place, for all dates: the reports of past months follow it too. To leave the past as it is, a
company opens a new GL account.

| Change | Rule |
|---|---|
| Rename, new code, activate, deactivate | always allowed |
| `IsAssignable` off, `IsProgramOnly` on | always allowed; the set-up check (§11.2) lists the centers and rules that need another row |
| Delete | refused while anything names the row (`Fk.InUse`) |
| A line gets another section, by a move or on a top row | always allowed within one side; otherwise refused while a GL account on it or below has an entry (`Gl.StatementLines.SectionFixed`) |
| Another movement root applies, because a line, its root or a movement type moved | asks first when entries exist (`Gl.MovementTypes.RootChanged`), because those entries keep what they name |

*Asks first* means that the save warns, and goes through once the user says yes (§13).

An inactive row or GL account is hidden in lists and pickers (spec 0037 Part O). It never blocks a posting.

## 4. GL accounts

A GL account is one row of the chart. It stands on one statement line. Its fields say which currency and unit it
takes, and which documents may post to it. What an entry on it must name is the matter of §5.

### 4.1 `gl.GLAccount` → `gl.GLAccounts`

It is a `TopLevelEntity` and `IActivatable`. With `[DisplayNameSource("Name", Prefix = nameof(Code))]` it reads
"1510 - Equipment, cost", and a search finds it by its code, its name or both.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | nvarchar(20) | no | natural key; may change |
| `Name` | nvarchar(255), one per language | no | |
| `StatementLineId` | int → `gl.StatementLine` | no | any line |
| `CurrencyId` | int → `gl.Currency` | yes | the only currency allowed; empty = any |
| `UnitId` | int → `gl.Unit` | yes | unit of the quantity where the entry names no item |
| `IsPostable` | bit | no | new entries allowed; on by default |
| `ClosedToJournals` | bit | no | left out of the manual journal |
| `OnlyFromType` | varchar(128) | yes | the only document type that may post here; value set `gl.PostingDocument` |
| `IsActive` | bit | no | server-owned; off = hidden (§3.3) |

A change of `IsPostable`, `ClosedToJournals` or `OnlyFromType` holds for what is posted after it, reversals excepted,
as in §6. So the last two can be lifted for one journal, and set again once it is closed.

**Names of types.** Two value sets say which names a column may hold (spec 0037 Part V). So the page offers a list
with labels, and any other name is refused with `Validation.ValueNotInSet`:

- **`gl.PostingDocument`** has every document type that posts entries. It serves `OnlyFromType`.
- **`gl.CardKind`** has every kind of card. It serves `CardKind` in §5.3 and §7.1.
- **The GL module fills both** from the registered types, those of a distribution included. The names never change
  (spec 0037 §C.4).

### 4.2 Changing the currency, the unit and the line

Posted entries rely on these three fields. So a change is refused when it would contradict an entry:

| Change | Rule |
|---|---|
| One currency → any; an empty unit → one | always allowed |
| Any currency → one; one → another | refused while a posted entry has another currency (`Gl.GLAccounts.CurrencyInUse`) |
| One unit → another, or none | refused while a posted entry without an item carries a quantity (`Gl.GLAccounts.UnitInUse`) |
| Another line on the same side | always allowed, for all dates; asks as in §3.3 when another movement root applies |
| A line on another side | refused once an entry exists (`Gl.GLAccounts.SideFixed`) |

**A used GL account keeps its side,** because its entries follow the rules of that side: an expense names a lowest
center, an asset the top center (§5.2). The same holds for a whole statement line (§3.3).

- **Both refusals give the way out:** "Open a new GL account on the right line, and move the amount there with a
  journal voucher."
- **Reports on earlier dates** still show the amount in the old place.

**Example —** Acme opened 5210 "Rent deposits" under expenses by mistake, and posted 3,000 to it. Farah opens 1650
"Rent deposits" on an asset line, and closes a journal voucher: debit 1650 and credit 5210, 3,000 each. She also puts
1650 into every row of a purpose that names 5210 (§7.1).

## 5. The details that a GL account asks for

An entry names more than a GL account and an amount: a supplier, an invoice, a quantity. Each of these is a
**detail**. For each detail a GL account may have one **rule**. It says whether an entry must name the detail,
with which values, and under which label. Where there is no rule, the section of the GL account decides (§5.2).

### 5.1 The thirteen details

| Detail | On the entry | A rule may list | May split |
|---|---|---|---|
| `Center` | `CenterId` | centers | no |
| `Card` | `CardId` | card kinds, types of other party, cards | yes |
| `InvoiceCard`, `PurchaseCard`, `SalesCard` | the column of that name | — | yes |
| `Employee` | `EmployeeId` | employees | yes |
| `Item` | `ItemId` | item families, items | yes |
| `MovementType` | `MovementTypeId` | movement types | no |
| `ValueQuantity`, `ControlQuantity` | the quantity and its unit | — | no |
| `ServicePeriod` | `ServiceFrom`, `ServiceTo` | — | no |
| `DueDate`, `PaymentChannel` | the column of that name | — | yes |

- **The enum** `EntryDetail` has these thirteen names.
- **Kinds of card.** A card fills `Card`, unless the `[CardKind]` of its kind names another detail, such as
  `InvoiceCard` (spec 0044 §6.1).
- **A quantity** takes the unit of spec 0045 §6. Where there is no unit, it is neither asked for nor required, as
  for the control quantity of an item without a control unit. Save refuses a GL account that requires a value
  quantity and gives it no unit (`UnitRequired`, §5.4).
- **Zero is not empty.** A quantity of 0 fulfils Required; an empty one does not.

**The owner of a card.** An invoice, purchase or sales card belongs to a supplier or a customer. The column that
says to whom is the `Owner` in its `[CardKind]`.

- On the balance-sheet side, where the GL account admits suppliers or customers in `Card`, a card that the entry names
  in `Card` must be that owner. So an entry on Trade payables for Gulf Paper LLC cannot name an invoice of another
  supplier.
- Elsewhere the two are not compared. Equipment may name its purchase card alone.

### 5.2 What holds without a rule

The section of the GL account's statement line decides, detail by detail:

| Detail | Income, Expense | Asset, Liability, Equity | Statistical |
|---|---|---|---|
| `Center` | required, a lowest center | top center, filled in | top center, filled in |
| `MovementType` | required when the line has a movement root, else forbidden | the same | the same |
| `ValueQuantity` | optional | forbidden | required |
| `ServicePeriod` | optional; when empty, both dates become the posting date | forbidden | forbidden |
| every other detail | optional | forbidden | forbidden |

The balance sheet is strict for a reason: an unplanned detail there would leave pieces of a balance that nobody
clears.

### 5.3 The tables

A rule is one row for a detail of the GL account. The values that it admits, or leaves out, are rows below it.

**`gl.GLAccountDetail` → `gl.GLAccountDetails`** is a `ChildEntity`, the collection `Details` of the GL account. It
is unique by (`GLAccountId`, `Detail`). Clone copies it.

| Column | Type | Null | Rules |
|---|---|---|---|
| `GLAccountId` | int → `gl.GLAccount` | no | parent |
| `Detail` | varchar(20) | no | `EntryDetail` |
| `Rule` | varchar(12) | no | `DetailRule`: `Required`, `Optional`, `Forbidden` |
| `SplitsBalance` | bit | no | only for a detail that may split (§5.1), and never on the income side |
| `AllowsUnspecified` | bit | no | `Card` and `Employee` only: the record "0" may be named |
| `Label` | nvarchar(100), one per language | yes | the detail's own name on this GL account |

**`gl.GLAccountDetailValue` → `gl.GLAccountDetailValues`** is a `ChildEntity` of the detail, with at most 500 rows.
It has `DetailId`, the parent, and `IsExcept`, a bit that leaves the value out. Exactly one of these columns is
filled. The program checks it (`ValueNotForDetail`, §5.4), and a `[Check]` in the database repeats it (spec 0037
Part B):

| Column | Type | Means |
|---|---|---|
| `CardKind` | varchar(128), value set `gl.CardKind` | any card of this kind |
| `OtherPartyTypeId` | int → `gl.OtherPartyType` | any other party of this type |
| `CardId` | int → `gl.Card` | this one |
| `ItemId` | int → `gl.Item` | this one |
| `ItemFamilyId` | int → `gl.ItemFamily` | any item of this family |
| `CenterId` | int → `gl.Center` | this row and every one below it |
| `MovementTypeId` | int → `gl.MovementType` | this row and every one below it |

### 5.4 How a rule is read

The columns and values of §5.3 mean this:

- **Admitted values.** Rows without `IsExcept` are alternatives. Without any such row, every value is admitted. A
  row with `IsExcept` always takes its value away.
- **Movement type.** The value must also stand under the line's movement root. On a line without a root, a rule
  that lists movement types makes the detail required, and the listed rows alone decide.
- **Locked.** A required detail with one possible value is locked: one card or item, one lowest center, one
  assignable movement type.
  - A card kind, a type of other party or an item family never locks, even while it has a single record.
  - Inactive and program-only values count as possible ones.
  - An optional detail with one value stays empty until the user fills it.
- **Label.** Where it is empty, the detail takes the label of the only card kind admitted ("Supplier"), else its own
  ("Card").
- **Record "0"** stands for no one in particular. Its id tells it from other cards (`GlCardIds.IsNoOne`, spec 0044
  §9). Without a rule, and in a new one, it is admitted on the income side only. A detail that admits it is never
  locked.
- **Splits.** When `SplitsBalance` is on, the GL account keeps one balance for each value of the detail. When it is
  off, the balance is kept without the detail.
- **A new rule,** on the page or in a seed file, starts as Required, and splits where it may.

**Example —** A rule on `Item` lists the family Postage, and the item "Prepaid postage label" with `IsExcept`. It
admits every item of the family but the label. A Required rule that lists only the label locks it.

Save refuses a rule that cannot work. All codes begin with `Gl.GLAccounts.`:

| Code | When |
|---|---|
| `RuleNotAllowed` | a `Center` rule outside the income side; a `Center` or `MovementType` rule that is not Required |
| `RuleNotAllowed` | a `MovementType` rule that lists no values, on a line without a movement root |
| `RuleNotAllowed` | `ServicePeriod` Forbidden on the income side; `ValueQuantity` not Required on Statistical |
| `SplitNotAllowed` | a split on the income side, on a forbidden detail, or on one that may not split |
| `ValueNotForDetail` | a value of another detail, any value on a forbidden one, or a row that fills no column of §5.3 or several |
| `NothingAdmitted` | no value is left, or a listed movement type stands outside the line's movement root |
| `UnitRequired` | `Item` is not required, but either `ControlQuantity` is, or `ValueQuantity` is while `UnitId` is empty |

`UnitRequired` counts what is required without a rule too (§5.2). So a Statistical GL account needs a unit, or a rule
that requires the item: "Leave earned" is saved with the unit `WORKDAY`, and refused with neither.

### 5.5 Examples

Every rule in this table is Required:

| GL account | Rule | What the form asks for (§9.2) |
|---|---|---|
| Equipment, cost | `MovementType`, except Depreciation | the list without Depreciation |
| Equipment, accumulated depreciation | `MovementType`, only Depreciation | Depreciation, locked |
| Trade payables | `Card`, kind `gl.Supplier`; `InvoiceCard` | Supplier, then Invoice: only those of that supplier |
| Share capital | `Card`, type Shareholder, label "Shareholder" | Shareholder; a movement type such as Issue of shares |
| Prepaid postage | `Item`, one item; `ValueQuantity` | the item "Prepaid postage label", locked, and a quantity |

**Example —** Prepaid postage holds 200 labels for 6,000. Acme uses 40 of them, and then the supplier lowers the
price by 600. The second entry has a quantity of 0, which fulfils the rule:

| What happens | Debit | Credit | Amount | Labels | Prepaid postage afterwards |
|---|---|---|---:|---:|---|
| Acme uses 40 labels | Postage expense | Prepaid postage | 1,200 | 40 | 4,800 and 160 labels |
| The price is lowered | Trade payables | Prepaid postage | 600 | 0 | 4,200 and 160 labels |

## 6. Changing a rule in use

A company may change the rules of a GL account that has entries. The change holds for every entry posted after it,
whatever its date. Reversals are excepted, because they repeat their original (spec 0047 §8). Posted entries keep what
they name.

This can strand a balance. Once the employee is required, for example, every new entry names one, and none can clear
what was posted without one. So outside the income side, a change of which details a GL account takes waits until every
balance is zero, even for a detail that does not split. All entries behind an open balance then follow the same rules.

The table compares what holds before the change with what holds after it, the defaults of §5.2 included. The first row
that fits a change decides. *Free* means that no balance stands in the way:

| Change | Income side | Other sides |
|---|---|---|
| Label | free | free |
| Another movement root applies | as §3.3 says | as §3.3 says |
| A detail changes between Required, Optional and Forbidden | free | only while every balance is zero |
| A detail starts or stops splitting | free | only while every balance is zero |
| Admitted values, record "0" | free | asks first when a balance stands on a value that is taken away |

- **A balance** is one combination of currency, units and all details that split before or after the change.
  It is zero when its amount, its value and both quantities are.
- **The refusal** is `Gl.GLAccounts.BalancesNotZero`. It gives the number of balances and no card's name: "Open a
  new GL account and move the balances there with a journal voucher." Where §4.1 keeps journals off, it adds that
  both GL accounts must admit them until that voucher is closed.
- **The warning** is `Gl.GLAccounts.BalancesOnRemovedValues`: "2 balances stand on values that this change takes
  away", with a link to the statement of the GL account.
- **Only a detail that splits** has balances on its values. So a change of the admitted movement types asks nothing.

**Example —** "Prepaid expenses" splits by purchase card. Its entries also name the employee, which does not split.
On `PUR-0046` stand 100 debit for Farah and 100 credit for Omar, so its balance is zero.

- Splitting by employee is refused: Farah would stand at 100 debit and Omar at 100 credit. Once a journal has cleared
  both, the change is accepted.
- Making the employee optional, or taking its rule off, is refused too while 500 stand open on `PUR-0047`.

**While others post.** The refusals here, in §3.3 and in §4.2 rest on posted entries, and somebody may post while
the change is being saved:

1. Validation reads the entries through `ILedgerReader` (spec 0047 §11), without a lock. It counts every entry, also
   those that the user may not see. A change that is refused ends here, and so does one that asks first, until the user
   says yes. Nothing is written.
2. The save then takes the lock `gl.posting` (spec 0037 Part E). Under it, `AssertUnmoved` compares what step 1 read
   with what stands there now (spec 0047 §11).
3. If something was posted there since step 1, nothing is written, and the save runs again (`SaveAttempts = 3`, spec
   0037 §F.2).

For a change of the rules, the steps are:

```mermaid
sequenceDiagram
  Page->>Server: Save the changed rules
  loop until written, at most 3 attempts
    Server->>Database: read the balances, no lock
    break the check refuses the change, or asks first
      Server-->>Page: the reason or the question, nothing is written
    end
    Server->>Database: lock gl.posting, AssertUnmoved
    alt nothing was posted on the GL account since
      Database-->>Server: the rules are written
    else something was posted on it
      Database-->>Server: nothing is written
    end
  end
  Server-->>Page: saved, or not saved after 3 attempts
```

## 7. Purposes: finding the GL account

A posting rule knows what it books, such as rounding or a customer's deposit, but not on which GL account. It asks
for a **purpose** and passes the facts of its case. The company keeps a small table for each purpose, and one row of
it gives the answer.

### 7.1 The tables

- **`gl.Purpose` → `gl.Purposes`** is a `TopLevelEntity`, with `Code` varchar(64), its server-owned natural key. One
  row exists for each purpose declared in code (§11.1).
- **`gl.PurposeRow` → `gl.PurposeRows`** is a child of the purpose, with at most 500 rows. It is a `DatedChildEntity`
  and `IEndDated`, with `[Dated(Overlap = DatedOverlap.OwnRule, OpenStart = true)]` (spec 0039 §3).
- **`gl.PurposeCondition` → `gl.PurposeConditions`** is a child of the row, with at most 200 rows.

| `gl.PurposeRow` | Type | Null | Rules |
|---|---|---|---|
| `PurposeId` | int → `gl.Purpose` | no | parent |
| `GLAccountId` | int → `gl.GLAccount` | no | in a section that the purpose allows |
| `From` | date | yes | empty = always |
| `To` | date | yes | the first day on which the row does not hold (spec 0039 §3.3); empty = no end |
| `Note` | nvarchar(255) | yes | |

A condition has `RowId`, the parent, and exactly one filled column, checked as in §5.3 (`Gl.Purposes.KindNotAllowed`).
The columns form five **kinds**. All but `CurrencyId` are those of §5.3, with the same meaning:

| Kind | Columns |
|---|---|
| Card | `CardKind`, `OtherPartyTypeId`, `CardId` |
| Center | `CenterId` |
| Currency | `CurrencyId` (int → `gl.Currency`) |
| Item | `ItemId`, `ItemFamilyId` |
| Movement type | `MovementTypeId` |

- **Values of one kind** are alternatives, but every kind that the row names must be met. A row with center North and
  the currencies USD and EUR applies to North in either of the two.
- **A row without conditions** always applies.

### 7.2 Declaring a purpose

A purpose is a constant in a catalog, with the kinds of condition that its rows may use:

```csharp
public sealed class PurposeAttribute(string code, PurposeConditions conditions = PurposeConditions.None,
    params StatementSection[] sections) : Attribute   // on a public const string of an IPurposeCatalog
{
    public bool Optional { get; set; }   // §11.2 does not report it as missing
    public bool OwnLine { get; set; }   // Tellma adds the line: nobody picks its center
}
[Flags] public enum PurposeConditions { None = 0, Card = 1, Center = 2, Currency = 4, Item = 8, MovementType = 16 }
[CollectionService] public interface IPurposeCatalog;   // every registered catalog counts
```

- **`conditions`** are the kinds that the posting rules supply. Save refuses a condition of another kind
  (`Gl.Purposes.KindNotAllowed`).
- **`sections`** say where the GL account may stand. Save refuses one that stands elsewhere
  (`Gl.Purposes.SectionNotAllowed`). A purpose that names no section takes any GL account.
- **`OwnLine`** marks a purpose for lines that Tellma adds itself, such as rounding. Nobody picks the center of such a
  line, so the set-up check reports a GL account that admits several (`CenterOpen`, §11.2).
- **Codes** match `^[a-z][a-z0-9]*\.[a-z][a-z0-9-]*$`. In the key of a label, `_` stands for the `.` of the code (§2).
  Startup refuses a bad or repeated code and a missing label.
- **`Code`** carries `[ValueSet("gl.Purpose")]`, a set built from all catalogs (spec 0037 Part V).

The GL module declares these in `GlPurposes`, without conditions. Pages and messages show the label. Its key is as
in §2, such as `Purpose_gl_rounding`:

| Purpose | Label | Sections | For |
|---|---|---|---|
| `gl.rounding` | Rounding differences «فروقات التقريب» | Income, Expense | differences below one minor unit (spec 0048); `OwnLine` |
| `gl.exchange-gain` | Exchange gain «أرباح فروقات الصرف» | Income, Expense | gains on exchange; `OwnLine` |
| `gl.exchange-loss` | Exchange loss «خسائر فروقات الصرف» | Income, Expense | losses on exchange; `OwnLine` |
| `gl.input-tax` | Tax on purchases «ضريبة المشتريات» | Asset, Liability | recoverable tax on purchases |
| `gl.output-tax` | Tax on sales «ضريبة المبيعات» | Asset, Liability | tax on sales |
| `gl.tax-settlement` | Tax to pay or to recover «الضريبة المستحقة أو القابلة للاسترداد» | Asset, Liability | the net tax due to or from the authority (spec 0048 §9.4); `Optional` |

**A tax GL account** is one that a row of `gl.input-tax` (side Purchase) or `gl.output-tax` (side Sale) names,
whatever its dates. One GL account may be both. Spec 0048 §9.4 says when its entries need tax facts.

### 7.3 Which row wins

The date is the document's date. The most specific row wins:

1. Keep the rows that are in force on the date and whose every kind is met. A kind for which the case has no value is
   not met.
2. The row that names the most kinds wins.
3. Between rows that name the same kinds, the one whose conditions lie wholly inside the other's wins: one
   bank over "any bank account", a center over the one above it.
4. No row is left: `Gl.Purposes.NotFound`. No winner: `Gl.Purposes.Ambiguous`.

So every ask ends in one of three ways:

```mermaid
flowchart TD
  any{{"Is a row in force,<br/>with every kind met?"}} -->|"no"| none["Gl.Purposes.NotFound"]
  any -->|"yes"| most{{"Does one name<br/>the most kinds?"}}
  most -->|"yes"| wins["It gives the GL account"]
  most -->|"no, several do"| inside{{"Same kinds, and one lies<br/>wholly inside the others?"}}
  inside -->|"yes"| wins
  inside -->|"no"| clash["Gl.Purposes.Ambiguous"]
```

### 7.4 The check at Save

Save refuses a table in which two rows could apply and neither wins. So a conflict shows while the table is edited,
and not in the middle of a posting. All rows of a purpose are saved and checked together, so the order of typing does
not matter.

- **Overlap.** Two rows overlap when they share a day, and also a value of each kind that both name. That holds even
  when no case falls under both today.
- **The same conditions** in two rows that share a day are refused (`Gl.Purposes.SameConditions`).
- **No winner.** An overlap that neither row wins is refused (`Gl.Purposes.RowsOverlap`), unless it is covered.

An overlap is **covered** when other rows decide every case in it. The check goes in two steps:

1. Cut the shared days at every `From` and `To` of the table.
2. In each stretch, every combination of shared values must lie inside one row that wins over both.

**Example —** The company has three lowest centers: North, South and West. Farah types rows 1 and 2:

| Row | Center | Currency | From, To | GL account |
|---:|---|---|---|---|
| 1 | North, South | any | always | 4100 |
| 2 | any | USD | always | 4200 |
| 3 | North, South | USD | to 30 June | 4300 |
| 4 | North, South | USD | from 1 July | 4301 |

Rows 1 and 2 name one kind each, and both apply to North in USD. Save marks both rows and says:

> Rows 1 and 2 both apply to Center North, South with Currency USD, and neither is more specific. Add a row
> for exactly this case, or change one of the two.

- **Add this row** fills in a third row with these conditions and the shared dates.
- Farah ends it on 30 June and adds row 4 for the time after. The table is accepted.
- If row 4 started on 2 July, one day would not be covered. Save would refuse rows 1 and 2 with "On 1 July 2026,
  rows 1 and 2 both apply …", and offer a row for that day.

The accepted table answers like this in May:

| Case | Row | GL account |
|---|---:|---|
| North in AED | 1 | 4100 |
| West in USD | 2 | 4200 |
| South in USD | 3 | 4300 |
| West in AED | none | `Gl.Purposes.NotFound` |

A tree, a family or a type may change later, and two saved rows may then clash. The set-up check lists them
(`PurposeAmbiguous`, §11.2).

### 7.5 The resolver

Posting rules ask through `IPurposeResolver`. One call takes all asks of a document or a bulk posting.

```csharp
public sealed record PurposeAsk(string Purpose, int? CardId = null, int? CenterId = null,
    int? CurrencyId = null, int? ItemId = null, int? MovementTypeId = null);
public interface IPurposeResolver   // scoped
{
    Task<PurposeAnswers> ResolveAsync(DateOnly date, IReadOnlyList<PurposeAsk> asks);
    Task<PurposeExplanation> ExplainAsync(PurposeExplainRequest request);
    ValueTask<IReadOnlyList<int>> NamedAsync(string purpose);   // ids, in the order of the codes
}
public sealed class PurposeAnswers
{
    public int? GLAccountId(PurposeAsk ask);
    public IReadOnlyList<PurposeProblem> Problems { get; }   // each once; Code: .NotFound or .Ambiguous
}
public sealed record PurposeProblem(string Code, PurposeAsk Ask, IReadOnlyList<int> RowIds);
public sealed record PurposeExplainRequest(DateOnly Date, PurposeAsk Ask, IReadOnlyList<PurposeRow>? Rows = null);
public sealed record PurposeExplanation(int? GLAccountId, string? Problem, IReadOnlyList<PurposeRowOutcome> Rows);
public sealed record PurposeRowOutcome(RowOutcome Outcome, int? OtherRow, PurposeConditions NotMet);
public enum RowOutcome { Wins, Loses, Clashes, NotMet, OutOfDate }
```

- **The rows in force** are those of `DatedRows.All` (spec 0039 §4).
- **In all three methods,** a value whose kind the purpose does not declare is ignored, and an undeclared purpose is an
  `InvalidOperationException`. The operation `purposes/explain` refuses such a purpose before it asks (§13).
- **`ExplainAsync`** serves the page (§12). It gives one outcome for each of `Rows`, the page's rows as typed, in
  their order. `OtherRow` is the place, from 0, of the row that beats this one or clashes with it.
- **Without `Rows`,** it explains every stored row of the purpose, ordered by `Id`. It reads them from the table,
  because `DatedRows.All` leaves out the rows of other dates, which are `OutOfDate` here.
- **`NamedAsync`** gives every GL account that a row of the purpose names or, by its history, ever named. So a
  balance is also found on a GL account that the purpose named earlier.

## 8. Tax codes

A tax code says how a sale or a purchase is taxed, and its rates say how much from which day on.

**`gl.TaxCode` → `gl.TaxCodes`** is a `TopLevelEntity` and `IActivatable`. All its columns are in its
`[RelatedSelect]`, for the papers that print them (spec 0042 §2.3).

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | nvarchar(20) | no | natural key |
| `Name` | nvarchar(255), one per language | no | |
| `Side` | varchar(8) | no | `TaxSide`: `Sale`, `Purchase`; write-once |
| `Treatment` | varchar(12) | no | `Standard`, `ZeroRated`, `Exempt`, `OutOfScope`; write-once |
| `IsRecoverable` | bit | no | purchase tax that may be claimed; otherwise it joins the cost; off on a sale |
| `ExemptionReason` | nvarchar(255), one per language | yes | printed on a sale that charges no tax; the page hides it on other codes |
| `IsActive` | bit | no | server-owned |

**`gl.TaxRate` → `gl.TaxRates`** is a `DatedChildEntity` of the tax code. Each rate holds until the next.

| Column | Type | Null | Rules |
|---|---|---|---|
| `TaxCodeId` | int → `gl.TaxCode` | no | parent |
| `From` | date | no | first day |
| `Rate` | decimal(9,6) | no | `[Range]`: above 0, at most 2; 0.05 = 5% |

- **Which codes have rates.** A `Standard` code has at least one (`Gl.TaxCodes.RateRequired`). The others have none
  (`Gl.TaxCodes.RateNotAllowed`), and their rate is 0.
- **Finding a rate.** `IDatedReader<TaxRate>` finds the rate of a day, or the error to report (spec 0039 §4). Spec
  0048 §9.2 says which day counts.
- **A posted tax entry** keeps its rate.

**Example —** Code S5 has 5% from 1 January 2018 and 7% from 1 January 2027. A supply of 1,000 is taxed 50 on 31
December 2026, and 70 a day later.

## 9. One validator for the details of an entry

The form that asks for a detail, the picker that offers its values, and the ledger that checks the entry must agree.
So all three ask one service, `IEntryRules`:

| Question | Method | Who asks |
|---|---|---|
| What must a user be asked for? | `FormsAsync` (§9.2) | the form of a journal line, with its pickers |
| Does this entry name what it must? | `CompleteAsync` (§9.3) | the ledger, and the Save of a journal |

### 9.1 The contract

```csharp
public interface IEntryRules   // scoped
{
    Task<IReadOnlyList<DetailsForm>> FormsAsync(IReadOnlyList<DetailsFormRequest> requests);
    void LoadFacts(EntryFactsRequest asked, IContextLoader loader);   // joins the caller's round (§10)
    void UseFacts(IReadOnlyList<CardEntity> enlisted);   // cards written in the same operation
    Task<IReadOnlyList<EntryProblem>> CompleteAsync(IReadOnlyList<EntryGroup> groups);   // fills the drafts in place
}
public sealed record DetailsFormRequest(int GLAccountId, string DocumentType,
    int? CenterId = null, int? ItemId = null, int? CardId = null,
    bool ClosesYear = false);   // the line of a journal that closes a year (spec 0050 §5.4)
public sealed record DetailsForm(int GLAccountId, IReadOnlyList<AskedDetail> Details,
    IReadOnlyList<TaxSide> TaxSides);   // filled on a tax GL account (§7.2)
public sealed record AskedDetail(EntryDetail Detail, DetailRule Rule,
    bool IsStated,   // a rule is stored, or the detail is required
    string Label, DetailPicker? Picker, LockedValue? Locked, int? UnitId);
public sealed record DetailPicker(string Resource, string? Queryex, IReadOnlyDictionary<string, object?> Arguments);
public sealed record LockedValue(object Value, string Display);
public sealed record EntryGroup(string DocumentType, bool IsJournal, DateOnly PostingDate,
    IReadOnlyList<EntryDraft> Entries);   // one transaction
public sealed record EntryFactsRequest(string DocumentType, IReadOnlyList<int> DocumentIds,
    IReadOnlyList<int> CardIds, IReadOnlyList<int> ItemIds);
public sealed record EntryProblem(string Code, IReadOnlyDictionary<string, object?> Arguments,
    int GroupIndex, int EntryIndex, EntryDetail? Detail);
```

### 9.2 What to ask for

`FormsAsync` lists the details in the order of §5.1. It leaves out the forbidden ones and the top center.

- **Two groups.** Stated details (`IsStated`) stand in the form. The others are optional, and stand under "More
  details".
- **Pickers** offer what the check admits: their filter equals the check. The filter for a center includes
  `tmGlLowestCenters` (spec 0045 §9).
- **Pickers of cards.** For one card kind the resource is that kind. For several it is `gl.Card`, filtered by kind,
  type and id.
- **The record "0"** is offered only where the rule admits it. Otherwise the filter leaves it out by its id: for
  suppliers, `Id != 2` (`GlCardIds.NoSupplier`). The pickers of cards also have a filter of their own that always
  leaves it out, so the form switches that one off with `pickerFilter: false` (spec 0037 Part O).
- **Only one value allowed.** Such a detail is locked (§5.4): the form fills in the value, and the user cannot change
  it. A locked card shows its name to every reader of the GL account.
- **The function** is locked when the center gives one (§3.2). That is the center in the request, or else the locked
  center.
- **Shown as Optional.** On the income side, a required detail that may be empty by §9.3 has the rule Optional here,
  unless it is locked. It still counts as stated. This concerns:
  - the movement type while there is no center, because the center may give it;
  - in a journal that closes a year (`ClosesYear` in the request), every detail but the center and the movement type.
- **Cards of the owner.** With `CardId` in the request, the pickers of invoice, purchase and sales cards offer only
  those of that card, where §5.1 compares the owner.
- **Tax fields.** With `TaxSides`, the form also has the tax fields of spec 0050 §5.5, with codes of these sides only.
- **Once a tax code is picked,** the service dates are tax fields too, and so are the item and the value quantity where
  the GL account does not take them. They stand under their own names and are never required (spec 0050 §6.3).

### 9.3 Completing and checking

`CompleteAsync` does two things, in this order:

1. **It fills in** the top center, the function, the locked values, the units, and the empty service dates of the
   income side. It never replaces a given value, and a second call changes nothing.
2. **It checks** every entry and returns every problem.

- **The codes** are those of spec 0047 §7, from `Ledger.GLAccountNotPostable` to `Ledger.UnitNotAllowed`. The
  argument `detail` is the label of §5.4.
- **An empty required detail** never stops a Save. A value that is not admitted may stop it (spec 0050 §4.2).

A required detail that is empty gives `Ledger.DetailRequired`, except in four cases:

- **A card that is added only when the document is closed,** such as the card of an invoice that is a draft. Its mark
  on the entry, such as `IsOwnInvoice`, counts as the filled detail (spec 0047 §3.3). Its `Owner` is compared at that
  moment.
- **The `ServicePeriod` of an entry with a tax fact.** The supply date and the day of receipt in the fact give the tax
  period (spec 0048 §9.3). So where a tax GL account requires service dates, only an entry without a fact must have
  them, as when a return is settled.
- **The `MovementType` of an entry of the income side that has no center either.** The center may give it (§3.2), so
  only the missing center is reported. Once the entry has a center that gives none, the empty movement type is reported.
- **Any detail but the center and the movement type, on an entry of the income side in the role `closing`.** A journal
  that closes a year writes it (spec 0050 §5.4), to move all that a GL account holds at one center to equity, whatever
  items and sales it came from. An entry on equity in this role names every required detail.

### 9.4 In the browser

The form of §9.2 is a component. Two functions give the filters for a picker of GL accounts and one of movement types.

```ts
@Component({ selector: 'tm-gl-details-form' })
declare class TmGlDetailsForm {
  readonly glAccountId: InputSignal<number | null>;
  readonly documentType: InputSignal<string>;
  readonly closesYear: InputSignal<boolean>;   // false at first; goes into the request of §9.2
  readonly value: ModelSignal<TmGlDetails>;   // of @tellma/module-gl/journal-types (spec 0050 §6.3)
  readonly readonly: InputSignal<boolean>;
}
// TmPickerFilter of @tellma/core: spec 0037 Part O
declare function tmGlJournalGLAccounts(documentType: string, documentDate: string | null,
    closesYear?: boolean): TmPickerFilter;   // postable, open to this journal type, in the sections that it takes
declare function tmGlMovementTypes(rootIds: readonly number[]): TmPickerFilter;   // assignable, not program-only
```

- **The sections that a journal type takes** stand in the list `glJournals` of the client metadata, by type and by day
  (spec 0050 §6.2). The document date, written as `2026-12-31`, picks them. While it is empty, the sections of the
  latest day count.
- **With `closesYear`,** which is the tick "Closes the year" of the journal, the sections are Income, Expense and
  Equity instead, on every day. The role `closing` admits only these (spec 0050 §5.1).
- **A page asks** `gl-accounts/details-form` for all its GL accounts in one call. Spec 0050 §6.2 says when a journal
  asks again.
- **A change of GL account** clears the values that the new one does not ask for or admit.
- **On the server,** a document type with a movement type field tests `MovementTypeInfo.MayBePicked`.

## 10. The chart in memory

A posting asks about the chart for each of its entries. So the server keeps the chart of a company in memory, and
reads only the facts of cards and items for each request.

```csharp
public interface IChartReader { ValueTask<IChart> GetAsync(); }   // scoped: one chart per request
public interface IChart   // immutable
{
    GLAccountInfo GLAccount(int id); StatementLineInfo StatementLine(int id); TaxCodeInfo TaxCode(int id);
    MovementTypeInfo MovementType(int id); CenterInfo Center(int id); int TopCenterId { get; }
    IReadOnlyList<TaxCodeInfo> TaxCodes { get; }   // all, inactive ones included
    bool IsUnder(MovementTypeInfo row, int ancestorId);   // also for centers and lines
}
```

An `…Info` record has the columns of its table. Three of them add something:

| Record | Adds |
|---|---|
| `GLAccountInfo` | what holds for each of the thirteen details, the tax sides of §7.2, and whether `gl.tax-settlement` names it |
| `StatementLineInfo` | the movement root that applies |
| `MovementTypeInfo` | `MayBePicked`: assignable and not program-only |

- **What the chart holds:** lines, movement types, GL accounts with their rules, tax codes, the tree of centers, and
  what `NamedAsync` answers. This is about 2 MB for a company. Rows of purposes and tax rates are in the cache of spec
  0039 §4.
- **The store,** `ChartStore`, is a singleton with one chart per company under the tag `gl.settings`. It loads
  and checks a chart in the way that spec 0043 §9.1 describes for the books. Its cache kind is `gl.chart` (spec 0037
  Part V), with the limit `CachedCompanies` (§14).
- **When a chart is replaced.** Every entity of this spec and `gl.Center` carry `[BumpsVersionTag("gl.settings")]`, so
  a change of any of them makes the kept chart out of date.
- **Facts of cards and items** are read by id, all unknown ones in one round trip, and kept for the request.
  - Of a card: kind, type, owner and currency. The record "0" needs no fact, because its id tells it (§5.4).
  - Of an item: family and both units.
- **`LoadFacts`** brings these facts by one statement in the first round of a Save or of closing (spec 0049 §4.2). It
  covers the ids given, and those that the stored documents name in a `[References]` column or a standing entry.

| Operation | Round trips | Target |
|---|---:|---:|
| Load: 1,000 GL accounts, 3,000 rules, 2,000 centers | 1 | 100 ms |
| `ResolveAsync`: 70,000 asks, rows in memory | 0, or 1 for facts | 100 ms |
| `CompleteAsync`: 70,000 entries, 5,000 different cards | 1 | 500 ms |
| `gl-accounts/details-form`: 50 GL accounts | 0 or 1 | 50 ms |
| Check of a purpose with 500 rows at Save; `purposes/setup-check` | 1 for the facts | 500 ms |
| Save of §6 on a GL account with 1 million entries | 3 | 3 s; lock held 15 ms |

## 11. A new company, and the set-up check

A distribution ships a chart in seed files, so that nobody types it for a new company. The set-up check then says
what is missing before a posting fails on it.

### 11.1 Seed files

```csharp
[CollectionService] public interface IGlSeed { IReadOnlyList<GlSeedFile> Files { get; } }
public sealed record GlSeedFile(string Name, ReadOnlyMemory<byte> Json);
public abstract class GlSeedFiles : IGlSeed { protected abstract string Folder { get; } }   // embedded *.json
public interface IGlSeedWriter { Task WriteAsync(IGlSeed seed, TenantProvisioningContext context); }   // scoped
```

A distribution registers one `IGlSeed`, and a pack for a country may add its tax codes. A file is one object
with any of these lists; the package ships its JSON schema. Provisioning steps write the lists:

| Step, order | List | Fields besides `code` and `name` |
|---|---|---|
| `gl.chart-lines`, 120 | `movementTypes` | `concept`, `assignable` (default: when it has no children), `programOnly`, `active`, `children` |
| `gl.chart-lines`, 120 | `statementLines` | `section` on top rows, `concept`, `movementRoot`, `creditBalanceLine`, `active`, `children` |
| `gl.chart-lines`, 120 | `taxCodes` | `side`, `treatment`, `recoverable`, `exemptionReason`, `rates: [{ from, rate }]` |
| `gl.chart`, 170 | `glAccounts` | as in §2; `currency`, `unit`, `postable`, `onlyFromType`, `active`; in a detail `rule`, `splits`, `unspecified`, `label` (defaults: §5.4) |
| `gl.chart`, 170 | `purposes` | as in §2; `when` takes `card`, `center`, `currency`, `item`, `movementType` |
| those of spec 0045 | `units`, `centers`, `itemFamilies`, `items`, `paymentChannels` | spec 0045 §2 and §8 |

**What a file may say**

- **References** are codes. A card is `{ "cardKind": … }`, `{ "otherPartyType": … }` or
  `{ "kind": …, "code": … }`.
- **Languages** of a name follow spec 0045 §8.
- **Startup** refuses a file that breaks the schema, repeats a code, or names an unknown line or movement type.

**What a step does**

- **It only adds,** because the chart belongs to the company once it exists. It inserts rows whose code the table
  never held, its history included. So a row that a company renamed or deleted does not come back. It never changes
  a stored row or a purpose that has rows.
- **It runs again** when its `ContentKey` changes (spec 0037 §U.3). The key is a hash of what the step writes, the
  declared purposes included.
- **It goes through the services,** so all rules apply. A row with `"active": false` is saved and then deactivated.
- **It writes one `gl.Purpose`** for each declared purpose, by an enlisted save that supplies `Code` (spec 0015 §13.3).

**Example —** Farah has renamed 1510 and deleted 1530. The next release adds 1540 to its file. The step runs again and
inserts 1540 only: 1510 keeps the name that she gave it, and 1530 does not come back.

**When a reference does not fit**

- **A renamed row** is found through the history of its table. A single card is found by its present code only.
- **A reference that is not found** stops the step in a new company. In an existing one it skips the row, or the
  whole purpose, with a warning in the log.
- **Single cards and types of other party** come after order 170, in a step of the distribution. That step
  then calls `IGlSeedWriter.WriteAsync` with a second `GlSeedFiles` for the rows that name them.

### 11.2 The set-up check

`ISetupCheck` lists what would stop a posting, such as a purpose without a row. It serves `purposes/setup-check` and
the opening of a month (spec 0043 §7.3):

```csharp
public interface ISetupCheck { Task<IReadOnlyList<SetupFinding>> RunAsync(); }   // scoped
public sealed record SetupFinding(string Kind, int Count, string? Resource, int? Id, string? Name,   // what to open
    IReadOnlyDictionary<string, object?> Arguments);
```

| Finding | When | Opens; arguments |
|---|---|---|
| `PurposeWithoutRow` | no row is in force today; a purpose with `Optional` is left out | the purpose |
| `PurposeAmbiguous` | two rows clash since a tree, a family or a type changed | the purpose; `rowA`, `rowB` |
| `PurposeNotPostable` | a row in force names a GL account that is not postable | the purpose; `glAccount` |
| `SettlementIsTax` | a GL account of `gl.tax-settlement` is a tax GL account too | the purpose; `glAccount` |
| `CenterOpen` | an income-side GL account of a purpose with `OwnLine` admits more than one lowest center | the GL account; `purpose`, `centers` |
| `RuleWithoutValue` | a required detail admits nothing since a tree, a line's root or a type changed | the GL account; `detail` |
| `FunctionNotAllowed` | a center gives a function that is not assignable, or program-only | the center; `function` |
| `TaxWithoutRate` | an active `Standard` code has no rate today | the tax code; `from`, its first day |
| `RateSourceMissing` | an active currency is neither functional nor pegged today, and the company has no rate source | the company; `currency` |

- **Hidden records.** Findings that name a record the user may not read are put together into one of the kind
  `Hidden`, which has their `Count` and nothing else: "2 more are about records that you may not open."
- **On the page Company** (spec 0043 §11), whoever may read purposes sees a card with **Check again**. Each finding is
  a sentence with a link.
- **On Purposes and GL accounts,** the same users see "3 things to complete", which opens that card.

## 12. Pages

All pages use the search page (spec 0030) and the details page (spec 0031), with their states and narrow layouts. A
details page has the fields of its table, first the name, then the code.

| Page (its place in the menu: spec 0037 Part V) | List |
|---|---|
| GL accounts | Code, Name, Statement line, Currency, Postable, Active |
| Statement lines | tree: Name, Code, Section, Movement root, Active |
| Movement types | tree: Name, Code, Assignable, Program only, Active |
| Purposes | Purpose, rows in force, GL account (empty when there are several rows) |
| Tax codes | Code, Name, Side, Treatment, rate today (empty for Exempt and OutOfScope), Active |

Three of the details pages add one part each:

- **Statement line:** a tab with the GL accounts on it and below. An empty Movement root shows the one that applies:
  "Functions of expense, from Operating expenses".
- **Movement type:** a tab with the GL accounts that admit it or a row below it.
- **Tax code:** for `Standard`, a `tm-dated-list` of rates in percent.

**GL account**

- **Fields** of §4.1 stand in two columns. On a Statistical line, Currency is empty and read-only.
- **Details** is a `tm-child-grid` with the rules: Detail, Rule, Splits, "0" ("May name no one in particular"), Label,
  Values. A line under it says what else holds (§5.2). On the income side it reads: "Not listed: optional. A center
  is required."
- **Values** open in a window over the cell. Each row has Include or Except, the type and the value. Below them
  stand the number of records admitted and the first five of these.
- **"A user is asked for"** shows the answer of §9.2 after each save.
- **What posts here** is a tab. Spec 0048 §4.4 describes it.
- **Open statement** leads to `gl-statement` (spec 0051 §6.2). It shows to whoever may see entries (`Read` on
  `gl.LedgerLine`, spec 0047 §12).
- **The refusal `BalancesNotZero`** (§6) stands at the changed rows, with links to the statement and to Clone.

**Purpose**

- **Rows** is a grid. It has a column for each kind that the purpose declares, then GL account, From, To and Note. An
  empty kind reads "any". The message of §7.4 stands above it, once per pair, with "Add this row".
- **Try it,** beside the grid, has a date and a field for each kind. It explains the rows as typed: "Row 2: GL
  account 2320", and the outcome of each row. Below 768 px a button of the toolbar opens it in a sheet.
- **No Create and no Delete:** purposes come from code. One that the program does not declare is listed by its
  code. Its page is read-only and has no "Try it".
- **Without rows** the page says: "No GL account yet. A document that needs this purpose cannot be closed."

"Try it" words the outcomes of §7.5 like this:

| Outcome | Text, for example |
|---|---|
| `Wins` | "Used" |
| `Loses` | "Row 5 is more specific" |
| `Clashes` | "Clashes with row 3" |
| `NotMet` | "Does not match: Center, Currency", with the column headings of the kinds in `NotMet` |
| `OutOfDate` | "Not on this date" |

## 13. Rights, operations and errors

- `gl.StatementLine`, `gl.MovementType`, `gl.GLAccount` and `gl.TaxCode` have all operations, Excel included,
  and the rights `Read`, `Save`, `Delete`, `Activate`.
- `gl.Purpose` has `Read` and `Save`, because purposes come from code.
- `Save` on a GL account covers its rules.
- **Assistants (MCP)** read the chart and never change it: all five stacks are `McpExposure.ReadOnly`. The three
  operations below stay open to them, because they change nothing.

| Operation (`Mutation = false`) | Right | Request → answer |
|---|---|---|
| `gl-accounts/details-form` | `gl.GLAccount` × `Read` | up to 200 `DetailsFormRequest` → `DetailsForm[]`; a GL account that the reader may not see is left out |
| `purposes/explain` | `gl.Purpose` × `Read` | `PurposeExplainRequest` → `PurposeExplanation` |
| `purposes/setup-check` | `gl.Purpose` × `Read` | nothing → the findings of §11.2 |

The first two codes are warnings (`Require`, spec 0037 Part I): the answer is 409 `confirmation-required`, and the save
goes through once the user says yes. The others are refusals, 422:

| Code | Arguments |
|---|---|
| `Gl.MovementTypes.RootChanged` | `name` of what moved, `root` that applies now, `count` of GL accounts with entries |
| `Gl.GLAccounts.BalancesOnRemovedValues` | `glAccount`, `detail`, `count` of balances |
| `Gl.GLAccounts.BalancesNotZero` | `glAccount`, `details`, `count` of balances |
| `Gl.GLAccounts.SideFixed`, `.CurrencyInUse`, `.UnitInUse` | `glAccount`; and `line`, `currencies` or `unit` |
| `Gl.GLAccounts`, the codes of §5.4 | `detail`; `RuleNotAllowed` also `reason` (`side`, `required`, `forbidden`, `noValues`) |
| `Gl.StatementLines.SectionFixed` | `line`, `count` of GL accounts with entries on it or below |
| `Gl.StatementLines.MovementRootNotTop`, `.CreditBalanceLineSide`: a column breaks §3.1 | `line` |
| `Gl.Purposes.RowsOverlap`, `.SameConditions` | `rowA`, `rowB`, `conditions`, `from`, `through` |
| `Gl.Purposes.KindNotAllowed`, `.SectionNotAllowed` | `purpose`, `kind` or `section` |
| `Gl.Purposes.NotDeclared`: a user adds a purpose, or changes one that the program does not declare, or asks `purposes/explain` about it | `purpose` |
| `Gl.Purposes.NotFound`, `.Ambiguous` | `purpose`, `date`, `values`; the second also `rowA`, `rowB` |
| `Gl.TaxCodes.RateRequired`, `.RateNotAllowed` | `taxCode` |

## 14. Options, telemetry, composition

- **Option** `Tellma:Gl:Chart:CachedCompanies`: for how many companies the chart is kept in memory; default 100, from 1
  to 10,000.
- **Meter** `Tellma.Module.Gl`: `tellma.gl.purposes.asks` (counter, tag `outcome` = `found`, `not_found`,
  `ambiguous`) and `tellma.gl.chart.loads`.
- **Log events of the steps** (§11.1): `GlSeedApplied(list, inserted)` at Information and
  `GlSeedRowSkipped(list, code, reference)` at Warning.
- **Log event of the resolver** (§7.5): `GlPurposeAmbiguous(purpose, rowIds)` at Warning.
- **No card's name** is logged.
- **`GlFeature`** registers all of this, the two warnings of §13 included.

## 15. Testing

**Unit** (`test/module/gl/Tellma.Module.Gl.Tests/Chart/`)

- Every cell of §5.2, every row of §5.5 and every refusal of §5.4. A kind, a type, a family, a rule that admits "0"
  and an optional rule never lock.
- A required control quantity on an item without a control unit is not asked for. A function other than the center's
  is refused. When the center's function stands under another root, the user chooses.
- On "Leave earned" (Statistical), an amount of 100 is refused, and 2.5 `WORKDAY` without money passes. Without its
  unit the GL account is refused (`UnitRequired`), though it has no rule for the quantity.
- An expense without service dates gets its posting date as both dates. While the top center stands alone, an expense
  is refused. A second `CompleteAsync` changes nothing.
- An expense with neither center nor function gives one `Ledger.DetailRequired`, for the center. With a center that has
  no function, it gives one for the function.
- An income GL account requires the item and the sales card:
  - An entry in the role `closing` passes with the center alone, and is refused without the center.
  - The same entry in the role `gl-line` gives one `Ledger.DetailRequired` for each of the two.
  - With `ClosesYear`, `FormsAsync` gives both as Optional and stated.
- An entry on equity in the role `closing` is refused without a required card.
- The pickers of `FormsAsync` leave out the record "0" where the rule does not admit it, for one kind of card and for
  several, and offer it where the rule does.
- On Trade payables, an invoice of another supplier is refused, and `IsOwnInvoice` counts as the invoice. Equipment
  takes `PUR-0046` without a supplier. "Hours worked" (Statistical) takes a supplier together with a customer's sale.
- VAT payable requires service dates: an entry with a tax fact passes without them, one without a fact is refused.
- The table of §7.4:
  - Rows 1 and 2 alone are refused, and so they are with a third row that names North only.
  - They are accepted with row 3 for all dates, and with one row for North and one for South.
  - They are accepted with rows 3 and 4, which meet on 1 July. With a gap of one day between those, they are refused.
  - When rows 3 and 4 share a day, those two are refused with `Gl.Purposes.SameConditions`.
  - The accepted table gives the four answers of May, `Gl.Purposes.NotFound` included.
- **Property test:** in random tables that Save accepts, the resolver never finds two rows. For any table,
  Explain agrees with the resolver, clashes included.
- The two taxes in the example of §8, and each fault that a seed file may have.

**Integration** (`test/core/Tellma.Core.IntegrationTests/Gl/`)

- The example of §6. With `PUR-0046` at 100 debit and `PUR-0047` at 100 credit, requiring the employee is refused
  with 2 balances. With an amount of 0 and 1 unit left, the change is refused too. A reversal without the new detail
  posts.
- Taking away an admitted kind of card on which a balance stands asks first. Adding a kind does not, and neither does
  a change of the admitted movement types.
- While a balance stands, each of these is refused: a quantity becomes optional; a detail that does not split is added
  as optional, or taken off; a rule makes a movement type required on a line without a movement root.
- Each row of §4.2, on a GL account with an entry and on one without.
- A GL account with an open balance moves to a line with a movement root. The save asks, goes through after a yes, and
  asks again when the count has changed.
- A subtree of three levels moves from Asset to Liability with its new section. To Expense or Statistical it is refused
  when a GL account below has an entry.
- The first entry on a GL account is posted while the line of that GL account moves to the other side. One of the two
  is refused.
- A seeded rule equals the one that the page proposes.
- A release with changed seed files repeats no row, adds a GL account on a line that the company renamed, skips
  one on a line that it deleted, and adds a purpose declared in code only.
- `OnlyFromType` and `CardKind` take a type of Acme. A name outside their value sets is refused with
  `Validation.ValueNotInSet`.
- `NamedAsync` gives a GL account that a deleted row named. Each finding of §11.2 appears, and goes away
  once its cause is mended.
- `purposes/explain` without `Rows` gives `OutOfDate` for a stored row that has ended. A purpose that the program does
  not declare is refused with `Gl.Purposes.NotDeclared`.
- Every code of §13, with its arguments. Among them are these refusals of Save:
  - a movement root that is not a top row, and an asset line whose "Line for opposite balances" is an asset line too;
  - on `gl.rounding`, a row for a currency (`KindNotAllowed`), and one with a GL account on a liability line
    (`SectionNotAllowed`);
  - a purpose that a user adds, and a change of one that the program does not declare;
  - a `Standard` tax code without a rate, and a `ZeroRated` one with a rate.
- With a filtered `Read` on `gl.GLAccount`, `details-form` leaves out one GL account of two, and `setup-check` only
  counts what is hidden.
- An assistant whose user has every right gets `agent-read-only` for each write to the five stacks. The three
  operations of §13 answer it.
- Prepaid postage of §5.5 ends at 4,200 and 160 labels. Each operation of §10 makes the round trips given there.

**Client and end to end**

- The form with each kind of picker, with tax fields, and after another GL account is picked. A detail with only one
  value allowed is filled in and cannot be changed.
- The pages GL account and Purpose at 1200 and 390 px, in English and Arabic, with axe.
- Farah types the rows of §7.4, reads the message, tries South with USD in May and sees 4300.

## 16. Definition of done

- §2 to §14 are built, documented and covered by the tests of §15, on Windows and Linux.
- In CI, Acme ships a chart of about 40 GL accounts as seed files, and its set-up check is empty.
- The GL README lists the details, the purposes and the seed lists.

## Decisions record

1. **One tree for statement lines and types of GL accounts.** Two trees would drift apart (§3.1).
2. **Rules have no dates, and the changes that matter wait for zero balances.** So old balances never
   have to be divided afterwards (§6).
3. **Overlaps are refused on conditions alone.** Otherwise a table would fail during a posting, the first time that a
   missing combination occurs (§7.4).
4. **Seeds only add.** Once it exists, the chart belongs to the company (§11.1).

## Review flags

1. A GL account with entries cannot move between the balance sheet, the income statement and Statistical, even when it
   was put there by mistake. A journal moves its amount to a new GL account (§4.2).
2. Once the user has said yes to `BalancesOnRemovedValues`, a balance may stay on a value that is taken away. To clear
   it, the value must be admitted again (§6).
