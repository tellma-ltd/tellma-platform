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

### Responses
