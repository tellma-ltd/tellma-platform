# Spec: GL: Parties and Cards

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

Every entry on a receivable, a payable, a bank or a till says whose balance it is. Two facts hide in
that "whose": who the person or organization is, and what it is to the company.

- A **party** is who someone is, with one legal name, address and tax number, entered once.
- A **card** is one balance holder in one role, such as customer or supplier. Entries name cards.

A firm that buys from us and sells to us is one party with two cards, and its two balances never mix.
Every card is also a row of one directory, `gl.Cards`, so an entry points to a card of any kind with
one foreign key.

## Goals / Non-goals

**Goals**

- Parties, with tax registration, an address for e-invoices (§3) and related-party periods (§5).
- A question before a party is entered twice (§4).
- Six kinds of card: customer, supplier, employee, bank account, till and other party (§8).
- Bank details on the cards, and two warnings before money goes to the wrong place (§7.6).
- A card and its new party in one form (§10), and balances on the page (§12).
- A distribution adds a new kind in a few lines (§2).

**Non-goals**

- Cards for one invoice, purchase or sale (specs 0052, 0053), and the statement of a card (spec 0051).
- Merging two parties. The release that brings it also adds to a card the party under which it was first entered. Until
  then this is always `PartyId`, which never changes (§7.1).
- Files on a party or card, choosing who sees one given customer, credit limits.

## 1. Placement and vocabulary

| Piece | Location |
|---|---|
| Entities, contracts, and `CardService<T>`, the base for cards of other modules | `Tellma.Module.Gl.Abstractions` |
| The other services | `Tellma.Module.Gl` |
| Client declarations | `@tellma/module-gl` |
| Layouts | `@tellma/module-gl/cards`, a lazy entry |

Both .NET projects use the namespace `Tellma.Module.Gl.Cards`. The database schema is `gl`. Contract
blocks are sketches: names and shapes are normative.

| Term | Meaning |
|---|---|
| Kind | The type of a card. Its name is the entity name, such as `gl.Customer`. |
| Typed card, typed row | The card's row in the table of its own kind, such as `gl.Customers`. |
| Directory | `gl.Cards`: one narrow row for each card of any kind, with the id of the typed row (spec 0037 Part C). |
| Detail | What an entry may name beside its GL account and amount, such as a card, an employee or an item (spec 0046 §5.1). |
| Invoice card, trade card | A card for one invoice; a card for one purchase or one sale (spec 0052 §1). |
| Record "0" | The card for entries that concern no one in particular (§9). Its Id is fixed; `0` is the code that people see. |
| Stack | An entity with its service, operations and rights (spec 0015 §1.3). |
| Question | What a save asks before it goes on. The user says yes, or gives a value (spec 0037 Part I). |

**Example.** Acme Trading buys paper from Gulf Paper LLC and sells it store fittings. Gulf Paper is
one party, `P0012`, with two cards.

| Card | Kind | GL account | Balance (AED) |
|---|---|---|---:|
| `S0007` Gulf Paper LLC | Supplier | Trade payables | 12,600.00 credit |
| `C0031` Gulf Paper LLC | Customer | Trade receivables | 2,100.00 debit |
| Net, on the party's page only | | | 10,500.00 credit |

These are the rows behind the example. An entry leads to the directory, the directory to the typed
card, and both cards to the one party.

```mermaid
flowchart LR
    E1["Entry on<br/>Trade payables"] -- "CardId" --> D1["gl.Cards<br/>S0007"]
    E2["Entry on<br/>Trade receivables"] -- "CardId" --> D2["gl.Cards<br/>C0031"]
    D1 -- "same id" --> S["gl.Suppliers<br/>S0007"]
    D2 -- "same id" --> C["gl.Customers<br/>C0031"]
    S -- "PartyId" --> P["gl.Parties<br/>P0012"]
    C -- "PartyId" --> P
```

## 2. What a distribution writes

The module ships the six kinds of §8. For a balance holder that is no customer, supplier, employee, bank
account or till there are two ways:

- **A new kind,** when it needs fields, rights or a page of its own. It comes with a release of the
  distribution.
- **A type of other party** (§8.5) in every other case. The company adds it on a page, without a
  release.

The distribution below keeps the share of each shareholder on the card, so it writes a kind: an entity,
its registration and one line for the page. Where only their balances matter, the type "Shareholder" is
enough.

```csharp
[Table("Shareholders", Schema = "acme"), ApiResource(Description = "Shareholders of the company")]
[UniqueIndex(nameof(PartyId), Code = "Party.CardExists")]  // one card per party
public class Shareholder : PayeeCardEntity  // a card with bank details (§7.6), because dividends are paid
{
    [Column(TypeName = "decimal(9,6)")]
    public decimal SharePercent { get; set; }
}

contribution.Entity<Shareholder, PartyCardService<Shareholder>>();
```

```ts
import { tmPartyCard } from '@tellma/module-gl';
tmPartyCard('acme.Shareholder', { section: 'financials', order: 27, icon: 'users' });
```

These lines give the table, the rights, the page, the pickers, and entries that name a shareholder.

A distribution changes what the module ships in these ways:

| To do this | Write |
|---|---|
| Add a rule to a kind | `IEntityValidator<Customer>` (spec 0015 §3.2), or a subclass of its service |
| Check the form of a country's tax number | `IEntityValidator<Party>` |
| Add a field to a party, such as the region of its address, also inside a card | `UseEntity<Party, AcmeParty>()` (spec 0037 Part K) with the property `DistroRegion`, and a fill of the place `party.end` (§13.3). What a distribution adds to a class of the platform starts with `Distro` (spec 0038 §2.1) |
| Give a kind of its own the record "0" | `[CardKind(NoOneId = 500)]` (§9) |
| Propose tax codes, or compare names, differently | A class derived from `TaxCodeProposal` (§3.2), or its own `IPartyNameKey` (§4.3) |

## 3. Party

A party holds what is true of a person or an organization in every role: names, country, tax
registration, address. All its cards share it.

`gl.Party`, table `gl.Parties`, is a root entity with `IActivatable` and `ICommentable` (spec 0040).
It is `[Temporal]` and `[ShowAsOf]`, so its page can show it as of a past moment (spec 0039 §9). Its
service, `PartyService<TParty>`, has every stack operation except delete-by-query.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | nvarchar(30) | no | Natural key. |
| `Name1`–`Name3` | nvarchar(255) | `Name1` no | Trade name, one per language. |
| `LegalName1`–`LegalName3` | nvarchar(255) | yes | Printed in place of the name when filled. |
| `AlsoKnownAs` | nvarchar(255) | yes | Other names, separated by `;`. Searched, never printed. |
| `Kind` | varchar(12) | no | `Organization`, `Person`. `[Defaulted]` (spec 0012 §2.2): an empty one becomes `Organization`; on a new card, see §10. An employee stays a `Person`. |
| `CountryCode` | char(2) | yes | Value set `gl.Country` (spec 0043). Required unless `TaxState` is `NotKnownYet`. |
| `TaxState` | varchar(13) | no | `NotKnownYet` (proposed), `Registered`, `NotRegistered`. |
| `TaxNumber` | nvarchar(50) | yes | Stored normalized (§3.1). A number that another party has raises a question (§4.1). |
| `EInvoicingAddress` | varchar(100) | yes | Where the party receives e-invoices (§3.4). |
| `Address1`–`Address3`, `City1`–`City3` | nvarchar(500), nvarchar(100) | yes | |
| `Phone`, `Email` | nvarchar(50), nvarchar(255) | yes | |
| `ImageId` | int | yes | Logo or photo (spec 0017). |
| `IsActive` | bit | no | Server-owned (§7.4). |

- **Children.** `RelatedPeriods` is the only child list (§5).
- **Index for search:** (`IsActive`, `Name1`), including the code, all other names and the tax
  number. It takes about 30 MB at 100,000 parties.
- **Index for tax numbers:** (`TaxNumber`) where it is filled. It is not unique (§4.1).
- **Tracked** in the history (spec 0039): all names, kind, country, tax state and number, e-invoicing address, address
  and city.
- **`[RelatedSelect]`,** the columns that show through a record that names the party: code, names, legal
  names, kind, country, city, tax state, tax number, e-invoicing address, active.
- **Without a right to parties** a user sees only these columns, through a card or a tax fact (spec
  0047 §3.3): no street address, phone or e-mail.

### 3.1 Tax registration

`TaxState` says whether the party is registered for tax **in the country of the company**
(`gl.Company.CountryCode`), whatever its own country. The hint of the field says so: "Registered for tax
in {country} or not, whatever its own country." The tax code proposed on a line depends on it (§3.2).

| `TaxState` | `TaxNumber` |
|---|---|
| `Registered` | Required: the number that the company's country gave it. |
| `NotRegistered` | Empty in the company's country. A party abroad may hold the number of its own country. |
| `NotKnownYet` | May hold a number that is yet to be checked. |

**Example.** For Acme Trading, a company in the UAE, Najd Fittings in Riyadh is `NotRegistered`,
country `SA`, with its Saudi number `300012345600003`.

- **Stored form.** At save, digits of any script become 0–9 and letters become upper case. Spaces,
  hyphens, dots and slashes are removed. `100-2345-6780-0003` is stored as `100234567800003`.
- **Branches** of one registered firm are one party.
- **Members of a tax group** are a party each, and may share one number (§4.1).

### 3.2 The tax code proposed on a line

Each line of a purchase or a sale has a tax code (spec 0046 §8). `ITaxCodeProposal` proposes one from
the party and the item, and the user may change it. Its class `TaxCodeProposal` follows this table:

| Party | Purchase | Sale |
|---|---|---|
| `Registered` | The item's purchase code | The item's sales code |
| `NotRegistered`, in the company's country | The `OutOfScope` purchase code, when exactly one is active | The item's sales code |
| `NotRegistered` abroad, `NotKnownYet`, or the record "0" | Nothing | Nothing |

**Example.** Gulf Paper is `Registered`, so a purchase of paper from it gets the purchase code of the
item paper. Najd Fittings is `NotRegistered` abroad, so the tax code of its lines starts empty.

- Where the table says "Nothing", the user picks the code. A distribution that knows the rule for
  parties abroad overrides `CodeOf` and registers its class.
- One query reads the parties and items of all lines asked. It does not apply the user's filters.
- A `Standard` code on a purchase from a party that is not `Registered` asks for a yes when the document is closed
  (spec 0054 §3.3).

```csharp
public interface ITaxCodeProposal
{
    Task<IReadOnlyList<int?>> ProposeAsync(IReadOnlyList<TaxCodeAsk> asks);  // null = nothing
}
public sealed record TaxCodeAsk(TaxSide Side, int CardId, int? ItemId);  // TaxCode.Side, spec 0046 §8
public class TaxCodeProposal(…) : ITaxCodeProposal  // Tellma.Module.Gl
{
    protected virtual int? CodeOf(TaxCodeCase line);  // one line of the table
    protected int? OnlyCode(TaxSide side, TaxTreatment treatment);  // the only active one, else null
}
// Party is null for the record "0"; ItemCodeId is the item's code for this side
public sealed record TaxCodeCase(TaxSide Side, Party? Party, bool IsAbroad, int? ItemCodeId);
```

### 3.3 What a paper prints

An invoice or another paper takes three facts from the party and not from the card: name, tax number and
address. A document reads them at its first closing, in the company's primary language, and keeps them (spec 0055
§7.1).

- **Name:** `LegalName`, or `Name` when it is empty.
- **Tax number:** `TaxNumber`.
- **Address:** `Address`, `City`, and the country's name when it is not the company's. Each stands on
  its own line, and empty ones are left out. The whole has 700 characters at most.

On a paper of Acme Trading a party in Dubai has an address of two lines. Najd Fittings has a third,
"Saudi Arabia".

### 3.4 The e-invoicing address

In some countries a sales invoice goes to the customer over a network of tax platforms. The network finds the customer
by an address of its own, which is neither an e-mail address nor a street address. It is a fact about the party, like
its tax number, so it stands beside it.

- **Form.** It usually is the code of a list and a number in that list, such as `0235:1002345678`. Spaces are removed at
  save. The module that sends the invoices checks the rest, because the form depends on the network.
- **When it is empty,** Tellma points it out on customers that are `Registered`, in a company whose papers go to such a
  network:
  - the party box of the customer says "No e-invoicing address yet." «لا يوجد عنوان للفوترة الإلكترونية بعد.»;
  - the tab "No e-invoicing address" of the list Customers has all of them;
  - the page of an invoice says the same (spec 0055 §8).
- **Which companies these are** the distribution says with one switch, `PointOutEInvoicingAddress()` of spec 0055 §8. It
  calls `contribution.ExpectEInvoicingAddress()` of this module. Without it, the line and the tab do not exist.
- **It stops nothing.** It can be filled at any time before the first e-invoice.

## 4. Duplicate parties

A firm that is entered twice has its cards and its papers on two parties, and nobody sees the whole.
So a save looks for the party on file, by tax number (§4.1) and by name (§4.2). It asks and never
refuses, because the user may know that these are two parties.

- **What is compared.** Each new party, and each party whose names or tax number change. A save that
  changes only other fields, such as the phone number, asks nothing.
- **With what.** With **all** parties, also inactive ones and those the user may not see. The rows of
  one save or import are compared with each other too.
- **Visible.** A party is **visible** to a user who may read it, or who may read one of its cards.

For each pair of a party being saved and another party, the save decides as follows:

```mermaid
flowchart TD
    Q("Is it new, or did its names<br/>or its tax number change?") -- "no" --> N["Ask nothing"]
    Q -- "yes" --> A("Is its tax number new, and<br/>on the other party too?")
    A -- "yes" --> T["Ask Party.SameTaxNumber"]
    A -- "no" --> B("Similar names?")
    B -- "no" --> N
    B -- "yes" --> C("Both have a tax number?")
    C -- "yes" --> N
    C -- "no" --> D("Is the other party<br/>visible to the user?")
    D -- "yes" --> S["Ask Party.SimilarName"]
    D -- "no" --> N
```

**One window** serves both questions. It names the visible parties found by either, and has two answers:

- **"Use this one"**, in Arabic «استخدام هذا الطرف», takes the party on file. When there are several, the user picks
  one first. This is the main button.
- **"This is someone else"**, in Arabic «هذا طرف آخر», saves the party as a new one.

Sometimes no answer can take the party on file. Then the main button is a link:

| Where, and which party | Main button |
|---|---|
| A new card | "Use this one" |
| A new customer or supplier; the party has that card already | "Open C0031" |
| The page of a party | "Open P0012" |

**On the server** the answer is a typed value, and the code that asks applies it (spec 0037 §I.2):

```csharp
public sealed record UseParty(int? PartyId);  // empty: this is someone else

// PartyCardService<TCard>, for each new party of a card; figures: the arguments of §4.1 or §4.2
UseParty? answer = confirmations.Require("Party.SimilarName", card.Id, figures, proposed: new UseParty(null));
if (answer?.PartyId is int partyId)
{
    card.PartyId = partyId;
    card.NewParty = null;
}
```

- **The proposal** is "This is someone else". So a plain yes saves the party as a new one. An import needs no more than
  that yes for all its rows.
- **The party in the answer** is checked like one that the user picks in the form (§10). One that the user may
  not see is `Fk.NotFound`.
- **A party that is saved by itself,** on its page or by an import, has no card to put under another party. There
  `PartyService` asks with the plain `Require(code, rows, arguments)`, which takes only a yes.
- **Never twice.** Both services use one class, `PartyDuplicates`, which asks about a party once in an operation.

**On the wire** the page sends the same save again, with the key of the question and the answer. The key names the card
(spec 0037 §I.1). A new card has no Id yet, so its place in the payload stands there:

```json
{ "entities": [ { "id": 0, "code": "C0032", "newParty": { "name1": "Gulf Paper" } } ],
  "answers": { "Party.SimilarName#entities[0]#9f2c41d07be3a815": { "partyId": 1012 } } }
```

**On the client** one component is registered for both codes. It opens after a plain Save, as after any other
operation:

```ts
questions: tmQuestions([
  { codes: ['Party.SameTaxNumber', 'Party.SimilarName'], load: () => import('./party-on-file') },
])
```

- **Its buttons** take the place of Continue: the component fills `buttons` and sets `ownButton` to false (spec 0037
  §I.3). The two answers have `sends`, so one press answers and sends.
- **One choice answers all.** When both codes ask about one new party, "Use this one" gives both the same party.

### 4.1 Same tax number: asked once

A tax number usually belongs to one party. The members of a tax group share one, so it may also stand
on several.

- **When.** A party is new or gets another tax number, and another party has that number. The save then
  asks `Party.SameTaxNumber`. A later save that does not change the number asks nothing.
- **Arguments:** those of §4.2; and `hidden`, true when a party that is not visible has the number.
- **The window** never names a hidden party. When it can name none, "This is someone else" is its only answer.
- **Two saves at the same moment:** neither is asked (§4.4).

| The window says | English | Arabic |
|---|---|---|
| Always | This tax number is already on file. Go on only for another member of the same tax group. | هذا الرقم الضريبي مسجّل من قبل. لا تتابع إلا إذا كان الطرف عضوًا آخر في المجموعة الضريبية نفسها. |
| With `hidden` | You may not see a party that has it. Ask the person who looks after parties. | لا يمكنك الاطلاع على أحد الأطراف التي تحمله. اسأل المسؤول عن بيانات الأطراف. |

### 4.2 Similar name: asked once

Two parties with similar names are often one firm, spelled in two ways. §4.3 says when two names are
similar.

- **When.** A similar party is visible to the user. The save asks `Party.SimilarName`, once for each party
  being saved.
- **The window** lists the parties found. When `count` exceeds 5, a line such as "and 2 more" follows.
- **Both have a tax number:** the question is not asked. Different numbers tell the parties apart, and
  equal ones ask by §4.1.
- **The similar party is not visible:** nothing is asked, because a question would disclose it. Only the
  report of §4.4 shows the pair.

| The window says | English | Arabic |
|---|---|---|
| With one match | "{name}" is similar to a party on file. Is it the same party? | يشبه الاسم «{name}» اسم طرف مسجّل. هل هو الطرف نفسه؟ |
| With several | "{name}" is similar to {count} parties on file. Is it one of these? | يوجد بين الأطراف المسجّلة ما يشبه الاسم «{name}» (العدد: {count}). هل هو أحد المذكورين أدناه؟ |

The question has these arguments:

| Argument | Holds |
|---|---|
| `kind` | The kind of the card being saved; empty for a party that is saved by itself |
| `name` | The name of the party being saved |
| `count` | The number of visible matches |
| `matches` | The first 5 matches, same names first, then by id |

A match gives the `id` of a stored party, or the `index` of an earlier row of the payload. The id of a
new party would not do, because it differs at each attempt. An earlier row is only shown: the answer cannot
take it.

### 4.3 When two names are similar

One name reaches us in Arabic or in Latin letters, with or without article, vowels and legal form. What
all these spellings share is the consonants, so names are compared by them.

`IPartyNameKey.WordsOf(name)` turns a name into short words made of consonants, in five steps. The words
listed in steps 3 and 4 pass through step 1 themselves.

1. **Clean.** Apply Unicode form NFKC and lower case. Remove accents, Arabic vowel signs, hamza, madda,
   tatweel and apostrophes. `ى` becomes `ا`, `ة` becomes `ه`, digits become 0–9.
2. **Split** at everything that is neither letter nor digit. Single letters in a row form one word:
   `L.L.C.` gives `llc`, `ذ.م.م` gives `ذمم`.
3. **Drop filler words**, unless nothing would remain.
   - Latin: `llc ltd limited co company corp corporation inc est establishment fz fze fzc fzco fzllc
     plc pjsc pvt gmbh sarl the and bin ibn bn bint mr mrs dr`.
   - Arabic: `شركة مؤسسة محدودة المحدودة ذمم شمم شمخ بن ابن بنت و`.
4. **Drop articles.**
   - The words `al`, `el` and `ال` go.
   - So does the leading `ال` of an Arabic word of 4 letters or more, and the leading `al` or `el` of a
     Latin word of 6 letters or more.
   - A word that starts with `abdul`, `abdel`, `abdal` or `عبدال` becomes two: `abd` and the rest.
   - `allah` is read `lah`, and `mohd` is read `mohamed`.
5. **Turn letters into signs** by the table below.
   - Any vowel letter of the table gives the sign `a` at the start of a word: `omar` gives `amr`, and
     `يوسف` gives `asf`. Elsewhere it gives nothing: `ali` gives `al`.
   - An `h`, `ه` or `ح` at the end of a word gives nothing.
   - Neighbouring letters with the same sign count once: `mohammed` gives `mhmd`. In `paper` a vowel
     stands between them, so it gives `bbr`.
   - A character outside the table stands for itself.

| Sign | Letters | Sign | Letters |
|---|---|---|---|
| `b` | b p ب پ | `k` | k ck q kh c ك ک ق خ |
| `t` | t th ت ث ط | `s` | s sh ch, c before e i y, س ش ص چ |
| `d` | d dh د ذ ض | `f` | f ph v ف ڤ |
| `g` | g gh j dj ج غ گ | `z` | z ز ظ |
| `h` | h ح ه | `l` `m` `n` `r` | l m n r ل م ن ر |
| vowel | a e i o u w y ا و ي ع | `ks` | x |

**Example.** One firm, entered in English and in Arabic, ends with the same word:

| After step | Al Noor Co. | شركة النور |
|---|---|---|
| 1, clean | `al noor co.` | `شركه النور` |
| 2, split | `al`, `noor`, `co` | `شركه`, `النور` |
| 3, filler words | `al`, `noor` | `النور` |
| 4, articles | `noor` | `نور` |
| 5, signs | `nr` | `nr` |

Two names are **similar** when either holds:

- **Same name:** their signs, with all words joined, are equal, so "GulfPaper" is "Gulf Paper". In the
  joined form only the first word keeps its `a`.
- **Short form:** the first words are equal, and every word of the shorter name occurs in the longer
  one in the same order.
  - The first 6 words count.
  - A shorter name of one word needs 3 signs for an organization and 4 for a person.

| Entered | On file | Words | Result |
|---|---|---|---|
| Abdullah Omar | عبد الله عمر | `abd l amr` / `abd l amr` | Same name |
| شركة النور | Al Noor Co. | `nr` / `nr` | Same name |
| Mohamed Ali | Mohammed Hassan Ali | `mhmd al` / `mhmd hsn al` | Short form |
| Zodiac | Zodiac Properties | `zdk` / `zdk brbrts` | Short form |
| الخليج | مؤسسة الخليج للورق | `klg` / `klg lrk` | Short form |
| Noor | Noor Stores | `nr` / `nr strs` | Not similar: one word of 2 signs |

Every name, legal name and part of `AlsoKnownAs` of one party is compared with each of the other's. The
rule compares spellings, not meanings: "Gulf Paper" finds "الخليج للورق" only when that party also
carries its English name.

**Stored forms.** A search among 100,000 parties must not read them all. So each name is stored in every
form under which it can be found, and a search only looks for equal ones.

- **The table.** `gl.PartyNameKey`, table `gl.PartyNameKeys`, holds each form of a party's names once:
  `Id` bigint, `PartyId` int without foreign key, `Form` nvarchar(400), `IsWhole` bit.
- **Its writer.** The table has no stack and no API. One internal class writes it, a `[TableWriter]`
  (spec 0037 Part A), in the transaction that saves or deletes the party.

"Gulf Paper Trading Co." has the words `glf bbr trdng` and is stored in five forms:

| `Form` | Whole or shorter |
|---|---|
| `=glfbbrtrdng` | Whole, all words joined |
| `glf bbr trdng` | Whole, in words |
| `glf`, `glf bbr`, `glf trdng` | Shorter: the first word, alone or with some of the others |

- **Size.** A name has 33 forms at most. A single word of fewer than 3 signs is left out, and so is one
  of 3 signs that is the whole name of a person.
- **Search.** The whole forms of the name entered are sought among all stored forms, which finds equal
  and longer names. Its shorter forms are sought among the whole ones, which finds shorter names.
- **Index.** Both searches seek in (`Form`, `IsWhole`, `PartyId`).
- **When the rule changes.** `IPartyNameKey.Rule` names the rule in at most 64 characters, such as
  `gl/1`. A changed rule takes a new text, and the step `gl.party-name-keys` (§15) then rebuilds all
  forms, 1,000 parties at a time.

### 4.4 Report "Similar parties"

Whoever looks after parties finds the likely duplicates in the coded report (spec 0033)
`gl-similar-parties`, right `gl.Party × Read`.

- **Rows.** One for each pair of parties with similar names, or with one tax number, that the user may
  read.
- **Pairs that no save asked about** are here too:
  - similar names, where one party was hidden from the user or both have a tax number (§4.2);
  - two parties that two saves stored at the same moment.
- **The parameter `Since`** is 30 days ago by default. The report shows a pair when one of its parties
  was added since then, or had a name or its tax number changed.
- **Columns:**
  - when it happened, by whom, and what it was: Added, Renamed or Tax number changed;
  - that party and its tax number;
  - the similar party and its tax number;
  - why the two are a pair: Same tax number, Same name or Shorter form of the name.
- **Where.** The launcher finds it by name, and the "More" menu of the list Parties opens it.

### 4.5 Asking before the save

A question at the save comes after the whole form is filled. So the page looks earlier: when the user
leaves the name or the tax number, it calls `POST parties/find-similar` and shows a note (§13.2). The note
has the same buttons as the window. There "Use this one" puts the party into the field "Party".

```csharp
[ApiAction("find-similar", MemberOnly = true, Mutation = false, Idempotent = true)]
public Task<SimilarParties> FindSimilarAsync(SimilarPartiesRequest request);

public sealed record SimilarPartiesRequest(
    PartyKind Kind, IReadOnlyList<string> Names, string? TaxNumber, int? ExceptPartyId);
public sealed record SimilarParties(
    bool TaxNumberOnFile, IReadOnlyList<SimilarParty> Parties, RelatedEntities Related);
public sealed record SimilarParty(int PartyId, PartyMatch Match, IReadOnlyList<int> CardIds);
public enum PartyMatch { TaxNumber, SameName, ShortForm }
```

- `MemberOnly` asks for no right of its own. But a caller who may neither read parties nor save any kind
  of card gets `forbidden`.
- `Parties` holds at most 5 visible parties, with the cards that the caller may read. `Related` has
  their `[RelatedSelect]` columns.
- `TaxNumberOnFile` is also true when every party with the number is hidden.

## 5. Related-party periods

Reports must tell dealings with related parties, such as a shareholder or a sister company, from
all others. A party may be related for a time only, so it holds a list of periods.

`gl.PartyRelatedPeriod`, table `gl.PartyRelatedPeriods`, is a dated child of the party
(`DatedChildEntity, IEndDated`, `[Dated(OpenStart = true)]`, spec 0039).

| Column | Type | Null | Rules |
|---|---|---|---|
| `From` | date | yes | First day; empty = always. |
| `To` | date | yes | Last day; empty = still running. |
| `ToExclusive` | date | yes | The day after `To`, for the server's own SQL (spec 0039 §3.3). |
| `Relation` | nvarchar(255) | no | Such as "Shareholder, 30 %" or "Sister company". |

**Example.** A shareholder is a related party until he sells his share on 30 June 2026. `To` holds 30 June 2026. He is
related on that day, and no longer on 1 July.

- Being a related party is not a kind of card, and never stops an entry.
- Periods of one party may not overlap. Reports read `IDatedReader<PartyRelatedPeriod>`.
- A party that is related today shows the chip "Related party" on its page and those of its cards, to
  users who may read the party.

## 6. The card directory

The directory lets an entry, a picker and a balance refer to a card without knowing its kind. Its row
repeats the few columns that they need.

`gl.Card`, table `gl.Cards`, is a read-only stack (`Query`, `Details`). The platform writes the row in
the save of the typed card, from the properties marked `[Listed]` (spec 0037 Part C).

| Column | Type | Null | Rules |
|---|---|---|---|
| `Kind` | varchar(128) | no | `[ListedType]`: entity name of the typed row. |
| `PartyId` | int | yes | The party. Empty on the record "0" and on kinds without a party. |
| `CurrencyId` | int | yes | The only currency it may hold; empty = any. |
| `OtherPartyTypeId` | int | yes | The type; on `gl.OtherParty` cards only. |
| `Code` | nvarchar(80) | no | Copy of the typed row. |
| `Name1`–`Name3` | nvarchar(255) | `Name1` no | Copy; the code, for a kind without a name. |
| `IsActive` | bit | no | Copy. Default 1, for a kind without the flag. |
| `PayeeKey` | nvarchar(50) | yes | `[Internal]` (spec 0037 Part B). The IBAN of the card's bank details, else the number (§7.6). |

- **Ids** of all kinds come from one sequence, so one id never means two cards. It starts at 1000: the Ids below belong
  to the records "0" and to nothing else (§9).
- **Codes may repeat here.** `[NaturalKey]` on the typed row keeps the codes of a kind unique. An
  invoice card (spec 0052) has no such key: two suppliers may both number a paper 1001.
- **Indexes:** (`PartyId`), (`OtherPartyTypeId`), (`Kind`, `Code`), (`PayeeKey`) where it is filled, and for pickers
  (`Kind`, `IsActive`, `Name1`) including the other columns.

A user sees a card in two ways:

- **Through a right to the card:** a user who may read the typed card, filters included, sees its row.
- **Through an entry or a document:** any reader sees the `[RelatedSelect]` columns of its card: kind,
  code, names, currency and `IsActive`. The party is not among them.

### 6.1 Bases of a kind

Each kind derives from one of three classes:

| Base | For | It brings |
|---|---|---|
| `CardEntity` | A card without a party, such as a trade card | The code alone |
| `PartyCardEntity` | A card with a party behind it: every kind of §8 | Also name, party, active flag, comments |
| `PayeeCardEntity` | A card whose party the company may pay: customer, supplier, employee, other party | Also the bank details of §7.6 |

`[CardKind]` on the kind is optional. It says in which detail an entry names the cards of the kind,
which Id its record "0" has, and whether its party must be, or mostly is, a person.

```csharp
[ListedIn(typeof(Card)), TableType]
public abstract class CardEntity : TopLevelEntity  // every kind, in every module
{
    [Listed] public abstract string Code { get; set; }  // the kind sets its length and its writer
}

[Stack(Operations = StackOperations.All & ~StackOperations.DeleteByQuery | StackOperations.Enlist,
    DefaultOrderBy = "Code")]
[DisplayNameSource("Name", Prefix = nameof(Code))]  // "C0031 - Gulf Paper LLC"
[RelatedSelect("Id,Code,Name1,Name2,Name3,IsActive")]  // a kind with a currency adds CurrencyId
[Check("PartyOrNoOne", "PartyId is not null or Id < 1000", Code = "Required", ErrorOn = nameof(PartyId))]  // §10
public abstract class PartyCardEntity : CardEntity, IActivatable, ICommentable
{
    [NaturalKey, MaxLength(30), Searchable(SearchKind.Prefix), Tracked]
    public override string Code { get; set; } = null!;
    [Multilingual, MaxLength(255), Searchable, Tracked, Listed]
    public string Name1 { get; set; } = null!;  // and Name2, Name3
    [ServerOwned, Listed] public bool IsActive { get; set; } = true;
    [References(typeof(Party)), WriteOnce, Listed] public int? PartyId { get; set; }
    [RequestOnly] public Party? NewParty { get; set; }  // §10
}

[Listed(As = nameof(Card.PayeeKey), Expression = "coalesce(PayeeIban, PayeeNumber)")]
public abstract class PayeeCardEntity : PartyCardEntity { … }  // the columns of §7.6

public sealed class CardKindAttribute : Attribute  // on the kind; optional
{
    public EntryDetail Detail { get; init; } = EntryDetail.Card;  // what it fills on an entry (spec 0046 §5.1)
    public string? Owner { get; init; }  // the property that names its supplier or customer
    public int NoOneId { get; init; }  // the Id of the kind's record "0" (§9); 0 = the kind has none
    public bool PersonsOnly { get; init; }  // refuses an organization
    public bool ProposesPerson { get; init; }  // a new party starts as a person (§10)
}
```

- **A kind that has no name either** adds `[Listed(As = nameof(Card.Name1), Expression = "Code")]`.
- **`[RequestOnly]`** (spec 0037 Part K) marks a value that comes with a save and is never stored. So the fields of
  the new party stand in the card's form, errors, OpenAPI and tool descriptions, not in Excel files and reads.
- **Enlisted saves** run inside the transaction of another save (spec 0015 §13.3). Parties and cards
  accept them, so a document can create a party or a card in its own transaction.
- **`Owner`** goes with the details `InvoiceCard`, `PurchaseCard` and `SalesCard`. Spec 0046 §5.1
  says when an entry must name that owner beside the card.

Startup refuses:

- a card stack whose service does not derive from `CardService<T>`;
- a kind with the detail `InvoiceCard`, `PurchaseCard` or `SalesCard` and no `Owner`;
- an `Owner` that is no reference to a card.

### 6.2 Services

The services follow the bases, and one more reads the directory.

| Service | Does |
|---|---|
| `CardService<TCard>` | Guards the record "0" (§9). On a stack with `Save`, proposes the next code (§7.3). |
| `PartyCardService<TCard>` | Adds `NewParty` (§10) and search through the party (§11). On a `PayeeCardEntity`, keeps `PayeeChangedAt` (§7.6). |
| `CustomerService<T>` and its like | Add the rules of §8. |
| `CardDirectoryService` | Reads `gl.Card`. |

## 7. Rules common to the kinds

These rules hold for all kinds of §8.

### 7.1 One card per party

What a customer owes stands on one card, so nobody has to add up several.

- **How many.** A party has at most one customer card, one supplier card, and one other-party card per
  type and currency. It may have several employee cards, bank accounts and tills.
- **Refusal.** A unique index of the kind that starts with `PartyId` refuses a second one
  (`Party.CardExists`). The page then offers "Open C0031", when the user may read that card.
- **`PartyId` is write-once.** A card under the wrong party is deleted, or made inactive once it is
  used, and a new one is opened.

### 7.2 Currency

A card may be bound to one currency. Then its balance is in that currency alone.

| Kind | Currency |
|---|---|
| Customer, supplier, employee | None. One balance holder may owe in several currencies. |
| Bank account, till | One, required. A statement or a cash count is in one currency. |
| Other party | One or none. A money changer deals in many. |

- **Several currencies.** A bank account or a cash box that holds several currencies is one card per
  currency. The cards may share the IBAN and the holder.
- **Where it is checked.** The ledger checks the currency on balance-sheet GL accounts (spec 0047). A
  bank fee may name the bank account on an expense in another currency.
- **No change.** The currency of these cards never changes. The field says: "The currency never changes.
  For another currency, add another card." A trade card has its own rule (spec 0052 §3.4).

### 7.3 Codes and names

Codes and names are proposed, so that the user types as little as possible.

**Codes.** `POST <segment>/next-code` (right `Save`) proposes the code of a party or a card, also of a
trade card. The page asks for it when New opens.

- It takes the letters before the number of the newest code, and adds one to the highest number with
  those letters. After `C0300` it proposes `C0301`, even when the newest row is `C0007`.
- It leaves out the record "0", and proposes nothing after a code without a number.
- It reserves nothing, so two users may be proposed the same code. The second save is refused with
  `Unique`.

**Names**

- An empty `Name` takes the party's names, with the currency behind them when the card has one:
  "Sara Ahmed (USD)".
- After that the name is the card's own: a bank account is "Main AED", a till is "Front desk".
- When a party is renamed, its cards keep their names. The page of a customer, supplier or employee
  then shows "The party is now called …" with the button "Use this name". The button opens the edit
  with the party's names filled in.

### 7.4 Active and inactive

`IsActive` says whether people want to see the row in their lists. It bars nothing: a document that names an
inactive card can be closed.

- A party and its cards have separate flags.
- Lists and pickers leave inactive rows out. The switch "Active only" of a list and "Include inactive"
  of a picker bring them back, marked. On payments, receipts and journals the pickers of cards start
  with them (§11).

### 7.5 Rights

`gl.Party`, `gl.OtherPartyType` and each kind have the rights `Read`, `Save`, `Delete` and `Activate`.
An Excel export needs `Read`, an import `Save`.

- **Parties.** Changing a party needs `gl.Party × Save`. A new one inside a card does not (§10).
- **Own cards.** The filter `UserId = me()` on `gl.Employee × Read` shows a person only their own cards.
- **Delete** is refused with `Fk.InUse` once an entry, a document or another card uses the row. Such a
  row is made inactive instead.
- **Cost of a delete.** The lines of journals have no index for these references (spec 0050 §3.2). So
  the delete of a party or a card reads the lines of every journal type.

### 7.6 Bank details

To pay a party, somebody must know its bank account. So the card of a customer, a supplier, an employee or an other
party may hold its bank details:

| Column | Type | Null | Rules |
|---|---|---|---|
| `PayeeName` | nvarchar(255) | yes | The name on the bank account, when it is not that of the party. |
| `PayeeBank` | nvarchar(255) | yes | The bank, and the branch when it matters. |
| `PayeeIban` | varchar(34) | yes | Stored, shown and checked as the `Iban` of §8.3. |
| `PayeeNumber` | nvarchar(50) | yes | For a bank without IBAN. Stored without spaces and hyphens. |
| `PayeeSwift` | varchar(11) | yes | The SWIFT code of the bank. |
| `PayeeChangedAt` | datetimeoffset(3) | yes | Server-owned. When one of the five was last changed on a stored card. |

- **All are optional.** The first five are tracked, so the changes of the card show who changed them, and from what.
- **Who sees them.** Whoever may read the card. They are not among its `[RelatedSelect]` columns. A payment from a bank
  account shows them to whoever may read the voucher (spec 0052 §9.1), because that person must see where the money goes.
- **A bank account and a till have none.** The first has an IBAN of its own (§8.3). The money of a till moves by hand.
- **The columns say `Payee`** and not `BankAccount`, because Bank account is a kind of card.

**Two warnings.** A forged letter with "our new bank account" is a common way to steal a payment. So a payment from a
bank account warns in two cases before its voucher is closed (spec 0052 §4.3). The user may go on.

| Code | When | English | Arabic |
|---|---|---|---|
| `Card.PayeeChanged` | The bank details were changed after the last payment to this card was closed | The bank details of {name} were changed on {changedOn}, after the last payment. | تغيّرت البيانات المصرفية للطرف «{name}» في {changedOn}، أي بعد آخر دفعة له. |
| `Card.PayeeShared` | A card of another party has the same IBAN or, without one, the same number | {name} has the same bank details as {others}. | البيانات المصرفية للطرف «{name}» هي نفسها لدى: {others}. |
| the same, with `hidden` | The user may not see that party (§4) | {name} has the same bank details as a party that you may not see. | البيانات المصرفية للطرف «{name}» هي نفسها لدى طرف لا يمكنك الاطلاع عليه. |

**Example.** Gulf Paper was last paid on 2 March 2026. On 3 March somebody enters a new IBAN on `S0007`. The next
payment to Gulf Paper asks: "The bank details of Gulf Paper LLC were changed on 3 March 2026, after the last payment."
Once that payment is closed, the one after it asks nothing.

**For the document that pays,** one reader gives both, the details and the warnings:

```csharp
public interface IPayeeReader  // scoped; one query for all cards, whatever the caller's rights
{
    Task<IReadOnlyList<Payee>> ReadAsync(IReadOnlyCollection<PayeeAsk> asks);
}
public sealed record PayeeAsk(int CardId, DateTimeOffset? LastPaidAt);  // when the last payment was closed; null = none
public sealed record Payee(int CardId, string? Name, string? Bank, string? Iban, string? Number, string? Swift,
    IReadOnlyList<PayeeFinding> Findings);
public sealed record PayeeFinding(string Code, IReadOnlyDictionary<string, object?> Arguments);
```

- **Before the first payment** there is nothing to compare with, so only `Card.PayeeShared` can come.
- **The other cards** are found through `PayeeKey` of the directory (§6). Two cards of one party never warn.
- **The document raises the findings** as warnings. `GlFeature` declares both codes.

## 8. The kinds

This table sums up where the six kinds differ. The rules stand in §7, in §9 and below.

| Kind | The party is | Cards per party | Currency | Record "0" |
|---|---|---|---|---|
| Customer, supplier | Who buys from us, who sells to us | One | None | Yes |
| Employee | The person | Several | None | Yes |
| Bank account | The bank | Several | One | No |
| Till | Who holds the cash | Several | One | No |
| Other party | Any other balance holder | One per type and currency | One or none | No |

Each table that follows adds to the columns of `PartyCardEntity`.

### 8.1 Customer and supplier

`gl.Customer` (`gl.Customers`) and `gl.Supplier` (`gl.Suppliers`) have the same columns.

| Column | Type | Null | Rules |
|---|---|---|---|
| `UsesWalletAutomatically` | bit | no | Default 0. Tracked. New invoices take the card's own wallet (spec 0052). |

- The wallet is money paid that closes no invoice yet (spec 0052 §1).
- A change touches no document that is already saved.
- **No payment terms stand here.** The due date of an invoice comes from the contract (spec 0053 §4.4), or the user
  types it.

### 8.2 Employee

`gl.Employee` (`gl.Employees`) is a person who works, or has worked, for the company. Its attribute is
`[CardKind(Detail = EntryDetail.Employee, NoOneId = GlCardIds.NoEmployee, PersonsOnly = true)]`: entries name
it in the detail `Employee`, and its party must be a person.

| Column | Type | Null | Rules |
|---|---|---|---|
| `UserId` | int | yes | The person's user (`core.User`). Tracked. The field offers the active people of the company (`users/lookup`, spec 0037 §R.5), so it needs no right to users. |
| `JoinedOn` | date | yes | |
| `LeftOn` | date | yes | Not before `JoinedOn`. |

- The dates stop no entry: dues are often paid after the last day.
- A person who comes back gets a new card under the same party. The two stays keep separate
  balances.
- **One user, one active card:** a unique index on `UserId`, where it is filled and the card is
  active (`Card.UserTaken`). So the new card takes the user once the old one is inactive.

### 8.3 Bank account

`gl.BankAccount` (`gl.BankAccounts`) is one bank account of the company in one currency. The party is
the bank.

| Column | Type | Null | Rules |
|---|---|---|---|
| `CurrencyId` | int | no | Write-once. |
| `Iban` | varchar(34) | yes | Stored without spaces, in upper case; shown in groups of four. The check digits (modulo 97) must fit. |
| `Number` | nvarchar(50) | yes | As the bank writes it. |

### 8.4 Till

`gl.Till` (`gl.Tills`) is cash in one currency. The party is who holds the cash, such as an employee.
Its attribute is `[CardKind(ProposesPerson = true)]`, because most holders are persons. An organization
may hold a till too, such as a payment service.

| Column | Type | Null | Rules |
|---|---|---|---|
| `CurrencyId` | int | no | Write-once. |

- A till may stand below zero. The company then owes its holder.
- **A till keeps its holder,** so its balance on a past day names who held the cash.
- **A new holder gets a new till.** A journal voucher debits the new till and credits the old one, which is
  then made inactive.
- **While a till is edited** the page says: "A till keeps its holder. For a new holder, add a new till
  and move the money to it with a journal voucher."

**Example.** Omar Haddad hands a till with AED 1,300.00 over to Sara Ahmed:

| Entry on Cash, naming | Debit (AED) | Credit (AED) |
|---|---:|---:|
| Till of Sara Ahmed | 1,300.00 | |
| Till of Omar Haddad | | 1,300.00 |

### 8.5 Other party and its types

`gl.OtherParty` (`gl.OtherParties`) is any balance holder that needs no kind of its own (§2), such as a
tax authority, a money changer or a shareholder. Its type, which the company chooses, says what it is.

| Column | Type | Null | Rules |
|---|---|---|---|
| `TypeId` | int | no | `gl.OtherPartyType`. May change, with the checks below. |
| `CurrencyId` | int | yes | Write-once. Empty = any currency. |

- **Key:** (`PartyId`, `TypeId`, `CurrencyId`). One shareholder may have cards in AED, SAR and USD.
- **A card without a currency** is the only card of its party and type. The service checks each new
  card, and each card whose type changes, under a lock on the party's row. It refuses in two cases:
  - the party has a card of this type without a currency: `Party.CardExists`;
  - the card has no currency, and the party's cards of this type have one each: `Card.CurrencyNeeded`.
- **The error** stands at `typeId`, also when the key refuses, because a saved card can change its type
  and never its currency.
- **Label.** The label of the field is "Type", in Arabic "التصنيف". The word "النوع" is taken: it labels
  the `Kind` of the party, which stands on the same page.

`gl.OtherPartyType` (`gl.OtherPartyTypes`) is the company's own list of types. It is a root entity with
`IActivatable`. It is also `[Temporal]`, so that a seed file finds a type by its former code after the
company renamed it (spec 0046 §11.1).

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | nvarchar(30) | no | Natural key. |
| `Name1`–`Name3` | nvarchar(255) | `Name1` no | |
| `IsActive` | bit | no | Server-owned. |
| `IsDealer` | bit | no | Default 0. Its cards may be named as the dealer of a currency exchange. |

- The rule of a GL account, or a row of a purpose, may name a type (spec 0046 §5.3, §7.1). A balance
  is never split by type.
- `IsDealer` may be switched off at any time. Posted entries keep their dealer. A document that is closed
  later cannot name it (spec 0048 §7.5).
- The module creates no type. A distribution seeds its own; a company adds more.
- While there is no active type, the field "Type" of a card says "There are no types yet.", with the
  link "Add a type" for whoever may save one.

## 9. The record "0"

Some sales, purchases and expenses concern no one in particular, such as a taxi. The entry then
names the record "0", so that an empty card always means "forgotten". Customers, suppliers and
employees have one such record each.

**Its Id tells it apart.** The Id is the same in every company, and in both tables: `gl.Cards` and that of the kind.
Those of the GL module have names:

```csharp
public static class GlCardIds  // Tellma.Module.Gl.Abstractions
{
    public const int NoCustomer = 1;
    public const int NoSupplier = 2;
    public const int NoEmployee = 3;
    public static bool IsNoOne(int cardId) => cardId is > 0 and <= WellKnownIds.ReservedIdBandEnd;  // 999
}
```

```ts
export const tmGlCardIds = { noCustomer: 1, noSupplier: 2, noEmployee: 3 } as const;  // @tellma/module-gl
```

- **Who gives the Ids.** In `gl.Cards` the Ids 1 to 99 belong to the GL module, 100 to 499 to other packs, and 500
  to 999 to a distribution. They stand for no one in particular and for nothing else, so `IsNoOne` needs no lookup.
- **A kind of a distribution** gets its record with `[CardKind(NoOneId = 500)]`, from the first release of the kind.
  Later the code `0` may be taken, and the migration would fail.
- **The code `0`** is what people see, type and write in an Excel file. No program tests it. A till, which has no such
  record, may have the code `0` too.
- **What it holds.** The code `0` and the name "No one in particular". It has no party, currency or statement.

**How it gets into a company**

1. The migration inserts it in both tables (`HasData`, spec 0012 §4.1), for each kind with a `NoOneId`. Its other
   columns take the default values of the registered class.
2. The step `gl.no-one-cards` (§15) then writes its name in each language of the company.

**It is protected** (`Card.BuiltIn`). Only its names may be changed, for example to "Walk-in customer". Nobody can
delete it or make it inactive. A Save that changes any other field is refused, also a field that another module or a
distribution adds.

**On the pages** it is a row like any other, with the tag "Built in".

- Deactivate and Delete are off, with the reason (`RefuseOnRecord`, spec 0015 §3.1). In edit mode every field but the
  names is read-only.
- Its page says what it is for, as the table shows. For a kind of a distribution it says "For entries that concern no
  one in particular."

| Page of the record "0" among | Says |
|---|---|
| Customers | "For sales that concern no one in particular, such as cash sales in the shop." |
| Suppliers | "For purchases that concern no one in particular, such as a taxi." |
| Employees | "For expenses that concern no one in particular, such as coffee for the office." |

**Where it may be named**

- **On an entry** the rule of the GL account says so. Without a rule, an entry on income or expense may name
  it, and one on the balance sheet may not (spec 0046 §5.4). So no document that leaves something owed can name it.
- **On a document** the type decides. A purchase paid on the spot may name the supplier "0" (spec 0054 §8.3). A type
  that needs a named card refuses the record at Save, at the field, with the code that all types share (§14):

```csharp
// in the validator of a purchase invoice
if (invoice.SupplierId is int id && GlCardIds.IsNoOne(id))
    context.Errors.Add(i, x => x.SupplierId, "Gl.Cards.NamedOneNeeded", arguments);  // kind: "gl.Supplier"
```

## 10. A card and its party in one form

A user who enters a new customer should not have to enter a party first. So a save of a card names an
existing party in `PartyId`, or carries a new one in `NewParty`.

```json
POST /42/api/web/customers/save
{ "entities": [ { "id": 0, "code": "C0032", "usesWalletAutomatically": true,
    "newParty": { "name1": "Noor Stores", "kind": "Organization", "countryCode": "AE",
                  "taxState": "Registered", "taxNumber": "100234567800003",
                  "address1": "Shop 4, Al Wasl Road", "city1": "Dubai" } } ] }
```

These are the steps of such a save. The framed ones happen only when §4.1 or §4.2 asks a question:

```mermaid
sequenceDiagram
    participant P as Page
    participant S as Server
    participant D as Database
    P->>S: find-similar, on leaving the name or the tax number
    S-->>P: similar parties, for a note
    P->>S: customers/save with newParty
    S->>D: read what the checks need
    opt a question of §4.1 or §4.2
        S-->>P: 409, such as Party.SimilarName
        P->>S: the same save, with the user's answer
        S->>D: read again, for the same checks
    end
    S->>D: party and card, in one transaction
    S-->>P: the saved customer
```

After "Use this one" only the card is written, under the party on file.

**The transaction.** `PartyCardService<TCard>`, an `IEnlists<Party>`, enlists the new parties (spec 0015 §13.3) and sets
`PartyId` on their cards. Both are written, or neither.

```csharp
EnlistedSave<Party> saved = await this.EnlistSaveAsync(context.Host, newParties, new EnlistSaveOptions
{
    Order = EnlistOrder.BeforeHost,  // the card refers to the party
    MapPath = path => …,             // [n].TaxNumber of a new party becomes [i].NewParty.TaxNumber of its card
});
foreach (var (card, party) in cards.Zip(saved.Rows)) card.PartyId = party.Id;
```

**Rights**

- A new party needs `Save` on the kind and no right on `gl.Party`.
- An existing one must be visible to the user (§4), else `Fk.NotFound`.

**Which of the two**

- With neither, the save answers `Required` at `entities[i].partyId`, for every such row at once. The record "0"
  alone needs no party. `PartyCardService` checks this, and `[Check]` of §6.1 holds the same rule in the database.
- Both together, or `NewParty` on an existing card, is `Card.OnePartyOnly`.
- An Excel import of cards names existing parties by code.

**What is filled in**

- An empty `NewParty.Code` takes the card's code, or the next code of the parties when another party
  has it. An empty card name is filled as in §7.3. Here both rows get `C0032` and "Noor Stores".
- An empty `NewParty.Kind` becomes `Person` where the `[CardKind]` says `PersonsOnly` or
  `ProposesPerson`, that is for an employee and a till. For every other kind it becomes `Organization`.
- The page of a new card starts with the same value. The client metadata has it as `newPartyKind` (§13.3).

**Checks.** Every rule of §3 and §4 runs on the new party, with errors at paths such as
`entities[0].newParty.taxNumber`. The save that carries the user's answer runs them again.

## 11. Pickers

A user finds a card by whatever is known of it: its code, any name of its party, or a tax number.

- **A field for one kind,** such as the customer of an invoice, uses the picker of that kind.
- **A field for several kinds** uses `gl.Card`. On a journal line it lists what the GL account admits
  (spec 0046, spec 0037 Part O). For the dealer of an exchange it lists bank accounts, and other
  parties whose type has `IsDealer`.
- **Rows** are ordered by name. A second line shows the code, the party's name where it differs from
  the card's, and the kind.
- **"Create…"** opens the new-card page in a window, when the picker admits one kind.

**Search** reads two narrow indexes, those of §3 and §6. It finds a card by:

- the start of its code;
- any part of its names, and of its party's names, legal names and other names;
- the start of the tax number.

**Inactive cards.** The switch "Include inactive" at the foot of a picker's list adds them, below the
active ones and with a tag. On payments, receipts and journals it is on from the start
(`inactive: 'mark'`, spec 0037 Part O).

**The record "0"** is left out. The picker of `gl.Card` declares a filter for that, and `tmPartyCard` (§13.3) declares
the same one for every kind. It hides nothing else, because only the records "0" have an Id below 1000 (§6):

```ts
tmEntity('gl.Supplier', { picker: { filter: 'Id >= 1000' } });
```

A field or a grid column that offers the record leaves this filter out with `pickerFilter: false` (spec 0037 Part O).
Two examples:

- **The supplier of a purchase paid on the spot** (spec 0054 §8.3).
- **A journal line.** Its own filter follows the GL account's rule, and admits the record where the rule does.

The filter only helps the user. The refusals of §9 stand on the server.

## 12. Balances on the page

The page of a card or a party shows its balances. `CardBalanceService`, with the route `card-balances`,
sums the view `gl.LedgerLines`, which holds all entries (spec 0047 §4). It does so in one query, under the
user's own right to entries (spec 0047 §12).

```csharp
[ApiAction("get", Resource = "gl.LedgerLine", Action = "Read", Mutation = false, Idempotent = true)]
public Task<CardBalances> GetAsync(CardBalancesRequest request);

public sealed record CardBalancesRequest(int? CardId, int? PartyId, DateOnly? From, DateOnly? To, bool ShowPending);
public sealed record CardBalances(DateOnly? From, DateOnly To, IReadOnlyList<CardBalance> Rows,
    IReadOnlyList<ReportNotice> Notices);  // spec 0037 §M.1
public sealed record CardBalance(int CardId, int GLAccountId, int CurrencyId,
    CardFigures Amount, CardFigures BookValue);
public sealed record CardFigures(  // Opening, Balance and Pending: debit +, credit −
    decimal Opening, decimal Debits, decimal Credits, decimal Balance, decimal? Pending);
```

**The request**

- One of `CardId` and `PartyId` is given. A party's rows and notices cover those of its cards that the user may
  read.
- **A card that the user may not read,** and that none of the entries they may see names, answers 404 like an unknown
  one. So nobody learns from the answer that a draft names such a card.
- `To` is today in the company's time zone by default. An empty `From` means from the first entry.

**The answer**

- There is one row per card, GL account and currency. Rows whose figures are all zero are left out.
- `Balance` = `Opening` + `Debits` − `Credits`, from the entries in the books only.
- `Notices` has the sentences that also stand above a report. The first has a code and a text of its own, because these
  balances are no report. The others have the codes and texts of spec 0051 §3.7, and come from
  `IPendingChanges.Notices`, in the batch that reads the figures.

| Notice | Comes when |
|---|---|
| `Gl.Cards.FilteredBalances` | the right to entries has a filter, also when nothing was left out, and not when the filter is marked as one that needs no notice (spec 0047 §12): "These balances cover only the entries you may see." «لا تشمل هذه الأرصدة سوى القيود التي يمكنك رؤيتها.» |
| `Gl.Reports.OpenDocuments` | the balances hold entries of documents that are open for changes, whatever `ShowPending` says. The list of these documents comes with it. |
| `Gl.Reports.DraftsIncluded` | `ShowPending` is on, and there are pending changes. It says how many documents have some, and when the oldest were worked out. |
| `Gl.Reports.UnfinishedDrafts` | `ShowPending` is on, and documents have unfinished entries that name these cards. |

**Pending changes** are what the draft entries would add to the books (spec 0051 §3.4).

- **With `ShowPending`** their sum up to `To` stands in `Pending`.
- **Without it** the query of the figures says `IsDraft = 0`, so it never reads the draft half of the view.
- **Unfinished entries** lack a GL account or a center, and are in no figure. The last notice counts their documents.

**Example.** A till held AED 1,000.00 before March. In March it took in AED 500.00 and paid out AED 200.00. A payment of
AED 300.00 is a draft. A customer owes one invoice of AED 1,050.00, which is open for changes and was lowered to
AED 840.00. In AED:

| Card | Opening | Debits | Credits | Balance | Pending | With pending changes |
|---|---:|---:|---:|---:|---:|---:|
| The till | 1,000.00 | 500.00 | 200.00 | 1,300.00 | (300.00) | 1,000.00 |
| The customer | 0.00 | 1,050.00 | 0.00 | 1,050.00 | (210.00) | 840.00 |

For the customer the notice "Includes 1 document open for changes" lists the invoice, with the amount AED 1,050.00 and
the change so far (210.00).

**Only balances count.** An entry may name a card for information, without anything being owed. So the
query takes only GL accounts that meet both conditions:

- they stand on the balance sheet;
- their rule for the detail that the kind fills splits the balance (spec 0046 §5.4).

For example, a prepaid visa names the employee it was bought for. The employee does not owe it, so the
rule does not split by employee, and the visa is not among the employee's balances.

## 13. Pages

Each kind has a list page and a card page, and parties have both too. The parts of the card page are
shared, so a kind of a distribution looks like those of the module.

### 13.1 Lists

The lists of the kinds and of the parties stand in the section `financials`, orders 20 to 26 as listed.
Other party types stand in `administration`, order 38.

| List | Columns between name and Active | A tile adds | When empty it says |
|---|---|---|---|
| Customers, Suppliers | Party's tax number, party's city | Tax number, city | |
| Employees | User, joined on, left on | User | |
| Bank accounts | Bank, currency, IBAN | Bank, currency | "Add one for each currency you hold at a bank." |
| Tills | Held by, currency | Held by, currency | "Add one for each person who holds cash, and for each currency." |
| Other parties | Type, currency | Type, currency | "Add a tax authority, a money changer or a shareholder." |
| Parties | Country, tax state, tax number, city | Tax number, city | "Add one here, or together with a customer or supplier." |
| Other party types | Dealer | Dealer | "Add the kinds of parties you deal with, such as tax authority, money changer or shareholder." |

- **Columns.** Each list begins with code and name and ends with Active.
- **Empty values.** While the tax state of a customer or supplier is not known, the badge "Not known
  yet" stands in place of an empty tax number. An other party without a currency shows "Any currency".
- **Order.** All are in order of code at first. So the record "0" heads the lists of customers,
  suppliers and employees, which are never empty.
- **"To complete"** is a tab with the tax state `NotKnownYet`, on customers, suppliers and parties.
  On parties it shows organizations only, so that employees do not fill it.
- **"No e-invoicing address"** is a tab of Customers, where §3.4 asks for it: the registered ones without that address.
- **"Related parties"** is a tab of Parties: those related today.
- **The menu "More"** of Other parties opens the list of their types.
- **No list of cards shows a balance** or a state that follows from one, such as Overdue. This holds for
  trade cards and invoice cards too.
- **Balances of many cards** stand in reports. The ageing (spec 0052 §10) shows what is owed. A stored
  report over `gl.LedgerLine` (spec 0033), with the filter `IsDraft = false`, shows what all bank accounts and
  tills hold.

### 13.2 The page of a card

The page has three boxes: who the party is, what the card itself holds, and what is open on it.

```
Customers / C0031 - Gulf Paper LLC  (Active)             [Edit] [New] [Actions v]
+- Party -------------------------------------------------------------------------+
| Gulf Paper LLC · P0012 · Registered · 100987654300003 · Dubai, AE  Open party > |
+- Customer ----------------------------------------------------------------------+
| Name Gulf Paper LLC   Code C0031   Use wallet: no                               |
| Bank details   Harbour Bank · AE07 0331 2345 6789 0123 456                      |
+- Balances on 24 Dec 2026 ------------------ [date] [ ] Show pending changes ----+
| Trade receivables   AED 2,100.00 debit                         Open statement > |
+---------------------------------------------------------------------------------+
```

- **The header** has the badge "Active" or "Inactive".
- **Actions** holds Activate or Deactivate, and Delete (spec 0031 §10.1).
- **Clone** stands there too for a bank account, a till and an other party. The copy keeps the party and
  gets the next code. The other kinds and the parties hide it (spec 0037 §P.5), because a copy would
  enter the same party twice.

**The party box of an existing card** shows the party's data, read-only, with the chips "To complete" and "Related
party", and on a registered customer the line of §3.4 when it applies. The fields of the party are changed on its own
page. "Open party" leads there, and is hidden without `gl.Party × Read`.

**The party box of a new card** takes a party on file or a new one.

- **The field "Party"** searches the parties on file. A row shows code and name, and under them tax
  number and city. The field is left out without `gl.Party × Read`.
- **The fields of a new party** stand open under it, below the title "New party". Picking a party
  replaces them with its data, read-only, and names its cards: "Already supplier S0007".
- **Where the party must be a person** (`PersonsOnly`) the field offers persons only, and the kind of a
  new party is locked: "An employee is always a person."
- **Which fields.** The box shows name, kind, country, tax state and tax number. The rest stands under
  "More about the party", which opens by itself when an error stands in it. The kind starts as in §10.
- **Required.** The mark stands on the name of the new party, not on the field "Party". When both
  are empty, the error stands at that name.
- **Note.** When `find-similar` found something (§4.5), the box says "Already on file: Gulf Paper LLC,
  supplier S0007", with its button (§4). There is one line for each party.

**The card box** holds the name, the code and the fields of the kind. The name of a new card is not marked as
required. It reads "Empty: the name of the party". The bank details (§7.6) are the last group of the box. While they
are empty, the group shows one link: "Add bank details".

**The balances box** shows the figures of §12. A foreign amount shows its value in the functional
currency beside it.

| Page of | Period | Columns |
|---|---|---|
| Bank account, till, party | From and To; at first from the first day of the month to today | Opening, Debits, Credits, Balance |
| Any other card | One date | Balance |

- **Title.** "Balances on 24 Dec 2026", or for a period "Balance in December 2026" or "Balance,
  1 Oct – 24 Dec 2026". A calendar button beside it changes the date or the period. On a party, From and
  To stand open above the table.
- **Form.** The rows stand in a table. A bank account or a till with one row shows its figures as tiles
  instead, and a balance in credit names who is owed: "AED 450.00 credit, owed to Omar Haddad".
- **The switch "Show pending changes",** in Arabic «إظهار التغييرات المعلقة», is off at first.
  - Switched on, the column Balance reads "In the books", and "Pending changes" and "With pending changes"
    follow it. The Arabic: «في الدفاتر», «التغييرات المعلقة», «مع التغييرات المعلقة».
  - On a party these three take the place of Opening, Debits, Credits and Balance. Among tiles they form a second row.
- **The notices of §12** stand above the figures, as above a report (spec 0037 §M.1). A click on "Includes 1 document
  open for changes" opens the same window as in the reports (spec 0051 §3.7), with document, opened by, amount and
  change so far.
- **Open statement** leads to the statement of the card for the GL account, currency and dates of the row, with
  the same switch (spec 0051 §6.4).

The box loads after the card is drawn, and has these states:

| State | The box shows |
|---|---|
| Loading | Grey rows |
| Loaded | The balances, or "No open balance" when no row is left (§12) |
| Failed | "Balances could not be read" with "Try again" |
| No right `gl.LedgerLine × Read` | Nothing: the page has no such box |

**The aside,** also of a party (spec 0031 §6.7), holds the card "Activity" (`tm-activity-panel`, spec 0040): the
comments, the assignments and the changes in one list.

**Narrow screens**

- Below 992 px the card "Activity" stands under the balances.
- Below 768 px the fields stand in one column, and each row of balances is a block: card, GL account and
  currency, then one figure on each line, then "Open statement".

### 13.3 The page of a party, and the parts

The page of a party gathers all its roles. It has four tabs:

| Tab | Holds |
|---|---|
| **Details** | Name, legal name, also known as, code, kind. "Country and tax": country, tax state, tax number, e-invoicing address. "Address and contact": address, city, phone, e-mail, logo |
| **Cards** | Its cards with kind, code, name and state, and the menu "Add as" |
| **Related party** | The periods of §5 |
| **Balances** | The rows of all cards and one net line per currency, as in §1 |

- **"Add as"** opens the new-card page of a kind with this party filled in. It stands in the menu
  Actions too. A kind that the party cannot get is disabled with the reason: "It is customer C0031
  already.", "An employee is a person, not an organization."
- **Empty tabs** say "No cards yet", "Never a related party" and "No open balance".
- **The header** shows the chips "Related party" and "To complete" beside the badge "Active".

"Show as of…" (spec 0039 §9) shows Details and Related party only: the other two tabs hold present
data.

A kind of a distribution gets the parts of the card page through `tmPartyCard`:

- **On demand.** `tmPartyCard` loads the layout `TmGlPartyCardDetails` from `@tellma/module-gl/cards`.
  That entry also exports its parts `tm-gl-party-box`, `tm-gl-card-fields` and `tm-gl-card-balances`.
- **For the menu "Add as"** it declares `createValues: ['PartyId']` (spec 0037 §P.2).
- **What the client knows of a kind.** The GL module writes the list `glCardKinds` into the Core chunk of the client
  metadata (spec 0024 §3.2). It has one entry for each kind with a party, filled from its `[CardKind]` if it has one:

  ```ts
  interface TmGlCardKind {
    readonly kind: string;  // 'gl.Till'
    readonly newPartyKind: 'Person' | 'Organization';  // §10
    readonly personsOnly: boolean;
  }
  ```

- **Values of a new card.** Its `defaults` returns the next code (§7.3), and a new party with the starting kind of
  §10. When the link names a party, there is no new one:

  ```ts
  defaults: async ({ values }) => ({ code: await nextCode(),
    newParty: values.partyId ? null : { kind: card.newPartyKind } })  // card: the entry of this kind in glCardKinds
  ```

- **Order.** The layout shows the names, the code, then the fields that the kind declares, in its order.
- **Label.** The kind sets the label of the party, such as "Bank" or "Held by".

**Places.** A module or a distribution adds fields, cards and tabs in the places of these pages (spec 0037 §P.1). Fills
of one place stand below each other, so nobody replaces another by accident.

| Place | Where it is | Example of a fill |
|---|---|---|
| `party.end` | the end of the party's fields, in the party box of a card and on the page of a party | the region of an address |
| `header.end` | the end of the fields in the card box | a credit limit |
| `card.end` | below the balances | the box "Owed and held" of the trade module, on customers and suppliers (spec 0052 §9.3) |
| `tabs` | after the four tabs of a party; on a card, after a first tab "Details" with the three boxes. A card page without a fill has no tabs | the statement of a customer (spec 0051 §2) |

**Example.** Acme's class of a party has a region (§2). One fill shows `NewParty.DistroRegion` in the party box of every
kind of card, those of a distribution included. A second one, on `gl.Party`, shows `DistroRegion` on the page of a party:

```ts
places: [  // member of tmFeature
  { place: 'party.end', on: (type) => type.requestOnly?.some((value) => value.name === 'NewParty') ?? false,
    id: 'region', load: () => import('./new-party-region') },
  { place: 'party.end', on: 'gl.Party', id: 'region', load: () => import('./party-region') },
]
```

### 13.4 Assistants

An assistant can call every route of this spec (spec 0037 §M.5).

- The description of `newParty` says: "Search existing parties first; use this only for someone new."
- On `Party.SimilarName` and `Party.SameTaxNumber` an assistant asks its user. It sends the key of the question, and with
  it the party that the user chose (§4).

## 14. Errors

`Party.SameTaxNumber` and `Party.SimilarName` are questions with the status 409, and the save passes
after the user's answer. `Card.PayeeChanged` and `Card.PayeeShared` are warnings with the same status, raised by the
closing of a payment voucher. All others are refusals with 422.

| Code | When | Arguments | Text |
|---|---|---|---|
| `Party.TaxNumberNotExpected` | `NotRegistered` with a number, in the company's country | `country` | "A party in {country} that is not registered has no tax number." |
| `Party.PersonNeeded` | The party of an employee becomes an organization | | "This party is an employee, so it stays a person." |
| `Party.SameTaxNumber` | The question of §4.1 | `kind`, `name`, `count`, `matches`, `hidden` | §4.1 |
| `Party.SimilarName` | The question of §4.2 | `kind`, `name`, `count`, `matches` | §4.2 |
| `Party.CardExists` | A second card against §7.1 | `properties` | "This party has such a card already." |
| `Card.OnePartyOnly` | `NewParty` where it may not stand (§10) | | "A new card takes a party on file or a new one, not both. A saved card keeps its party." |
| `Card.PersonExpected` | An employee's party is an organization | `name` | "{name} is an organization. An employee is a person." |
| `Card.CurrencyNeeded` | An other-party card without a currency, while the party's cards of this type have one each (§8.5) | | "Choose a currency, as on the party's other cards of this type." |
| `Card.UserTaken` | The user belongs to another active employee | `properties` | "Another active employee has this user." |
| `Card.BuiltIn` | The record "0" is deleted or made inactive, or a Save changes more than its names (§9) | | "This record is built in. It can't be deleted or made inactive, and only its names can be changed." |
| `Card.LeftBeforeJoined` | `LeftOn` is before `JoinedOn` | | "Can't be before the day the person joined." |
| `Card.IbanInvalid` | The check digits do not fit | | "This IBAN is not valid. Check its digits." |
| `Card.PayeeChanged` | The first warning of §7.6 | `name`, `changedOn` | §7.6 |
| `Card.PayeeShared` | The second warning of §7.6 | `name`, `others`, `hidden` | §7.6 |
| `Gl.Cards.NamedOneNeeded` | A document that needs a named card names the record "0" (§9) | `kind` | below |

In Arabic the text of `Card.BuiltIn` is «هذا سجل ثابت، فلا يمكن حذفه ولا إلغاء تفعيله، ولا يُغيَّر فيه سوى أسمائه.»

The text of `Gl.Cards.NamedOneNeeded` follows the `kind`:

| `kind` | English | Arabic |
|---|---|---|
| `gl.Customer` | Choose a named customer. | اختر عميلًا محددًا بالاسم. |
| `gl.Supplier` | Choose a named supplier. | اختر موردًا محددًا بالاسم. |
| `gl.Employee` | Choose a named employee. | اختر موظفًا محددًا بالاسم. |
| any other | Choose a named card. | اختر بطاقة محددة بالاسم. |

**The Arabic follows the gender of the reader** (spec 0037 Part W). Where a text of this spec speaks to the reader, here
or in §4.1, it is given in the form for a man. The string pack holds the form for a woman beside it, such as «اختاري
عميلًا محددًا بالاسم.»

In Delete, Activate and Deactivate a refusal stands at `ids[i]`. In a save it stands at the field to
correct. The table gives the place for the codes whose text does not tell it:

| Code | At |
|---|---|
| `Party.CardExists` | `partyId`; on an other party `typeId` |
| `Card.OnePartyOnly` | `newParty` |
| `Card.PersonExpected` | `partyId`; for a new party `newParty.kind` |
| `Card.CurrencyNeeded` | `typeId` |
| `Card.BuiltIn` | each field that was changed, such as `code` |
| `Gl.Cards.NamedOneNeeded` | the field of the document that names the card, such as `supplierId` |

- **No refusal names another party or card.** The page looks for it with the user's own rights.
- **Two rules concern two columns of one row,** so the database holds them too, as a `[Check]` (spec 0037 Part B): a
  registered party has a tax number, and `LeftOn` is not before `JoinedOn`.

## 15. Options, telemetry, composition

`GlFeature` contributes all of this. There are no options.

**Provisioning.** Two steps run in every environment, and again when their `ContentKey` changes (spec
0037 §U.3). Neither changes what a user entered.

| Step | Order | `ContentKey` | Does |
|---|---:|---|---|
| `gl.no-one-cards` | 135 | A hash of the `NoOneId` of all kinds | Names each record "0" that nobody has saved since the migration (§9) |
| `gl.party-name-keys` | 138 | `IPartyNameKey.Rule` | Rebuilds the stored forms (§4.3) |

**Startup** refuses a `NoOneId` that two kinds share, one outside 1 to 999, and one below 100 on a kind of another
module. It also refuses a kind with a `NoOneId` whose registered class has a required column without a default value.

**Telemetry.** The counter `tellma.gl.parties.similar` has `outcome` = `none`, `shown`, `hidden` or
`confirmed`. No name and no number goes into a log or a metric.

**Performance**

| With 100,000 parties | Round trips | Target, 95 % of calls |
|---|---|---|
| `find-similar` | 1; 2 when something is found | 30 ms |
| Save a customer with a new party, nothing similar | 2 | 60 ms |
| Search in a card picker | 1 | 250 ms; 50 ms with 10,000 parties |
| `IPayeeReader.ReadAsync` for 200 cards | 1 | 20 ms |
| Import 1,000 parties | 2 per batch | 3 s |

## 16. Testing

**Unit**

- **Name keys.** Each pair of §4.3 gives exactly the words of its row, and its result. Omar Haddad and
  Omar Mansour are not similar. "GulfPaper" is "Gulf Paper". Letter case, hamza and vowel signs change
  nothing.
- **Tax number.** `١٠٠-٢٣٤` and `100 234` both give `100234`.
- **Tax codes.** Each cell of §3.2.
- **Printed address.** Two lines in Dubai, and a third, "Saudi Arabia", for a party in Riyadh.
- **E-invoicing address.** ` 0235: 1002345678` is stored as `0235:1002345678`.
- **Next code.** Highest `C0300`, newest `C0007` → `C0301`; `C-99` → `C-100`; only "0" → nothing.

**Integration (SQL Server)**

*Cards and the directory*

- `StackConformanceTests` run for every stack of §3 to §8, and `acme.Shareholder`.
- `P0012` gets `S0007`, then `C0031`: the directory holds both, with the ids of the typed rows. A
  second customer card is refused.
- One party gets other-party cards of one type in AED, SAR and USD. A second USD card is refused
  with `Party.CardExists`, one without a currency with `Card.CurrencyNeeded`, also in a race. A saved
  card of another type that changes to this one is refused in the same way.
- An employee's user is refused on a second card, and accepted once the first is inactive. To
  activate the first again is `Card.UserTaken`.
- A second till of Sara Ahmed, in USD and without a name, is "Sara Ahmed (USD)".
- A kind without party and name: two rows with the code 1001 are listed.
- A reader of entries without a right to suppliers sees `S0007` with its name, and no `PartyId`.
- The record "0" of customers, suppliers and employees has the Id of `GlCardIds` in `gl.Cards` and in its own table,
  and its name in the languages of the company. It heads its list.
- A new kind of a distribution with `NoOneId = 500` gets its record at the next `migrate`. Acme's class of a customer,
  with a column of its own, gets one too.
- Deleting the record, making it inactive, or changing its code or a field that Acme adds is `Card.BuiltIn`. A new name
  is saved, and stays when the step runs again.
- The first customer that a user enters has the Id 1000 or a higher one. A till may have the code `0`; a second customer
  with it is refused with `Unique`.
- A card that is saved with raw SQL without a party fails on the check `PartyOrNoOne`; the record "0" does not.
- A type that needs a named supplier refuses supplier "0" at the field, with the text of §14 in both languages.
- Startup refuses each `NoOneId` of §15.
- `Card.PersonExpected`: with a party on file, and with a new one.
- `Card.OnePartyOnly`: with both parties sent, and with a new party on a saved card.
- Each code of §14 that no other test covers, at its place and with its text.

*E-invoicing address*

- With `ExpectEInvoicingAddress()`, a registered customer without the address has the line in its party box and stands in
  the tab. One that is `NotRegistered` has neither. Without the call nobody has.

*Bank details*

- Each of the five columns, changed on a stored card, moves `PayeeChangedAt` and is in the history. A new name of the
  card moves nothing, and neither does a new card.
- An IBAN with wrong check digits is refused. `AE07 0331 2345 6789 0123 456` is stored without spaces.
- `ReadAsync` warns of a change after `LastPaidAt`, of none before it, and of none when `LastPaidAt` is null.
- Two suppliers with one IBAN warn of each other, by name or as hidden. Supplier `S0007` and customer `C0031` of one
  party with the same IBAN do not. Two cards with the same number and no IBAN warn.
- `PayeeKey` is in no metadata, and a query that names it is refused.
- A user who may not read suppliers closes a payment voucher to one, and the warnings come.

*A card and its party in one save*

- `NotRegistered` and a number in the company's country: neither row is written, and the error is at
  `newParty.taxNumber`.
- The saved card has the Id of its new party in `PartyId`, and the answer has no `newParty`.
- A user without rights on parties succeeds. A field of `AcmeParty` is stored.
- A new party sent without a kind becomes a `Person` with a till and with an employee, and an
  `Organization` with a customer. The page of each starts with the same value, and so does that of `acme.Shareholder`,
  which has no `[CardKind]`: `Organization`.
- An import of 1,000 customers whose rows 3 and 7 lack a party reports `Required` on both.
- Customer and party `1001` exist: supplier `1001` with a new party is saved, with another party
  code.

*Tax*

- A class derived from `TaxCodeProposal` overrides `CodeOf` and changes the cell for sales abroad
  only.
- Najd Fittings is saved with its Saudi number; with the country `AE` it is refused.

*Same tax number*

- A second party asks, and both rows stand after a yes. A new phone number on either asks nothing.
- A visible party is named. Of a hidden one the question says only `hidden`, and `find-similar` only
  `TaxNumberOnFile`.
- An equal number with a similar name asks once, with `Party.SameTaxNumber`.
- `UseParty` for a party that the user may not see is `Fk.NotFound`, and nothing is written.
- Two members of a tax group in one save, and in one import file, ask too.
- Two saves in a race both pass, and the report has the pair.

*Similar name*

- A visible party gives 409. After a plain yes both rows are saved, unless a further similar party came in between: then
  the question comes again.
- After "Use this one" the card stands under the party on file, and no party was added. The party's own service asks
  nothing more.
- A party that is saved by itself takes only the plain yes.
- A hidden party gives no warning, and the pair is in the report, also after a renaming.
- Two similar new parties in one save, and in one import file: asked once, confirmed once, stored.
- A user with rights on customers only is asked about `C0031`, and cannot select the street address
  of its party through any path.
- A new text of `IPartyNameKey.Rule` rebuilds all forms once; the same text does nothing.

*Balances*

- The balances of `P0012` net to AED 10,500.00 credit.
- An employee has accrued pay of AED 5,000.00 credit, and AED 3,000.00 debit on a prepaid visa, whose rule does
  not split by employee. The box shows AED 5,000.00 credit.
- The till and the customer of the example of §12, with `ShowPending` and without. Without it the plan of the figures
  reads no draft table.
- For the customer the notice `Gl.Reports.OpenDocuments` comes both times. Its list has one row: the invoice, who opened
  it, AED 1,050.00 and (210.00).
- A draft entry without a center is in no figure. With `ShowPending`, `Gl.Reports.UnfinishedDrafts` counts its document.
- A reader without a right to employees, whose filter on entries is `Card.Kind = 'gl.Customer'`, asks for the card of an
  employee that only an unfinished draft names. The answer is 404, as for an unknown Id. Asked for the party of that
  employee, it has no row and no such notice.
- A reader with a filter on entries has the notice `Gl.Cards.FilteredBalances` on the box of a card and on the tab
  Balances of a party, also when nothing was left out, and no notice that speaks of a report. Once the distribution
  marks the filter with `FilterWithoutNotice`, the notice is gone and the figures are the same.
- A bank fee of AED 25.00 on an expense may name a USD bank account.

*Query plans*

- With 1,000,000 forms, of which 20 % begin with `mhmd` or `abd`, a search for similar names only seeks.
- With 1,000,000 invoice cards and 1,000 customers, so does the first page of a customer picker.
- The targets of §15 hold in a typed picker and in one over `gl.Card`.

**Client**

- Component tests: the states of the party box and of the balances box; one similar party, and 7; the
  balances as tiles, table and blocks, with pending changes and without; the list that opens from "Includes 1 document
  open for changes"; "Add as" for a party with a customer card; Clone on a till, and none on a customer.
- The window of §4, which never has the button Continue: both codes for one new party, answered by one choice; a link in
  place of "Use this one" for a party with a customer card; "This is someone else" alone when the only match is hidden.
- A picker of suppliers leaves the record "0" out in search, in the advanced search and in a paste. A field with
  `pickerFilter: false` offers it.
- Two fills of `card.end` on a customer stand below each other. The page has tabs only when the place `tabs` is filled.
- Playwright at 390, 768, 992 and 1440 px, in English and Arabic: a new customer named "Gulf Paper"
  is offered `P0012`, and "Use this one" saves the card under it; axe finds no violation.

## 17. Definition of done

- Everything here runs on Windows and Linux, and the suites of §16 are green in CI.
- `@tellma/module-gl/cards` stays under 20 KB gzip.
- The READMEs explain party and card.
- The sample `acme.Customer` has a page address of its own (spec 0037 Part S), because `customers`
  belongs to `gl.Customer`.

## Decisions record

| # | Decision | Reason |
|---|---|---|
| 1 | One directory for all kinds of card. | A new kind changes no ledger table. |
| 2 | A new party travels inside the card's save. | A failed save leaves no party behind. |
| 3 | Names are compared by consonants. | Arabic and Latin spellings of one name share them. |
| 4 | A card keeps its name when its party is renamed. | Lists do not change silently. |
| 5 | A card never changes its party, not even a till. | A past balance must name who held it then. |
| 6 | One tax number on two parties is a question. | The members of a tax group share a number. |
| 7 | A change of bank details warns at the next payment. | The change itself is often right, and the payment is the moment at which a mistake costs money. |
| 8 | The record "0" is known by a fixed Id. | One constant holds in every company, table and language, without a lookup. |

## Review flags

1. **One tax number on several parties** (§4.1) passes after a yes. So a firm can be entered twice by a
   user who does not read the question; the report shows the pair.
2. **Hidden similar parties** (§4.2) appear only in the report. Nobody is notified.
3. **The name rule** (§4.3) asks too often rather than too seldom. An Arabic speaker should read it.
4. **Seeing a card shows its party** (§4). Whoever may read a customer and save suppliers may add a
   supplier card to the party behind it.
5. **One set of bank details on a card** (§7.6). A supplier with two bank accounts has the one that is used in the card,
   and the other in a comment.
