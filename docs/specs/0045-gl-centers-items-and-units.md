# Spec: GL Centers, Items and Units

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

A ledger entry says which GL account moved and by how much. Three more questions come up daily, and this
spec ships the lists that answer them:

- Which part of the company was it for? A **center**.
- What was bought or sold? An **item**. Items are grouped into **families**.
- How many? A quantity in a **unit of measure**.

It also ships **payment channels**: they say with which payment an amount owed to an employee goes out.

A mistake here spreads. If the unit of an item could change from hours to minutes, 10 hours posted last year
would read as 10 minutes, and every total of the past would be wrong. So this spec also says what becomes
fixed, and when.

The GL accounts and the details that each one takes are in spec 0046. The entry itself is in spec 0047.

## Goals / Non-goals

**Goals**

- One rule that gives every entry its center (§3), and one conversion between units (§4).
- Items that are counted in one unit and checked in another (§5, §6).
- Old entries that keep their meaning: what they rely on cannot change (§7).
- A new company that can post on its first day (§8).
- Pages for these lists, and what other pages need to offer centers and units (§9).

**Non-goals**

- Business units, funds, stock, warehouses, locations and cost layers.
- Prices: they are agreed with a customer or a supplier, not kept on the item.

## 1. Placement and vocabulary

This section says where the code stands, how the lists relate, and what the words of this file mean.

Entities (schema `gl`) and contracts are in `Tellma.Module.Gl.Abstractions`. Services and provisioning steps
are in `Tellma.Module.Gl`, and pages in `@tellma/module-gl`. `GlFeature` contributes all of it.

The picture shows which of these lists an entry names, and what their rows point to in turn:

```mermaid
flowchart LR
    E["Entry"] --> C["Center"]
    E --> I["Item"]
    E --> U["Unit"]
    E --> P["Payment channel"]
    C -->|"function"| M["Movement type,<br/>spec 0046"]
    I -->|"value unit,<br/>control unit"| U
    I --> F["Item family"]
    I -->|"for sales,<br/>for purchases"| T["Tax code,<br/>spec 0046"]
```

| Term | Meaning |
|---|---|
| Top center | The one center without a parent. It stands for the whole company. |
| Grouping center | A center with centers below it. |
| Lowest center | A center with none below it, other than the top. |
| Value quantity | The quantity that is priced, and whose balance is kept. |
| Control quantity | A second quantity that checks the first. It is never priced. |
| Used | Named by at least one posted entry. Drafts do not count. |

The five entities share these columns:

- `Code` is the natural key (spec 0012 §2.7): seed files and imports find a row by it.
- `Name1` to `Name3` hold the name in the company's languages (spec 0012 §2.6).
- `IsActive` is set by Activate and Deactivate.

This table gives their bases and lengths. The tables of §3 to §5 give the other columns.

| Entity, table | Base | `Code` | `Name1`–`3` | `[Cacheable]` |
|---|---|---|---|---|
| `gl.Center`, `gl.Centers` | `ActivatableTreeEntity` | nvarchar(50) | nvarchar(255) | no |
| `gl.Unit`, `gl.Units` | `TopLevelEntity`, `IActivatable` | nvarchar(20) | nvarchar(100) | yes |
| `gl.ItemFamily`, `gl.ItemFamilies` | `TopLevelEntity`, `IActivatable` | nvarchar(30) | nvarchar(255) | yes |
| `gl.Item`, `gl.Items` | `TopLevelEntity`, `IActivatable` | nvarchar(50) | nvarchar(255) | no |
| `gl.PaymentChannel`, `gl.PaymentChannels` | `TopLevelEntity`, `IActivatable` | nvarchar(30) | nvarchar(255) | yes |

- **Earlier versions.** All five are `[Temporal]`, so the database keeps them. Centers and items decide what a
  posting does, so these two also carry `[ShowAsOf]`: "Show as of…" (spec 0039 §9) shows a row as it stood at a
  past moment.
- **Who changed what.** Every column that a user types is `[Tracked]` (spec 0039), so the page of a row shows its
  changes (§9).
- **Index for the pickers.** Centers and items have `[TableIndex(nameof(IsActive), nameof(Name1))]`.
- **An inactive row is hidden, not barred.** Pickers show it after "Include inactive" (spec 0037 Part O), and a
  document that names it can still be closed.
- **The tag `gl.settings`** tells a server that the chart it holds in memory is out of date (spec 0046 §10).
  - Every change of a center moves it. Of these five entities, only `gl.Center` carries
    `[BumpsVersionTag("gl.settings")]`.
  - An item moves it in one case only: a guarded save (§7).
  - Units, item families and payment channels never move it.

Contract blocks are C# (and TypeScript) sketches: names and shapes are normative; `using` directives,
XML documentation, cancellation-token parameters, method bodies and accessibility details are omitted.

## 2. What a distribution writes

Nothing is required: a company starts with a top center, one lowest center and the standard units (§8).

A distribution adds rows of its own as lists in its seed files (`GlSeedFiles`, spec 0046 §11.1). This example
gives Acme Trading two units, a head office, two shops under one grouping center, a warehouse, one item with its
family, and one payment channel:

```json
{ "units": [
    { "code": "TRIP", "name": { "en": "Trip", "ar": "رحلة" }, "measure": "Count", "unece": "E54" },
    { "code": "CARAT", "name": { "en": "Carat" }, "measure": "Mass", "ratio": [1, 5000], "unece": "CTM" } ],
  "centers": [
    { "code": "HO", "name": { "en": "Head office", "ar": "المكتب الرئيسي" }, "function": "administration" },
    { "code": "SHOP", "name": { "en": "Shops" }, "function": "selling", "children": [
        { "code": "SHOP-DXB", "name": { "en": "Dubai shop" }, "function": "selling" },
        { "code": "SHOP-AUH", "name": { "en": "Abu Dhabi shop" }, "function": "selling" } ] },
    { "code": "WH", "name": { "en": "Warehouse" }, "function": "cost-of-sales" } ],
  "itemFamilies": [ { "code": "POSTAGE", "name": { "en": "Postage" } } ],
  "items": [ { "code": "LABEL", "name": { "en": "Prepaid postage label" }, "family": "POSTAGE",
               "service": true, "unit": "EA" } ],
  "paymentChannels": [ { "code": "SALARY", "name": { "en": "Paid with the salaries" } } ] }
```

The lists take these fields:

| List | Fields besides `code` and `name` |
|---|---|
| `units` | `measure`; `ratio`, 1 / 1 when left out; `unece` |
| `centers` | `function`, `children`; the first level stands directly below the top |
| `items` | `family`, `unit`, `controlUnit`, `service` (default false), `delivery` (default `AtPoint`), `salesTaxCode`, `purchaseTaxCode` |
| `itemFamilies`, `paymentChannels` | none |

- **`ratio`** holds a numerator and a denominator (§4.1): one carat is 1 / 5,000 of a kilogram.
- **References** are codes. `function` names a movement type (§3.3), `family` an item family, `unit` a unit.

**Quantities in a posting rule** are converted in one call for all lines (§4.3):

```csharp
IReadOnlyList<UnitAnswer> kept = await context.Units.ConvertAsync(
    [.. lines.Select(l => new UnitAsk(l.Quantity!.Value, l.UnitId!.Value, l.ItemId))]);
```

A distribution can also extend the entities themselves:

- **Extra columns:** `UseEntity<Item, AcmeItem>()`, as for centers (spec 0018 §1.4). The name of each such column starts
  with `Distro` (spec 0038 §2.1), for example `DistroShelf`.
- **Extra rules:** an `IEntityValidator<T>`, or an override in `ItemService<TItem>` or
  `CenterService<TCenter>` that calls the base (spec 0015).

## 3. Centers

A center is a part of the company whose income and expenses are reported on their own: a head office, a shop, a
warehouse. Centers form one tree, so a report can show one shop, all shops or the whole company.

### 3.1 The entity

| Column | Type | Null | Rules |
|---|---|---|---|
| `ParentId` | int → `gl.Center` | yes | Empty on the top center only. |
| `FunctionId` | int → `gl.MovementType` | yes | The function an expense of this center takes (§3.3). |
| `SubtreeCount`, `ActiveSubtreeCount` | int | no | Kept by the platform. The count includes the row itself. |

A lowest center is therefore a row with `SubtreeCount = 1` and a parent. The rest of the stack is that of spec
0018 §5, as spec 0037 Part Q amends it: one top that never moves, 32 levels at most, and a delete that is
checked for each center it names.

The tree of the example in §2 has all three kinds of place:

```mermaid
flowchart TD
    TOP["TOP<br/>top center"] --> HO["HO, head office<br/>lowest center"]
    TOP --> SHOP["SHOP, shops<br/>grouping center"]
    TOP --> WH["WH, warehouse<br/>lowest center"]
    SHOP --> DXB["SHOP-DXB, Dubai shop<br/>lowest center"]
    SHOP --> AUH["SHOP-AUH, Abu Dhabi shop<br/>lowest center"]
```

**A center has no type.** Three other facts say what a type would say:

- its place in the tree says whether it only groups others;
- `FunctionId` says what its costs serve;
- the income statement of a grouping center says what a division earned.

### 3.2 Which center an entry carries

An entry always has a center. Tellma fills it in wherever only one is possible, and otherwise the document or
the user gives it. The section of the statement line on which the GL account stands (spec 0046 §3.1) decides:

| GL account is in | Center of the entry | On the page |
|---|---|---|
| Asset, Liability, Equity, Statistical (quantity only) | The top center | Filled in by Tellma. No field is shown. |
| Income, Expense | A lowest center, from the first source below that gives one | As the source says |

The sources for income and expense, in this order:

1. The GL account admits one lowest center only: filled in and locked (spec 0046 §5.4).
2. The company has one lowest center only: filled in and locked.
3. The line of the document gives it, or the user picks it.

The same decision, step by step:

```mermaid
flowchart TD
    A["Section of the GL account?"] -->|"Asset, Liability,<br/>Equity, Statistical"| T["Top center"]
    A -->|"Income, Expense"| B["GL account admits one<br/>lowest center only?"]
    B -->|"yes"| L["That center, locked"]
    B -->|"no"| C["Company has one<br/>lowest center only?"]
    C -->|"yes"| L
    C -->|"no"| D["Line that Tellma<br/>adds itself?"]
    D -->|"no"| U["From the document line,<br/>or picked by the user"]
    D -->|"yes"| R["Refused at closing"]
```

**A line that Tellma adds itself,** such as an exchange loss or rounding, has only sources 1 and 2, because
nobody picks a center for it.

- So a company with several lowest centers names one center on those GL accounts. Acme names `HO` on its GL
  account for exchange losses.
- Without it, a payment that leaves an exchange loss cannot be closed. The set-up check (spec 0046 §11.2)
  lists such GL accounts beforehand.

**Income and expense never go to the top center,** even while it stands alone. Reports by center would miss
these entries as soon as the first center is added. So a new company starts with a lowest center (§8).

**In a report,** a center means itself and every center below it: a report on `SHOP` covers both shops.

**A GL account may be moved** from the balance sheet to the income statement, also after use (spec 0046 §4.3). Its older
entries keep the top center. The GL account then keeps one lowest center for them, `CenterForOlderEntriesId`, and reports
read that one in their place.

**Example.** Farah has put "Licenses" among the assets by mistake, and AED 3,000.00 is posted on it. When she moves it to
the expenses, she chooses `HO` for the older entries. Every report by center then shows the AED 3,000.00 at `HO`.

### 3.3 The function comes from the center

A function says what an expense serves: cost of sales, administration, selling. Most centers serve one
function, so the center gives it and nobody has to pick it on each line.

The functions are movement types (spec 0046 §3.2). `FunctionId` names one that meets three conditions:

- it is assignable, so an entry may name it;
- it is not program-only, that is, not reserved to posting rules;
- it stands under a movement root that applies to at least one statement line of the section Expense.

An entry whose GL account asks for a function takes it from its center (spec 0046 §3.2):

| Center of the entry | Function of the entry |
|---|---|
| Has one, under the movement root of the GL account's statement line | Filled in and locked. Another value is refused. |
| Has none, or one outside that root | The user picks one. |

With the centers of §2, for example:

| Entry | Center | Function |
|---|---|---|
| Office rent | `HO`, picked | Administration, locked |
| Shop rent | `SHOP-DXB`, picked | Selling, locked |
| Freight | `WH`, picked | Cost of sales, locked |
| Sales revenue | `SHOP-DXB`, from the invoice line | None: revenue asks for no function |
| Exchange loss | `HO`, the only center that its GL account admits | None: a finance cost asks for no function |

- **On a grouping center** the function applies to no entry. It is proposed for a new center below it, so a
  third shop under `SHOP` starts with Selling.
- **A change** of `FunctionId` holds for what is posted afterwards.
- **Drafts and open documents.** When a user edits one, the page puts the center's present function in place of
  an older one and marks the line as changed (`tmGlCenterFunction`, spec 0049 §7). The next Save keeps the present
  one.

### 3.4 Changing the tree

Companies reorganize, so most changes of the tree are free, even where entries exist. The tree has no dates: a
change shows at once in reports of every date.

| Center | Rename | Move | Add a center below | Deactivate | Delete |
|---|---|---|---|---|---|
| Top | yes | no | yes | no | no |
| Grouping | yes | yes | yes | yes | with or after its children |
| Lowest, not used | yes | yes | yes | yes | yes |
| Lowest, used | yes | yes | no | yes | no |

**A used lowest center gets none below it.** With one, it would be a grouping center, and its entries would be
missing from every report by lowest center. The same holds for one that a GL account keeps for its older entries (§3.2).
The top center always takes one, although balance-sheet entries name it.

**The way out.** Farah wants to split `WH`, which has entries, into two warehouses. No entry changes:

1. She adds a center that will stand for both warehouses.
2. She moves `WH` under it.
3. She adds `WH-AUH` beside `WH`.

**Refusals**

- `Gl.Centers.TopIsFixed` for the move, the deactivation or the delete of the top center, and
  `Gl.Centers.OnlyOneTop` for a second center without a parent (spec 0037 Part Q).
- `Gl.Centers.HasChildren` for the delete of a center whose children stay (spec 0018 §5.4).
- `Gl.Centers.ParentIsUsed` for a center below a used lowest one (§10).
- `Fk.InUse` for the delete of a center that an entry or any other row names (§7).

### 3.5 Reading centers at posting

Every posting needs centers, so reading them must be cheap.

- **From memory.** Posting reads them from the chart in memory (`IChart.Center`, `TopCenterId`, spec 0046 §10),
  so they cost no round trip.
- **Never out of date.** A change of a center moves the tag `gl.settings`, and a posting that relied on the old
  row is worked out again (spec 0047 §6.4).
- **Not `[Cacheable]`.** A role may filter centers, and a cached list cannot honour a filter.

## 4. Units

A unit says in what a quantity is counted: pieces, hours, kilometres. Quantities add up only in one unit. So
Tellma converts between two units of the same measure, such as miles and kilometres, by an exact ratio. Units of
the measures `Count` and `Share`, such as a piece or a month, are the exception: they never convert to another unit.

### 4.1 The entity

| Column | Type | Null | Rules |
|---|---|---|---|
| `Measure` | varchar(12) | no | Enum `UnitMeasure`, `[MaxLength(12)]`. Write-once. |
| `Numerator` | bigint | no | `[Range]`: 1 to 1,000,000,000. Write-once. |
| `Denominator` | bigint | no | `[Range]`: 1 to 1,000,000,000. Write-once. |
| `UneceCode` | varchar(3) | yes | UN/ECE Recommendation 20 code: 2 or 3 of `A–Z`, `0–9`. Not unique. |

One unit = `Numerator / Denominator` base units of its measure. So one `MIN` is 1 / 60 hour, and one `KM` is
1000 / 1 metres. These are the measures and their base units:

| `UnitMeasure` | Base unit | Converts |
|---|---|---|
| `Time` | hour | yes |
| `Distance` | metre | yes |
| `Mass` | kilogram | yes |
| `Volume` | litre | yes |
| `Area` | square metre | yes |
| `Energy` | kilowatt-hour | yes |
| `Count` | none: the ratio is 1 / 1 | no |
| `Share` | none: the ratio is 1 / 1 | no |

- **Fixed from creation.** The measure and the ratio are `[WriteOnce]`. An entry keeps only the converted
  quantity (§6), so nobody could tell later which figures a wrong ratio had made.
- **To correct a mistake,** add the right unit, move the unused items to it and delete the wrong one. If the
  items are many, one import moves them.
- **Lowest terms.** A new ratio is stored reduced: `1609344 / 1000` is stored as `201168 / 125`.
- **`Count` and `Share`.** A ratio left out on a new unit is stored as 1 / 1, and any other is refused. "Box of
  12" is therefore an item of its own and not a unit, because the 12 differs by product.
- **A month and a year** are `Count` units: no exact ratio links them to a day.
- **`UneceCode` is optional** and may be filled at any time. An e-invoicing module of a distribution
  refuses a document whose unit has none.
- **People see the code of a unit,** not its name: "40 BOX" in the lines of a document, in lists of lines, in questions
  and messages, and on printed papers. These places read `Unit.Code`. A code needs no plural and no gender. The list
  that opens when a unit is picked shows code and name, "BOX - Box". This is the display name of a unit:
  `[DisplayNameSource("Name", Prefix = nameof(Code))]`. The page Units shows both, each in a column.

### 4.2 The standard units

The module ships these rows, named in English and Arabic. The table adds the name where the code does not tell it.

| Measure | Code | UN/ECE code | Ratio |
|---|---|---|---|
| Count | `EA`, each | EA | 1 / 1 |
| Count | `PCS`, piece | H87 | 1 / 1 |
| Count | `MONTH`, month | MON | 1 / 1 |
| Count | `YEAR`, year | ANN | 1 / 1 |
| Count | `WORKDAY`, working day | E49 | 1 / 1 |
| Time | `HOUR` | HUR | 1 / 1 |
| Time | `MIN` | MIN | 1 / 60 |
| Time | `SEC` | SEC | 1 / 3600 |
| Time | `DAY` | DAY | 24 / 1 |
| Distance | `M` | MTR | 1 / 1 |
| Distance | `CM` | CMT | 1 / 100 |
| Distance | `KM` | KMT | 1000 / 1 |
| Distance | `MILE` | SMI | 201168 / 125 |
| Mass | `KG` | KGM | 1 / 1 |
| Mass | `G` | GRM | 1 / 1000 |
| Mass | `TON`, tonne | TNE | 1000 / 1 |
| Mass | `LB` | LBR | 45359237 / 100000000 |
| Volume | `L` | LTR | 1 / 1 |
| Volume | `M3` | MTQ | 1000 / 1 |
| Volume | `USGAL` | GLL | 473176473 / 125000000 |
| Area | `M2` | MTK | 1 / 1 |
| Area | `FT2` | FTK | 145161 / 1562500 |
| Energy | `KWH` | KWH | 1 / 1 |
| Energy | `MWH` | MWH | 1000 / 1 |
| Share | `SHARE`, share | E21 | 1 / 1 |

**A day.** `DAY` is 24 hours. The hours of a day of work, of leave or of hire differ, so such a day is `WORKDAY`
or a counted unit of the company's own. In `DAY`, 8 `HOUR` of work would give 0.333333.

### 4.3 Conversion

One rule converts, on the server and in the browser, so both give the same figure. A posting rule uses
`IUnitConverter`, which finds the unit to convert to. `UnitMath` does the arithmetic.

```csharp
public readonly record struct UnitRatio(int UnitId, UnitMeasure Measure, long Numerator, long Denominator);

public static class UnitMath
{
    // False with Gl.Units.MeasureDiffers or Gl.Units.QuantityTooLarge.
    public static bool TryConvert(decimal quantity, UnitRatio from, UnitRatio to,
        out decimal result, out string? error);
}

public interface IUnitConverter   // scoped
{
    Task<IReadOnlyList<UnitAnswer>> ConvertAsync(IReadOnlyList<UnitAsk> asks);   // one answer per ask, in order
}
public sealed record UnitAsk(decimal Quantity, int UnitId, int? ItemId,
    int? GLAccountId = null, bool IsControl = false);
public sealed record UnitAnswer(decimal Quantity, int? UnitId,
    string? Code, IReadOnlyDictionary<string, object?>? Arguments);   // Code is null when converted
```

**The arithmetic**

`result = quantity × (from.Numerator × to.Denominator) / (from.Denominator × to.Numerator)`

- **Rounded once.** The multiplication is done in whole numbers of any size. Then comes **one** division, rounded
  half away from zero to 6 decimals. A step through the base unit would round twice, so there is none.
- **The same unit** on both sides returns the quantity unchanged. Two different `Count` units do not convert:
  `EA` to `PCS` is refused.
- **In the browser,** `tmConvertUnit` (§9) runs the same rule on exact arithmetic (spec 0037 Part N). One fixture,
  `unit-math-golden.json`, tests both.

**The converter**

- **The unit to convert to** is the one that §6 names. An ask gives the item, or the GL account where there is no
  item, and `IsControl` asks for the control unit.
- **No unit.** Where §6 names none, the answer has the code `Ledger.UnitNotAllowed` (spec 0047 §7).
- **One call.** A posting rule calls it once for all its lines and puts each refusal on its line. A document that
  posts nothing, such as a price list, does the same in a check (spec 0041 §6.1). Where a line has no quantity, the
  check asks with 1.
- **No round trip of its own.** It reads units through `ICacheableEntities.GetAsync<Unit>()` (spec 0013
  §4.3), and items from the facts that one read fetches for the whole request (spec 0046 §10).

**Examples**

| From | To | Work | Result |
|---|---|---|---|
| 90 `MIN` | `HOUR` | 90 × 1 / 60 | 1.500000 exactly; a stored factor of 0.016667 gives 1.500030 |
| 100 `MIN` | `HOUR` | 100 × 1 / 60 | 1.666667 |
| 120 `USGAL` | `L` | 120 × 473176473 / 125000000 | 454.249414 |

**Which unit to give an item.** The best one is the smallest that its documents use. Three calls of 20 minutes are
exactly 60 `MIN`, but in `HOUR` each would be 0.333333, and three of them 0.999999.

## 5. Items, families and payment channels

An item says what an entry is about and in which units it is counted. A family lets one rule cover many items.
Payment channels keep apart the amounts that one employee is owed.

### 5.1 Items

An item is anything that is bought, sold or counted.

| Column | Type | Null | Rules |
|---|---|---|---|
| `FamilyId` | int → `gl.ItemFamily` | no | |
| `IsService` | bit | no | A service, or goods. Fixed once used (§7). |
| `Delivery` | varchar(12) | no | Enum `ItemDelivery`, `[MaxLength(12)]`: `AtPoint` or `OverTime`. Fixed once used. |
| `UnitId` | int → `gl.Unit` | no | Unit of the value quantity. Fixed once used. |
| `ControlUnitId` | int → `gl.Unit` | yes | Unit of the control quantity. Fixed from the first control quantity (§7). |
| `SalesTaxCodeId` | int → `gl.TaxCode` | yes | Proposed on a sales line. Its `Side` is `Sale`. |
| `PurchaseTaxCodeId` | int → `gl.TaxCode` | yes | Proposed on a purchase line. Its `Side` is `Purchase`. |

Four items of Acme Trading show the choices:

| Item | `IsService` | `Delivery` | `UnitId` | `ControlUnitId` |
|---|---|---|---|---|
| `PAPER-A4` box of paper | no | `AtPoint` | `EA` | |
| `LABEL` prepaid postage label | yes | `AtPoint` | `EA` | |
| `RENT-DXB` office rent | yes | `OverTime` | `MONTH` | |
| `VAN-HIRE` van with driver | yes | `OverTime` | `WORKDAY` | `KM` |

- **`Delivery`** decides how a line is posted: at one date (`AtPoint`), or over its service period (`OverTime`).
- **Goods** are always `AtPoint`. Hiring out a vehicle is a service, so it may be `OverTime`.
- **A tax code** is a proposal, and the user may change it on the line. Spec 0044 §3.2 says for which parties the
  code of the item is the one proposed.
- **A record that names an item,** such as a document, brings every reader these columns of the item (§9 uses them):
  `[RelatedSelect("Id,Code,Name1,Name2,Name3,IsActive,IsService,Delivery,UnitId,ControlUnitId")]`.

### 5.2 Item families and payment channels

Both have the common columns of §1 only.

**A family** groups items that share a treatment. The purposes and detail rules of spec 0046, which choose a GL
account and say what it asks for, can name a family. So a new item of a known family needs no setup.

**A payment channel** says with which payment an amount owed to an employee goes out: with the salaries, as a
loan, as travel money. A loan that the company has granted is owed to the employee until it is paid out.

- **When.** It is set when the amount is booked.
- **Use.** Paying a channel takes what is due on it and leaves the rest.
- **Example.** Sara Ahmed is owed travel money of AED 300.00, to be paid with the salaries. The amount stands on the
  salary channel, and what it was for shows on the expense entry.
- **The list is the company's own.** The platform ships no row and no rule that names one.

## 6. The quantities of an entry

An entry has room for two quantities, each `decimal(19,6)` with its unit (spec 0047 §3.2). The first is priced.
The second is a check on the first, such as the kilometres of a van that is hired by the day.

| Quantity | Question it answers | Unit |
|---|---|---|
| Value quantity | How many were bought, used or left? | The item's `UnitId`; with no item, the `UnitId` of the GL account |
| Control quantity | Does the first figure look right? | The item's `ControlUnitId` |

**Which entries have a quantity**

- **The GL account decides.** Its detail rule says whether it takes a quantity (spec 0046 §5). The other side of
  the transaction, such as the payable, usually takes none.
- **No unit, no quantity.** A quantity whose unit the table above cannot give is refused (spec 0047 §7).
- **Only figures that add up.** Kilometres driven are a quantity; an odometer reading is not.

**From the line to the entry**

- **The line** keeps what the user typed, in the unit they chose. It proposes the item's unit and offers the units
  of the same measure (§9). A purchase or a sale proposes the unit of the price that it finds (spec 0053 §4.4).
- **`Count` and `Share`.** For an item counted in such a unit, the line shows the unit as text, and no other is
  accepted.
- **A unit that does not convert** to the unit of the table above is refused at closing with
  `Gl.Units.MeasureDiffers`. This holds also for a contract and a price list, although they post no entry, because
  later lines take their unit.
- **The entry** holds the quantity converted to the unit of the table above, so all entries of an item add up.
- **Sign.** As with money, a quantity on a debit adds to the balance and one on a credit takes away. A
  reversal has negative quantities (spec 0047 §8.1).

**Example 1 — postage labels, counted.** Acme buys 200 labels ahead for AED 6,000.00, which is AED 30.00 each, and later
uses 40 of them for AED 1,200.00. VAT is left out.

| Date | GL account | Center | Debit (AED) | Credit (AED) | Value quantity |
|---|---|---|---:|---:|---:|
| 3 Mar | Prepaid postage | `TOP` | 6,000.00 | | 200 `EA` |
| 3 Mar | Trade payables | `TOP` | | 6,000.00 | |
| 9 Apr | Postage expense | `WH` | 1,200.00 | | 40 `EA` |
| 9 Apr | Prepaid postage | `TOP` | | 1,200.00 | 40 `EA` |

Prepaid postage then stands at AED 4,800.00 and 160 labels.

**Example 2 — a hired van, counted by days and checked by kilometres.** Acme hires a van for 12 days at AED 350.00 a
day. The driver's log is in miles. The line keeps the 1,150 `MILE`, and the entry holds
1,150 × 201168 / (125 × 1000) = 1,850.7456 `KM`.

| GL account | Center | Debit (AED) | Credit (AED) | Value quantity | Control quantity |
|---|---|---:|---:|---:|---:|
| Vehicle hire | `WH` | 4,200.00 | | 12 `WORKDAY` | 1,850.7456 `KM` |
| Input VAT | `TOP` | 210.00 | | | |
| Trade payables | `TOP` | | 4,410.00 | | |

The days price the line. The kilometres only check it: about 154 a day.

**Example 3 — no item.** The GL account "Leave earned" counts quantities only. It has the unit `WORKDAY` and
requires the employee. Its entry is a debit of 2.5 `WORKDAY` for Sara Ahmed, with no item and no amount, on the
top center.

## 7. What becomes fixed, and how use is found

A posted entry is never rewritten, so the rows it names must keep the meaning they had. This section says which
columns become fixed, how Tellma finds out that a row is used, and how a change and a posting at the same moment
are kept apart.

| Row | Fixed | From |
|---|---|---|
| Unit | `Measure`, `Numerator`, `Denominator` | Its creation |
| Item | `UnitId`, `IsService`, `Delivery` | The first entry that names it |
| Item | `ControlUnitId`, once filled | The first entry with a control quantity of it |
| GL account | `UnitId`, once filled | The first entry that takes its unit (spec 0046 §4.2) |
| Lowest center | No center below it | The first entry that names it, or the first GL account that keeps it for its older entries (§3.2) |

- **Another unit or kind** needs a new item: clone the old one, then deactivate it.
- **An empty `ControlUnitId`** may be filled on a used item. Its older entries have no control quantity.
- **The family of a used item** may change, after a warning (`Gl.Items.FamilyChanged`). The family chooses the GL
  accounts of what is posted afterwards, so a balance may be left on the old ones.
- **Everything else stays free:** names, codes, tax codes, item families, payment channels.

**Use is asked of the entries.** No row carries a mark that says "used". An entry is never deleted, so a used row
stays used, also after its document is canceled. Each question is one seek. That about a center also reads the GL
accounts, which are few:

```sql
EXISTS (SELECT 1 FROM [gl].[Entries] WHERE [ItemId] = @id)                                   -- item used
EXISTS (SELECT 1 FROM [gl].[Entries] WHERE [ItemId] = @id AND [ControlUnitId] IS NOT NULL)   -- control unit used
EXISTS (SELECT 1 FROM [gl].[Entries] WHERE [CenterId] = @id)                                 -- center used
    OR EXISTS (SELECT 1 FROM [gl].[GLAccounts] WHERE [CenterForOlderEntriesId] = @id)
```

- **Every entry counts,** also one that the user may not see. The questions read the internal table `gl.Entries`, and
  the right to entries does not limit them (spec 0047 §12).
- **Indexes** of `gl.Entries` (spec 0047 §5): `(ItemId, ControlUnitId)`, `(ValueUnitId)`, `(ControlUnitId)`
  and `(PaymentChannelId)`, each only for rows where its first column is filled, and `(CenterId)`.
- **Delete.** The foreign keys use the same indexes, so a delete never scans `gl.Entries`. A used row is
  refused with `Fk.InUse` at `ids[i]` (spec 0015 §7.4), and so is one that a draft, a rule or a purpose names.
- **`gl.DraftEntries` and the lines of documents** hold these references without an index (specs 0047 §5,
  0050 §3.2), so that saving a document stays fast. A delete reads them all, which may take a second (§11).

**The guard.** A row may get its first entry while somebody is changing it. The saves for which this matters are
called *guarded*. A save is guarded when it:

- changes `UnitId`, `IsService`, `Delivery` or a filled `ControlUnitId` of a stored item, or
- gives a stored lowest center its first child.

A guarded save asks twice whether the row is used, the second time while nobody can post:

1. **In validation,** the read that loads the rows, or the parents they name, also asks whether these are
   used. The error lands on the field.
2. **In the transaction,** a guarded save takes the lock `gl.posting` (`ICompanyLock.Take`, spec 0037 §E.1)
   and asks again (`Refuse`, spec 0037 §F.1), with the same code on the same field.
3. **For an item** it also calls `BumpVersionTag("gl.settings")` (spec 0012 §5.2). A posting that has read
   the old unit is then worked out again (spec 0047 §6.4), so no entry lands in a unit that has just changed.

Farah changes the unit of an item that no entry names yet, while Omar may be posting the first one:

```mermaid
sequenceDiagram
    participant P as Farah's page
    participant S as Server
    participant D as Database
    P->>S: Save the item with another unit
    S->>D: Read the item, is it used?
    D-->>S: Not used
    S->>D: Take the lock gl.posting, ask again, write
    alt Omar's entry came first
        D-->>S: Refused, nothing is saved
        S-->>P: Gl.Items.UnitIsFixed at the unit
    else No entry names it
        D-->>S: Saved, and the tag gl.settings moves
        S-->>P: The saved item
    end
```

No other save of an item takes the lock or moves the tag. So renaming an item disturbs no posting, and neither does
an import of items that is not guarded.

## 8. A new company

Every entry needs a center, and every quantity a unit. So two provisioning steps write the first rows of this
spec's lists in a new company. They run in every environment, through the entity services. The `ContentKey` of a
step is a hash of its rows (spec 0037 §U.3), so the step runs again when a release changes them.

The steps of spec 0046 §11.1 write the movement types, tax codes, GL accounts and purposes.

| Step | Order | Writes |
|---|---:|---|
| `gl.units` | 115 | The standard units, then the list `units`. |
| `gl.centers-and-items` | 130 | The centers, only while `gl.Centers` is empty; then families, items, payment channels. |

**What is written**

- **The top center** has the code `TOP` and the company's display names (`TenantSettings.Names`).
- **Without a list `centers`** one lowest center is added: `GEN`, "General" and "عام", with no function.
- **Languages.** `Name1` is the text in the company's first language, else the first text given. `Name2` and
  `Name3` are the texts in its second and third language, else empty.

**When a step runs again,** it only adds (spec 0046 §11.1). A code that its table ever held, its history included,
is not written again. So a unit that the company deleted, or whose code it changed, does not come back.

**Centers reach a new company only,** because a second lowest center would end the automatic fill of §3.2. When
a later release brings a center, an existing company adds it on the page, or a step of the distribution saves it
together with the rows that name it. Until then, the step `gl.chart` leaves out each GL account or purpose that names
it, with a warning in the log.

**The order** lets a row name rows that are already there:

- Movement types and tax codes are written at order 120, so centers may name functions and items may name tax
  codes (spec 0046 §11.1).
- GL accounts and purposes are written at order 170, so rules and purposes may name items and centers.
- In Development, the sample centers are written at 160 (spec 0037 Part Q).

**What stops a step**

- **A code that is not found,** such as the family of an item, stops it in a new company. An existing company may
  have deleted that family, so there the row is left out with a warning in the log (spec 0046 §11.1).
- **A row that breaks a rule,** such as a wrong ratio, stops it. The error names the file and the row.

## 9. Pages

Each list has a search page (spec 0030) and a details page (spec 0031), with their empty, loading and error
states. This section gives the menu, the fields in their order, what goes beyond the standard pages, and what the
pages of other modules use.

| Page | Menu | Columns |
|---|---|---|
| Centers | `administration`, 30 | Name, Code, Function, Active |
| Units | `administration`, 31 | Name, Code, Measure, UN/ECE code, Active |
| Payment channels | `administration`, 32 | Name, Code, Active |
| Item families | `administration`, 33 | Name, Code, Active |
| Items | `financials`, 45 | Name, Code, Family, Service, Unit, Active |

**Common to all**

- **Views.** The page Centers opens as a tree. Pickers show name and code. Below 768 px the fields stack in one column.
- **Layouts** are in `@tellma/module-gl/centers` and `/items`. Each exports a field group
  (`TmGlCenterFields`, `TmGlItemFields`, …), so a distribution's layout adds fields beside them.
- **The aside** of a center and of an item links to the entries that name it (spec 0051 §4), for a reader who may
  see entries (`Read` on `gl.LedgerLine`, spec 0047 §12). A center with others below it shows how many
  (`SubtreeCount` less one), as a link to the list filtered to them.
- **The changes of a row** stand last in the aside of all five pages, in the card "Activity" (`tm-activity-panel`, spec
  0040).
- **Order.** Units are listed by measure, then code (`[Stack(DefaultOrderBy = "Measure, Code")]`), so units that
  convert to each other stand together. The other lists are in the order of their codes.
- **Arabic.** The top center is "المركز الرئيسي", because "المركز الأعلى" is the label of Parent. An item family
  is "عائلة أصناف".

**Center.** The fields are Name, Code, Parent and Function.

- **Parent** offers every active center but the center itself and those below it: `not descendantOf(Id, …)` with
  its own id. It also offers a used lowest center. That one is refused at Save, and the message shows the way out
  of §3.4.
- **The top center** shows no Parent. Its Deactivate and Delete are disabled, with the text of
  `Gl.Centers.TopIsFixed` as the reason (`RefuseOnRecord`, spec 0015 §3.1).
- **Function** offers the rows that §3.3 allows. The page filters with `tmGlMovementTypes` (spec 0046 §9.4), and
  the operation `centers/function-roots` (`Mutation = false`, right `gl.Center` × `Read`) answers the ids of the
  movement roots that §3.3 names. Without such a root, the field is hidden.
- **A new center** below another starts with that center's function. The hint under Function says what it does:

| Center | Hint |
|---|---|
| Lowest | Every expense of this center takes it. Leave it empty if the center serves more than one. |
| Top, or with centers below it | Proposed for each new center below this one. |
| New, with the function of its parent | Taken from the center above. You can change it. |

**Unit.** The fields are Name, Code, Measure and UN/ECE code. Below them, except for `Count` and `Share`, stands
the card "Ratio":

- **The ratio reads as a sentence:** `1 MILE = 201,168 / 125 metres = 1,609.344 metres`. Without a division it is
  shorter: `1 KM = 1,000 metres`. Where 6 decimals do not hold the last figure, `≈` stands before it.
- **A new unit** has two fields above the sentence, Equals and Divided by, with the hint "Whole numbers only. For a
  quarter, enter 1 divided by 4." The sentence follows what is typed:
  `1 CARAT = 1 / 5,000 kilograms = 0.0002 kilograms`.
- **A stored unit** shows the sentence alone, and its measure is read-only.
- **In both cases** the card says: "Fixed once the unit is saved. If it is wrong, add another unit."

**Item.** The fields stand in two columns at 1200 px, in this order:

| Field | Behavior |
|---|---|
| Name; Code; Family | |
| Kind: Goods or Service | A new item starts as Goods. Choosing Goods sets the next field to At one date and hides it. |
| Delivered: At one date or Over time | Starts as At one date. |
| Unit; Control unit | Hint of the second: "A second quantity that checks the first, such as km for a vehicle." |
| Tax code on sales; Tax code on purchases | Each picker offers its own side. |

The page must know what is fixed (§7) before the user types. So the details answer has the extra `use` (spec 0015
§5.3): `{ "entries": true, "controlQuantities": false }`.

- **With `entries`,** Kind, Delivered and Unit are read-only while the item is edited. One line above the fields
  says why, and the way out: "Posted entries name this item, so its kind and unit are fixed. For another one,
  clone the item and deactivate this one."
- **With `controlQuantities`,** Control unit is read-only too, and its hint becomes "Fixed: posted entries have
  quantities in this unit."

The search page has the tabs All, Goods and Services.

**Payment channel** and **Item family.** The fields are Name and Code. An empty list of channels says what a
channel is (`emptyKey`, spec 0029 §3): "A channel says with which payment an employee receives an amount: with the
salaries, as a loan, as travel money."

**Client contracts.** The package exports three things for pages: a filter that offers only lowest centers, a filter
that offers the units a quantity may have, and the conversion of §4.3 in the browser.

```ts
// @tellma/module-gl
declare const tmGlLowestCenters: string;   // 'SubtreeCount = 1 and ParentId is not null': for income and expense
// a filter by row (spec 0037 Part O): units of the measure of the item's unit; for Count and Share that unit only
declare function tmGlUnitsFor(unit: TmGlUnitRatio): { queryex: string; arguments: TmJsonObject };
interface TmGlUnitRatio {
  readonly id: number; readonly measure: string; readonly numerator: TmDecimal; readonly denominator: TmDecimal;
}
// @tellma/module-gl/items: it brings decimal-math, so it is loaded with a page
declare function tmConvertUnit(quantity: TmDecimal, from: TmGlUnitRatio, to: TmGlUnitRatio):
  { readonly quantity: TmDecimal } | { readonly code: string };   // a code of §10 when the units do not convert
```

**The unit on a line.** A page whose lines have an item, a quantity and a unit needs the item's unit twice: to fill
the unit of the line, and to filter the unit cell. One answer serves both. The page keeps it, so it asks for an item
once.

| Item | Where the page finds its unit |
|---|---|
| Just picked | `items/query` with `includeInactive: true`, asked in `dependentEdits` (spec 0037 §P.3) |
| Just picked, on a page that asks `trade-terms/propose` | That answer (spec 0053 §4.4), in place of `items/query` |
| On a stored line | The `related` rows (spec 0031 §4.1), with the columns of §5.1 |

- **The fill.** A pick puts the item's unit on the line when the line has no unit, or one that does not convert to it.
- **Example.** `PAPER-A4` fills `EA`, shown as text. An item counted in `MIN` fills `MIN`, and the cell offers all
  units of time.
- **The filter** `tmGlUnitsFor` also takes the measure and the ratio. They come from the cached list of units
  (`TmLaunchCache.entitySet('gl.Unit')`, spec 0025 §3.3). The unit of a proposed price gives the same list as the
  item's own, because the two convert to each other (§6).
- **Other facts of the item** come from `items/query` and the `related` rows too: `ControlUnitId` for a control
  quantity, `Delivery` for service dates.

**Rights.** Each resource has `Read`, `Save`, `Delete` and `Activate`. A role cannot put a filter on
`Read` of a cached list (§3.5).

**Assistants.** MCP reaches all five entities in full. Each description carries the rule that an assistant must
know, such as "1 unit = Numerator / Denominator base units; both are set only at creation".

## 10. Errors

Each text says what is wrong and, where there is one, the way out.

- **Answer.** Each is HTTP 422 `validation` at the field, or at `ids[i]` for a delete or a deactivation. Only
  `Gl.Items.FamilyChanged` is a warning (`Require`, spec 0037 Part I): the answer is 409 `confirmation-required`, and
  the save goes through once the user says yes.
- **Two columns of one row.** `Gl.Units.RatioNotExpected` and `Gl.Items.GoodsAreAtPoint` are checked in the program,
  and a `[Check]` in the database repeats each of them (spec 0037 Part B). All other rules here stand in the program
  alone.
- **Texts** exist in English and Arabic. The arguments of a code are the names in braces.
- **Hidden records.** A parent, unit, family or tax code that the caller may not read gives `Fk.NotFound` and
  nothing more (spec 0015 §7.4), so no text names a hidden record.

| Code | When | Text |
|---|---|---|
| `Gl.Centers.TopIsFixed` | The top center is moved, deactivated or deleted | The top center stands for the whole company. It can't be moved, deactivated or deleted. |
| `Gl.Centers.OnlyOneTop` | A second center without a parent | Choose the center above it. A company has only one top center. |
| `Gl.Centers.ParentIsUsed` | A used lowest center gets its first child (§7) | Entries are reported under {center}. Add a center above it instead, and move it there. |
| `Gl.Centers.FunctionNotAllowed` | `FunctionId` breaks §3.3 | Choose a function of expense that can be used in entries. |
| `Gl.Units.RatioNotExpected` | A new `Count` or `Share` unit has a ratio other than 1 / 1 | A unit of this measure converts to no other. Leave the ratio empty. |
| `Gl.Units.UneceCode` | The code's shape is wrong | Enter 2 or 3 capital letters or digits. |
| `Gl.Units.MeasureDiffers` | A conversion §4.1 does not allow; `from` and `to` are the codes of the units | {from} cannot be converted to {to}. |
| `Gl.Units.QuantityTooLarge` | The result exceeds `decimal(19,6)` | The quantity is too large in {to}. |
| `Gl.Items.UnitIsFixed` | `UnitId` changed on a used item | Entries are counted in this unit. Make a new item for another one. |
| `Gl.Items.ControlUnitIsFixed` | A filled `ControlUnitId` changed after a control quantity | Entries are checked in this unit. Make a new item for another one. |
| `Gl.Items.KindIsFixed` | `IsService` or `Delivery` changed on a used item | Entries name this item. Make a new item for another kind. |
| `Gl.Items.FamilyChanged` | `FamilyId` changed on a used item | Entries already posted stay on their GL accounts. New ones follow the family {family}. |
| `Gl.Items.GoodsAreAtPoint` | Goods with `OverTime` | Goods are delivered at one date. |
| `Gl.Items.TaxCodeSide` | A tax code of the other side | Choose a tax code for {side}. |

Codes of other specs cover the rest: `Range` for the numbers of a ratio (§4.1), `WriteOnce`, `Fk.InUse`,
`Fk.NotFound`, `Tree.Cycle`, `Tree.TooDeep`, `Gl.Centers.HasChildren`, and `Core.Busy` when a guarded save waits too
long.

A center, a function or a unit that an entry may not name is refused at closing, with the codes of spec 0047 §7.

## 11. Options, telemetry, composition

Every posting reads these lists, so the targets below keep them cheap.

- **Options:** none.
- **Telemetry:** none of its own. The two steps write the log events of spec 0046 §14.
- **Composition:** five entities, their services, `IUnitConverter`, two steps and the confirmation key
  `Gl.Items.FamilyChanged`, contributed by `GlFeature`.

Targets are p95 at the server, with 10 million entries in the ledger:

| Operation | Round trips | Target |
|---|---:|---:|
| Save of 100 rows, guarded or not | 2 | 40 ms |
| Posting lock held by a guarded save of 100 rows | – | 15 ms |
| Posting lock held by a guarded import chunk of 10,000 rows | – | 1 s |
| Delete of an unused item, center, unit or payment channel | 2 | 40 ms |
| The same delete with 1 million lines to read (§7) | 2 | 1 s |
| Centers and units in a posting of 1,000 entries | 0 of its own | 3 ms |

## Testing

The cases use the centers, items and units of Acme Trading from the sections above.

- **Changes of the tree.** A first child is accepted under an unused lowest center and refused under a used one. The
  top takes one also when it stands alone and entries name it. The way out of §3.4 changes no entry. A used parent
  that the caller's filter hides answers `Fk.NotFound` alone. A center that only a GL account keeps for its older entries
  gets no child either, and its delete is refused.
- **The top center.** A second center without a parent is refused, and so is every change of the top but its names,
  code and function.
- **Center of an entry.** Each source of §3.2 gives its center. With two lowest centers, a payment that leaves an
  exchange loss is refused until the GL account of the loss names `HO`.
- **Function of a center.** A `FunctionId` outside the roots of §3.3, one that is not assignable and one that is
  program-only are refused. The cases run on a chart with two expense roots and on one without any.
- **Function of an entry.** Each row of the tables of §3.3 has a case, and so has a center whose function stands
  outside the root of the line. An old draft takes the new function when it is edited.
- **Units.** Each ratio of §4.2 is valid and reduced. A new `Count` unit without a ratio is stored as 1 / 1, and
  one of 12 / 1 is refused with `Gl.Units.RatioNotExpected`. A denominator of 0 is refused with `Range`.
- **Conversion.** The fixture holds the rows of §4.3, the 1,150 miles of §6, 8 `HOUR` in `DAY`, negative
  quantities, a half at the seventh decimal and an overflow.
- **Use.** A change of `UnitId`, `IsService` or `Delivery` is accepted before use, and while only a draft names the
  item. It is refused after use, after a cancel, and after a transaction of source `Load` (spec 0047 §9). A user
  without a right to entries gets the same refusal.
- **Control unit.** A used item without a control unit gets `KM`, which is then changed to `MILE`. Both saves are
  accepted. After one control quantity the same change is refused.
- **Family.** A change of the family of a used item warns, and is saved once the user confirms it.
- **Import.** A file that gives a used lowest center a child, changes a ratio, or changes the unit of a used item is
  refused at the row.
- **Races.** One user closes a document while another saves or deletes. Each case may end only as it says:
  - The unit of an item on the document changes: the change is refused, or the entry is in the new unit.
  - The lowest center on the document gets its first child: one of the two is refused.
  - The item or the center on the document is deleted: `Fk.InUse` or `Fk.NotFound`, and nothing half written.
- **Waiting.** When a guarded save from a page waits more than 5 seconds, it answers `Core.Busy` and saves nothing.
  A rename of an item during a posting neither waits nor makes the posting work out again.
- **Delete.** Tests of the query plan show that each question of §7 and each delete seeks in `gl.Entries`. Deleting
  `SHOP` with its descendants while `SHOP-DXB` is used answers `Fk.InUse` at the id of `SHOP`.
- **Quantities.** The three examples of §6 are posted. Prepaid postage ends at AED 4,800.00 and 160 labels.
- **As of.** After `SHOP-DXB` moves and `LABEL` changes its family, "Show as of…" shows the earlier parent and
  family.
- **Pages.** Parent of `SHOP` offers neither `SHOP` nor `SHOP-DXB`. `MIN` reads `1 MIN = 1 / 60 hours ≈ 0.016667
  hours`. The line above the fields of `LABEL` shows while it is edited, and only once an entry names it.
- **The unit on a line.** On the lines of a test type, picking `VAN-HIRE` fills `WORKDAY` as text, also when the item
  is inactive. Picking another item keeps a unit that converts to its own, and replaces any other.
- **A stored line** of that test type offers its units without a request for the item. A user without a right to items
  gets the item's columns of §5.1 there, and no others.
- **A unit that does not convert.** A line in `KM` for the days of `VAN-HIRE` is refused at closing, at its unit. So is
  one without a quantity, on a test type that posts nothing.
- **A new company** posts an expense without setup. When its first language is French, `Name1` is the first text
  given.
- **Steps that run again.** A second run writes nothing. A release with one more unit and one more center adds the
  unit alone. It adds neither `USGAL`, which the company deleted, nor `EA`, whose code it changed to `EACH`.
- **An unknown family** of an item stops the step in a new company. In an existing one the item is left out.

## Definition of done

- **Projects.** The GL projects and `@tellma/module-gl` hold everything named here.
- **Behavior.** Every rule, text and figure of §3 to §10 has a test. The pages work in Arabic too.
- **CI.** The shared fixture runs in C# and TypeScript, on Windows and Linux.
- **Reference distribution.** The rates of its discount plan (spec 0039 §2) have the item family as their key.
- **Docs.** The GL README explains the five seed lists; the JSON schema of spec 0046 §11.1 covers them.
- **Not part of this work.** The GL accounts and the entries that read these lists (specs 0046 and 0047).

## Decisions record

| # | Decision | Reason |
|---:|---|---|
| 1 | Balance-sheet entries carry the top center, and nobody is asked for it | A bank balance belongs to the whole company. |
| 2 | The ratio of a unit is two whole numbers, not a decimal factor | 90 minutes are 1.5 hours exactly, in every program. |
| 3 | Use is asked of the entries, not kept as a mark on the row | A delete needs the same indexes, posting makes no second write, and a mark could be wrong. |
| 4 | Measure and ratio are fixed at creation | The entries do not show which quantities were converted from a unit. |

## Review flags

1. A center that serves several functions has an empty `FunctionId`. Users then pick one on each line (§3.3).
2. The unit and the kind of a used item are fixed; another one means a new item (§7).
3. `gl.Entries` gets five narrow indexes for these lists, about 0.4 GB for 10 million entries (§7).
4. A company with several lowest centers names one on the GL accounts for exchange differences and rounding, or
   the payments that need them are refused (§3.2).
