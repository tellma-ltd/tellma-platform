# PC-FB74: fill down, and who a record's footer names (PC-F407, PC-F408; #150)

## Implementer notes

### PC-F407: a fill never clears cells because its source has no value yet

A cell whose text was refused, or is still being looked up, holds a cleared model value. Mod+D copied that and cleared the
cells below without a word. `TmGridClipboard.fillDown()` now writes nothing in that case and returns the cell that held the
fill back; the grid moves the focus there, announces the reason and shows it in the status bar, in both languages. The
question is asked only once a cell would be written, so a column with nothing to fill refuses nothing. A cell that is truly
blank is still copied. Mod+D is the only way to fill: there is no handle and no menu item.

### PC-F408: the audit footer names a user by the rule a save conflict does

`DetailsProjections` keeps the root's `CreatedBy` and `ModifiedBy` apart from the rest of the select.
`TargetReads.ModifiersToName` is now the one rule for both answers: a caller whose read of `core.User` is unrestricted and
whose session meets its bar is named everyone, in the row's own select, as before. Anyone else gets the ids, and two grouped
reads in the same round trip, filtered `CreatedById = me()` and `ModifiedById = me()`, name the caller where it is them.
The client needed no change: it already shows "#7" for a user it holds no name for, with no link.

**The exception.** An entity that lists `CreatedBy` in its own `[DetailsExpand]` still names its creator to everyone who may
read it. `SupportRequest`, `Import` and `Export` already did, since who sent or ran one is part of what it says; they now
list `ModifiedBy` too, so nothing of theirs changes.

### Items 2 and 4 of the issue: the specs

- Item 2 (a duplicate and a missing row are errors, not conflicts): already said by 0018 at `Unique` and `Entity.NotFound`.
- Item 4: 0031 §3.4 now says that Cancel asks while a picked file is still uploading too.
- 0004 §9.3 (fill down), 0015 §5.3 and 0031 §6.8 say the rest.

### Deviations and what stays as it was

1. A list or a report that asks for `CreatedBy.Name` still shows it: 0015 lets a query read a reference's display columns,
   and the issue is about the footer.
2. A caller whose read of users is filtered is named nobody but themself, though the filter may admit the user. The conflict
   has the same rule, for the same reason: it would take a query. The page then asks for the names itself, under the filter.
3. An entity outside the platform that lists `CreatedBy` in `[DetailsExpand]` names it to everyone. The attribute says so.

### Examine hardest

- Can another path of a details read still carry the name: a child collection, an expansion of the entity's own, a save's
  read-back, an action's result, a cached list, a realtime refresh?
- The plan is cached per stack and schema, and the caller's rule applied after it: is anything of one caller kept for another?
- A recomposed read (moved permissions) must choose the select again.

## Spec sentences to change

None left: this commit edits 0004, 0015 and 0031 itself.

## Review 1

### Findings

0 blocking, 1 major, 3 minor. Read only: nothing was built or run. The two generated reports
`client/api/locale-ar.strings.api.md` and `client/api/module-gl.centers.api.md` were left out.

**R1-1 (major): every ordinary member gets "#7" as a link, to a page they cannot open.**
`client/projects/core/tellma-core/entity/src/tm-value.ts:461` makes the link from
`permissions.allows(entity, 'details')`, which asks only whether `core.User` Read is among the caller's grants. It always is:
`src/core/Tellma.Core/Users/UserAccessCriteria.cs` gives every member a Read filtered to their own row (`Id = me()`), and
`MeEnvelope.Compose` (`src/core/Tellma.Core/Users/MeEnvelope.cs:156`) lists every allowed decision, filtered ones included.
Scenario: a member with no role on users opens a role's page that user 7 created. The server sends the id alone. The client
also takes `users/query` as allowed (`#askable`, `tm-display-names.ts`), so it first asks for the name in the background,
gets no row, and then shows "#7" linked to `users/7`, which answers "not found". Before this commit that link at least
carried the name. The notes ("with no link", "The client needed no change") and `docs/specs/0031-details-page.md:859`
("shows by id, "#7", with no link") are therefore wrong for the very caller item 3 of the issue is about.
This is from reading; a browser run as a member without a role on users settles it.
Fix: give no link to a related row the server did not return (the held `MISSING` mark), or to a user other than the caller
when the read is `filtered` and no row is held. `tm-value` is shared by lists, so check its size budgets. Then correct
0031 §6.8 for a filter that does admit the user: the page fetches and shows the name.

**R1-2 (minor): no test covers the footer without a name.**
`client/projects/core/tellma-core/details/src/tm-details-kit.spec.ts:826` only renders the audit card with both users
related, and the commit adds no client test. The approved brief asks for "the page's footer with and without a name". A
change that left the cell blank, or linked it, would pass.
Fix: render the card with no related user, once under the own-row read every member holds (expect "#1" and no link) and once with the
caller's own row alone (their name, and the other user's id).

**R1-3 (minor): three entities still name their last modifier to everyone, for no reader.**
`src/core/Tellma.Core.Abstractions/Support/SupportRequest.cs:40`, `Excel/Export.cs:32` and `Excel/Import.cs:35` list
`ModifiedBy` beside `CreatedBy`. The exemption, in 0015 §5.3 and in the ruling (D-615), is that who sent or ran one is part
of what it says. That is the creator; who last changed the row is what item 3 of the issue hides. None of the three pages
has an audit card, and each shows `CreatedBy` only, so the name reaches the client in `related` and nothing shows it.
Fix: drop `ModifiedBy` from the three attributes, with the stack golden and any generated description that lists the
expansion. If it stays, say why in the notes and in 0015.

**R1-4 (minor): the rule is tested on a plain read alone.**
`DetailsOperationTests.cs:125` and `DetailsPipelineTests.cs:125` both call `GetByIdAsync`. By reading, a save's
read-back, an action's result and their re-reads after a proven commit all go through `DetailsPlanner.Compose` with the
batch's connected user, and a recomposition composes afresh, so they are right today. But no test would fail if the choice
moved out of the compose callback, or if one of those paths composed its own projection.
Fix: one integration case where a caller without a read of users saves a row another user created and gets their own name
as the modifier and only the id of the creator; and one unit case where the first set reads users and the recomposed one
does not, asserting the second batch's select.

**Checked, nothing found**
- The cached `DetailsProjection` is a record and the planner copies it with `with`, so nothing of one caller is kept. The
  decision comes from `user.Access`, the set the statement is composed for.
- A cacheable list carries no related entities; with extras it runs the same plan.
- The own-name reads are restricted to the visible or saved ids, and give a name only where the caller is that user.
- The fill: every column is examined before anything is written, so one bad source leaves no write and no undo step.
  Readonly targets, the placeholder, a source above the first row and a tree's collapsed rows are skipped as before. A blank
  source is still copied. Collapsing to one cell announces no selection, so the notice is not spoken over, and the status
  bar shows it outside its live block, so it is spoken once.
- 0004 §9.3 and 0015 §5.3 match the code. 0031 §6.8 does not (R1-1).

### Responses

All four applied.

- **R1-1:** `tm-value` gives no link to a row of an entity the user reads only in part until its name is known. Someone who
  reads every row keeps the link at once. 0031 §6.8 says so, and what happens when a filter admits the user.
- **R1-2:** a kit test with one user named and one not; two `tm-value` tests, one under the own-row read every member holds.
- **R1-3:** `ModifiedBy` dropped from the three attributes and from 0015 §5.3; two stack goldens moved.
- **R1-4:** a save's read-back in `SavePersistTests`, and a recomposition that lost the read of users in `DetailsOperationTests`.

**From the early joint CI (51715635447):** a page whose footer has an unnamed user asks for them once, in the background
(`users/query`), since a filter might admit them. For most members the answer is empty. `entities-load.spec.ts` now expects that
read. Leaving it out would need the server to answer under the caller's filter in the page's own round trip; that is a follow-up.

**The client's own simplifications, for bytes:** `tm-client-cache.ts` settles a deleted database with one handler for its three
events, and the grid's cleared copy reads its signals in one `untracked`. Neither changes what they do.
