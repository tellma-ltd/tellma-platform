# PC-G01: MVP gate scenario review (PLAN §7.2, D-479)

Three journey finders walked the PLAN §7.2 journeys through the code at 67525686 (J1: sign in,
open a tenant, land on home; J2: create a user, invite them, assign a role with a filtered
permission, edit settings; J3: browse centers in a tree, search, open details, edit, hit a save
conflict, deactivate). A fourth followed HUMAN-TESTING.md on a clean clone (HT). Findings below are
summarised; the full text is in the workflow's output.

## Findings

### J1-SIGNIN-01 (major)
- Where: src/core/Tellma.Core.AspNetCore/Bff/BffOidcEvents.cs (no RemoteFailure); Authentication/TellmaAuthenticationComposition.cs (15-minute correlation cookie).
- Scenario: a sign-in page left open past 15 minutes comes back to `/signin-oidc` with no correlation cookie; the handler throws and the browser shows a raw 500 problem document outside the app. Every other callback failure (an error from the authorize endpoint, an unreadable state) ends the same way.
- Fix: a RemoteFailure handler that logs, handles the response and redirects to the sign-in's local return address (else `/`); integration tests; state the failure path in spec 0011's BFF section.

### J1-SIGNOUT-01 (minor)
- Where: client/projects/core/tellma-core/src/session/tm-session-flows.ts `#leave`.
- Scenario: Sign out on a session that already ended (401 from `/bff/logout`, or no cookie at the user check) restores 'active' and shows "Couldn't sign out. Check your connection and try again." forever.
- Fix: treat `unauthenticated` from the logout write as already signed out: clean up, broadcast, delete the profile cookie, leave for `/signed-out`; spec cases; carve the 401 out of spec 0024 §8.4.

### J2-G72-USERS-01 (major)
- Where: BffOidcEvents.cs (no RemoteFailure); src/apps/Tellma.Identity/Controllers/AuthorizationController.cs (fails closed with `unmet_authentication_requirements` for a user with no passkey); the step-up dialog's text.
- Scenario: an aal1 user saves a step-up securable, chooses Continue, and the identity server answers `unmet_authentication_requirements`; the BFF turns it into a 500 at `/signin-oidc`, outside the app, with no explanation.
- Fix: the RemoteFailure handler with a marker for the protocol error, an actionable message in the SPA for `unmet_authentication_requirements` with a link to the account page, and the "Confirm it's you" dialog saying a passkey is needed when the challenge's acr is aal2.

### J2-G72-USERS-02 (minor)
- Where: src/apps/Tellma.Identity/Areas/Identity/Pages/Account/Invitation.cshtml.cs (token redeemed on GET; a consumed token with no credential falls to the generic refusal).
- Scenario: the invitee reloads the invitation page before finishing the passkey ceremony (or a mail scanner opened the link first) and is told the link is invalid.
- Fix: re-show the enrollment when the browser carries the invitation's credential flow for that user, else send an account that can sign in to Login; identity test for "open, reload, enroll".

### J3-SR-TREE-01 (major)
- Where: client/projects/core/tellma-core/search/src/tm-search-tree.ts (prune), src/core/Tellma.Core/Crud/Query/QueryPlanner.cs (IsActive conjunct), src/module/gl/Tellma.Module.Gl/CenterService.cs (deactivate unguarded).
- Scenario: deactivating a grouping center (BU-RTL) hides every still-active center under it from the default (Active only) Centers tree, with no hint; they remain everywhere else.
- Fix: a product decision: (a) a GL rule refusing to deactivate a center with active descendants (and to activate under an inactive parent), or (b) the active-only tree also returning inactive ancestors of active rows as muted context rows.

### J3-SR-CONFLICT-02 (minor)
- Where: client/projects/core/tellma-core/details/src/tm-details-save.ts `#reload` and `#discard`.
- Scenario: after Reload saved version, or Discard changes on a record deleted elsewhere, the search page restores its remembered rows with no read, so it shows the old name or the deleted row.
- Fix: mark the entity's lists stale in both paths, as `#saved` and the delete do; extend the spec cases.

### HT-F1-signalr-unresolved-dev-server (blocking)
- Where: distributions/acme/src/Tellma.Distro.Acme.Client/package.json.
- Scenario: the development server cannot resolve `@microsoft/signalr`, which `@tellma/core` imports from source, so every page shows the Vite error overlay.
- Fix: add `@microsoft/signalr` to the Acme client's dependencies.

### HT-F2-spa-proxy-dev-server-never-answers (major)
- Where: HUMAN-TESTING.md §4.1; Tellma.Distro.Acme.Web.csproj.
- Scenario: the SPA proxy's dev server never answered within its 2 minutes; its output is not visible; the guide offers no fallback.
- Fix: a fallback in §4.1 and where the output goes; optionally a longer proxy timeout.

### HT-F3-windows-path-length (major)
- Where: HUMAN-TESTING.md §2-§3; the e2e host's blob root.
- Scenario: a deep clone fails `git clone` with "Filename too long", and the smoke fails after 25 minutes on the blob store's 153-character root limit.
- Fix: a short-path note (or core.longpaths) in the guide; a short blob root for the smoke.

### HT-F4-localdb-version-remedy-destructive (major)
- Where: HUMAN-TESTING.md §1, §9.
- Scenario: the only remedy for an old LocalDB deletes the shared default instance, which holds other clones' databases.
- Fix: offer a separate 2022 instance first, with `TELLMA_E2E_SQL` and the catalog connection string; name the queries that need 2022.

### HT-F5-dev-host-not-isolated-across-clones (major)
- Where: HUMAN-TESTING.md §4.4, §4.6.
- Scenario: `DB_SUFFIX` does not reach the development host, so clones side by side share its catalog, tenant databases and blobs.
- Fix: document the three settings that isolate a clone's development host.

### HT-F6 … HT-F13, HT-F14, HT-NOTE (minor)
- F6: `provision` without `--tenant` takes ids from 1000 up, not "the next free id".
- F7: the email sink's code is on a line of its own below the `EMAIL SINK` line.
- F8: the administrator shows as "admin" in the app, not "Development administrator".
- F9: the settings page has Invoicing, Sales and Integration tabs beside General.
- F10: the smoke builds the app before it migrates; the preflight does not check the LocalDB version.
- F11: the smoke's migrator stages the sample pictures in the shared blob folder, not the host's.
- F12: `.dev-ports.local` keys `ACME_WEB_SMOKE` and `CLIENT_SHOWCASE` are undocumented.
- F13: `tm-icon: no icon named "loader"` on the home page; the assignment lists said "Loading".
- F14: the finder's process listing was denied.
- NOTE: the finder's clean-up record.

## Gate review

- J1-SIGNIN-01: fixed in c8cc13aa: `BffOidcEvents.RemoteFailure` logs the failure (new `BffSignInFailed` warning with the protocol error code), handles the response with `Cache-Control: no-store`, and redirects to the sign-in's own return address when the state was readable and the address is local (`BffEndpoints.IsLocalUrl`), else to `/`. The page loads without a new session and the boot script decides as spec 0024 §4.2 says (a mark older than 60 s signs in again, which completes silently while the identity session lives; a fresh one shows the sign-in-failed page). A refused identity token reaches the event without the sign-in's properties, so the refusal keeps them aside and it returns to the same address. Tests (BffEndpointTests): a callback with no correlation cookie returns to `/1/customers`, stores no session and logs; `error=access_denied|login_required|unmet_authentication_requirements` returns to the address; an unreadable state returns to `/`; the refused-token theory now expects the redirect back with no session. Spec 0011's BFF section cannot be edited here (docs/): stated under Deviations. This also closes the BFF half of PC-F149 (the callback no longer answers 500); the identity half (cookie validation after a global sign-out) stays open.
- J1-SIGNOUT-01: fixed in c8cc13aa: `#leave` treats a `TmApiError` of kind `unauthenticated` from the logout write (a 401, or no cookie at the user check) as already signed out: it deletes the profile cookie, runs the sign-out clean-up, posts `session.signed-out` and leaves for `/signed-out`, with no toast. Offline, 5xx and 429 keep the toast and the return to 'active'. Spec cases for both kinds in tm-session-flows.spec. The spec 0024 §8.4 carve-out is under Deviations. Not done: passing `prompt=login` from the signed-out page in this case (optional in the finding); the identity session is not ended by such a sign-out, as before.
- J2-G72-USERS-01: fixed in c8cc13aa, one part pushed back. Fixed: the RemoteFailure handler above returns a failed step-up to the page it left (the draft is restored as on any return), and for a protocol error it sets the short-lived, script-readable cookie `tellma.signin-error` (the error code; 60 s; `Path=/`; Lax). The session flows read it when a sign-in returns as the same user (`started`, mark.sub equal to the profile's), delete it, and show a sticky toast "Couldn't confirm it's you": for `unmet_authentication_requirements`, "This needs a stronger way to sign in, such as a passkey, which your account doesn't have yet. Add one on your account page, then try again." with a My account button opening the distribution's account page in a new tab; for any other error, "Try again. If it keeps happening, contact your administrator." A first sign-in or another user's drops the cookie silently (the boot page has said so). English and Arabic strings. Tests: BffEndpointTests (cookie value, Path, MaxAge, session untouched) and tm-session-flows.spec (unmet, other, first sign-in). HUMAN-TESTING §4.3 now says what Continue without a passkey does. Pushed back: making "Confirm it's you" say a passkey is required when the acr is aal2. aal2 is also reached by a password plus a one-time code (`AuthenticationPolicyService.DeriveAssurance`), and the class is the distribution's configurable `StepUp.Acr`, so the client cannot know a passkey is the only way; the identity server decides that, and the returned note now carries its answer. Not done (optional): the identity step-up page offering passkey enrollment; the no-passkey and with-passkey e2e round trips remain PC-F147's.
- J2-G72-USERS-02: fixed in c8cc13aa (option a): a consumed invitation whose user holds no credential re-shows the enrollment form when the request carries the invitation's credential-flow cookie for that same user (its return URL and form-action allowance from the cookie, bounded by the cookie's 20 minutes); anywhere else an active account is sent to Login with the invitation's validated return URL, since an email code signs it in; an inactive one keeps the generic page. Integration tests (InvitationReturnUrlTests): open, reload, enrollment shown again; opened by another client first, then redirected to Login carrying the destination.
- J3-SR-TREE-01: pushed back for a ruling. The defect is real, but both fixes change a spec's stated behaviour: (a) moves centers deactivate off spec 0018 §5.4's one-round-trip path and adds a GL rule and error code; (b) changes spec 0030 §16.2's active-only tree read and its rendering. Choosing between a business rule and a platform display rule is a product decision for the orchestrator and Ahmad, not a fixer's. Proposed fix item once ruled: implement the chosen option with a tree-model unit test and an Acme e2e that deactivates BU-RTL and reaches its stores.
- J3-SR-CONFLICT-02: fixed in c8cc13aa: `#reload` (after the fresh read is adopted) and `#discard` (before navigating) mark the entity's lists stale through a shared `#markListsStale`, as `#saved` already did. Tests (tm-details-save.spec): Reload marks the remembered list stale; Discard changes calls `markStale` for `{ tenantId: 17, entity: 'acme.Customer' }`. Spec 0031 §9.1-§9.2 addition under Deviations.
- HT-F1-signalr-unresolved-dev-server: fixed in c8cc13aa: `@microsoft/signalr` (`catalog:`) added to the Acme client's dependencies, `pnpm install` run (pnpm-lock.yaml gains the importer entry), and the package now resolves from the Acme client's folder. The dev server itself was not started here. Not done: a CI check that serves the app and loads a page (suggested); noted for the orchestrator.
- HT-F2-spa-proxy-dev-server-never-answers: fixed in c8cc13aa: §4.1 says the proxy-launched dev server prints in its own console window and gives the fallback (`pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client start` in a second terminal) when the app does not answer or the host logs "Unable to connect to the SPA development server". Code: `SpaProxyMaxTimeoutInSeconds` raised from the default 120 to 300 in the web project, with the reason. The root cause (child died versus still building) stays unconfirmed (F14).
- HT-F3-windows-path-length: fixed in c8cc13aa: §2 says to keep a Windows clone's path short or set `core.longpaths`, and how to recover a failed checkout; a §9 row. Code: the e2e host (smoke and browser suite) keeps its blob root beside its log unless that path exceeds the blob store's Windows limit (153), and then uses `%TEMP%\tellma-blobs-<hash of the output folder>`, logging where; §3 says so.
- HT-F4-localdb-version-remedy-destructive: fixed in c8cc13aa: §1 offers a separate `MSSQLLocalDB16` instance first, with `TELLMA_E2E_SQL` for the smoke and `Tellma__Catalog__ConnectionString` for the migrator and web host, and keeps recreating the default instance as the option for an unshared machine, warning about other clones' databases; it names `LEAST`/`GREATEST` and the date and calendar filters as what needs 2022.
- HT-F5-dev-host-not-isolated-across-clones: fixed in c8cc13aa: §4.4 says `DB_SUFFIX` does not reach the development host and gives the three settings (`Tellma__Catalog__ConnectionString`, `Tellma__Sql__DatabasePrefix`, `Tellma__Blobs__FileSystem__RootPath`) for every migrate, provision and web host run, and that §4.6's names follow them. The code option (applying `DB_SUFFIX` in the development composition) is not taken: it would change the development host's database names for every slot and clone, which is a wider change than a gate fix.
- HT-F6-provision-id-not-next-free: fixed in c8cc13aa: §4.5 says ids come from 1000 up (tenant 1000, `Tellma.dev.acme.1000`) and shows `--tenant 3`; §4.6's example names it.
- HT-F7-email-sink-line-shape: fixed in c8cc13aa: §4.3 step 3 reworded as suggested.
- HT-F8-admin-name-mismatch: fixed in c8cc13aa: §5.2 names the account "admin" with the identity server's "Development Administrator".
- HT-F9-settings-tabs-incomplete: fixed in c8cc13aa: §5.3 and §6 list General, Invoicing, Sales and Integration; only General asks for step-up (`SettingsSecurableContributor`: every non-general category's Save is not sensitive, the secret-bearing Integration tab included).
- HT-F10-smoke-step-order-and-checks: fixed in c8cc13aa: §3's steps follow the host's order (SQL, app build, migrate, provision and start). Code: the smoke's preflight warns, without stopping, when `sqllocaldb info MSSQLLocalDB` reports a version below 16, naming a 2022 instance and `TELLMA_E2E_SQL`.
- HT-F11-smoke-sample-blobs-written-outside-artifacts: fixed in c8cc13aa: the blob root moved into the settings the migrator runs share, so the sample pictures land where the web host reads them; §3 lists the blobs among the output.
- HT-F12-dev-ports-keys-undocumented: fixed in c8cc13aa: §4.4 lists `ACME_WEB_SMOKE`, `ACME_WEB_E2E` and `CLIENT_SHOWCASE`.
- HT-F13-missing-loader-icon: fixed in c8cc13aa: the home page's icon set registers `loader` (the Jobs entry's icon, which a recently visited Jobs page draws on home); the launcher's set already had it. §6's home row now says the assignment lists show no rows for now and to report a list that keeps loading, which could not be rechecked here.
- HT-F14-permission-denied-process-listing: pushed back: a note on the finder's own run, not a defect; nothing to change.
- HT-NOTE-cleanup-record: pushed back: a housekeeping record, not a defect; nothing to change.

Budget (D-031): the J1-SIGNOUT-01 and J2-G72-USERS-01 client fixes grow the lazy tm-session-flows chunk from 3.40 to 3.95 KB (+0.55); its ceiling rises from 3.5 to 4 with a budgetNotes entry. Saving tried and not taken: sharing the cookie reader with the profile cookie's parser took 0.07 KB off the chunk but put the primary at 57.00 against its 57 line. The primary and Acme initialJs are unchanged by the chunk (it loads after the first render). Reviewer: please check the measurement.

## Integration

- Merge of platform-core (PC-207): one conflict, in `client/projects/core/tellma-core/package.json` budgetNotes `"."`, where both sides appended to the same note. Resolved by keeping platform-core's primary 57 to 57.5 entry, then this branch's tm-session-flows 3.5 to 4 entry. No migration conflicts; the lockfile was already current.
- Budget (D-031): merged with the Assignments work, `@tellma/core/dashboards` measured 11.03 KB against its 11 ceiling. It measured 10.97 without the HT-F13 loader glyph, so the glyph adds 0.06 KB. The ceiling rises from 11 to 11.5 with a budgetNotes entry; no saving was found. Merged figures: core primary 57.16/57.5, tm-session-flows chunk 3.95/4, dashboards 11.03/11.5; Acme Release initialJs 243.67 (warn 244, error 260), searchRoute 117.13/117.5, detailsRoute 89.25/89.5, corePrimaryFirstFrame 55.52/56.
- HT-F1 proof: the development host ran with the slot's own catalog, database prefix and blob root (HUMAN-TESTING §4.4), and the dev server on the slot's port. The dev server compiled with no errors. `@microsoft/signalr` was served from Vite's dependency cache (200). Signing in as admin@localhost with an email-sink code, then opening tenant 1, rendered Home with no error overlay. HT-F1 is proven.

### HT-F15-dev-proxy-static-web-assets (major)
- Where: client/projects/core/tellma-core-tools/src/commands/serve.ts `tmProxyConfig`.
- Scenario: through the dev server, the identity server's pages link `/_content/Tellma.Identity/...` from the root. The dev proxy forwards only the routing words, so the dev server answers those files with its own 404 page (text/html). The sign-in page renders unstyled, and its scripts (login.page.js, passkey.js) do not run, so passkey sign-in and enrollment through the dev server (HUMAN-TESTING §4.3) fail. The web host serves the same files (200).
- Verdict: fixed in the integration commit. `tmProxyConfig` also forwards ASP.NET Core's static web assets (`^/_content(?:[/?#]|$)`) to the web host. In production the web host serves them beside the app from one origin, so the routing words stay unchanged. Test (serve.spec): `/_content/...` URLs go to the web host, even with no routing words; `/_contents` and `/12/_content/x` stay with the app. Live re-check on a restarted dev server and web host (the slot's ports): through the dev server, the signed-out sign-in page links ten `/_content/Tellma.Identity/...` files, and all ten answer 200 with their own types (identity.css text/css; helpers.js, passkey.js and login.page.js text/javascript). In the browser, the identity account page renders styled, with every `/_content` request 200 and no console errors.
