# PC-HT03: Human testing round 3

## Implementer notes

The owner's human-testing fixes, branch pc/human-testing-03 at bf8b8d68 (batches 1 to 8). The rulings and the
spec departures are 74 numbered items in the round 3 change log; the spec round (PC-SPECS) carries them.

## Review 1
### Findings

Review 1, by reading `origin/platform-core...pc/PC-HT03` at 1830a5193; nothing was built or run. Blocking: 0.
Major: 2. Minor: 5. `T` is `client/projects/core/tellma-core`.

**Major**

**R1-1. The status column moves the grid's active cell and open editor to the neighbouring column (item 42).**
`T/admin/src/roles/tm-role-permissions.ts:292`, `:655`.
- Cause: `@if (marked())` adds or removes the column at index 0. The grid keeps its active cell, its ranges and its
  edit session by column index (`tellma-core-ui/grid-engine/tm-grid-selection.ts:125` "Columns have no reconcile of
  their own", `tm-grid-edit-state.ts:191` `columnAt(session.cell.col)`), and `reconcile()` in `tm-grid-engine.ts`
  relocates rows only.
- Failure 1, the column appears: in edit mode with no row marked, press Delete on a row's Action. The write marks the
  cell dirty, its required error shows, and the status column is drawn. The active index 1 is now Resource, so the
  next typing or Enter edits Resource instead of Action.
- Failure 2, the column goes: with one stored permission that grants nothing, pick a valid Action on that row. The
  last mark goes and the active index 2 is now Filter, so the next keys write a filter.
- An editor open while the flag flips would commit into the neighbouring column too. On a permissions editor that is
  a wrong grant.
- Fix: when the grid's column set changes, relocate the active cell, the ranges and the session by column key (cancel
  a session whose column has gone). Or keep the column registered at all times and draw it at zero width.
- Tests: `tm-role-details.spec.ts` checks the headers only, and the e2e flows now find each cell by its column, which
  hides the shift. Add one test per direction that checks which column is active after the flip and where the next key
  writes.

**R1-2. On a phone the signature's edit buttons are cut off, so a signature cannot be replaced or removed (items 2, 27).**
`T/admin/src/users/tm-signature-field.ts` (`PAPER`, `[imageSize]`), `T/entity-editing/src/tm-value-editor.ts:249-259`.
- Cause: view mode caps the paper with `max-inline-size: 100%`. Edit mode does not: `tm-image` sets an inline
  `inline-size` of 480 px (`tellma-core-ui/image/tm-image.ts:265`), and only its wrapper has the cap. Replace, Adjust
  and Remove, and the crop bar's Done, sit at the box's inline end.
- Failure: at 390 px the box runs past the user page's Signature tab, whose panel is `overflow: clip`
  (`T/details/src/tm-details-card.ts`), and past My settings' card, whose `tm-card` is `overflow: hidden`. The buttons
  are outside the clip and cannot be scrolled to, in either direction. The editor was a 90 px square before, so this
  is a regression.
- My settings from 576 px: the field takes one of the card's two columns, at most 439 px wide, so the 480 px editor
  also overflows its cell there.
- Fix: let the box shrink with its aspect ratio (`max-inline-size: 100%` and an automatic block size in `tm-image`,
  with the crop maths reading the rendered size), or give the editor the container's width. Let the My settings field
  span the card.
- Tests: only view mode is measured. Add an edit-mode test at 390 px that the three buttons are inside the panel.

**Minor**

**R1-3. The toolbar's stand-in still shows the actions item 32 hides while the record loads.**
`T/details/src/tm-details-frame.ts` `promoted` and the `@defer` placeholder.
- Cause: `promoted` returns every action with `button: true` and ignores `visible`. Once `tm-details-actions` loads,
  `offered` drops those with a `visible` until the record lands (`T/details/src/tm-details-actions.ts:486-498`).
- Failure: from lg, on the first details page of a session, disabled Invite, Issue credentials and Preferences show
  until that chunk loads, then go, and some come back with the record. Retry and Cancel do the same on an outgoing
  email. This is the flash the ruling removes.
- Fix: leave out of `promoted` the actions whose declaration has a `visible`. Add a test that holds the chunk; the new
  test covers the loaded component only.

**R1-4. Edit drops focus when the page has no editable field registered (item 63).**
`T/details/src/tm-details-controller.ts:1074-1082`.
- Cause: `else if (editable.length > 0)` does nothing for an empty list. The ruling gives the title focus whenever no
  editable field is on screen.
- Failure: the settings page allows Edit when any category can be saved (`T/admin/src/settings/tm-settings-source.ts:272`),
  and only visited categories register fields. A user who may save Invoicing but only read General opens General and
  presses Edit. The Edit button goes, nothing takes focus, and a keyboard user restarts from the document's top.
- Fix: call `ɵfocusEdit()` whenever no shown editable field is found; quiet entries have already returned. Test it
  with that grant.

**R1-5. Reopening a stored window and pressing Enter changes `endsAt` (item 35).**
`T/admin/src/users/tm-membership-window.ts` `tmWindowDraft`, `tmWindowWrites`.
- Cause: a window that reopens as a duration writes a newly formatted end (`2026-12-01T12:00:00+03:00`). The server
  sends seven fraction digits and the stored offset (`2026-12-01T09:00:00.0000000+00:00`,
  `ScalarJsonConverters.cs` `DateTimeOffsetJsonConverter`), so the text always differs. `same()` in
  `T/details/src/tm-details-draft.ts:595` compares strings as text.
- Failure: opening the Period pane and committing with no change marks the user as changed, adds an undo step, and
  asks before leaving. Before, Custom wrote the stored text back. Both the TSDoc and the updated spec 0032 §4.1 say
  the window is written back unchanged.
- Fix: when neither the start nor the duration has changed, write the stored `endsAt`. Use the server's format in the
  test, which now uses strings already in the client's own format and so cannot fail.

**R1-6. The band's tab stop counts controls that are hidden.**
`T/src/app/tm-scroll-reach.ts` `TABBABLE`, `update`.
- Cause: `querySelector(TABBABLE)` matches controls in `display: none` or inert content, and the observer watches
  `childList` only, so hiding or showing content re-reads nothing. The settings page keeps each visited section in the
  band under `[hidden]` (`T/admin/src/settings/tm-settings-layout.ts`).
- Failure: in view mode, visit a section with a link or a long JSON value's Show all, then a section of text taller
  than the band. The hidden control counts, the band is no tab stop, and the keyboard cannot scroll it (WCAG 2.1.1),
  which is what this helper is for.
- Fix: count only controls that pass `checkVisibility()` and are not inside `[inert]`, and observe the `hidden` and
  `inert` attributes. Add a test with a hidden control.

**R1-7. Comments still describe the strip as an overlay, which item 69 ended.**
`T/details/src/tm-details-card.ts:83-84` ("so a notice over the band's top never covers the first labels"),
`T/details/src/tm-details-frame.ts:429` ("the status strip overlays the band's padding").
- They contradict `tm-details-frame.ts:512`, and the first gives a reason for the card's padding that no longer holds.
- Fix: reword both.

**For the owner, no change asked.** Item 35 gives the durations as "1 hour … 1 year". Item 3 and the code end at
1 week. The later item's wording looks like a slip.

**R1-8. The entity picker's input still picks its direction from its text (item 1; from the spec round).**
`client/projects/core/tellma-core-ui/entity-picker/tm-entity-picker.ts:227`.
- Item 1 gives text inputs the app's direction, names spec 0006, and excepts only `tm-number`. The picker keeps
  `dir="auto"`, and so does `tmSearch` (spec 0023).
- Fix: drop it from both, with their TSDoc and tests, and check every other text input the same way.

**R1-9. An e2e flow opens the user page's second tab by its position (CI run 50984378673).**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/language-errors.spec.ts:511`.
- Item 28 put Signature after Role memberships, so the flow opens Signature and looks for Sign-in's text. The product
  is right. Fix: choose the tab by its name.

### Responses

All fixed in the commit that adds these responses. The tests of R1-1 to R1-6 were seen failing first.

**R1-1: fixed**, in the grid.
- The engine follows a column set by the columns' ids: the active cell, every range, the origin of a Tab run and an
  open editor's session (`TmGridEngine.reconcileColumns`, over the same code that already followed the rows). An editor
  whose own column goes is cancelled, writes nothing and says so; the active cell then takes the nearest column left.
- The view draws a row's cells by column id, and the editing cell by the session's column id. Without that, the one
  render before the effect runs destroys an open editor. The read-only popup view is held by its column id too.
- A session the engine drops, with its row or its column, now also unmounts the editor and gives focus back to the
  active cell. Before, a removed row left focus on the document's body.
- Tests: 6 of the engine, 7 of the grid (typed text, an open popup, both directions, the column that goes), and one per
  direction on the role page, which checks the active column and where the next key writes.
- Ceilings held: grid 41.84 of 41.9 KB, grid-engine 15.01 of 15.04, core-ui 9.25 of 9.26. The bytes came from the
  shared code, one notice kind in place of two, and simpler timer clean-up.

**R1-2: fixed.**
- Where 480 px do not fit, the value editor's image narrows with its ratio, in view and in edit mode. The crop pane
  and the kept preview are now in percent of the drawn box, and a drag moves the picture with the pointer at any size.
  The fit sent to the server is a share of the picture, so the stored image is what it was.
- The signature field takes both columns of its card, so My settings shows the full 480 by 220.
- Tests: edit mode at 390 and 320 px, left to right and right to left, checks the crop bar and the three buttons;
  My settings' card at 700 and 320 px; the crop in a narrowed box. A new e2e flow, `signature-geometry.spec.ts`, picks,
  crops and reaches each button on both pages at 1280, 390 and 320 px, in English and Arabic.

**R1-3: fixed.** `promoted` leaves out an action whose declaration has a `visible`. The test holds the actions' chunk.

**R1-4: fixed.** The title takes focus whenever no shown field may be edited. Tested with the grant the finding names.

**R1-5: fixed.** The draft keeps the stored end, which is written as it is while the duration still ends there. Tested
with the server's seven-digit format, in the pure functions and through the page (the record stays unchanged). One side
effect: turning a duration into Custom now starts from the stored end, not from an empty field.

**R1-6: fixed.** Only a control that shows and is not inert counts, and the helper follows `hidden` and `inert`.

**R1-7: fixed.** Both comments reworded.

**R1-8: fixed.** `tm-entity-picker` and `tmSearch` take the app's direction. The same check found five more places with
a direction of their own, now without it: the launcher's own field and its sheet's, the support dialog's message, a
report's text parameter, and the report studio's per-language title, description, label and choice inputs (item 22).
- Kept: `tm-number` and `tm-time-field`, which hold digits, and the fields that are always left to right (a Guid, a
  choice's stored value, JSON, a schedule's expression).
- The specs' wording follows already: the spec round changed it (0002, 0005, 0006, 0023 and 0024).

**R1-9: fixed.** The flow picks Sign-in by its name in each language. No other flow, smoke or harness picks a tab of the
user page by position. Three flows still open the role page's Members tab by position (`admin-axe`, `admin-feedback`,
`admin-rtl-widths`); its order has not changed, so they are left as they are.

**Found on the way, fixed:** the Invite dialog's 422 test failed once in a loaded run. It waited for the alert's element,
whose live region takes its text just after; it now waits for the text.

**PC-F321, fixed here in its own commit** (platform-core's CI was red on it: `session-sign-out.spec.ts:488`, "signed out
elsewhere: the sign-out reaches every tab").
- Cause: `TmSessionFlows.expired` deletes the cookie, keeps the expiry and tells the tabs once its clean-up ends. A tab
  that saw the expiry first and heard the leader's sign-out during that clean-up kept the sign-out, and then the late
  expiry replaced it. After another user's sign-in, the late part also deleted the new user's cookie.
- Fix: that part does nothing once the tab is leaving. The clean-up's promise still settles, so Sign in in the
  session-ended dialog, which waits for it, works as before. The e2e flow is unchanged.
- Tests: `tm-session-flows.spec.ts`, a sign-out heard during the clean-up and another user's sign-in during it. Both
  failed first, the former with the end CI showed.
- Not changed: a tab that hears the same user's new sign-in during the clean-up reloads without leaving, so the late
  part could still delete the new cookie. The clean-up's sweep is held to a second, so a sign-in inside it is unlikely.

**Checks on the merged tree** (platform-core b8fbb6fb, with every fix above).
- Client build, lint, typecheck, `size:check`, `api:check`, the Acme client's lint and its Release budget build: green.
  searchRoute 121.67 of 122 KB, detailsRoute 93.90 of 94.5, corePrimaryFirstFrame 56.18 of 56.5. No ceiling moved, and
  no stored document's shape changed.
- Unit tests, before PC-F321's fix: core-ui 2900, locale-ar 13 and the tools' 624 passed. In core 7 of 5059, and in
  module-gl 1 of 12, timed out while other builds held the processor; their files passed when run again (179 and 12).
  With the fix, the session's 106 passed.
- Component kit in chromium, before the merge: 457 passed.
- Acme flows in chromium and chromium-ar, on a SQL Server container: `signature-geometry` (1280, 390 and 320 px) and
  `language-errors` passed. The signed-out-elsewhere flow passed 14 of 16 repeats; the last two never started, as the
  identity server's hourly limit of sign-in codes was used up.
- Some flows stalled before the step they test, while a new service worker's page waited for its chunks (the ledger's
  local cold-start watch): `support-axe`, `support`, `keyboard-support`, `search-page`, `path-picker-rtl` and
  `studio-overlay`. Each test that stalled also passed in another run, but `studio-overlay` only once in eleven.

### After the fixes

What changed after Review 1, by reading ef18bbf57 only; nothing was built or run. Blocking: 0. Major: 0. Minor: 3.
R1-1 to R1-9 hold in the code, with the two small gaps R1-11 and R1-12. **Safe to land.**

**R1-10, minor. The late expiry can still delete a new session's cookie, the same user's or another's (PC-F321).**
`T/src/session/tm-session-flows.ts:378-392`.
- Cause: the guard asks whether the tab heard that it must leave. The new cookie arrives before that: the sign-in's
  response sets it, and `session.started` goes out only once the new page has started the app. For the same user the
  tab never leaves at all: `received` calls `location.reload()`, and the late part can run before the page unloads.
- Failure: tabs A and B, the session over. B is reloaded and signs in through the identity server with no prompt.
  Meanwhile A comes into view, finds no cookie and starts its clean-up. B's new cookie lands inside it. A then deletes
  the cookie, and posts `session.expired`, which shows the session-ended dialog in B when it is the same user.
- In practice: reachable but rare. The sign-in has to land inside one clean-up, whose sweep is held to a second and
  whose `clearAll` follows with no limit. Drafts are kept and signing in again mends it. This is no reason to hold the
  landing.
- Smallest right fix: judge by the cookie, not by the message. At the start of `expired()`, keep the handle the cookie
  names, `const sh = tmParseProfileCookie(this.#host.cookies())?.sh`. In the late part, after the `#leaving` check, read
  the cookie again. When it names a session and its `sh` is not the kept one, skip the delete and the broadcast; still
  keep the expiry for the next start to report. Take the handle from the cookie, not from the tab's profile, which can
  be behind after a step-up in another tab. `#newer(sh)` alone is not enough: it answers `null` when there was no cookie
  at the start, which is the case above.
- `#signedOut` deletes the cookie after its own clean-up in the same way, and can take the same check.
- Tests to add: hold the clean-up, put a new cookie in the jar with no message sent, and expect no cookie write and no
  `session.expired`; once for the same user and once for another.

**R1-11, minor. The active cell can change row when the columns and the rows change in one render (from the R1-1 fix).**
`tellma-core-ui/grid-engine/tm-grid-engine.ts` `followCells`, called by `reconcileColumns`; the effect order in
`grid/internal/grid-core.ts` `setupEffects`.
- Cause: the column effect runs before the rows' one. Its `setActive` and `reclamp` clamp both axes, and the row count
  is already the new one. The row reconcile then reads the clamped row against the old order.
- Failure: a role's active cell is on row 5 of 6. A refresh brings rows 3 to 5 only, and the status column goes because
  a dropped row held the last mark. The column step clamps the active row from 5 to 2, and the row step follows old row
  2, which is gone, to its nearest survivor. The cell lands on old row 3, while the selection follows old row 5. F2
  and the arrows then start from a row that is not the selected one.
- Fix: in the column step change the column only, and leave the row's clamp to the row reconcile. Add an engine test
  that changes both before reconciling.

**R1-12, minor. A blocking overlay can leave the band or the main region as a tab stop (from the R1-6 fix).**
`T/src/app/tm-scroll-reach.ts:45`.
- Cause: `control.closest('[inert]')` also finds an ancestor of the region. `TmBusyOverlay` makes the body's children
  inert while it blocks. A change of content in that time counts no control and sets `tabindex="0"`. The overlay's end
  changes nothing inside the region, so nothing reads it again.
- Failure: an upload's ring leaves the band while Save waits under the overlay, and the write then fails. The band stays
  a tab stop, and takes focus on a click, until its content or size next changes. A save that succeeds redraws the band
  and so corrects it.
- Fix: count an inert ancestor only inside the region, such as
  `!region.contains(control.closest('[inert]'))`. Add a test with the region in an inert parent.

**Checked, with no finding**
- `#leaving` is set in three places. `changedUser` and `#signedOut` set it before they first wait, so the late part
  cannot fall between. `#leave` sets it too, and deletes the stale cookie itself when the server answers 401. If its
  write fails for another reason it clears the flag, and an expiry that ended in between is then neither kept nor
  told; the session-ended dialog is open and its Sign in works.
- Sign in waits on the same promise, which still settles, so the button works. Pressed during the clean-up, it can
  still navigate after the tab has left. That is as before, and the boot script tells another
  user's session from the mark the sign-in left.
- Both new tests hold the expiry's own `clearAll`, wait until it is reached, deliver the message, wait for the tab to
  leave, and only then release. That is the order they claim, and each would fail without the fix. They cover the
  message only, not a cookie that arrives before it (R1-10).
- R1-1: the cells, an open editor and the read-only popup are held by column id, and an unkeyed column's id does not
  depend on its place. The role page has a test per direction. R1-2: the crop and the preview are shares of the drawn
  box, and a drag uses its drawn width. R1-3 to R1-5 and R1-7 are as described.
- R1-8: no text input in the platform or Acme sets its own direction any more, apart from numbers, times and the
  always left-to-right fields. R1-9: the tab is picked by its name.
- The merge 8cdb989e9: each of its five conflicts takes platform-core's slot names and drops the direction. No use of
  the removed `suffix` or `dir` is left in the report studio.
