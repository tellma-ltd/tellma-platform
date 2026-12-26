# Spec: Document Pages

- **Author:** Ahmad Akra
- **Date:** 24 December 2026

**Status:** Proposed. Not implemented yet.

## Context

In Tellma an invoice, a voucher or a visit report is a *document* (spec 0041). A distribution has 25 or more types of
them, and whoever has posted one must be able to post any other. So all types share one page, with the same header,
buttons, windows and tabs, and one kind of list. On the page a type shows its own fields and lines, and may add more,
such as a card or an action (§2.3).

This spec builds on:

- spec 0041 — states, rights, numbers and checks. The page shows them.
- spec 0031 — the details page, inside which the page of a document runs.
- spec 0030 — the search page. The lists of documents are search pages.
- spec 0037, Parts C, E, F, H, I, J, N and P — what these two pages gain for documents.

## Goals / Non-goals

**Goals**

- A document type gets its page from a declaration and a layout of markup alone.
- The page shows what must be filled before Post, and one click leads there.
- Whatever one operation has to ask stands in one window.
- Nobody unknowingly posts or overwrites what somebody else saved.
- Many documents can be posted or canceled from their list in one step.
- A document of 500 lines is as quick to edit as one of 5.

**Non-goals**

- The print engine (spec 0036).
- Layouts that users arrange themselves.
- Approval steps.

## 1. Placement and vocabulary

The code comes in parts, so that the app loads each part only when it is needed. Contract blocks are TypeScript
sketches with normative names and shapes.

| Piece | Location | Own weight, gzip |
|---|---|---|
| `tmDocument`, `tmDocumentUrl`, their types, and the common parts of every document (§2.3) | `@tellma/core/document-types`, loaded with the Entities chunk | 2 KB |
| `TmDocumentKit` (`tm-document-page`, `tm-document-lines`, `[tmDocumentAside]`, `[tmLinesButton]`), `tm-document-list`, `injectTmDocument` | `@tellma/core/documents`, loaded with a layout | 14 KB |
| Windows for Open, Discard, Cancel and many documents; the form of a line | lazy chunks of `@tellma/core/documents` | 3 KB each |
| `tmDocumentPageSuite`, `TmDocumentPageHarness` | `@tellma/core-testing` | — |

**The page**

- *Frame* — `tm-document-page`, the component that all types share.
- *Layout* — the markup of one type inside the frame: its fields and its tabs of lines.
- *Bar* — the row of buttons below the title (§4).
- *Strip* — the row between the bar and the cards. It holds one message (§3.3).
- *Aside* — the column of cards beside the page (§3.1).
- *Panel* — a tab that a module adds to documents (§7.2).
- *Place* — a named spot on a module's page that a distribution fills (§7.3).
- *Form of a line* — a drawer with every field of one line (§3.4).
- *View mode* and *edit mode* — the page only shows the document, or lets the user change it (spec 0031 §3.4).

**The document**

- *Draft*, *posted*, *open*, *canceled* and *editable* — as in spec 0041 §1. An open document is a posted one that is
  unlocked for changes. Drafts and open documents are editable.
- *Needed* — a field that must be filled before Post (spec 0041 §7).
- *Limit* — what may still change on an open document: `None`, `KeepFiles` or `FilesOnly` (spec 0041 §8.1).

**Terms of other specs**

- *Extra* — a part of an answer that the page asks for by name (spec 0015 §5.3).
- *Page action* — a command that a page registers under an id. Its button, its key and an assistant all run the same
  command (spec 0026 §9.4).

## 2. What a distribution writes

For each document type a distribution writes a short declaration and a layout. Modules may add tabs, and on the pages
of a module a distribution may fill places. The frame puts everything together:

```mermaid
flowchart LR
    L["layout of the type<br/>fields and tabs of lines"] --> F["tm-document-page<br/>bar, strip, windows, Files,<br/>Discussion, History"]
    M["metadata of the type<br/>needed and hidden fields"] --> F
    P["panels of modules<br/>such as Entries"] --> F
    D["places that a<br/>distribution fills"] --> F
    F --> S["the page of<br/>one type"]
```

The sample is `acme.SiteVisit` of the reference distribution Acme (spec 0041 §2): a technician's visit to a customer,
with the lines `Works` and `Materials`.

### 2.1 The declaration

The declaration tells the app that the type exists and what its list shows. It is split in two files: the app reads
the first one when it starts, and the second one when it is needed.

```ts
// site-visits/site-visit.ts: read by the first frame
export const siteVisits = tmEntity('acme.SiteVisit', {
  section: 'service', order: 10, icon: 'map-pin',
  details: () => import('./site-visit-page'),
  lazy: () => import('./site-visit-list'),
});

// site-visits/site-visit-list.ts
export default tmDocument('acme.SiteVisit', {
  columns: ['Customer', 'Technician'],  // after Number, State and Date
  tile: { subtitle: 'Customer' },
});
```

### 2.2 The layout

The layout names the fields of the header in their order, and one `tm-document-lines` for each tab of lines. The line
of test code at the end runs `tmDocumentPageSuite`, the checks that every document type has to pass (§14).

```ts
// site-visits/site-visit-page.ts
@Component({
  selector: 'acme-site-visit-page',
  imports: [TmDetailsKit, TmDocumentKit],
  template: `
    <tm-document-page>
      <tm-field path="DocumentDate" />
      <tm-field path="Customer" />
      <tm-field path="Technician" />
      <tm-field path="PermitNumber" />
      <tm-field path="Remark" />
      <tm-document-lines collection="Works" [columns]="['Technician', 'Task', 'Hours']"
        [totals]="['Hours']" [follows]="['Technician']" />
      <tm-document-lines collection="Materials" [columns]="['Description', 'Quantity']" />
    </tm-document-page>`,
})
export default class SiteVisitPage {}

// site-visits/site-visit-page.spec.ts
tmDocumentPageSuite({ type: 'acme.SiteVisit', layout: SiteVisitPage });  // §14
```

### 2.3 Contracts

These are the names that a distribution uses. A comment points to the section that explains the member.

```ts
// @tellma/core/document-types
declare function tmDocument<const N extends string>(name: N, type?: TmDocumentDeclaration<N>): TmEntityDeclaration;
interface TmDocumentDeclaration<N extends string> extends Omit<TmEntityDeclarationInput<N>, 'tile'> {
  // columns: placed after Number, State and Date. A list that names 'Code' is taken as written.
  // tabs, filters: placed after the common ones. One with the key of a common one replaces it.
  tile?: { readonly subtitle?: TmPath<N>; readonly topEnd?: TmPath<N> };  // topEnd: default the document date
  print?: () => Promise<{ readonly default:  // §4.6
    (papers: readonly TmDocumentPaper[], related: TmRelated) => Promise<void> }>;
    // related: the records that the papers name, with their [RelatedSelect] columns (spec 0015 §9.4)
}
interface TmDocumentPaper {
  readonly id: TmId; readonly mark: 'none' | 'draft' | 'canceled'; readonly document: TmJsonObject;
}
declare function tmDocumentUrl(urls: TmTenantUrls, type: string, id: TmId,
  at?: { readonly line?: number; readonly tab?: string }): string | null;  // §9; null: no page for this user

// @tellma/core/documents
@Component({ selector: 'tm-document-page' }) declare class TmDocumentPage {}
@Component({ selector: 'tm-document-lines' })  // content: fields of this tab (§6.2), buttons with tmLinesButton (§3.1)
declare class TmDocumentLines {  // every input of tm-child-grid (spec 0031 §6.4, spec 0037 §P.3), and
  readonly key: InputSignal<string>;  // names the tab in places and addresses; default: 'works' for Works
  readonly labelKey: InputSignal<string | undefined>;  // the tab; default: the collection's label
  readonly count: InputSignal<((rows: readonly TmJsonObject[]) => number) | undefined>;  // §7.1; default: its lines
  readonly numbers: InputSignal<boolean>;  // §6.3; default true
  readonly add: InputSignal<string | false>;  // text key, default "Add line"; false: no line is added by hand
  readonly emptyKey: InputSignal<string | undefined>;  // §3.5: what an empty tab says in edit mode
  readonly rows: InputSignal<((row: TmJsonObject) => boolean) | undefined>;  // §6.7
  readonly follows: InputSignal<readonly (string | { readonly line: string; readonly header: string })[]>;  // §6.2
  readonly generated: InputSignal<((row: TmJsonObject) => boolean) | undefined>;  // §6.6
  readonly narrow: InputSignal<((row: TmJsonObject) => TmDocumentNarrow) | undefined>;  // §3.4: below 768 px
}
interface TmDocumentNarrow {  // properties of the line; the pair ['Quantity', 'Price'] shows "40 BOX × 23.00"
  readonly first: readonly string[]; readonly second: readonly (string | readonly [string, string])[];
}
declare function injectTmDocument(): TmDocumentContext;
interface TmDocumentContext {
  readonly state: Signal<'new' | 'draft' | 'posted' | 'open' | 'canceled'>;
  readonly editable: Signal<boolean>;  // new, draft or open
  readonly limit: Signal<'None' | 'KeepFiles' | 'FilesOnly'>;  // comes with every read
  readonly missing: Signal<readonly TmDocumentFinding[] | null>;  // spec 0041 §6.2; null: not known yet
  rule(path: string): 'needed' | 'hidden' | null;  // at the date on the page
  goTo(path: string): void;  // §5.1; 'works[1].hours'
  propose(path: string, value: TmJson, reason: { readonly key: string; readonly arguments?: TmJsonObject }): void;
}  // propose: §6.5
```

- **Paths** name a property or its navigation, in either casing: `rule('Customer')` is `rule('customerId')`.
- **Fields and lines find the frame by injection.** So a component may hold them for several types. Its fields
  join the header card with `TmFieldGroup` (spec 0031 §6.2).
- **`tmDocument`** is `tmEntity` with its own `tile` and `print`.
- **In `overrides`** the same function changes a type of a module. A member that it leaves out keeps the module's
  value (spec 0024 §2.3): `tmDocument('trade.SalesInvoice', { columns: ['Customer', 'ProjectNumber'] })`.
- **The common columns, tabs, filters and buttons** join once the overrides are merged, for every entity whose
  metadata has `document` (§6.1; spec 0037 §P.6).

The sample needs nothing more. Another type may need one of these:

| Unusual case | What the distribution writes |
|---|---|
| A cell with several values | the column's `editor` and `display` (spec 0037 §P.3) |
| Something computed while editing | `injectTmDetails().update(…)` (spec 0031 §4.1) |
| A card below the header, or beside the page | a `tm-details-card` inside the frame, or one with `tmDocumentAside` |
| An action of its own | an `[EntityAction]`; it joins the menu, or the bar with `button: true` (spec 0031 §10.4). One that only reads needs a `dialog`. |
| A button that opens another document, filled in | a page action (spec 0026 §9.4) that goes to `TmUrls.create` (spec 0037 §P.2) |
| A message of the type above the cards | `injectTmDetails().notice(4, …)` (§3.3; spec 0037 §P.6) |
| A question, a warning or a refusal that needs more than text | `tmQuestions` (spec 0037 §I.3): fields, a table, lines to change |
| Another look altogether | `details: { page }` (spec 0031 §3.7), with `injectTmDocument()` inside |

## 3. The page

One page shows a document in all its states.

### 3.1 Regions at 1200 px

Farah has opened a posted visit for changes. The page shows it in view mode:

```text
Site visits / SV-0817  [Posted] [Open for changes]
[Edit] [Post again] [Actions v]                                [Refresh]  < 3 / 12 >
Open for changes since 23 Dec 2026, by Farah. The posted version ...  Discard changes
+-------------------------------------------------------+  +--------------------------+
| Document date * 21 Dec 2026   Customer *  Noor Stores |  | Before posting           |
| Technician      Omar Haddad   Remark      -           |  | /!\ This visit took      |
+-------------------------------------------------------+  |    17 hours.             |
| Works 2 | Materials 1 | Files 1 | Discussion 2 | Hi...|  +--------------------------+
|  #   Technician      Task                       Hours |  | Assigned to              |
|  1   Omar Haddad     Pull the cables            10.00 |  |  Sara Ahmed, 2 hours ago |
|  2   Omar Haddad     Test the line               7.00 |  +--------------------------+
|                                    Total Hours  17.00 |
+-------------------------------------------------------+
| Audit info                                          > |
+-------------------------------------------------------+
```

These regions stand under the strip, from top to bottom:

1. **Header card.** The fields of the layout, in its order, in two columns.
2. **Cards of the layout,** if any.
3. **The card of tabs** (§7.1).
   - A tab of lines may have fields of its own, in one row above its grid (§6.2).
   - In edit mode, buttons stand under the grid, beside the totals: "Add line", which goes to the empty row, and
     those of the type, such as "Take over from the sale".
4. **Audit info** (spec 0031 §6.8). It also shows who posted and who canceled the document, and when.
5. **Aside,** beside the others:
   - "Before posting" on an editable document (§5.1);
   - "Assigned to" while an assignment is open (extra `assignments`, spec 0028 §3.4);
   - then what the layout marks with `tmDocumentAside`.

### 3.2 Number and state

The title says which document this is, and the chips after it show its state.

- **Title.** The code, such as `SV-0817`. A new document reads "New site visit" until its first Save.
- **State chips** follow the title:

| Document | Chips | Tone, icon | Arabic |
|---|---|---|---|
| Draft | Draft | neutral | مسودة |
| Posted | Posted | success | مرحّل |
| Open | Posted, Open for changes | warning, `lock-open` | مفتوح للتعديل |
| Canceled | Canceled | neutral, `circle-slash` | ملغى |
| Posted, and locked | Posted, Locked | neutral, `lock` | مقفل |

- **Locked** means that a rule refuses `cancel`, and either refuses `open` too or sets the limit `FilesOnly`. An
  invoice that a tax platform accepted is an example. The tooltip gives the reason of `cancel`.
- **A missing right locks nothing.** It only disables a button (§4.2).
- **Where the page learns this.** Every read brings the refusals in the extra `permissions` (spec 0015 §5.3), and the
  limit with its reason in the extra `document` (spec 0041 §5.3).
- **Chips of the type,** such as "Overdue", follow through `tmDetailsTitleExtra` (spec 0031 §5.1).

### 3.3 The strip above the cards

The strip tells the user the one thing to know first. It is the status strip of spec 0031 §5.3. Several messages may
apply, and it shows the first of this list:

1. the refusals of the last operation (§5.2);
2. that the changes can't be saved any more (§8), else a notice of spec 0031, such as "Your unsaved changes were
   restored.";
3. the result of a header value that lines followed, with Undo (§6.2);
4. what comes next after an answer, with a button for each further document (§5.3), else a notice of the type, such as
   "Opened from receipt RV-0024." or that it replaced the lines, with Undo;
5. below 992 px, how much "Before posting" lists, while it lists something;
6. on an open document, since when and by whom it is open;
7. on a canceled document, when and by whom it was canceled.

From 3 on, the number in this list is the `order` of the notice (spec 0037 §P.6). The last two cannot be dismissed.

**Text of 5.** "3 things are missing before posting" or, when nothing is missing, "Post will ask about 2 things". The
button Show drops the list over the cards.

**Text of 6.** "Open for changes since 23 December 2026, by Farah. The posted version stands until you post again."

- Under `FilesOnly` the second sentence is "Only files can be added.", with the reason.
- Below 576 px only the first sentence shows, and under `FilesOnly` only the second.
- In view mode the strip ends with "Discard changes", for whoever may.

**Text of 7.** "Canceled on 22 December 2026 by Sara Ahmed.", with the link "Why" to the reason in History.

### 3.4 Widths

The page works from a phone to a wide screen. The lines change most.

| Width | What changes |
|---|---|
| Below 1200 px | Copy, Print and buttons of the type show only their icon. |
| Below 992 px | The aside becomes cards after the tabs. Copy, Print and buttons of the type move into Actions. |
| Below 768 px | Header fields stand in one column. The list shows tiles (spec 0030 §3.4). A line is one row with two lines of text. |
| Below 576 px | Edit and the Cancel of an edit are icons. The pager (`< 3 / 12 >`) goes. Controls are 46 px high. Windows are full-width drawers. |

- **Post and Open** keep their text and place at every width, and so does Copy on a canceled document.
- **A grid that is too wide** scrolls sideways from 768 px on, with the line numbers fixed.
- **Tabs** that do not fit scroll sideways at every width.

**A line below 768 px** has its two lines of text beside the number:

- The first text says what the line is, and its amount. The second text has quantity × price, discount and the rest
  that matters.
- `narrow` names the properties of both texts, and may name one that has no column. Each looks as in its column.
- Without `narrow`, the first text has the first column and the first of `totals`. The second text has the other
  columns.
- Empty values are left out.

**Example —** The layout of §2.2 gives no `narrow`. So line 1 of the visit reads:

```text
1   Omar Haddad          10.00
    Pull the cables
```

**The form of a line** is a drawer with every field of the line.

- **It opens** by a tap on a line below 768 px, and by "Open this line" in the menu of a line at every width.
- **A new line.** Below 768 px there is no empty row, and "Add line" opens the form of a new line.
- **Its title** is "Line 3 of 5", counted in its tab, or "Line 7 (3 of 5)" when the number of the line
  differs from its place in the tab.
- **Its fields** are the columns, then the others that the user may write, except `IsProposed`. What the window of a
  cell holds (§6.5) stands in it too.
- **Previous, Next and Done** keep the changes of the line, as one step for Undo. Cancel takes them back.
- **The rules of §6** hold as in the grid. In view mode the form only shows the line.

**What has no column**

- **A value that few lines need,** such as the currency, stands only in the form. A layout may show its column while a
  line needs it.
- **A line with an error** has a red dot below 768 px, and at every width when the value has no column.

### 3.5 Loading, and pages that only show

- **While the page loads** (spec 0031 §3.3), the bar shows Edit and Post, disabled, until the state is known.
- **Under `FilesOnly`** Edit opens the tab Files. Every field and line is read-only.
- **A tab without a line** says "No lines" in view mode. In edit mode it shows the empty row, and below it the text of
  `emptyKey`, such as "Add an item, or take over from the sale."

## 4. The bar

The bar offers what the state of the document admits.

### 4.1 Buttons per state

Spec 0041 §5.1 draws the states and the ways between them. On the page they give these buttons:

| The page shows | Bar | Actions menu |
|---|---|---|
| New document, or editing a draft | Save · Save and post · Cancel | none |
| Editing an open document | Save · Save and post again · Cancel | none |
| Draft | Edit · Post | New, Copy, Print, Assign… · Cancel document… |
| Open for changes | Edit · Post again | Discard changes… · New, Copy, Print, Assign… · Cancel document… |
| Posted | Open for changes · Copy · Print | New, Assign… · Cancel document… |
| Posted, limit `FilesOnly` | Add a file · Copy · Print | as Posted |
| Canceled | Copy · Print | New, Assign… |

- **In the menu column** a dot stands for the line between two groups of the menu. These groups take the place of those
  of spec 0031 §10.1.
- **`Cancel`** leaves the edit (spec 0031 §3.4). **`Cancel document…`** ends the document.
- **Edit and Save** are primary buttons.
- **Actions of the type** join the menu after Assign…, or the end of the bar.

**How the frame replaces the platform's own buttons**

- **Left out.** For every entity whose metadata has `document`, the platform's own lists of actions leave out:
  - `post`, `open`, `discard`, `cancel`, `cancel-draft` and `assign`;
  - every action that only reads (`mutation: false`) and declares no `dialog`, such as `missing`, `paper` and
    `entries` (spec 0049 §7).
- **Registered instead.** Frame and list register `document.post`, `.open`, `.discard`, `.cancel`, `.assign` and
  `.print` as page actions (spec 0026 §9.4).
- **One window for each press.** The window of §4.4, §4.6 or §10 is the confirmation. So none of these actions is
  registered as destructive, and the dispatcher asks nothing before it (spec 0026 §9.5).

**An assistant** may work in the page, on the list or in a window. It prepares, and a person decides:

- It can fill fields and save. It can also fill in the window of Assign…, which a person then sends.
- It cannot post, open, discard or cancel. With the origin `assistant` each of these actions answers
  `{ outcome: 'refused', reason: 'disabled', message: 'A person has to do this.' }`.

### 4.2 Rights

Each button needs a right on the document type:

| Right | Buttons |
|---|---|
| `Read` | Print, Export, Assign… |
| `Save` | Edit, Save, New, Copy |
| `Post` | Post, Open, Discard |
| `Post`; `Save` is enough for a draft that the user created | Cancel document… |
| `Save` and `Post` | Save and post |

- **Cancel document…** runs `cancel`, or else `cancel-draft`, whichever the extra `permissions` admits (spec 0041
  §5.2). When it admits neither, the button gives the reason of `cancel`.
- **What is not allowed** is disabled, with a reason:
  - For a missing right it is the platform's (spec 0031 §10.1): "Needs “Site visits: Post”. Ask your administrator
    to grant it."
  - A rule gives its own: "The tax platform accepted this invoice. Write a credit memo instead."

### 4.3 Save and Post

Save keeps the work, complete or not. Post makes the document final, so the server may refuse it or ask first:

```mermaid
flowchart LR
    V["Post,<br/>in view mode"] --> S{"What does the<br/>server answer?"}
    E["Save and post,<br/>in edit mode"] --> S
    S -->|"done"| P["Posted"]
    S -->|"refused"| R["the strip lists<br/>the problems, §5.2"]
    S -->|"asks, or refuses<br/>with a way out"| Q["one window with<br/>all questions, §5.3"]
    Q -->|"answered, sent again"| S
    S -->|"newer version"| N["window to<br/>reload, §8"]
    S -->|"busy"| B["dialog with<br/>Try again"]
```

- **Save** returns to view mode. It succeeds also while pieces are missing.
- **Post in view mode** sends the action `post` with the version on screen.
- **Save and post** sends the whole document in one step (spec 0037 Part J). When it is refused, nothing is saved, and
  every value typed stays.
- **When the server gives up,** nothing was saved, and a dialog offers Try again and Close (spec 0037 §E.4):
  - `Core.Busy`: others are posting, and the wait for them ran out or too many were waiting already.
  - `Core.FiguresMoved`: a figure that it works from still moved in its last attempt. Until then the server starts
    again by itself, and no dialog shows (spec 0037 §F.2).
  - `stale-context`: rights or settings that the request is judged by still changed in its last attempt. The dialog
    has the platform's words for a busy server (spec 0024 §11).
- **When the answer is lost** (spec 0031 §8.6), the page says "We couldn't confirm whether SV-0817 was posted.", with
  Reload.

### 4.4 Windows for Open, Discard and Cancel

These actions touch a document that others may already rely on. So each first says what will happen to it:

| Window | Title | Text | Buttons |
|---|---|---|---|
| Open | Open SV-0817 for changes? | The posted version stands until you post again. | Keep as it is · **Open** |
| Add a file | Add a file to SV-0817? | Only files can be added. Then the reason of the limit. | Keep as it is · **Add a file** |
| Discard | Go back to the posted version? | Every change since 23 December 2026 is dropped, also files added since. | Keep my changes · **Discard changes** (danger) |
| Cancel | Cancel SV-0817? | It keeps its number and stays in the list as canceled. This can't be undone. | Keep it · **Cancel document** (danger) |

**Open**

- **It asks no reason.** After it, whoever has `Save` is in edit mode. Anybody else stays in view mode.
- **Add a file** runs `open` too, and leads to "Add files".

**Cancel**

- **It asks a reason** of 1 to 500 characters, with the hint "Shown in the history of the document." The button is
  disabled while the reason is blank.
- **From Posted it is one step,** without opening first (spec 0041 §5.2).
- **On an open document** its text adds: "Changes made since 23 December 2026 are dropped. Files added since stay."

**All of them**

- **A module adds one sentence** to a window through its panel (§7.2), such as "Its entries are reversed."
- **When the server refuses,** the window stays, with the reason typed, and lists the refusals on top (spec 0031
  §10.4).
- **More arguments** of a type (spec 0041 §5.3) are fields beside the reason, or in a window that Post opens first.
  A `dialog` declared for `cancel` or `post` in `actions` (spec 0029 §3) replaces that window.

### 4.5 Copy

Copy saves typing when a new paper resembles an old one. It is the platform's Clone (spec 0031 §3.6), and works in
every state. It opens a new document, not saved yet, with the values of the one on screen.

- **Not copied:**
  - number, state, who and when, line numbers, files, discussion, history and assignment;
  - lines made by Tellma (§6.6), and values of fields that are hidden at the new date;
  - each single value that an answer sets, such as the posting date (`Answers` in the metadata, spec 0037 §I.2).
- **A collection that an answer may set** is copied, such as the payments of a spot purchase, unless the type's
  `clone` leaves it out, as with wallet lines.
- **The document date** is today in the tenant's time zone.
- **The type's `clone(copy, source)`** runs last. It empties what belongs to one paper, such as a supplier's invoice
  number, and may bring back what was left out.

**A type that is retired today** keeps New and Copy, because a late paper may carry an older date. The date starts
empty, with the hint "Only for papers dated before 1 July 2027." The server refuses a later one
(`Document.TypeRetired`).

**Example —** On 4 January 2027 Farah copies `SV-0817` of 21 December 2026. The new visit has the same customer,
technician and lines, and the date 4 January 2027. It has no number and no files.

### 4.6 Print and Assign

- **Print** shows when the type's declaration has `print`. The list offers it for up to 100 documents.
- **The server says what to print,** by the read action `paper` (spec 0041 §5.2): for each document its content and
  its mark.
- **The mark** stands across each page: "Draft" on a draft, "Canceled" on a canceled document. An open document prints
  as last posted, without a mark (spec 0041 §5.4).
- **Assign…** hands up to 100 documents, in any state, to a colleague, with a note that becomes a comment (spec 0041
  §5.2).

## 5. Missing pieces, refusals, questions

Three things can stand between a draft and its posting, and each has its place on the page:

- What is missing or wrong is listed before Post, in a card beside the page (§5.1).
- What the server refuses is listed in the strip, unless a window offers a way out (§5.2).
- What is unusual, or needs a decision, is asked in one window (§5.3).

### 5.1 "Before posting"

This card lists what Post would refuse or ask, so that the user can finish the paper in one go.

**What it shows**

- **An item** is a circle and a text for what stops Post, or a triangle for what will be asked. It names a field or
  column by its label on the page.
- **Findings with the same code on the same column** are one item: "Hours is missing (lines 2, 5–9)".
- **Nothing left:** "Nothing is missing. Ready to post."
- **While only an assistant has worked on a draft** (extra `document`), the list begins with "Prepared by an
  assistant. Compare it with the paper before you post."
- **Post stays enabled** while pieces are missing. The server decides.
- **One thing shows only at Post:** the limit on how far back the user may post. It depends on who posts (spec 0049
  §4.1).

**Example —** Farah saves a visit with 17 hours in line 1 and none in line 2. The card says:

```text
Before posting
  (o)  Hours is missing (line 2)
  /!\  This visit took 17 hours.
```

**Where the list comes from**

- **Each Save** brings it. No read of the document does.
- **A refused Post,** alone or with Save, brings it too. Its errors become the items that a Save would list, and the
  triangles known before stay. An error on an empty field counts as `Missing`, any other as `Refusal`.
- **When the user opens an editable document,** or presses Open, the page calls the action `missing` once, in the
  background. It ends the call when the user leaves. When the call fails, the card says "What is missing could not be
  read.", with Try again.
- **There is no list** for a document that was neither saved nor refused yet, and for a user with neither `Save` nor
  `Post`.

**While the user edits,** each item stays until the next Save or refused Post, and shows how far the user has come:

| Finding | While the user edits |
|---|---|
| `Missing` | The item gets a check once the field has a value, and the circle again when the field is cleared. |
| `Refusal`, `Warning` on a field | The icon stays. While the value differs from the one checked, the text is in `--text-secondary`, with "Changed. Save to check again" below it. |
| Without a path | The item stays as it is. |
| Of several lines | The item names the lines that are left. |

In the example Farah types 1 hour in line 2, and its circle becomes a check. The triangle concerns the whole visit,
has no path, and so stays as it is until she saves or posts.

**A click** on an item, or on a problem of §5.2, calls `goTo(path)`:

1. It enters edit mode, when the user may edit.
2. It opens the tab of the lines, waits for the grid and scrolls to the line.
3. It puts the focus in the field or cell, or opens the cell's window at the property (§6.5). In lines below 768 px,
   and at every width for a field without a column, it opens the form of the line at the field (§3.4).

- **A second click** on an item with several lines goes to the next line.
- **An item without a path,** or whose field is not on the page, is plain text.

### 5.2 Refusals

When the server refuses, the strip counts the problems and lists them. It is the error summary of spec 0031 §8.4, with
the grouping of spec 0037 §P.4.

- **The strip** reads "Fix 3 problems to save", or "… to post", "… to post again", "… to open", "… to discard the
  changes" or "… to cancel". Then comes "Show problems".
- **The same message stands once,** with the lines' own numbers: "Works · Hours is missing (lines 2, 5–9)".
- **A line that has no number yet** is "new line 2", counted among the new lines of its tab.
- **An error on a line that the user cannot edit,** or on no field, is plain text and stands first.
- **"Ask for help"** ends the strip where support requests are on (spec 0026 §12.1).

**A refusal with a way out.** An error code may have a window that solves the problem (spec 0037 §I.3). When every
problem has one that opens for this user, the window of §5.3 comes in place of the strip, and the problems count as
questions there. After Back, the card "Before posting" lists them (§5.1).

**Example —** Farah posts a payment of 10,000.00 for invoice 123-A, which owes 9,000.00. The window offers to put the
other 1,000.00 into the wallet of the purchase, and Post goes on with that (spec 0052 §4.3). With a second problem that
has no window, the strip would list both.

### 5.3 One window for all questions

Whatever one operation asks stands in one window (spec 0037 §I.3), so the user confirms once. The title counts:
"Please confirm 2 things". The server asks in two ways:

| | Question | Warning |
|---|---|---|
| It asks for | a value: a day, a choice, a check box, or lines, such as those that take money from a wallet | a yes to its figures |
| It shows | the proposed value for each document, which the user may change there | the figures, if useful in a small table, such as the entries that changed |
| Its place | first, by line number | after the questions, by line number |

- **The button says what happens,** where the window of other pages has Continue (spec 0037 §I.3). With a warning it is
  Post anyway, Cancel anyway or Open anyway. Without one it is Post, Post again, Open or Cancel document.
- **The other button is Back,** where other pages have Cancel. It leaves the page as it was.
- **Some proposed values are fixed** for a user without the right to `Save`, such as the lines that take money from a
  wallet (spec 0037 §I.2). The window only shows them.
- **A question that an answer above makes needless** goes away while that answer stands, and the title does not count
  it. So with money kept in the customer's own wallet, nobody is asked whether it is a deposit (spec 0052 §7.6).
- **When the figures move in between,** the window comes back with the new ones, marked "Changed since you
  confirmed".

**Some answers lead further** (spec 0037 §I.3):

- **Back to the form.** The answer fills something in there, such as the sale of an invoice, and the user saves again.
- **On to a further document,** such as a prepayment invoice for money received. After Post it opens at once, or the
  strip has a button for it. When answers lead on to several documents, one message in the strip has a button for each.

## 6. Fields and lines

This section says how fields and lines behave while the user types: which fields show, how lines take over a value
from above, how they are numbered, and what Tellma fills in.

### 6.1 Fields by the document's date

What a paper must hold may change from a day on (spec 0041 §7). The page follows the date of the document. The frame
answers every `tm-field` and every column of lines (`TmFieldRules`, spec 0037 §P.6) from this metadata of the type:

```ts
interface TmDocumentMetadata {  // descriptor.document
  readonly retiredFrom: string | null; readonly expectsPaper: boolean;
  readonly fields: readonly { readonly from: string;  // the features are already stacked (spec 0041 §7)
    readonly needed: readonly string[]; readonly hidden: readonly string[] }[];
}
```

- **A needed field** carries the star of a required one. Its description says "Needed to post". An empty one is
  no error, and never stops a Save.
- **A hidden field** is not on the page. When it holds a value it stays, with the hint "Not used at this date.
  You can clear it."
- **A hidden column** shows while one line of the document has a value in it.
- **When the date changes,** fields and columns follow in the same frame of the browser. Values stay in the form, so
  a date changed back shows them again.

**Example —** A visit needs a permit number from 1 January 2027 on. Farah changes the date from 31 December 2026 to
1 January 2027, and the field appears with its star. She types the number and changes the date back. The field stays,
with the hint, because it holds a value.

### 6.2 Lines that follow a value above them

A value that most lines share is typed once, in the header. One that concerns a single tab, such as the warehouse of
the goods, is a field inside its `tm-document-lines`. The lines take the value over, and a line that differs is left
alone.

`follows` names the property of the line, and also the one above where the two names differ:
`[follows]="[{ line: 'Center', header: 'DefaultCenter' }]"`.

| The value above | What the lines do |
|---|---|
| is there when a line is added | The new line starts with it. |
| is filled for the first time | Every line that has none takes it. |
| changes from A to B | Each line that holds A takes B, also one where somebody chose A on purpose. A line with another value, or with none, keeps it. |
| is cleared | Nothing changes. The next value is compared with the last one that the field had. |

**Example —** The technician above changes from Omar Haddad to Sara Ahmed:

| Line | Technician before | Technician after |
|---|---|---|
| 1, 2 and 3 | Omar Haddad | Sara Ahmed |
| 4 | Farah | Farah |

- **A, then empty, then B** does the same as A to B.
- **Not touched** are a cell that is read-only on its line, and a line made by Tellma (§6.6).
- **An empty line** (§6.4) follows and is not counted.
- **It is one step.** In the example the strip says "3 lines follow the new technician. 1 line keeps its own.", with
  Undo until the next change or Save.
- **A line keeps its own** when it holds another value. A line without a value, or one that is not touched, is not
  counted. When no line keeps its own, the second sentence is left out.
- **The server stores the value on every line.** An assistant or an import fills each line.

### 6.3 Line numbers

People and other records name a line by its number (spec 0041 §8.2), so the page shows it.

- **The first column `#`** shows `LineNumber`: fixed, 44 px wide, read-only, not sortable. The kit adds it, and
  sets `numberBy: 'LineNumber'` (spec 0037 §P.4). A line that is not saved yet shows a dot.
- **Numbers run through all tabs,** and have holes where a line was deleted.
- **New lines go to the end,** also those of "Copy line", a paste and the insert keys (`insertAt: 'end'`, spec 0037
  §P.3). So the menu of a line offers no insert.

**A tab whose lines post nothing,** such as the expected payments of a contract, shows no number
(`[numbers]="false"`):

- The form of such a line is titled "3 of 5".
- Messages and addresses still use the number, and a click on a message leads to the line.

### 6.4 Empty lines

A line that the user added and never filled should not stop a Save. So the page drops it.

- **A new line is empty** when it holds no more than another new line would get at that moment, such as the values
  above and `defaults`. A line that was proposed, copied or filled by a link holds more, so it is not empty.
- **A saved line is empty** when the user changed it and left no more than that in it.
- **A Save, alone or with Post, takes the empty lines out of the form** before it checks the cells, in one write that
  Undo takes back (`prepareSave`, spec 0037 §P.6).
- **A layout may take out more** in the same way, such as proposed lines whose quantity stayed empty.

### 6.5 Cells and proposed values

**A cell with several values** has an `editor`, a small window over the cell (spec 0037 §P.3).

- Below 768 px its fields stand in the form of the line instead (§3.4).
- An error or a missing piece of a property that it covers stands on the cell.

**A proposed value** is one that the page fills in for the user, who may change it. It never replaces what somebody
typed: `propose(path, value, reason)` fills a field that is empty or holds an earlier proposal.

- **Its mark** is a dotted underline, with the reason: "Proposed: rate of 21 December 2026". A field shows the
  reason as its hint, a cell as a tooltip. Screen readers hear it as the description.
- **When the user changes the value,** the mark goes.
- **At Save** the mark goes too, except on a line that stores it (`IsProposed`, as on the lines of a payment).
  There it stays, and a later proposal may replace the line. A change to any value of the line clears it.
- **An empty field that stands for another value** is no proposal. It stays empty, and its hint names the value:
  "Empty: the document date."

**After a reload** of the browser the marks are there again, and so is the last value of each field that lines follow.
Both are kept with the unsaved changes, and follow Undo (`keep`, spec 0037 §P.6).

### 6.6 Lines made by Tellma

The server works out some lines itself at each Save. `generated` tells which lines of the collection these are.

- **Such a line** shows a lock beside its number, with the text "Made by Tellma". It cannot be changed or removed,
  takes no value from above, is never empty and is not copied.
- **A figure that is no line,** such as an exchange difference (spec 0052 §9.1), stands after the totals, as one more
  of them. Its label begins with "Made by Tellma".

### 6.7 One collection in several tabs

A layout may show the lines of one collection in two tabs or more, such as travel and work. Two `tm-document-lines` of
one collection then share its lines: `key="travel" [rows]="isTravel"`.

- **A line stands in one tab:** the first, in the order of the layout, whose `rows` holds for it. A line that none
  takes stands in the first of them.
- **A new line** gets from the `defaults` of its tab what makes it stand there.
- **A changed line** that belongs to another tab moves there when the user leaves it.
- **Each tab** counts and totals its own lines.

## 7. Tabs and panels

Lines, files and everything else that needs room of its own stand in one card of tabs. The type brings its lines, a
module its panels, a distribution its own tabs, and the frame the tabs Files, Discussion and History.

### 7.1 Order

1. The collections of lines, in the order of the layout, each with the number of its lines or the figure of `count`,
   such as the number of papers.
2. The panels of modules (§7.2).
3. Places filled by a distribution (§7.3).
4. Files, with their number.
5. Discussion, with the number of comments. The panel is `tm-discussion` (spec 0040 §9).
6. History, for a tracked type. The panel is `tm-history-panel` (spec 0039 §8.3).

- **A new document** has every tab of lines (also those of §7.3), the tab Files, and the panels that declare `create`.
  The other tabs join after the first Save.
- **A tab is built when it is first shown.**
- **A tab with an error** has a red dot, and ", has errors" in its name.
- **Discussion** works in every state.

### 7.2 Panels of a module

A module adds a tab to every document type that has a certain ability. The ledger, for example, shows the entries of
each type that posts any:

```ts
tmFeature({ key: 'gl', documentPanels: [{
  id: 'entries', labelKey: 'Gl_Document_Entries', order: 10,
  appliesTo: (type) => type.extras.includes('draft-entries'),
  panel: () => import('./entries-panel'),  // reads injectTmDetails() and injectTmDocument()
  notes: { cancel: 'Gl_Document_CancelNote' },  // a sentence for §4.4: 'open', 'discard' or 'cancel'
}] })
```

- **`appliesTo`** receives the descriptor, which is what the client knows about the type (spec 0029 §4).
- **`create: true`** shows the panel on a new document.
- **`id`** is a key of the merge (spec 0024 §2.3): two panels with one `id` stop the client build.
- **A panel may hold fields** of the same form, which are saved, validated and reached like any other.
- **A panel that fails to load** says so inside its tab, with Try again.

### 7.3 Places for a distribution

Every document page of a module has these places (spec 0037 §P.1). A distribution fills them without copying the
page:

| Place | Takes | Where |
|---|---|---|
| `header.end` | fields | after the last field of the header card |
| `cards` | a card | between header card and tabs |
| `tabs` | a tab, also a `tm-document-lines` | before Files |
| `aside` | a card | after "Assigned to" |
| `works`, the `key` of any tab of lines | columns, with `after` | in that grid |

### 7.4 Files

The tab shows name, size, caption, who added each file and when (spec 0041 §8.1). It is `tm-child-files` (spec 0031
§6.5). What the user may do depends on the state:

| The document is | On the page |
|---|---|
| Editable, in edit mode | "Add files", drag and drop, captions, and Remove on each file |
| Open, a file of the last posting is removed | the file stays, struck through: "Removed. Gone when you post." with Keep it |
| Open, limit `KeepFiles` or `FilesOnly` | Remove and the caption are disabled on files of the last posting, with the reason of the limit |
| Posted, canceled, or in view mode | files to open and download |

- **The number on the tab** leaves removed files out.
- **The limit of 100 files** counts removed files too (spec 0041 §3.1). Once it is reached, "Add files" is disabled:
  "A document holds 100 files at most."
- **With no file** the tab says "No files yet", and with `expectsPaper` "Add the paper you received."

## 8. Versions and unsaved work

Two people may have the same document on their screens. Nobody may unknowingly post or overwrite what somebody else
saved. So the page sends the version that it shows, and the server compares versions, never users (spec 0041 §5.5):

```mermaid
sequenceDiagram
    participant F as Farah's page
    participant S as Server
    participant A as Sara's page
    F->>S: Save, 10 hours
    A->>S: open the visit
    S-->>A: 10 hours, first version
    F->>S: Save, 12 hours
    A->>S: Post, with the first version
    S-->>A: refused, Farah saved since
    A->>S: Reload
    S-->>A: 12 hours, second version
    A->>S: Post, with the second version
    S-->>A: posted
```

What the page says depends on what the user pressed:

| Somebody saved since, and the user presses | The page |
|---|---|
| Save | the window of spec 0031 §9.1: who and when; Reload theirs, or Overwrite |
| Post, Open, Discard or Cancel | "Sara Ahmed saved a newer version 2 minutes ago. Reload to see it, then try again.", with Reload; there is no Overwrite |
| Save and post | the same, then "Your changes are not saved.", with Keep editing beside Reload. A plain Save afterwards offers Reload or Overwrite |

**The user's own save** in another window reads "You saved a newer version in another window 2 minutes ago."

**After an Overwrite** the page shows the document as the server saved it (spec 0041 §5.5). A line that somebody had
deleted is back as a new line with a new number, and a file that somebody had added is still there.

**A document that was posted or canceled since** answers Overwrite with `Document.NotEditable`.

- The page reads who did it, and a window says "Sara Ahmed posted SV-0817 at 10:05. Your changes can't be saved.",
  with Reload and "New document with my changes".
- `Escape` leads back to the form. There the strip says the same, with both buttons, and Save is off.

**New document with my changes** saves the user from typing everything again. The page keeps the values on the screen
as the unsaved work of a new document and opens it (`/new?clone=5012`, spec 0031 §11.2). It leaves out what Copy
leaves out (§4.5), but keeps the date typed.

**Unsaved changes** survive a reload of the browser, because the page keeps them in the session (spec 0031 §11). When
they come back to a document that is not editable any more, the strip says so at once, with the two buttons and Save
off.

## 9. Addresses

Other pages and records link to a document, to one of its lines or to one of its tabs. These are the addresses:

| Address | Shows |
|---|---|
| `/42/site-visits`, `…/5012`, `…/new`, `…/new?clone=5012` | the list, one document, a new one, a copy (§4.5) |
| `/42/site-visits/5012?line=3` | the tab that holds line 3, scrolled to it; the line flashes once |
| `/42/site-visits/5012?tab=discussion` | the document at that tab: `discussion`, `history`, `files`, a panel's `id` or the `key` of lines |
| `/42/documents/5012` | the typed page, by redirect (spec 0037 §C.6); `line` and `tab` are kept |
| `/42/documents`, `…?tab=unfinished&f.Type=in:acme.SiteVisit,…` | the list across types (§10.2), whole or filtered |

- **`tmDocumentUrl(urls, type, id, { line: 3 })`** builds such an address.
- **Other records keep the number** of a line, not its id (spec 0041 §8.2).
- **`line` and `tab`** leave the address once the page has followed them.
- **A line that is gone:** the strip says "Line 3 is not in this document any more."

## 10. Lists

Each type has its own list, and one list shows the documents of all types. From the list of a type many documents can
be posted or canceled in one step.

### 10.1 The list of one type

`tmDocument` gives the search page of spec 0030 these parts:

| Part | Value |
|---|---|
| Columns | Number (a link), State (the chips of §3.2 without Locked), Date, then those of the type |
| Order | newest document date first, then the highest number (spec 0041 §3.1) |
| Tabs | All, Drafts, Open for changes, then those of the type. They show no counts. |
| Filters | any column; State holds Draft, Posted, Canceled |
| Tile | Number, one State chip, `topEnd`, `subtitle` |
| Selection | Post, Cancel documents…, Assign…, Print, Export, and the actions of the type |
| Empty | "No drafts" and "Nothing is open for changes" on their tabs |

- **"Open for changes"** is `State = 'Posted' and OpenedAt is not null`. "Unfinished" (§10.2) is that or a draft.
- **On a tile** an open document has the chip "Open for changes" alone. A `topEnd` other than the date moves the date
  after the subtitle.
- **There is no Delete,** and no Import unless the type adds it (spec 0041 §3.1).
- **The selection keeps the version** that a row had when it was checked (spec 0037 §H.2).

### 10.2 The list across types

`/42/documents` lists `core.Document`, so documents of all types stand in one list. It has Export, but no New and no
Post.

- **Columns:** Type, Number, State, Date. **Tabs:** All, Drafts, Open for changes, Unfinished. **Order:** newest
  first.
- **Type** shows the type's name. Its filter is a list of the types that the user may read (spec 0037 §C.6).
- **A row** opens the page of its own type, without the pager.
- **Empty,** below "Nothing here yet" (spec 0030 §5.3): "A document appears here as soon as someone saves it on the
  page of its type." Unfinished says "Nothing is unfinished", the other two tabs as in §10.1.
- **In the launcher** it is found by search, as "All documents". A distribution gives it a section with
  `tmEntity('core.Document', { section, order })`.

### 10.3 Post many

Farah selects 12 visits and presses Post. The server posts all of them or none. It may come back with changed
documents, questions or problems, and each time she may go on without the documents concerned:

```mermaid
flowchart LR
    A["Window: post<br/>12 site visits?"] --> S{"What does the<br/>server answer?"}
    S -->|"some have changed"| D["window names each,<br/>with who and when"]
    D -->|"sent again"| S
    S -->|"asks, or refuses<br/>with a way out"| E["window with<br/>all questions"]
    E -->|"sent again"| S
    S -->|"refused"| F["window with the<br/>problems, by document"]
    F -->|"sent again"| S
    S -->|"done"| G["All are posted"]
```

1. **Ask.** "Post 12 site visits? All are posted together, or none." Cancel · Post.
2. **Changed by others.** The request carries the version of each row. When somebody saved one of them since,
   nothing is posted, and the window names each:

   ```text
   2 site visits changed since you opened this list
     SV-0818   Omar Haddad   5 minutes ago
     SV-0821   Sara Ahmed    1 minute ago
   [Cancel]  [Leave these out]  [Continue anyway]
   ```

   Continue anyway sends the versions just learned. Leave these out sends the other 10. A further change asks again.
3. **Questions** of all documents stand in the window of §5.3, each under the number of its document and with its own
   answer. So do the problems of a refusal with a way out (§5.2). The window also offers Leave these out.
4. **Any other refusal.** "None was posted. 1 of 12 has problems." Below, under each number, stand its grouped
   problems. The number links to the document in a new tab. "Post without SV-0818", or "Post without these 2", sends
   the others, all or none.
5. **Posted.** The window closes, the list reads again, the selection clears, and a message says "Posted: 12 site
   visits".

**When answers lead on to further documents** (§5.3), the window stays in place of the message, titled "Posted: 12 site
visits". It has the text and the buttons of each such answer, and Close. A single further document that opens at once
needs no window.

**What Post cannot cover** is left out from the start. When the first window opens, the page reads number, state and
creator of the selected documents with one query.

- The window names each one left out: "SV-0790 is already posted.", "SV-0791 is canceled." The title counts the
  others.
- With nothing left, the title is "Nothing here can be posted", and there is only Close.

**Limits of a run**

- **Leaving documents out** later starts a new run, without the confirmations given before. It is not offered when no
  other document is left.
- **A run ends** at the fifth answer that asks (spec 0031 §9.3): "These documents keep changing. None was posted."
- **More than 100** rows disable the item: "Select at most 100 documents."
- **An answer lost on the way** says "We couldn't confirm whether these were posted." and reads the list again.

### 10.4 Cancel many

Cancel works from the list as Post does (§10.3), with these differences:

- **One action for all:** `cancel` for a user with the right `Post`, else `cancel-draft`.
- **Named and left out** from the start are "SV-0791 is already canceled." and, without `Post`, "SV-0755 is not a
  draft of yours." With nothing left, the title is "Nothing here can be canceled".
- **One reason** holds for all, with the rules of §4.4.
- **The window** is titled "Cancel 3 site visits?", with the text "All are canceled together, or none. They keep their
  numbers. This can't be undone." The buttons are "Keep them" and "Cancel documents" (danger).
- **What comes after,** such as changed documents, questions, refusals and the end, shows as in §10.3.

### 10.5 `tm-document-list` inside another page

A page of another record may show its documents, such as the visits to one customer on the customer's page:

```html
<tm-document-list type="acme.SiteVisit" [filter]="{ Customer: 'in:' + id() }" />
```

- **What it shows:** Number, State, Date and the given `columns` of the first 10 documents, newest first. `limit`
  changes the 10, up to 50.
- **`filter`** holds column filters as an address writes them (spec 0024 §9.5). "Show all" opens the list with the
  same ones.
- **Without `type`** it lists across types, with their names, and the filter reads the columns of `core.Document`.
- **It reads** when it first comes into view, and again when the page around it does.
- **Without a document** it says "No documents yet". A user without the right to the type sees nothing in its place.

## 11. Keyboard, accessibility, Arabic

The page works without a mouse, with a screen reader, and in Arabic.

| Key | Does |
|---|---|
| `F2` | Edit |
| `Mod+S` | Save |
| `Mod+Enter` | Post, or Save and post |
| `Alt+PageUp`, `Alt+PageDown` | the previous and next document of the list |
| `Escape` | closes a window, as its button Back, Keep or Cancel does |

- **A control that uses a key keeps it.** `Mod+Enter` in a cell that is being edited commits the cell, and in the
  discussion it sends the comment. The next press posts.
- **The focus** after an action goes:
  - after Post, Discard and Cancel, to the first button of the new bar;
  - after Open, to the first field;
  - after a dismissed window, to the button or menu it came from;
  - after a window that filled in the form (§5.3), to Save.
- **One polite region** announces each result: "Saved as SV-0817", "SV-0817 posted", "Changes discarded", and that
  of §6.2.
- **"Before posting"** is a list in a region of that name. An item's button reads "Hours is missing, line 2. Go
  to it."
- **Windows** are `alertdialog`s. The focus starts in the reason, else on the button that changes nothing.
- **Arabic** mirrors the page. Codes and line numbers stay left to right, in a `<bdi>`. Lists of lines read
  "البنود 2 و5–9".

## 12. Performance

A document of 500 lines should feel as quick as a short one. The figures are measured with 500 lines of 12 columns, on
the client and with the throttling of spec 0024 §12.

| Step | Round trips | Target, 95th percentile |
|---|---|---|
| Open from the list: header and first 30 lines, after the answer | 1 | 300 ms |
| Edit is pressed, and the first field has the focus | 0 | 100 ms |
| A key is pressed in a cell, and the cell shows it | 0 | 50 ms |
| A cell is committed, and the totals follow | 0 | 50 ms |
| A value above the lines changes, and 500 lines follow | 0 | 150 ms |
| The date changes, and the fields follow | 0 | 100 ms |
| 500 × 6 cells are pasted, without lookups | 0 | 1 s |
| Save is pressed, and the request leaves | 1 | 150 ms |
| The answer has arrived, and the page is in view mode | 0 | 400 ms |
| The first window of Post or Cancel many shows, for 100 documents | 1 | 300 ms |

- **The payload** of 500 lines is about 180 KB, 25 KB compressed.
- **Budget `documentRoute`** (spec 0037 Part N): the details route plus `@tellma/core/documents` and the largest
  layout of a document, at most 110 KB. About 6 KB of it is for the layout and what it loads from its module.

## 13. Checks and telemetry

Mistakes in a layout show while it is being written, not when a user opens the page.

**In development,** and so in the suite of §14, the page throws when:

- a layout has no `tm-document-page` or no field `DocumentDate`;
- `follows` or `narrow` names a property that does not exist;
- two tabs have the same `key`;
- a collection holds a line and nothing on the page shows that collection.

**Page context** (spec 0026 §9.3) has the kind `details`. Its `state.document` holds state, limit and number of
missing pieces.

**Events** have closed properties:

- `tm.document.action { action, from, mode: page | list, outcome: ok | refused | conflict | declined | busy |
  error }`;
- `tm.document.questions { warnings: 0 | 1 | 2+, questions: 0 | 1 | 2+, choice: continue | back }`;
- `tm.document.follow { lines: 1-9 | 10-99 | 100+, undone }`.

## 14. Testing

One suite tests every document type. The frame has tests of its own, and whole stories run in a browser on Acme.

**`tmDocumentPageSuite`** runs for each document type of a distribution, from the metadata and the layout:

- the bar and the menu of §4.1 in the seven situations, with and without each right, and none of the actions that
  §4.1 leaves out;
- `Post` without `Save` opens and stays in view mode, and each press opens one window at most;
- every action that §4.1 keeps from an assistant, invoked by one on the page, in the window, and on the list after
  `search.select`: refused, and nothing is sent;
- each needed path, a reference too, has a control that `goTo` reaches;
- each hidden path is absent at its dates, and present when it holds a value;
- `KeepFiles` and `FilesOnly`: what stays editable, the chip, the texts, and a file added under each;
- the panels by ability, one of them failing to load, and each place of §7.3 filled;
- with `print`: the four states of §4.6, a mixed selection, and a document opened after the list was read;
- axe in each mode, in English and Arabic, light and dark, at 390 and 1200 px.

**Unit and harness: fields and lines**

- **Overrides.** Acme replaces columns, tabs and one action of a module's document, and the common parts stay.
- **Following.** Four lines hold A, A, C and none. A to B, and A to empty to B, both give B, B, C, none, and the strip
  says that 2 follow and 1 keeps its own. Also:
  - a value that starts empty, and one above the grid of a tab;
  - a read-only cell;
  - Undo;
  - all of this again after a reload of the browser.
- **Empty lines.** Of three new lines the second has only the technician from above. Payload and page have two, and
  an error at `works[1].hours` stands on the second, which was the third.
- **Lines that are not empty.** Three untouched proposed lines are saved, and so are four copied ones. A saved line
  that nobody touched stays.
- **Proposals.** A stored mark outlives Save and lets a proposal replace the value. Any other mark ends there. A typed
  value stays, also after a reload. The reason shows on a field and on a cell.
- **Lines made by Tellma** are not followed, removed or copied.
- **New lines.** The insert keys, a paste and Copy line in the middle add at the end, and Undo takes back each.
- **A tab without numbers:** `goTo`, and the title of the form.
- **Inputs of a tab:** `count`, `add` and `emptyKey`, each given and left out.
- **Two tabs of one collection:** a new line in each, a line that neither takes, one that changes its tab, the counts,
  and `goTo`.
- **Lines and fields inside a component** work as plain ones do.
- **A date from 31 December 2026 to 1 January 2027** brings the permit number with its star. Back again it is
  gone, or stays with the hint when it holds a value.
- **A cell with a window:** an error inside shows on the cell, and the item opens the window at it.

**Unit and harness: the form of a line**

- **At 390 px** a line is added and typed, Next goes on to the following one, and then Cancel is pressed. What stays
  and what is taken back follows §3.4. An error and `goTo` open the form at the field.
- **At 1200 px** it opens from the menu, and by `goTo` for a field without a column.
- **The two lines of text,** with `narrow` and without it.
- **The title** of line 7, the third of five.

**Unit and harness: messages and windows**

- **Grouping.** `Document.FieldMissing` on lines 2, 5, 6, 7, 8 and 9 is one item "(lines 2, 5–9)". The second
  click goes to line 5.
- **The strip.** Each message of §3.3 gives way to the one before it, also within 2 and 4. Message 5 shows for
  triangles alone, and for triangles with a circle.
- **Questions.** An answer makes the next one needless and is then taken back. The number in the title follows.
- **A refusal with a way out** (§5.2), on the page and from a list: the window opens, and Post goes on with its answer.
  With a problem that has no window, or for a user without `Save`, the problems are listed.
- **Answers that lead further** (§5.3):
  - one fills in the form, from view mode and from edit mode;
  - one opens a further document after Post;
  - two leave two buttons, in the strip of the page and in the window of a list.
- **The list "Before posting":**
  - each row of the table of §5.1;
  - a refused Post fills the list, also of a new document, and the card does not say "Ready to post";
  - a user with neither `Save` nor `Post` causes no request, leaving the page ends the request, and Try again repeats
    one that failed;
  - the assistant's line shows until a person changes a tracked field.
- **Cancel:**
  - a user who may `cancel`, one who may only `cancel-draft`, and one who may do neither, by a rule and by a missing
    right;
  - a blank reason, and one of 501 characters;
  - a refusal keeps the reason typed;
  - the button reads "Cancel document" with one question and no warning, and "Cancel anyway" with a warning.
- **Save and post:**
  - 422 keeps every value and edit mode;
  - 409 with a warning and a question shows one window, and sends key and answer together;
  - a changed figure asks again, marked;
  - each of the three answers of §4.3 by which the server gives up opens the dialog, and Try again sends the same
    request;
  - a lost answer, of one document and of many.

**Unit and harness: copies, files, links**

- **Copy** of a posted visit of 2026 on 4 January 2027 has no number, files or line numbers, and the date 4 January.
- **Copy of other types.** One with a posting date copies without that date, but with the lines that an answer may
  set. A copy on a type that is retired today starts without a date.
- **Files:** one is removed and then kept, and the count follows.
- **Links:** line 3 on the second tab, a line that is gone, `line` after the redirect, "Show all" of a
  `tm-document-list`, and no list without the right.

**End to end on Acme** (Playwright, 390, 768, 992 and 1440 px, `en` and `ar`)

- **By keyboard alone,** a visit goes from New to Posted, Open, corrected, Post again and Canceled.
- **Two browsers.**
  - A saves 10 hours, B has the page open, A saves 12, B posts and is told. B reloads, sees 12 and posts.
  - A deletes a line and adds a file. B, with changes typed, presses Save and post, keeps editing, then overwrites. The
    line comes back with a new number, and the file is still there.
  - The same with two windows of one user.
- **Posted in the meantime.** After an Overwrite the window shows, then the strip with Save off. Changes that come
  back after a reload show the strip alone. From each, the new document holds the values typed.
- **Post many.** Of 12 visits two were changed by others. One of these two was selected on another page of the list.
  - Each of the three buttons is pressed.
  - One of 12 is refused, and the others are posted without it.
  - A fifth question ends the run, and 101 rows disable the item.
- **What is left out.** The selection holds a draft of each of two users, a posted, an open and a canceled document.
  It is posted, and canceled with and without the right `Post`.
- **The first window** for 100 documents of 500 lines costs one query, which reads no lines.
- **The list across types,** filtered by two types. Without the right to one, its name is not offered.
- **The budgets** of §12, nightly.

## 15. Definition of done

- The pieces of §1 exist with their README files and the strings in English and Arabic, and so do the pages of
  `acme.SiteVisit`.
- Every rule of §3 to §11 has a test.
- Header, bar and labels show before the record.
- Nothing moves when an answer lands, except by the height of the strip or of a hint.
- WCAG AA holds.
- ARCHITECTURE.md is updated.

## Decisions record

| # | Decision | Reason |
|---|---|---|
| 1 | One frame around a layout of markup. | A person learns one page, and no type lacks a button or a tab. |
| 2 | Lines follow the value above only while they hold its old value. | It saves typing, and a line that differs is never changed. |
| 3 | Post and Save and post offer no Overwrite. | Posting is a promise about what the user saw. |

## Review flags

1. An open document prints its last posted version, not the changes in progress (§4.6).
2. `Mod+Enter` posts without a further question when there is nothing to confirm (§11).
3. After a refusal the user may post the rest of a selection without the refused ones (§10.3).
