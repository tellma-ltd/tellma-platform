# Spec: Document Pages

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

**Status:** Proposed. Not implemented yet.

## Context

In Tellma an invoice, a voucher or a visit report is a *document* (spec 0041). A distribution has 25 or more types of
them, and whoever has closed one must be able to close any other. So all types share one page, with the same header,
buttons, windows and tabs, and one kind of list. On the page a type shows its own fields and lines, and may add more,
such as a card or an action (§2.3).

This spec builds on:

- spec 0041 — states, rights, numbers and checks. The page shows them.
- spec 0031 — the details page, inside which the page of a document runs.
- spec 0030 — the search page. The lists of documents are search pages.
- spec 0037, Parts C, E, F, H, I, J, N, P and W — what these two pages gain for documents.

## Goals / Non-goals

**Goals**

- A document type gets its page from a declaration and a layout of markup alone.
- The page shows what must be filled before closing, and one click leads there.
- Whatever one operation has to ask stands in one window.
- Nobody unknowingly closes or overwrites what somebody else saved.
- Many documents can be closed or canceled from their list in one step.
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
| Windows for Open, Discard, Cancel, a missing permission and many documents; the form of a line | lazy chunks of `@tellma/core/documents` | 3 KB each |
| `tmDocumentPageSuite`, `TmDocumentPageHarness` | `@tellma/core-testing` | — |

**The page**

- *Frame* — `tm-document-page`, the component that all types share.
- *Layout* — the markup of one type inside the frame: its fields and its tabs of lines.
- *Bar* — the row of buttons below the title (§4).
- *Strip* — the row between the bar and the cards. It holds one message (§3.3).
- *Aside* — the column of cards beside the page (§3.1).
- *Place* — a named spot of the page that modules and distributions fill, such as with a tab or a card (§7.2).
- *Form of a line* — a drawer with every field of one line (§3.4).
- *View mode* and *edit mode* — the page only shows the document, or lets the user change it (spec 0031 §3.4).

**The document**

- *Draft*, *open*, *closed*, *canceled* and *editable* — as in spec 0041 §1. A draft was never closed. An open document
  was closed before and is unlocked for changes. Both are editable, and both have the state `Draft`.
- *Needed* — a field that must be filled before closing (spec 0041 §7).
- *Limit* — what may still change on an open document: `None`, `KeepFiles` or `FilesOnly` (spec 0041 §8.1).

**Terms of other specs**

- *Extra* — a part of an answer that the page asks for by name (spec 0015 §5.3).
- *Page action* — a command that a page registers under an id. Its button, its key and an assistant all run the same
  command (spec 0026 §9.4).
- *Wallet* — where money waits that closes no invoice yet, such as a deposit (spec 0052 §3.5). Some examples use it.

## 2. What a distribution writes

For each document type a distribution writes a short declaration and a layout. Modules and distributions may also fill
places on it. The frame puts everything together:

```mermaid
flowchart LR
    F["tm-document-page<br/>bar, strip, windows, Files,<br/>Discussion, History"]
    L["layout of the type<br/>fields and tabs of lines"] --> F
    M["metadata of the type<br/>needed and hidden fields"] --> F
    P["places that modules and<br/>distributions fill,<br/>such as the tab Entries"] --> F
    F --> S["the page of<br/>one type"]
```

The sample is `acme.SiteVisit` of the reference distribution Acme (spec 0041 §2): a technician's visit to a customer,
with the lines `Works` and `Materials`.

### 2.1 The declaration

The declaration tells the app that the type exists and what its list shows. It is split in two files: the app reads
the first one when it starts, and the second one when it is needed.

```ts
// site-visits/site-visit.ts: read when the app starts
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
      <tm-document-lines collection="Works" [totals]="['Hours']"
        [columns]="[{ path: 'Technician', repeat: true }, 'Task', 'Hours']" />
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
  at?: { readonly line?: { readonly type: string; readonly id: TmId };  // type: the entity name of the line
    readonly tab?: string }): string | null;  // §9; null: no page for this user

// @tellma/core/documents
@Component({ selector: 'tm-document-page' }) declare class TmDocumentPage {}
// its content: fields of this tab (§6.2), buttons with tmLinesButton (§3.1), or another tm-document-lines (§7.1)
@Component({ selector: 'tm-document-lines' })
declare class TmDocumentLines {  // every input of tm-child-grid (spec 0031 §6.4, spec 0037 §P.3), and
  readonly key: InputSignal<string>;  // names the tab in places and addresses; default: 'works' for Works
  readonly labelKey: InputSignal<string | undefined>;  // the tab; default: the collection's label
  readonly count: InputSignal<((rows: readonly TmJsonObject[]) => number) | undefined>;  // §7.1; default: its lines
  readonly numbers: InputSignal<boolean>;  // §6.3; default true
  readonly add: InputSignal<boolean>;  // default true; false: no empty row, and no line is added by hand
  readonly emptyKey: InputSignal<string | undefined>;  // §3.5: what an empty tab says in edit mode
  readonly rows: InputSignal<((row: TmJsonObject) => boolean) | undefined>;  // §6.7
  readonly generated: InputSignal<((row: TmJsonObject) => boolean) | undefined>;  // §6.6
  readonly narrow: InputSignal<((row: TmJsonObject) => TmDocumentNarrow) | undefined>;  // §3.4: below 768 px
}
interface TmDocumentNarrow {  // properties of the line, or keys of worked-out columns (spec 0037 §P.3)
  // the pair ['Quantity', 'Price'] shows "40 BOX × 23.00"
  readonly first: readonly string[]; readonly second: readonly (string | readonly [string, string])[];
  readonly noneKey?: string;  // while the first value of `first` is missing: "No item yet" (§3.4)
}
declare function injectTmDocument(): TmDocumentContext;
interface TmDocumentContext {
  readonly state: Signal<'new' | 'draft' | 'open' | 'closed' | 'canceled'>;
  readonly editable: Signal<boolean>;  // new, draft or open
  readonly limit: Signal<'None' | 'KeepFiles' | 'FilesOnly'>;  // comes with every read
  readonly missing: Signal<readonly TmDocumentFinding[] | null>;  // spec 0041 §6.2; null: not known yet
  rule(path: string): 'needed' | 'hidden' | null;  // for the date and the choices on the page (§6.1)
  goTo(path: string): void;  // §5.1; 'works[1].hours'
  propose(path: string, value: TmJson, reason: { readonly key: string; readonly arguments?: TmJsonObject }): void;
}  // propose: §6.5
```

- **Paths** name a property or its navigation, in either casing: `rule('Customer')` is `rule('customerId')`.
- **Common fields for several types.** Fields and lines that several types share can stand in one component, which each
  layout then contains. They find the frame by injection. The component has the host directive `TmFieldGroup` (spec 0031
  §6.2), so its fields stand in the header card like the others.
- **`tmDocument`** is `tmEntity` with its own `tile` and `print`.
- **To change a type of a module,** a distribution names it in `overrides` (spec 0024 §2.3). A member that it leaves out
  keeps the module's value:

  ```ts
  overrides: [
    tmEntity('trade.SalesInvoice', { columns: ['Customer', 'ProjectNumber'] }),
    tmEntity('trade.SalesCreditMemo', { lazy: () => import('./sales-credit-memo') }),
  ]
  // sales-credit-memo.ts
  export default tmDocument('trade.SalesCreditMemo', { print: () => import('./credit-memo-paper') });
  ```

  The app reads `overrides` when it starts, and `tmDocument` is not loaded then. So a change that needs `tmDocument`,
  such as `print`, stands in the lazy part.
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
| A question, a warning or a refusal that needs more than text | `tmQuestions` (spec 0037 §I.3): a window with fields, a table or links |
| Another look altogether | `details: { page }` (spec 0031 §3.7), with `injectTmDocument()` inside |

## 3. The page

One page shows a document in all its states.

### 3.1 Regions at 1200 px

Farah has opened a closed visit for changes. The page shows it in view mode:

```text
Site visits / SV-0817  [Open for changes]
[Edit] [Close document] [Actions v]                            [Refresh]  < 3 / 12 >
Open for changes since 23 Dec 2026, by Farah. The last closed ...     Discard changes
+-------------------------------------------------------+  +--------------------------+
| Document date * 21 Dec 2026   Customer *  Noor Stores |  | Before closing           |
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
   - In edit mode, the buttons of the type stand under the grid, beside the totals, such as "Take over from the
     sale".
4. **Audit info** (spec 0031 §6.8). It also shows who closed the document last and who canceled it, and when.
5. **Aside,** beside the others:
   - "Before closing" on an editable document (§5.1);
   - "Assigned to" while a colleague has the document (§4.6; extra `assignments`, spec 0028 §3.4);
   - then what the layout marks with `tmDocumentAside`, and what fills the place `aside` (§7.3).

### 3.2 Number and state

The title says which document this is, and the chips after it show its state.

- **Title.** The code, such as `SV-0817`. A new document reads "New site visit" until its first Save.
- **State chips** follow the title:

| Document | Chips | Tone, icon | Arabic |
|---|---|---|---|
| Draft | Draft | neutral | مسودة |
| Open | Open for changes | warning, `lock-open` | مفتوح للتعديل |
| Closed | Closed | success | مقفل |
| Closed, and final | Closed, Final | success; neutral, `lock` | مقفل، نهائي |
| Canceled | Canceled | neutral, `circle-slash` | ملغى |

- **Final** means that two things hold. A rule bars canceling the document. And opening it is barred too, or serves only
  to add files (`FilesOnly`). An invoice that a tax platform accepted is an example. The tooltip says why the document
  cannot be canceled.
- **A missing right makes nothing final.** It only concerns this user (§4.2).
- **Where the page learns this.** Every read brings the refusals in the extra `permissions` (spec 0015 §5.3). The extra
  `document` (spec 0041 §5.3) brings the limit with its reason, and who opened the document and when (`openedBy`,
  `openedAt`).
- **Chips of the type,** such as "Overdue", follow through `tmDetailsTitleExtra` (spec 0031 §5.1).

### 3.3 The strip above the cards

The strip tells the user the one thing to know first. It is the status strip of spec 0031 §5.3. Several messages may
apply, and it shows the first of this list:

1. the refusals of the last operation (§5.2);
2. that the changes can't be saved any more (§8);
3. a notice of spec 0031, such as "Your unsaved changes were restored.";
4. the links that an answer left, such as to a prepayment invoice (§5.3). When there are none, a notice of the type,
   such as "Opened from receipt RV-0024.", or the message that the page has replaced the lines, with Undo;
5. below 992 px, how much "Before closing" lists, while it lists something;
6. on an open document, since when and by whom it is open;
7. on a canceled document, when and by whom it was canceled.

From 4 on, the number in this list is the `order` of the notice (spec 0037 §P.6). Message 2 has an order below 0, which
puts it before the notices of spec 0031. The last two cannot be dismissed.

**Text of 5.** "3 things are missing before closing" or, when nothing is missing, "Closing will ask about 2 things". The
button Show drops the list over the cards.

**Text of 6.** "Open for changes since 23 December 2026, by Farah. The last closed version stays in the books until you
close the document again."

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
| Below 768 px | Header fields stand in one column. The list shows tiles (spec 0030 §3.4). A line is one row with two lines of text, and the last row reads "New line". |
| Below 576 px | Edit and the Cancel of an edit are icons. The pager (`< 3 / 12 >`) goes. Controls are 46 px high. Windows are full-width drawers. |

- **Close document and Open for changes** keep their text and place at every width, and so does Copy on a canceled
  document.
- **A grid that is too wide** scrolls sideways from 768 px on, with the line numbers fixed.
- **Tabs** that do not fit scroll sideways at every width.

**A line below 768 px** has its two lines of text beside the number:

- The first text says what the line is, and its amount. The second text has quantity × price, discount and the rest
  that matters.
- `narrow` names what stands in each text: properties of the line, also those without a column, or the `key` of a
  worked-out column (spec 0037 §P.3). Each looks as in its column.
- Without `narrow`, the first text has the first column and the first of `totals`. The second text has the other
  columns.
- Empty values are left out.
- **A line that is split** (spec 0053 §10.4) shows its shares in the second text. `narrow` names their column.
- **What the line still lacks before closing** stands in the two texts, because no empty cell would show it: the label
  of each needed field that is empty (§6.1), with a question mark and in the warning tone. The frame adds it, with or
  without `narrow`, on a draft and on a document that is open for changes.
  - It stands where the value would stand, as in "40 BOX × Price?".
  - For the amount of the first text, and for a field that stands in neither text, it comes at the end of the second.
- **A line without a name yet.** While the first value of the first text is missing, the text of `noneKey` stands in its
  place, and that field is not named again: "No item yet" «لا يوجد صنف بعد», "No tax code yet" «لا يوجد رمز ضريبة بعد»
  or "No GL account yet" «لا يوجد حساب أستاذ بعد».

**Example —** The layout of §2.2 gives no `narrow`. The visit reads as follows while line 2 has no hours yet:

```text
1   Omar Haddad          10.00
    Pull the cables
2   Omar Haddad
    Test the line · Hours?
```

**The form of a line** is a drawer with every field of the line.

- **It opens** by a tap on a line below 768 px, and by "Open this line" in the menu of a line at every width.
- **A new line.** Below 768 px, in edit mode, the last row of the list is a button, "New line" «بند جديد». It opens the
  form of a new line. In the form of the last line, Next goes on to another new one. From 768 px on, typing in the empty
  last row of the grid adds the line.
- **Its title** is "Line 3 of 5": the number of the line (§6.3), and how many its collection has.
- **Its fields** are the columns, then the others that the user may write, except `IsProposed`. What the window of a
  cell holds (§6.5) stands in it too.
- **Previous, Next and Done** keep the changes of the line, as one step for Undo. Cancel takes them back.
- **The rules of §6** hold as in the grid. In view mode the form only shows the line.

**What has no column**

- **A value that few lines need,** such as the currency, stands only in the form. A layout may show its column while a
  line needs it.
- **A line with an error** has a red dot below 768 px, and at every width when the value has no column.

### 3.5 Loading, and pages that only show

- **While the page loads** (spec 0031 §3.3), the bar shows Edit and Close document, disabled, until the state is known.
- **Under `FilesOnly`** Edit opens the tab Files. Every field and line is read-only.
- **A tab without a line** says "No lines" in view mode. In edit mode it shows the row for a new line, and below it the
  text of `emptyKey`, such as "Add an item, or take over from the sale."

## 4. The bar

The bar offers what the state of the document admits.

### 4.1 Buttons per state

Spec 0041 §5.1 draws the states and the ways between them. On the page they give these buttons:

| The page shows | Bar | Actions menu |
|---|---|---|
| New document, or editing a draft or an open document | Save · Save and close document · Cancel | none |
| Draft | Edit · Close document | New, Copy, Print, Assign… · Cancel document… |
| Open for changes | Edit · Close document | Discard changes… · New, Copy, Print, Assign… · Cancel document… |
| Closed | Open for changes · Copy · Print | New · Cancel document… |
| Closed, limit `FilesOnly` | Add a file · Copy · Print | as Closed |
| Canceled | Copy · Print | New |

- **In the menu column** a dot stands for the line between two groups of the menu. These groups take the place of those
  of spec 0031 §10.1.
- **`Cancel`** leaves the edit (spec 0031 §3.4). **`Cancel document…`** ends the document.
- **Edit and Save** are primary buttons.
- **Actions of the type** join the menu before `Cancel document…`, or the end of the bar.

**How the frame replaces the platform's own buttons**

- **Left out.** For every entity whose metadata has `document`, the platform's own lists of actions leave out:
  - `close`, `open`, `discard`, `cancel`, `cancel-draft` and `assign`;
  - every action that only reads (`mutation: false`) and declares no `dialog`, such as `missing`, `paper` and
    `entries` (spec 0049 §7).
- **Registered instead.** Frame and list register `document.close`, `.open`, `.discard`, `.cancel`, `.assign` and
  `.print` as page actions (spec 0026 §9.4).
- **One window for each press.** The window of §4.4, §4.6 or §10 is the confirmation. So none of these actions is
  registered as destructive, and the dispatcher asks nothing before it (spec 0026 §9.5).

**An assistant** may work in the page, on the list or in a window. It prepares, and a person decides:

- It can fill fields and save. It can also fill in the window of Assign…, which a person then sends.
- It cannot close, open, discard or cancel. With the origin `assistant` each of these actions answers
  `{ outcome: 'refused', reason: 'disabled', message: 'A person has to do this.' }`.

### 4.2 Rights

Each button needs a right on the document type:

| Right | Buttons |
|---|---|
| `Read` | Print, Export, Assign… |
| `Save` | Edit, Save, New, Copy |
| `Post` | Close document, Open for changes, Discard changes… |
| `Post`; `Save` is enough for a draft that the user created and that was never closed | Cancel document… |
| `Save` and `Post` | Save and close document |

- **Cancel document…** runs `cancel-draft` when the user has `Save` and created the document, and it was never closed.
  In every other case it runs `cancel` (spec 0041 §5.2).
- **What is not allowed** is disabled, with a reason:
  - For a missing right it is the platform's (spec 0031 §10.1): "Needs “Site visits: Post”. Ask your administrator
    to grant it."
  - A rule gives its own: "The tax platform accepted this invoice. Write a credit memo instead."
- **On a draft or an open document** whoever has `Save` keeps two buttons enabled, also without the right `Post`: Close
  document (in edit mode Save and close document) and Cancel document…. They lead to a colleague who has the right.

**Forwarding.** When closing or canceling a draft or an open document fails for a missing permission, a window gives the
reason and suggests a colleague. For a user without the right it opens at once. With the right it opens when the server
refuses, because the filter of the right does not admit the document (spec 0041 §9).

| Who opened the document | English | Arabic |
|---|---|---|
| Somebody else | You don't have the permission to close this document. You may want to forward it to Sara Ahmed, who opened it. | ليست لديك صلاحية إقفال هذا المستند. يمكنك إحالته إلى سارة أحمد التي فتحته. |
| The user, or nobody, because it was never closed | You don't have the permission to close this document. You may want to forward it to someone who has the permission. | ليست لديك صلاحية إقفال هذا المستند. يمكنك إحالته إلى شخص لديه هذه الصلاحية. |

- **For Cancel** the texts say "to cancel this document" «صلاحية إلغاء هذا المستند».
- **The buttons** are Back «رجوع» and **Forward…** «إحالة…». Forward… opens the window of Assign… (§4.6) with that
  person filled in, or with none in the second case. The user may choose another.
- **In edit mode** Forward… saves first, so that the colleague gets the changes. When the Save is refused, the page
  says why, as after any Save, and the window of Assign… does not open.
- **A closed document cannot be assigned,** so it has no Forward…. There Open for changes and Cancel document… are
  disabled when the right is missing.

**Only for the right of the action.** The 403 names the missing right (`arguments.action`, spec 0016 §7.1). The window
opens when that is the right of the action itself: `Post` for `close` and `cancel`, `Save` for `cancel-draft`. But
`close` and `cancel` can also be refused for the right `Save`:

- Save and close document saves too, and the filter of `Save` may not admit the document with its changes.
- An answer to a question may need the right to `Save` (§5.3, spec 0037 §I.2).

There the text of the window would be wrong, and in edit mode Forward… would only repeat the refused Save. So the
platform's dialog names the missing right, as after a plain Save (spec 0031 §8.6). After Cancel document… it stands in
the window with the reason (§4.4). Nothing is stored, and every value typed stays.

**Example —** Sara has `Post` and not `Save`. She opens a visit and assigns it to Omar, who has only `Save`. He corrects
the hours and presses Save and close document. The window suggests Sara, who opened it. He presses Forward…, and she
closes the visit.

### 4.3 Save and close

Save keeps the work, complete or not. Closing makes the document final, so the server may refuse it or ask first:

```mermaid
flowchart LR
    V["Close document,<br/>in view mode"] --> S{"What does the<br/>server answer?"}
    E["Save and close document,<br/>in edit mode"] --> S
    S -->|"done"| P["Closed"]
    S -->|"refused"| R["the strip lists<br/>the problems, §5.2"]
    S -->|"no permission to close"| W["window with<br/>Forward…, §4.2"]
    S -->|"no permission to save"| D["the platform's<br/>dialog, §4.2"]
    S -->|"asks"| Q["one window with<br/>all questions, §5.3"]
    Q -->|"answered, sent again"| S
    S -->|"newer version"| N["window to<br/>reload, §8"]
    S -->|"busy"| B["dialog with<br/>Try again"]
```

- **Save** returns to view mode. It succeeds also while pieces are missing.
- **Close document** sends the action `close` with the version on screen.
- **Save and close document** sends the whole document in one step (spec 0037 Part J). When it is refused, nothing is
  saved, and every value typed stays.
- **When the server gives up,** nothing was saved, and a dialog offers Try again (spec 0037 §E.4). If something
  changes while the server works, it first starts again by itself, up to three attempts in all and without a dialog
  (spec 0037 §F.2). It gives up with one of these answers:
  - `Core.Busy`: others are closing documents, and the wait for them ran out or too many were waiting already.
  - `Core.FiguresMoved`: a figure that the closing relies on changed during the last attempt too.
  - `stale-context`: the user's rights or the settings changed during the last attempt. The dialog has the platform's
    words for a busy server (spec 0024 §11).
- **When the answer is lost** (spec 0031 §8.6), the page says "We couldn't confirm whether SV-0817 was closed.", with
  Reload.

### 4.4 Windows for Open, Discard and Cancel

These actions touch a document that others may already rely on. So each first says what will happen to it:

| Window | Title | Text | Buttons |
|---|---|---|---|
| Open | Open SV-0817 for changes? | The last closed version stays in the books until you close the document again. | Back · **Open** |
| Add a file | Add a file to SV-0817? | Only files can be added. Then the reason of the limit. | Back · **Add a file** |
| Discard | Go back to the last closed version? | Every change since 23 December 2026 is dropped, also files added since. | Keep my changes · **Discard changes** (danger) |
| Cancel | Cancel SV-0817? | It keeps its number and stays in the list as canceled. This can't be undone. | Keep it · **Cancel document** (danger) |

**Open**

- **It asks no reason.** After it, whoever has `Save` is in edit mode. Anybody else stays in view mode, and may assign
  the document to a colleague.
- **Add a file** opens the document for changes too. For whoever has `Save`, the page then stands in edit mode at the
  tab Files, with the focus on the button "Add files" (§7.4).

**Cancel**

- **It asks a reason** of 1 to 500 characters, with the hint "Shown in the history of the document." The button is
  disabled while the reason is blank.
- **A closed document** is canceled in one step, without opening it first (spec 0041 §5.2).
- **On an open document** its text adds: "Changes made since 23 December 2026 are dropped. Files added since stay."
- **A module adds a sentence** by the place `cancel.note` (§7.3), such as "Its entries are reversed."

**All of them**

- **The button that changes nothing** is Back «رجوع», as in every window. In the windows of Discard and Cancel it says
  what it keeps, because the word "Cancel" would be unclear there.
- **When the server refuses,** the window stays, with the reason typed, and lists the refusals on top (spec 0031
  §10.4).

### 4.5 Copy

Copy saves typing when a new paper resembles an old one. It is the platform's Clone (spec 0031 §3.6), and works in
every state. It opens a new document, not saved yet, with the values of the one on screen.

- **Not copied:**
  - number, state, who and when, files, discussion, history and assignment;
  - lines made by Tellma (§6.6), and values of fields that the new document hides (§6.1);
  - what the type marks with `[NotCopied]`, such as the posting date.
- **`[NotCopied]`** is an attribute of `Tellma.Core.Abstractions` for a property of the header or of a line, or for a
  whole collection, such as the wallet lines of an invoice. The client metadata of the property or the collection says
  `notCopied: true` (spec 0029 §2.2). Clone honors it on every entity, before the type's own `clone`.
- **The document date** is today in the tenant's time zone.
- **The type's `clone(copy, source)`** runs last. It empties what depends on other values, such as those payments of a
  purchase that came out of a wallet (spec 0054 §10). It may bring back what was left out.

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
  its last closed version, without a mark (spec 0041 §5.4).
- **Assign…** hands up to 100 documents to a colleague, with a note that becomes a comment (spec 0041 §5.2). Only drafts
  and open documents can be assigned.
- **Closing, canceling and discarding** end the assignment, and the card "Assigned to" goes.
- **To point a colleague to a closed document,** the user mentions them in a comment (spec 0040).

## 5. Missing pieces, refusals, questions

Three things can stand in the way of closing a document, and each has its place on the page:

- What is missing or wrong is listed beforehand, in a card beside the page (§5.1).
- What the server refuses is listed in the strip (§5.2).
- What is unusual, or needs a decision, is asked in one window (§5.3).

### 5.1 "Before closing"

This card lists what the server would refuse or ask at closing, so that the user can finish the paper in one go.

**What it shows**

- **An item** is a circle and a text for what stops the closing, or a triangle for what will be asked. It names a field
  or column by its label on the page.
- **Findings with the same code on the same column** are one item: "Hours is missing (lines 2, 5–9)".
- **Nothing left:** "Nothing is missing. Ready to close."
- **While only an assistant has worked on a draft** (`OnlyAssistant`, spec 0041 §3.1), the list begins with "Prepared by
  an assistant. Compare it with the paper before you close the document."
- **Close document stays enabled** while pieces are missing. The server decides.

**Example —** Farah saves a visit with 17 hours in line 1 and none in line 2. The card says:

```text
Before closing
  (o)  Hours is missing (line 2)
  /!\  This visit took 17 hours.
```

**Where the list comes from**

- **Each Save** brings it. No read of the document does.
- **A refused closing,** alone or with Save, brings it too. Its errors become the items that a Save would list, and the
  triangles known before stay. An error on an empty field counts as `Missing`, any other as `Refusal`.
- **When the page of an editable document has loaded,** and after Open for changes, the page calls the action `missing`
  once, in the background. It ends the call when the user leaves. When the call fails, the card says "What is missing
  could not be read.", with Try again.
- **There is no list** for a document that was neither saved nor refused yet, and for a user with neither `Save` nor
  `Post`.

**While the user edits,** each item stays until the next Save or refused closing, and shows how far the user has come:

| Finding | While the user edits |
|---|---|
| `Missing` | The item gets a check once the field has a value, and the circle again when the field is cleared. |
| `Refusal`, `Warning` on a field | The icon stays. While the value differs from the one checked, the text is in `--text-secondary`, with "Changed. Save to check again" below it. |
| Without a path | The item stays as it is. |
| Of several lines | The item names the lines that are left. |
| Lines are inserted or deleted above | The item stays with its line, and names the number that the line has then. |

In the example Farah types 1 hour in line 2, and its circle becomes a check. The triangle concerns the whole visit,
has no path, and so stays as it is until she saves or closes it.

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

- **The strip** reads "Fix 3 problems to save", or "… to close", "… to open", "… to discard the changes" or "… to
  cancel". Then comes "Show problems".
- **The same message stands once,** with the numbers of the lines: "Works · Hours is missing (lines 2, 5–9)".
- **An error on a line that the user cannot edit,** or on no field, is plain text and stands first.
- **"Report a problem"** ends the strip while `canSend` of `TmSupport` is true, and calls its `open()` (spec 0026
  §12.1).
- **A refusal with links.** A module may give a refusal a window that only shows it, such as a missing exchange rate
  with a link to the page of rates (spec 0037 §I.3). On the page of a document it may have a button that fills something
  in on the form, such as the supplier on file to whom a tax number belongs (spec 0054 §8.3).
- **A problem that the user can solve in a window** is no refusal but a question (§5.3). The server asks it only of a
  user who may save the document. Everybody else gets the refusal.

**Example —** Farah closes a payment of 10,000.00 for invoice 123-A, which owes 9,000.00. A window offers to put the
other 1,000.00 into the wallet of the purchase, and the closing goes on with that (spec 0052 §4.3). Sara may close
payments but not save them. She reads in the strip that the invoice owes less.

### 5.3 One window for all questions

Whatever one operation asks stands in one window, titled "Please confirm" (spec 0037 §I.3). So the user confirms once.
The server asks for two kinds of yes:

| | Question | Plain warning |
|---|---|---|
| The yes | takes the proposed value, or another one that the user gives: a day, a choice, a check box | is a yes and no more |
| It shows | the proposed value for each document, which the user may change there | the figures, if useful in a small table, such as the entries that changed |
| Its place | first, by line number | after the questions, by line number |

Either yes covers the figures shown, and nothing else (spec 0037 §I.1).

- **The button says what happens,** where the window of other pages has Continue. With a plain warning it is Close
  anyway «الإقفال رغم ذلك», Cancel anyway or Open anyway. Without one it is Close document, Open or Cancel document.
- **The other button is Back** «رجوع», as on every page. It leaves the page as it was.
- **Refusals come first.** The server asks only when nothing is refused (spec 0041 §6.2).
- **An answer gives no further right.** Where it would replace lines or point the document elsewhere, a user without
  `Save` can only accept the proposal, or is refused (spec 0037 §I.2).
- **When the figures move in between,** the window comes back with the new ones, marked "Changed since you
  confirmed".

**A component of a module** may take the place of the plain text (`tmQuestions`, spec 0037 §I.3). One component may
serve several codes, so questions on one matter are asked together. For example, a customer has paid too much. The
window asks where to keep the money: for this sale, or for any later one. Only money kept for this sale can be a deposit
on it. So once the user picks any later one, the component leaves out the question about the deposit (spec 0052 §7.6).

In the window of a document a component may also:

- **hold the main button back** (`ready`), add buttons of its own (`buttons`), or let these take the place of the main
  one (`ownButton`);
- **lead back to the form.** Its button closes the window (`close`) and fills something in on the page (`page`), such as
  the sale of an invoice. The user then saves again. In a list there is no page, and so no such button;
- **lead on to a further document,** such as a prepayment invoice for money received. After the closing (`done`) it adds
  a link to the result. The strip of the page shows all such links in one message (§3.3), a list shows them in a window
  (§10.3).

## 6. Fields and lines

This section says how fields and lines behave while the user types: which fields show, what a new line starts with, how
lines are numbered, and what Tellma fills in.

### 6.1 Fields by the date and by a choice

What a paper must hold may change from a day on, and may depend on a choice in the header (spec 0041 §7). The page
follows both. The frame answers every `tm-field` and every column of lines (`TmFieldRules`, spec 0037 §P.6) from this
metadata of the type:

```ts
interface TmDocumentMetadata {  // descriptor.document
  readonly retiredFrom: string | null; readonly expectsPaper: boolean;
  readonly fields: readonly { readonly from: string;  // the features are already stacked (spec 0041 §7)
    readonly needed: readonly string[]; readonly hidden: readonly string[];
    readonly when: readonly TmDocumentChoice[] }[];
}
interface TmDocumentChoice {  // while `property` has `value`. It wins over the lists above, and over earlier choices
  readonly property: string; readonly value: string;
  readonly needed: readonly string[]; readonly hidden: readonly string[]; readonly shown: readonly string[];
}
```

- **A needed field** carries the star of a required one. Its description says "Needed to close". An empty one is
  no error, and never stops a Save.
- **A hidden field** is not on the page. When it holds a value it stays, with the hint "Not used at this date.
  You can clear it." Where a choice hides it, the hint is "Not used with this choice. You can clear it."
- **A hidden column** shows while one line of the document has a value in it.
- **A hidden collection** has no tab, unless it has lines.
- **When the date changes,** fields and columns follow in the same frame of the browser. No value is lost: a field that
  holds one stays on the page, with the hint above.
- **When a choice changes,** fields and tabs follow in the same way. The page then empties the header fields that the
  new choice hides, because they belong to another matter.

**Example —** A visit needs a permit number from 1 January 2027 on. Farah changes the date from 31 December 2026 to
1 January 2027, and the field appears with its star. She types the number and changes the date back. The field stays,
with the hint, because it holds a value.

**Example, a choice —** Farah starts a new purchase contract and picks the currency AED. Then she changes the step from
"Starts a contract" to "Ends a contract" (spec 0053 §4.1). The currency is emptied and goes. The field Reason appears
with its star, and the tab of the lines gives way to that of the ends.

### 6.2 Values above the lines

A field of the header concerns the whole document. One that concerns a single tab, such as the warehouse of the goods,
stands above the grid of that tab: the layout writes it inside the `tm-document-lines`.

- **Lines never change because a value above them changed.** This holds on the page and on the server. The one exception
  is a credit memo, whose lines all come from another document. When the user chooses another invoice or purpose, the
  page loads them again, and offers Undo (spec 0055 §10.2).
- **A new line** starts with what `defaults(rows)` of its tab returns, which may read the header. A column with
  `repeat: true` starts with the value of the line above it (spec 0037 §P.1, §P.3).
- **To change many lines,** the user pastes one value into several cells, or fills it down with `Mod+D` (spec 0004
  §9.3).

**Example —** On the visit of §2.2, `Technician` has `repeat: true`. Farah picks Omar Haddad in line 1, and each line
that she adds starts with him. Then Sara Ahmed takes over lines 2 to 4. Farah picks Sara in line 2, selects the three
cells and presses `Mod+D`. When she changes the technician in the header, all four lines stay as they are.

### 6.3 Line numbers

People name a line by its number, so the page shows it. The number is the place of the line in its collection: 1, 2, 3
and so on.

- **The first column `#`** shows the number: fixed, 44 px wide, read-only, not sortable. The kit adds it. When a line is
  inserted or deleted, the numbers after it change at once.
- **Lines go where the user wants them.** The insert keys, "Copy line" and a paste work at any line (spec 0004 §8.5).
  Save sends the lines in the order on the page, and the server stores their numbers as `Ordinal` (spec 0041 §8.2).
- **In a text** a line is "Line 3" «البند 3». When a document has several kinds of line, the kind stands before the
  number: "Work line 3" «بند الأعمال 3», "Material line 3". It is the label of the line's entity.
- **A number may change with the next edit.** So links and other records name a line by its Id (§9).

**A tab may leave the column out** (`[numbers]="false"`), such as the expected payments of a contract. Messages and the
form of the line still give the number.

### 6.4 Empty lines

A line that the user added and never filled should not stop a Save. So the page drops it.

- **A line added by hand is empty** when it holds no more than it started with (§6.2).
- **Lines that were proposed, copied, pasted or brought by a link** are not empty, also when nobody touched them.
- **A saved line is empty** when the user changed it and left no more in it than a new line would start with.
- **A Save, alone or with closing, takes the empty lines out of the form** before it checks the cells, in one write that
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
- **An empty field may stand for another value.** An empty posting date, for example, means the document date. That is
  no proposal: the field stays empty, and its hint says "Empty: the document date."

**After a reload** of the browser the marks are there again. They are kept with the unsaved changes, and follow Undo
(`keep`, spec 0037 §P.6).

### 6.6 Lines made by Tellma

The server works out some lines itself at each Save. `generated` tells which lines of the collection these are.

- **Such a line** shows a lock beside its number, with the text "Made by Tellma". It cannot be changed or removed, is
  never empty and is not copied.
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
- **The numbers run on** from tab to tab, because a collection is counted once. With lines 1 to 3 under travel, work
  begins with line 4. Save sends the tabs in their order.

## 7. Tabs and places

Lines, files and everything else that needs room of its own stand in one card of tabs. The type brings its lines,
modules and distributions add tabs of their own, and the frame brings Files, Discussion and History.

### 7.1 Order

1. The collections of lines, in the order of the layout, each with the number of its lines or the figure of `count`,
   such as the number of papers.
2. The tabs that modules and distributions add (§7.3), by their `order`.
3. Files, with their number.
4. Discussion, with the number of comments (`tm-discussion`, spec 0040 §9).
5. History, for a tracked type (`tm-history-panel`, spec 0039 §8.3).

- **A new document** has the tabs of lines, the tab Files, and the added tabs that state `create` (spec 0037 §P.1).
  The other tabs join after the first Save.
- **A tab is built when it is first shown.** Its label and its number stand there from the start.
- **A tab with an error** has a red dot, and ", has errors" in its name.
- **Lines inside lines.** A `tm-document-lines` that a layout writes inside another one has no tab of its own. It stands
  under the totals of the outer one. An address (`?child=`, §9), `goTo` and the dot of an error in its collection lead
  to the tab of the outer one.
- **Discussion** works in every state.

### 7.2 How a place is filled

A *place* is a named spot of the page. A module or a distribution fills it with something of its own, on one type, on
several, or on all types with a certain ability. The ledger, for example, shows the entries of each type that posts any:

```ts
const posts = (type: TmEntityMetadata) => type.extras.includes('draft-entries');
tmFeature({ key: 'gl', places: [
  { place: 'tabs', on: posts, id: 'entries', order: 10, labelKey: 'Gl_Document_Entries',
    load: () => import('./entries-tab') },  // reads injectTmDetails() and injectTmDocument()
  { place: 'cancel.note', on: posts, id: 'entries', textKey: 'Gl_Document_CancelNote' },  // "Its entries are reversed."
] })
```

- **How fills are declared, ordered, replaced and loaded:** spec 0037 §P.1. In the sample `on` is a condition on the
  client metadata of the type (`TmEntityMetadata`, spec 0029 §2.2).
- **A tab that fails to load** says so, with Try again.
- **A condition on the document,** such as its state, is up to the component, which then shows nothing.

### 7.3 The places of a document page

Every type of document has these places. The frame brings them, so no layout has to name them:

| Place | Takes | Where |
|---|---|---|
| `header.end` | fields | after the last field of the header card |
| `cards` | a card | between header card and tabs |
| `tabs` | a tab, also a `tm-document-lines` | before Files |
| `aside` | a card | at the end of the aside |
| `cancel.note` | a sentence, by its `textKey` | in the window of Cancel (§4.4) |
| `works`, the `key` of any tab of lines | columns, with `after` | in that grid |

**Lines in an added tab.** The fill gives the tab its `id`, its label and its `collection` (spec 0037 §P.1). So a
`tm-document-lines` inside it draws only its fields and its grid with the totals, and makes no tab of its own.

### 7.4 Files

The tab shows name, size, caption, who added each file and when (spec 0041 §8.1). It is `tm-child-files` (spec 0031
§6.5). What the user may do depends on the state:

| The document is | On the page |
|---|---|
| Editable, in edit mode | "Add files", drag and drop, captions, and Remove on each file |
| Open, a file of the last closed version is removed | the file stays, struck through: "Removed. Gone when you close the document." with Keep it |
| Open, limit `KeepFiles` or `FilesOnly` | Remove and the caption are disabled on files of the last closed version, with the reason of the limit |
| Closed, canceled, or in view mode | files to open and download |

- **The number on the tab** leaves removed files out.
- **The limit of 100 files** counts removed files too (spec 0041 §3.1). Once it is reached, "Add files" is disabled:
  "A document holds 100 files at most."
- **With no file** the tab says "No files yet", and with `expectsPaper` "Add the paper you received."

## 8. Versions and unsaved work

Two people may have the same document on their screens. Nobody may unknowingly close or overwrite what somebody else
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
    A->>S: Close, with the first version
    S-->>A: refused, Farah saved since
    A->>S: Reload
    S-->>A: 12 hours, second version
    A->>S: Close, with the second version
    S-->>A: closed
```

What the page says depends on what the user pressed:

| Somebody saved since, and the user presses | The page |
|---|---|
| Save | the window of spec 0031 §9.1: who and when; Reload theirs, or Overwrite |
| Close, Open, Discard or Cancel | "Sara Ahmed saved a newer version 2 minutes ago. Reload to see it, then try again.", with Reload; there is no Overwrite |
| Save and close document | the same, then "Your changes are not saved.", with Keep editing beside Reload. A plain Save afterwards offers Reload or Overwrite |

**The user's own save** in another window reads "You saved a newer version in another window 2 minutes ago." at Close,
Open, Discard and Cancel. Save has the words of spec 0031 §9.1.

**After an Overwrite** the page shows the document as the server saved it (spec 0041 §5.5). A line that somebody had
deleted is back, and a file that somebody had added is still there.

**A document that was closed or canceled since** answers Overwrite with `Document.NotEditable`.

- The page reads who did it (`ModifiedBy`), and a window says "Sara Ahmed closed SV-0817 at 10:05. Your changes can't be
  saved.", with Reload and "New document with my changes".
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
| `/42/site-visits/5012?child=Works:8812` | the tab that holds the line of `Works` with the Id 8812, scrolled to it; the line flashes once |
| `/42/site-visits/5012?tab=discussion` | the document at that tab: `discussion`, `history`, `files`, the `id` of an added tab or the `key` of lines |
| `/42/documents/5012` | the typed page, by redirect (spec 0037 §C.6); `child` and `tab` are kept |
| `/42/documents`, `…?tab=unfinished&f.Type=in:acme.SiteVisit,…` | the list across types (§10.2), whole or filtered |

- **The address of a line** is the one that the platform has for a row of any record (spec 0031 §14): the collection, a
  colon and the `Id` of the line. When one collection fills several tabs (§6.7), the page opens the tab that holds the
  line.
- **`tmDocumentUrl(urls, type, id, { line: { type: 'acme.SiteVisitWork', id: 8812 } })`** builds this address. It takes
  the name of the line's entity, and writes the collection that holds such lines.
- **Other records keep the `Id`** of a line, never its number, because the number changes with the order (spec 0041
  §8.2).
- **`child` and `tab`** leave the address once the page has followed them.
- **When the line is gone,** the strip says "That line no longer exists." (spec 0031 §14).

## 10. Lists

Each type has its own list, and one list shows the documents of all types. From the list of a type many documents can
be closed or canceled in one step.

### 10.1 The list of one type

`tmDocument` gives the search page of spec 0030 these parts:

| Part | Value |
|---|---|
| Columns | Number (a link), State (the chips of §3.2 without Final), Date, then those of the type |
| Order | newest document date first, then the highest number (spec 0041 §3.1) |
| Tabs | All, Drafts, Open for changes, then those of the type. They show no counts. |
| Filters | any column; State offers Draft, Open for changes, Closed, Canceled |
| Tile | Number, one State chip, `topEnd`, `subtitle` |
| Selection | Close documents, Cancel documents…, Assign…, Print, Export, and the actions of the type |
| Empty | "No drafts" and "Nothing is open for changes" on their tabs |

- **An open document** has the stored state `Draft` too, and `PostedAt` tells it from a draft. So the tabs and the
  filter State write these conditions:

  | Tab | Choice in the filter State | Condition |
  |---|---|---|
  | Drafts | Draft | `State = 'Draft' and PostedAt is null` |
  | Open for changes | Open for changes | `State = 'Draft' and PostedAt is not null` |
  | — | Closed | `State = 'Closed'` |
  | — | Canceled | `State = 'Canceled'` |
  | Unfinished (§10.2) | — | `State = 'Draft'` |

- **Several choices** in the filter State are joined with `or`. In the address Open for changes is `Open`:
  `f.State=in:Draft,Open`.
- **In an export** the column State has the same four words, because the server reads `PostedAt` beside it.
- **A column whose value stands in the lines,** such as the sale of a delivery, states `filterIn` (spec 0037 §B.3). Its
  filter then finds a document by any of its lines.
- **On a tile** a `topEnd` other than the date moves the date after the subtitle.
- **Assign…** covers drafts and open documents (§4.6). Others in the selection are named and left out, as in §10.3:
  "SV-0790 is closed, so it can't be assigned."
- **There is no Delete,** and no Import unless the type adds it (spec 0041 §3.1).
- **The selection keeps the version** that a row had when it was checked (spec 0037 §H.2).

### 10.2 The list across types

`/42/documents` lists `core.Document`, so documents of all types stand in one list. It has Export, but no New, and
closes no documents.

- **Columns:** Type, Number, State, Date. **Tabs:** All, Drafts, Open for changes, Unfinished. **Order:** newest
  first.
- **Type** shows the type's name. Its filter is a list of the types that the user may read (spec 0037 §C.6).
- **State** has the filter of §10.1, and the same four words in an export.
- **A row** opens the page of its own type, without the pager.
- **Empty,** below "Nothing here yet" (spec 0030 §5.3): "A document appears here as soon as someone saves it on the
  page of its type." Unfinished says "Nothing is unfinished", the other two tabs as in §10.1.
- **In the launcher** it is found by search, as "All documents". A distribution gives it a section with
  `tmEntity('core.Document', { section, order })`.

### 10.3 Close many

Farah selects 12 visits and presses Close documents. The server closes all of them or none. It may come back with
changed documents, questions or problems, and each time she may go on without the documents concerned:

```mermaid
flowchart LR
    A["Window: close<br/>12 site visits?"] --> S{"What does the<br/>server answer?"}
    S -->|"some have changed"| D["window names each,<br/>with who and when"]
    D -->|"sent again"| S
    S -->|"asks"| E["window with<br/>all questions"]
    E -->|"sent again"| S
    S -->|"refused"| F["window with the<br/>problems, by document"]
    F -->|"sent again"| S
    S -->|"done"| G["All are closed"]
```

1. **Ask.** "Close 12 site visits? All are closed together, or none." Back · **Close documents**.
   - **What cannot be closed** is left out from the start. The page reads number, state, `PostedAt` and creator of the
     selected documents with one query. The window names each one left out: "SV-0790 is already closed.", "SV-0791 is
     canceled." The title counts the others.
   - **With nothing left,** the title is "Nothing here can be closed", and there is only Back.
   - **Without the right `Post`** the item "Close documents" is disabled, with the reason of §4.2.
2. **Changed by others.** The request carries the version of each row. When somebody saved one of them since,
   nothing is closed, and the window names each:

   ```text
   2 site visits changed since you opened this list
     SV-0818   Omar Haddad   5 minutes ago
     SV-0821   Sara Ahmed    1 minute ago
   [Back]  [Leave these out]  [Continue anyway]
   ```

   Continue anyway sends the versions just learned. Leave these out sends the other 10. A further change asks again.
3. **Questions** of all documents stand in the window of §5.3, each under the number of its document and with its own
   answer. The window also offers Leave these out.
4. **Refusals.** "None was closed. 1 of 12 has problems." Below, under each number, stand its grouped problems. The
   number links to the document in a new tab. "Close without SV-0818", or "Close without these 2", sends the others, all
   or none.
   - **For a missing permission** the window reads "None was closed. Your permission does not cover all of these
     documents." The filter of the right `Post` may leave out some of them, and the server does not say which.
5. **Closed.** The window goes, the list reads again, the selection clears, and a message says "Closed: 12 site
   visits".

**When an answer leads on to a further document** (§5.3), a window takes the place of the message, titled "Closed: 12
site visits". It has the links that the answers left, and Done.

**Limits of a run.** A *run* is everything from the first window to the result, with all its questions.

- **Leaving documents out** later starts a new run, without the confirmations given before. It is not offered when no
  other document is left.
- **A run ends** at the fifth answer that asks (spec 0031 §9.3): "These documents keep changing. None was closed."
- **More than 100** rows disable the item: "Select at most 100 documents."
- **An answer lost on the way** says "We couldn't confirm whether these were closed." and reads the list again.

### 10.4 Cancel many

Canceling works from the list as closing does (§10.3), with these differences:

- **One action for all.** The page runs `cancel-draft` when the user has `Save` and created all the documents, and none
  was ever closed. For any other selection it runs `cancel`. A user without the right `Post` has only `cancel-draft`,
  and the page leaves out what that does not admit.
- **Named and left out** from the start is "SV-0791 is already canceled." Without `Post` so are "SV-0755 is not a draft
  of yours." and "SV-0817 was closed before." With nothing left, the title is "Nothing here can be canceled".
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
| `Mod+Enter` | Close document, or Save and close document |
| `Alt+PageUp`, `Alt+PageDown` | the previous and next document of the list |
| `Escape` | closes a window, as its button Back, Keep or Cancel does |

- **A control that uses a key keeps it.** `Mod+Enter` in a cell that is being edited commits the cell, and in the
  discussion it sends the comment. The next press closes the document.
- **The focus** after an action goes:
  - after closing, Discard and Cancel, to the first button of the new bar;
  - after Open, to the first field, and after Add a file to the button "Add files";
  - after a dismissed window, to the button or menu it came from;
  - after a window that filled in the form (§5.3), to Save.
- **One polite region** announces each result: "Saved as SV-0817", "SV-0817 closed" «أُقفل SV-0817», "Changes
  discarded".
- **"Before closing"** is a list in a region of that name. An item's button reads "Hours is missing, line 2. Go
  to it."
- **Windows** are `alertdialog`s. The focus starts in the reason, else on the button that changes nothing.
- **Arabic** mirrors the page. Codes and line numbers stay left to right, in a `<bdi>`. Lists of lines read
  "البنود 2 و5–9".

**Arabic words of the page**

| English | Arabic |
|---|---|
| Close document · Save and close document | إقفال المستند · حفظ وإقفال المستند |
| Open for changes (the button) | فتح للتعديل |
| Discard changes… · Cancel document… | تجاهل التعديلات… · إلغاء المستند… |
| Before closing | قبل الإقفال |
| Nothing is missing. Ready to close. | لا ينقص شيء. جاهز للإقفال. |
| Closed by (audit info) | أُقفل بواسطة |

**A person in an Arabic sentence.** The verb follows the gender of the person (spec 0037 Part W). The texts of the frame
speak of «المستند», which is masculine, so they need no gender of the document. Labels such as "Closed by" stay neutral.

| Text | A woman | A man | Gender not known |
|---|---|---|---|
| Open for changes, by … (§3.3) | فتحته سارة أحمد | فتحه عمر حداد | فُتح بواسطة عمر حداد |
| Canceled by … (§3.3) | ألغته سارة أحمد | ألغاه عمر حداد | أُلغي بواسطة عمر حداد |
| forward it to …, who opened it (§4.2) | إحالته إلى سارة أحمد التي فتحته | إحالته إلى عمر حداد الذي فتحه | إحالته إلى من فتحه: عمر حداد |
| … saved a newer version (§8) | حفظت سارة أحمد نسخة أحدث | حفظ عمر حداد نسخة أحدث | حُفظت نسخة أحدث بواسطة عمر حداد |
| … closed SV-0817 (§8) | أقفلت سارة أحمد SV-0817 | أقفل عمر حداد SV-0817 | أُقفل SV-0817 بواسطة عمر حداد |

## 12. Performance

A document of 500 lines should feel as quick as a short one. The figures are measured with 500 lines of 12 columns, on
the client and with the throttling of spec 0024 §12.

| Step | Round trips | Target, 95th percentile |
|---|---|---|
| Open from the list: header and first 30 lines, after the answer | 1 | 300 ms |
| Edit is pressed, and the first field has the focus | 0 | 100 ms |
| A key is pressed in a cell, and the cell shows it | 0 | 50 ms |
| A cell is committed, and the totals follow | 0 | 50 ms |
| The date or a choice changes, and the fields follow | 0 | 100 ms |
| 500 × 6 cells are pasted, without lookups | 0 | 1 s |
| Save is pressed, and the request leaves | 1 | 150 ms |
| The answer has arrived, and the page is in view mode | 0 | 400 ms |
| The first window of Close or Cancel many shows, for 100 documents | 1 | 300 ms |

- **The payload** of 500 lines is about 180 KB, 25 KB compressed.
- **Budget `documentRoute`** (spec 0037 Part N): the details route plus `@tellma/core/documents` and the largest
  layout of a document, at most 110 KB. About 6 KB of it is for the layout and what it loads from its module.

## 13. Checks and telemetry

Mistakes in a layout show while it is being written, not when a user opens the page.

**In development,** and so in the suite of §14, the page throws when:

- a layout has no `tm-document-page` or no field `DocumentDate`;
- `narrow` names something that is neither a property of the line nor the `key` of a worked-out column of the tab;
- two tabs have the same `key`;
- a collection holds a line and nothing on the page shows that collection.

**Page context** (spec 0026 §9.3) has the kind `details`. Its `state.document` holds state, limit and number of
missing pieces.

**Events** have closed properties:

- `tm.document.action { action, from, mode: page | list, outcome: ok | refused | no-permission | conflict | declined |
  busy | error }`;
- `tm.document.questions { warnings: 0 | 1 | 2+, questions: 0 | 1 | 2+, choice: continue | back }`.

## 14. Testing

One suite tests every document type. The frame has tests of its own, and whole stories run in a browser on Acme.

**`tmDocumentPageSuite`** runs for each document type of a distribution, from the metadata and the layout:

- the bar and the menu of §4.1 in the six situations, with and without each right, and none of the actions that
  §4.1 leaves out;
- `Post` without `Save` opens and stays in view mode, and each press opens one window at most;
- `Save` without `Post`, on a draft and on an open document: Close document and Cancel document… are enabled and lead to
  the window with Forward…; on a closed document both Open for changes and Cancel document… are disabled;
- every action that §4.1 keeps from an assistant, invoked by one on the page, in the window, and on the list after
  `search.select`: refused, and nothing is sent;
- each needed path, a reference too, has a control that `goTo` reaches;
- each hidden path is absent at its dates and under its choices, and present when it holds a value;
- `KeepFiles` and `FilesOnly`: what stays editable, the chip, the texts, and a file added under each;
- the added tabs, one of them failing to load, and each place of §7.3 filled;
- with `print`: the four states of §4.6, a mixed selection, and a document opened after the list was read;
- axe in each mode, in English and Arabic, light and dark, at 390 and 1200 px.

**Unit and harness: fields and lines**

- **Overrides.** Acme replaces columns, tabs and one action of a module's document, once with `tmEntity` and once in a
  lazy part with `tmDocument`. The common parts stay.
- **Values above the lines.** The technician of the header changes, and so does a field above the grid of a tab: no line
  changes. A new line starts with what `defaults` returns, and with `repeat: true` with the value of the line above.
- **Empty lines.** Of three new lines the second has only the technician of the first. Payload and page have two, and
  an error at `works[1].hours` stands on the second, which was the third.
- **Lines that are not empty.** Three untouched proposed lines are saved, and so are four copied ones. A saved line
  that nobody touched stays.
- **Proposals.** A stored mark outlives Save and lets a proposal replace the value. Any other mark ends there. A typed
  value stays, also after a reload. The reason shows on a field and on a cell.
- **Lines made by Tellma** are not changed, removed or copied.
- **New lines.** The insert keys, a paste and Copy line in the middle add there, the numbers after them change, the
  payload has the order of the page, and Undo takes back each.
- **An item of "Before closing"** at line 2 stays with its line when a line is inserted above, and names line 3.
- **A tab without numbers:** `goTo`, and the title of the form.
- **Inputs of a tab:** `count`, `add` and `emptyKey`, each given and left out.
- **Two tabs of one collection:** a new line in each, a line that neither takes, one that changes its tab, the counts,
  the numbers that run on, and `goTo`.
- **Lines and fields inside a component** work as plain ones do.
- **A date from 31 December 2026 to 1 January 2027** brings the permit number with its star. Back again it is
  gone, or stays with the hint when it holds a value.
- **A choice from one value to another** empties and hides the fields of the first, and brings the fields and tabs of
  the second. A stored value in a field that the choice hides shows with its hint. A `when` for a field wins over
  `hidden`, and the later of two `when`s over the earlier.
- **A cell with a window:** an error inside shows on the cell, and the item opens the window at it.

**Unit and harness: the form of a line**

- **At 390 px** "New line" is a button for screen readers too, and is absent with `add: false`. A line is added and
  typed, Next goes on to another new one, and then Cancel is pressed. What stays and what is taken back follows §3.4. An
  error and `goTo` open the form at the field.
- **At 1200 px** it opens from the menu, and by `goTo` for a field without a column.
- **The two lines of text,** with `narrow` and without it. One `narrow` names a property without a column and the `key`
  of a worked-out column, and both show. With a name that is neither, the page throws. A line without hours reads
  "Hours?" on a draft, and not on a closed document. A pair without its price reads "40 BOX × Price?", and a line
  without its item the text of `noneKey`.
- **The title** of the third of five lines, also when they stand in two tabs.

**Unit and harness: messages and windows**

- **Grouping.** `Document.FieldMissing` on lines 2, 5, 6, 7, 8 and 9 is one item "(lines 2, 5–9)". The second
  click goes to line 5.
- **The strip.** Each message of §3.3 gives way to the one before it, also within 4. Message 5 shows for triangles
  alone, and for triangles with a circle. Message 6 names who opened the document, as the extra `document` says.
- **Questions.** The button and the texts of §5.3, for one question, for a plain warning and for both.
- **A problem that the user can solve** (§5.2), on the page and from a list: the window opens, and the closing goes on
  with its answer. A user without `Save` reads the refusal in the strip.
- **Answers that lead further** (§5.3):
  - one fills in the form, from view mode and from edit mode, and offers no such button in a list;
  - two leave two links, in the strip of the page and in the window of a list.
- **Forwarding** (§4.2):
  - for a user without the right nothing is sent, and with a filter that leaves the document out the window follows the
    answer 403;
  - the text for a document that somebody else opened, that the user opened, and that was never closed;
  - Forward… opens Assign… with the person filled in. From edit mode it saves first, and a refused Save does not open
    Assign…;
  - a `save-and/close` whose 403 names `Save` shows the platform's dialog and no Forward…. Nothing is saved, and edit
    mode keeps what was typed;
  - a `cancel-draft` whose 403 names `Save` opens the window with Forward….
- **The list "Before closing":**
  - each row of the table of §5.1;
  - a refused closing fills the list, also of a new document, and the card does not say "Ready to close";
  - a user with neither `Save` nor `Post` causes no request, leaving the page ends the request, and Try again repeats
    one that failed;
  - the assistant's line shows until a person saves the draft.
- **Cancel:**
  - the action sent: `cancel-draft` for the user's own draft that was never closed, and `cancel` for one that was closed
    before, for a colleague's draft and for a closed document;
  - a document that a rule keeps from being canceled;
  - a blank reason, and one of 501 characters;
  - a refusal keeps the reason typed;
  - the button reads "Cancel document" with one question and no warning, and "Cancel anyway" with a warning.
- **Save and close document:**
  - 422 keeps every value and edit mode;
  - 409 with a warning and a question shows one window, and sends key and answer together;
  - a changed figure asks again, marked;
  - each of the three answers of §4.3 by which the server gives up opens the dialog, and Try again sends the same
    request;
  - a lost answer, of one document and of many.

**Unit and harness: copies, files, links**

- **Copy** of a closed visit of 2026 on 4 January 2027 has no number and no files, and the date 4 January.
- **Copy of other types.** A property and a collection with `[NotCopied]` stay empty, unless the type's `clone` fills
  them. A copy on a type that is retired today starts without a date.
- **Assign…** is absent on a closed and on a canceled document. After closing, canceling and discarding, the card
  "Assigned to" is gone.
- **Files:** one is removed and then kept, and the count follows.
- **Links:** a line on the second tab, also after it was moved, a line that is gone, `child` after the redirect, "Show
  all" of a `tm-document-list`, and no list without the right.

**End to end on Acme** (Playwright, 390, 768, 992 and 1440 px, `en` and `ar`)

- **By keyboard alone,** a visit goes from New to closed, open for changes, corrected, closed again and canceled.
- **Two people.** Sara opens a visit and assigns it to Omar, who has only `Save`. He edits it, is refused, and forwards
  it to her. She closes it.
- **Two browsers.**
  - A saves 10 hours, B has the page open, A saves 12, B closes and is told. B reloads, sees 12 and closes.
  - A deletes a line and adds a file. B, with changes typed, presses Save and close document, keeps editing, then
    overwrites. The line comes back, and the file is still there.
  - The same with two windows of one user.
- **Closed in the meantime.** After an Overwrite the window shows, then the strip with Save off. Changes that come
  back after a reload show the strip alone. From each, the new document holds the values typed.
- **Close many.** Of 12 visits two were changed by others. One of these two was selected on another page of the list.
  - Each of the three buttons is pressed.
  - One of 12 is refused, and the others are closed without it.
  - A fifth question ends the run, and 101 rows disable the item.
- **What is left out.** The selection holds a draft of each of two users, a closed, an open and a canceled document.
  It is closed, assigned, and canceled with and without the right `Post`.
- **The first window** for 100 documents of 500 lines costs one query, which reads no lines.
- **The filter State,** in the list of one type and across types. Draft does not find an open document. Open for changes
  finds nothing else. Both together find what the tab Unfinished shows.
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
| 2 | Closing offers no Overwrite, alone or with a Save. | Closing is a promise about what the user saw. |

## Review flags

1. An open document prints its last closed version, not the changes in progress (§4.6).
2. `Mod+Enter` closes the document without a further question when there is nothing to confirm (§11).
3. After a refusal the user may close the rest of a selection without the refused ones (§10.3).
4. In edit mode, Forward… saves the changes before it opens the window of Assign… (§4.2).
