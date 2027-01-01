// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
  test as base,
  expect,
} from '@playwright/test';
import {
  tmCspWatch,
  tmExpireSession,
  tmFetchRoute,
  tmWatchPage,
  type TmCspWatch,
  type TmPageWatch,
} from '@tellma/core-testing/e2e';

// The suite's shared fixture and its Acme facts: every test's context runs
// under a watch of the production content security policy, which fails the
// test on any violation; every test's page runs under a page watch, whose
// report a failed test prints; the principals the development seed signs
// in; and the few page probes the flows share.

/** The principals the Acme development seed provides, by their roles in the flows. */
export const ACME_PRINCIPALS = {
  /** The administrator: the live tenant Acme (1) and its sandbox (2). */
  admin: 'admin@localhost',
  /** A sales representative in every development tenant. */
  sales: 'sales@localhost',
  /** A center reader in every development tenant. */
  centers: 'centers@localhost',
  /** A customer editor in every development tenant, who reads and saves customers. */
  editor: 'editor@localhost',
  /** A tester of the sandbox (2) alone, with no live tenant. */
  sandbox: 'sandbox@localhost',
  /** A sales representative in every development tenant whose pins only the English pin flows write. */
  pinsEn: 'pins-en@localhost',
  /** A sales representative in every development tenant whose pins only the Arabic pin flows write. */
  pinsAr: 'pins-ar@localhost',
  /** A second administrator of every development tenant, whose account reads Arabic. */
  adminAr: 'admin-ar@localhost',
  /**
   * A sales representative in every development tenant whom only the flows over several tabs sign
   * in as, so the syncs they count and the tags they watch move for their own changes alone.
   */
  tabs: 'tabs@localhost',
  /**
   * A sales representative in every development tenant whose memberships only the flows over
   * several tabs change, granting it a role, editing that role and ending a membership while its
   * tabs are open, so no other flow's tabs see its access move.
   */
  access: 'access@localhost',
  /** An administrator of every development tenant whose sessions only the English flows that sign out or step up use. */
  sessionEn: 'session-en@localhost',
  /** An administrator of every development tenant whose sessions only the Arabic flows that sign out or step up use; its account reads Arabic. */
  sessionAr: 'session-ar@localhost',
  /**
   * A sales representative in every development tenant whose sessions only the English flow that
   * signs out in another browser uses, so the email codes its sign-ins ask for are its own.
   */
  elsewhereEn: 'elsewhere-en@localhost',
  /** The Arabic flow's elsewhere tester, a sales representative in every development tenant; its account reads Arabic. */
  elsewhereAr: 'elsewhere-ar@localhost',
  /**
   * An administrator of every development tenant whom only the English admin flows that step up
   * and save users, roles and settings sign in as, so no other flow's session or pages see them.
   */
  stewardEn: 'steward-en@localhost',
  /** The Arabic admin flows' steward, an administrator of every development tenant; its account reads Arabic. */
  stewardAr: 'steward-ar@localhost',
  /** A reader of users in every development tenant, with no other permission, whom the English restricted-user flows sign in as. */
  auditorEn: 'auditor-en@localhost',
  /** The Arabic restricted-user flows' reader of users; its account reads Arabic. */
  auditorAr: 'auditor-ar@localhost',
  /** A reader of users in every development tenant whose user record only the English nightly expiry flow edits. */
  expiringEn: 'expiring-en@localhost',
  /** The Arabic nightly expiry flow's reader of users; its account reads Arabic. */
  expiringAr: 'expiring-ar@localhost',
  /** An invoice approver in every development tenant who hands invoices on in the English assignment flows alone. */
  sara: 'sara@localhost',
  /** An invoice approver in every development tenant whom the English assignment flows alone hand invoices to. */
  farah: 'farah@localhost',
  /** The Arabic assignment flows' counterpart of {@link ACME_PRINCIPALS.sara}, whose account reads Arabic. */
  saraAr: 'sara-ar@localhost',
  /** The Arabic assignment flows' counterpart of {@link ACME_PRINCIPALS.farah}, whose account reads Arabic. */
  farahAr: 'farah-ar@localhost',
  /** The administrator of the state tests' tenant (9) alone, whom only the flows that change its state sign in as. */
  state: 'state@localhost',
  /** The administrator of the languages tests' tenant (10) alone, whom only the flows that change its content languages sign in as. */
  languages: 'languages@localhost',
  /** The administrator of the Arabic languages tests' tenant (11) alone, whom only the Arabic flows that change its content languages sign in as; its account reads Arabic. */
  languagesAr: 'languages-ar@localhost',
  /** The administrator of the imports tests' tenant (12) alone, whom only the flows that import more customers than one chunk holds sign in as. */
  imports: 'imports@localhost',
  /** The administrator of the Arabic imports tests' tenant (13) alone, whom only the Arabic flows that import more customers than one chunk holds sign in as; its account reads Arabic. */
  importsAr: 'imports-ar@localhost',
  /** The administrator of the jobs tests' tenant (14) alone, whom only the flows that stop running jobs and read their notices sign in as, so its inbox is theirs. */
  jobs: 'jobs@localhost',
  /** The administrator of the Arabic jobs tests' tenant (15) alone, whom only the Arabic flows that stop running jobs and read their notices sign in as; its account reads Arabic. */
  jobsAr: 'jobs-ar@localhost',
} as const;

/** The seeded tenants. */
export const ACME_TENANTS = { live: 1, sandbox: 2 } as const;

/**
 * The principals whose accounts read Arabic, the Arabic project's user,
 * other user, editor, administrator, session tester, steward, auditor, expiring auditor,
 * assignment flows' approvers, languages tester, imports tester, jobs tester, elsewhere tester and pin keeper: the run's global setup sets their
 * language, since the development seed creates every account in English.
 * The English project's casts never sign them in; the flows that choose
 * their own language (the responsive checks, the right-to-left boot) sign in
 * as the sales representative and set the language they assert in the boot
 * record.
 */
export const ACME_ARABIC_READERS = [
  ACME_PRINCIPALS.sales,
  ACME_PRINCIPALS.centers,
  ACME_PRINCIPALS.editor,
  ACME_PRINCIPALS.adminAr,
  ACME_PRINCIPALS.sessionAr,
  ACME_PRINCIPALS.stewardAr,
  ACME_PRINCIPALS.auditorAr,
  ACME_PRINCIPALS.expiringAr,
  ACME_PRINCIPALS.saraAr,
  ACME_PRINCIPALS.farahAr,
  ACME_PRINCIPALS.languagesAr,
  ACME_PRINCIPALS.importsAr,
  ACME_PRINCIPALS.jobsAr,
  ACME_PRINCIPALS.elsewhereAr,
  // The pin keeper stays last, after every reader a cast names by position, so
  // a reader added for another cast takes the next position without moving it.
  ACME_PRINCIPALS.pinsAr,
] as const;

/** A language the suite's projects run in. */
export type AcmeLanguage = 'en' | 'ar';

/** The principals a flow signs in as, by their parts in it. */
export interface AcmeCast {
  /** The flow's user, a member of the live tenant (1) and its sandbox (2), whose account reads the project's language. */
  readonly user: string;
  /** Another user, who takes the device over, whose account reads the project's language too. */
  readonly other: string;
  /** The sandbox tester, a member of the sandbox (2) alone. Its account reads English in every project. */
  readonly sandbox: string;
  /** A user who reads and saves customers, whose account reads the project's language. */
  readonly editor: string;
  /** An administrator of the live tenant (1) and its sandbox (2), whose account reads the project's language. */
  readonly admin: string;
  /**
   * The pin keeper, a sales representative of tenants 1 and 2 whose account reads the project's
   * language: the one principal whose pins a flow writes, so the flows that write them run serially
   * and no other flow sees its bar change.
   */
  readonly pins: string;
  /**
   * The session tester, an administrator of tenants 1 and 2 whose account reads the project's
   * language: the one principal whose sessions a flow signs out or steps up. A sign-out ends every
   * session its identity session started, so the flows that use it run serially and no other flow
   * signs it in.
   */
  readonly session: string;
  /**
   * The elsewhere tester, a sales representative of every tenant whose account reads the
   * project's language: the one principal the flow that signs out in another browser signs in as.
   * Each sign-out costs the next sign-in an email code, of the few the identity engine sends a user
   * an hour, so that flow's codes leave the session tester's flows theirs.
   */
  readonly elsewhere: string;
  /**
   * The steward, an administrator of tenants 1 and 2 whose account reads the project's language:
   * the one principal the admin flows step up as, with a passkey of its own, to save users, roles
   * and the General settings, so their step-ups and saves leave every other flow's session alone.
   */
  readonly steward: string;
  /**
   * The auditor, a member of tenants 1 and 2 who may only read users, whose account reads the
   * project's language: the restricted user the admin pages hide what it may not see from.
   */
  readonly auditor: string;
  /**
   * The expiring auditor, a member of tenants 1 and 2 who may only read users, whose account reads
   * the project's language: the one principal whose user record the expiry flow edits, granting it
   * a role for a minute and a half, so no other flow writes the record meanwhile.
   */
  readonly expiring: string;
}

/**
 * Each project's cast. The Arabic project's user, other user, editor,
 * administrator, session tester, elsewhere tester, steward, auditor, expiring auditor and pin keeper are the accounts that read
 * Arabic. The English
 * project's other user is the sandbox tester, the one other account that
 * keeps English, and its editor is the administrator; the sandbox tester
 * reads English in both projects, since the seed holds one.
 */
const CASTS: Readonly<Record<AcmeLanguage, AcmeCast>> = {
  en: {
    user: ACME_PRINCIPALS.admin,
    other: ACME_PRINCIPALS.sandbox,
    sandbox: ACME_PRINCIPALS.sandbox,
    editor: ACME_PRINCIPALS.admin,
    admin: ACME_PRINCIPALS.admin,
    pins: ACME_PRINCIPALS.pinsEn,
    session: ACME_PRINCIPALS.sessionEn,
    elsewhere: ACME_PRINCIPALS.elsewhereEn,
    steward: ACME_PRINCIPALS.stewardEn,
    auditor: ACME_PRINCIPALS.auditorEn,
    expiring: ACME_PRINCIPALS.expiringEn,
  },
  ar: {
    user: ACME_ARABIC_READERS[0],
    other: ACME_ARABIC_READERS[1],
    sandbox: ACME_PRINCIPALS.sandbox,
    editor: ACME_ARABIC_READERS[2],
    admin: ACME_ARABIC_READERS[3],
    pins: ACME_PRINCIPALS.pinsAr,
    session: ACME_ARABIC_READERS[4],
    elsewhere: ACME_PRINCIPALS.elsewhereAr,
    steward: ACME_ARABIC_READERS[5],
    auditor: ACME_ARABIC_READERS[6],
    expiring: ACME_ARABIC_READERS[7],
  },
};

/** The texts the flows match, in a project's language. */
export interface AcmeText {
  /** The tenant home's heading: its greeting, at whatever hour the flow runs. */
  readonly home: string | RegExp;
  /** The tenant home's grid. */
  readonly yourWork: string | RegExp;
  /** The recently visited pages' tile. */
  readonly recents: string | RegExp;
  /** The tile of the open assignments waiting on the user. */
  readonly toMe: string | RegExp;
  /** The tile of the open assignments the user handed to others. */
  readonly byMe: string | RegExp;
  /** The customers pages' heading. */
  readonly customers: string | RegExp;
  /** The tenant picker's heading. */
  readonly chooseTenant: string | RegExp;
  /** The session-ended dialog's title. */
  readonly sessionEnded: string | RegExp;
  /** The session-ended dialog's message. */
  readonly sessionEndedMessage: string | RegExp;
  /** The sign-in button of the signed-out page and the session-ended dialog. */
  readonly signIn: string | RegExp;
  /** The signed-out page's heading. */
  readonly signedOut: string | RegExp;
  /** A details page's Edit button. */
  readonly edit: string;
  /** A details page's Save button. */
  readonly save: string;
  /** A details page's Cancel button. */
  readonly cancel: string;
  /** What a details page says once a Save lands. */
  readonly saved: string;
  /** The concurrency dialog's title. */
  readonly conflictTitle: string;
  /** The start of the concurrency dialog's message when the current user saved the newer version. */
  readonly conflictSelf: string;
  /** The concurrency dialog's button that reloads the user's own saved version. */
  readonly reloadSaved: string;
  /** The concurrency dialog's Overwrite button. */
  readonly overwrite: string;
  /** The Discard changes question's button that discards the edit. */
  readonly discard: string;
  /** What a details page's status strip says when a reload restores an edit's draft. */
  readonly draftRestored: string;
}

/** The texts in each language, as the app's string packs word them; an Arabic imperative takes either gender's form. */
export const ACME_TEXT: Readonly<Record<AcmeLanguage, AcmeText>> = {
  en: {
    home: /^Good (?:morning|afternoon|evening), \S/,
    yourWork: 'Your work',
    recents: 'Recently visited',
    toMe: 'My assignments',
    byMe: 'Assigned by me',
    customers: 'Customers',
    chooseTenant: 'Choose a tenant',
    sessionEnded: 'Your session ended',
    sessionEndedMessage: 'Sign in to continue. Your work is kept.',
    signIn: 'Sign in',
    signedOut: 'You signed out',
    edit: 'Edit',
    save: 'Save',
    cancel: 'Cancel',
    saved: 'Saved',
    conflictTitle: 'This record changed while you were editing',
    conflictSelf: 'You saved this record in another tab or window',
    reloadSaved: 'Reload saved version',
    overwrite: 'Overwrite',
    discard: 'Discard changes',
    draftRestored: 'Your unsaved changes were restored.',
  },
  ar: {
    home: /^(?:صباح|مساء) الخير، \S/,
    yourWork: 'عملك',
    recents: 'الصفحات الأخيرة',
    toMe: 'مهامي',
    byMe: 'ما أسندتُه',
    customers: 'العملاء',
    chooseTenant: /^(?:اختر|اختاري) شركة$/,
    sessionEnded: 'انتهت جلستك',
    sessionEndedMessage: /(?:سجّل|سجّلي) الدخول للمتابعة\. عملك محفوظ\./,
    signIn: 'تسجيل الدخول',
    signedOut: /^(?:لقد سجّلت الخروج|لقد سجّلتِ الخروج)$/,
    edit: 'تعديل',
    save: 'حفظ',
    cancel: 'إلغاء',
    saved: 'تم الحفظ',
    conflictTitle: 'تغيّر هذا السجل أثناء تعديلك',
    conflictSelf: 'حفظتَ هذا السجل في علامة تبويب أو نافذة أخرى',
    reloadSaved: 'تحميل النسخة المحفوظة',
    overwrite: 'استبدال',
    discard: 'تجاهل التغييرات',
    draftRestored: 'استُعيدت تغييراتك غير المحفوظة.',
  },
};

/** What a test gets beyond Playwright's own fixtures. */
export interface AcmeFixtures {
  /** The policy watch of the test's own context, checked when the test ends. */
  readonly csp: TmCspWatch;
  /** Opens another context like the test's own, under its own policy watch, checked when the test ends. */
  readonly newContext: () => Promise<BrowserContext>;
  /** The project's language, from its browser locale. */
  readonly lang: AcmeLanguage;
  /** The texts the flows match, in the project's language. */
  readonly text: AcmeText;
  /** The principals the flows sign in as, in the project's language. */
  readonly cast: AcmeCast;
}

/** The watch over a test's page, and its report once one was read. */
interface WatchedPage {
  /** The watch. */
  readonly watch: TmPageWatch;
  /** The report, read once: by a hook about to leave the page, or by the fixture's teardown. */
  report: Promise<string> | null;
}

/** Each test's page and its watch. */
const WATCHED = new WeakMap<Page, WatchedPage>();

/**
 * Reads the page watch's report of a test's page, once: the first call reads
 * the page and keeps the report, and every later call returns that report,
 * even once the page has gone. A failed test's fixture prints it.
 *
 * @param page - The test's page.
 * @returns The report, or `null` for a page the suite's fixture does not watch.
 */
export function readPageReport(page: Page): Promise<string> | null {
  const watched = WATCHED.get(page);
  if (watched === undefined) {
    return null;
  }
  watched.report ??= watched.watch.report();
  return watched.report;
}

/** How a test has ended so far: its status, and the one it was expected to end with. */
export type AcmeTestOutcome = Pick<TestInfo, 'status' | 'expectedStatus'>;

/**
 * Reads the page watch's report of the test's page now, when the test has
 * failed, while the page still shows the app. Playwright runs the
 * `afterEach` hooks before the fixture's teardown, so a hook that leaves or
 * closes the page calls this first; the fixture then prints the report read
 * here. A passing test reads nothing.
 *
 * @param page - The test's page.
 * @param outcome - How the test has ended so far, the running test's when omitted.
 * @returns A promise that settles once the report is read, or at once.
 */
export async function reportIfFailed(
  page: Page,
  outcome: AcmeTestOutcome = test.info(),
): Promise<void> {
  if (outcome.status !== outcome.expectedStatus) {
    await readPageReport(page);
  }
}

/** The window of a page whose context's flow holds writes, with the switch that quiets its departure. */
interface QuietWindow {
  /** Set as the flow leaves the page: its `pagehide` and `visibilitychange` reach none of the app's listeners. */
  __tmE2eQuietDeparture?: boolean;
}

/** The contexts whose pages carry the listener that quiets their departure. */
const QUIET_CONTEXTS = new WeakSet<BrowserContext>();

/**
 * Gives every page the context loads from now on listeners that run before
 * the app's own for the two events of a page that goes, `pagehide` and then
 * `visibilitychange`, and stop them once {@link leaveHeldWrites} leaves the
 * page. The app sends what it has queued as the page goes: at the first a
 * send meant to outlive the page, or, where a page hides without one, an
 * ordinary write at the second. No route of the context sees either, since
 * the page is already going, yet both can reach the server. A flow that
 * holds writes calls this before it loads the app.
 *
 * @param context - The context.
 */
export async function quietDepartures(context: BrowserContext): Promise<void> {
  if (QUIET_CONTEXTS.has(context)) {
    return;
  }
  QUIET_CONTEXTS.add(context);
  // An init script runs before the page's own scripts, so these listeners are the window's first,
  // and the window's capture comes before every listener of the document.
  await context.addInitScript(() => {
    for (const name of ['pagehide', 'visibilitychange']) {
      window.addEventListener(
        name,
        (event) => {
          if ((window as QuietWindow).__tmE2eQuietDeparture === true) {
            event.stopImmediatePropagation();
          }
        },
        true,
      );
    }
  });
}

/**
 * Leaves the app for an empty page, so that no app runs while the flow
 * changes the user or drops what it held. A flow Firefox runs leaves this
 * way and not for `about:blank`: the app has a process of its own there, and
 * a new process starts at `about:blank`, which Playwright takes for a second
 * navigation that interrupts the one asked for.
 *
 * @param page - The page to leave the app in.
 */
export async function leaveApp(page: Page): Promise<void> {
  await page.goto('data:,');
}

/**
 * Leaves a flow's page so that none of the writes its context's routes hold
 * unanswered reaches the server, nor any write the app still had queued:
 * when the test failed, has the page watch read the page first; then stops
 * the app's own departure listeners (see {@link quietDepartures}), leaves
 * the app (see {@link leaveApp}) with the held writes still unanswered, and
 * only then aborts them and any such write sent later. The caller closes
 * the page and drops the routes.
 *
 * The order is what keeps the user's stored state as the flow found it. A
 * held write that fails while its page runs is a network failure to the
 * app, which keeps the change queued; and what the app has queued as the
 * page goes, it sends in a send meant to outlive the page, which reaches
 * the server past every route of the context. A write still paused when
 * its page closes goes on to the server too, so the aborts run however the
 * steps before them end: a page that crashed, closed, or was still
 * navigating when a failed test left it cannot keep its held writes
 * paused.
 *
 * @param page - The flow's page.
 * @param writes - Matches the writes the routes hold.
 * @param held - The held writes, which this empties.
 * @param outcome - How the test has ended so far, the running test's when omitted.
 */
export async function leaveHeldWrites(
  page: Page,
  writes: (url: URL) => boolean,
  held: Route[],
  outcome?: AcmeTestOutcome,
): Promise<void> {
  try {
    // A failed test's page watch reads the page before it goes. Its read has the app send its
    // queued telemetry with a pagehide of its own, which sends a queued write too: a failed flow's
    // restore of what it changed checks for one.
    await reportIfFailed(page, outcome);
    // --- The app sends nothing as the page goes ---
    // A page that crashed or closed runs no app; one a navigation is replacing loads a document
    // that has queued nothing yet. Either way there is no switch to set.
    await page
      .evaluate(() => {
        (window as QuietWindow).__tmE2eQuietDeparture = true;
      })
      .catch(() => undefined);
    // --- The page leaves with its held writes unanswered ---
    // A held write the page sent itself ends with its document. A page that cannot leave (crashed,
    // closed, or hung) is left as it is: its departure is quiet, and the aborts below still run.
    await leaveApp(page).catch(() => undefined);
  } finally {
    // --- Only then are the held writes aborted, and any such write sent later ---
    // One the service worker sent for the page fails once no app is left to take the failure for
    // an offline server and send it again. A later route runs first, so it aborts a write the
    // worker sends after this.
    await page
      .context()
      .route(writes, (route) => route.abort().catch(() => undefined))
      .catch(() => undefined);
    await Promise.all(held.splice(0).map((route) => route.abort().catch(() => undefined)));
  }
}

/** The suite's `test`: Playwright's, with every context under the policy watch and every page under a page watch. */
export const test = base.extend<AcmeFixtures>({
  // A failed test prints what its page and the context's service worker did
  // and held: on a CI runner the log is often all a rare failure leaves.
  page: async ({ page }, use, testInfo) => {
    const watched: WatchedPage = { watch: tmWatchPage(page), report: null };
    WATCHED.set(page, watched);
    await use(page);
    if (testInfo.status !== testInfo.expectedStatus) {
      // The list reporter prints stdout raw, so the header names the project and the attempt.
      // A hook that left the page read the report before it did (reportIfFailed).
      const header = `The page watch of "${testInfo.titlePath.join(' › ')}" [${testInfo.project.name}, attempt ${testInfo.retry + 1}]:`;
      const report = `${header}\n${await readPageReport(page)}`;
      await testInfo.attach('page-watch', { body: report, contentType: 'text/plain' });
      console.log(report);
    }
    watched.watch.stop();
  },
  lang: async ({ locale }, use) => {
    await use(locale?.startsWith('ar') === true ? 'ar' : 'en');
  },
  text: async ({ lang }, use) => {
    await use(ACME_TEXT[lang]);
  },
  cast: async ({ lang }, use) => {
    await use(CASTS[lang]);
  },
  csp: [
    async ({ context }, use) => {
      const watch = await tmCspWatch(context);
      await use(watch);
      expect(watch.violations(), 'no page violated the content security policy').toEqual([]);
    },
    { auto: true },
  ],
  newContext: async ({ browser, baseURL, locale }, use) => {
    const opened: {
      readonly context: BrowserContext;
      readonly watch: TmCspWatch;
    }[] = [];
    await use(async () => {
      const context = await browser.newContext({
        baseURL,
        locale,
        ignoreHTTPSErrors: true,
      });
      opened.push({ context, watch: await tmCspWatch(context) });
      return context;
    });
    for (const { context, watch } of opened) {
      await context.close();
      expect(watch.violations(), 'no page violated the content security policy').toEqual([]);
    }
  },
});

export { expect };

/**
 * Blocks the service worker for the tests of the file, or of the `describe`
 * block, that calls it: the suite's way to keep the worker's install out of
 * a test's timing. On a localhost scope the Angular worker prefetches the
 * whole app before it answers any request (seconds, on Windows), so a
 * worker that registers on a test's first page holds the next lazy chunk
 * the test waits for behind that prefetch, where a production scope runs the
 * prefetch at idle. A test that is about the worker, or that warms it up
 * first (`warmUp` waits until it is ready), keeps it instead. Call it where
 * `test.use` may be called: at a file's top level or in a `describe` body.
 */
export function blockServiceWorker(): void {
  test.use({ serviceWorkers: 'block' });
}

/**
 * Blocks the service worker in Firefox and WebKit, and keeps it in Chromium,
 * for the tests of the file, or of the `describe` block, that calls it: for
 * a cross-engine flow that warms the app up in Chromium and boots it cold in
 * the other engines. There a worker would still register and prefetch under
 * the flow, holding its lazy chunks as {@link blockServiceWorker} says, and
 * Playwright neither reports nor routes the requests a worker carries in
 * those engines, so the flow's routes and request records would miss them.
 * Call it where `test.use` may be called: at a file's top level or in a
 * `describe` body.
 */
export function blockServiceWorkerOffChromium(): void {
  test.use({
    serviceWorkers: async ({ browserName }, use) => {
      await use(browserName === 'chromium' ? 'allow' : 'block');
    },
  });
}

/**
 * The session-ended dialog: the one alert dialog these flows meet. Its title
 * is checked in the project's language by the flow that reads it.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function sessionEndedDialog(page: Page): Locator {
  return page.getByRole('alertdialog');
}

/**
 * Ends the session of the page's context while the app runs, and waits for
 * the app to notice: the re-check of a tab coming into view finds the
 * profile cookie gone and shows the session-ended dialog. The re-check
 * triggers arm once the app's session chunk has loaded after the first
 * render, so the tab keeps coming into view until the dialog shows.
 *
 * @param page - A page of the signed-in app.
 * @returns A promise that settles once the dialog shows.
 */
export async function expireInApp(page: Page): Promise<void> {
  await tmExpireSession(page.context());
  await comeIntoViewUntil(page, sessionEndedDialog(page));
}

/**
 * Brings the page into view, as a tab the user returns to, until a locator
 * shows: the app's re-check triggers arm after its first render.
 *
 * @param page - The page.
 * @param shown - What shows once the app has re-checked.
 * @param wait - How long each return waits for it, in milliseconds, before the next one; longer than whatever the app counts afresh from a return.
 * @returns A promise that settles once it shows.
 */
export async function comeIntoViewUntil(page: Page, shown: Locator, wait = 1_000): Promise<void> {
  await expect(async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(shown).toBeVisible({ timeout: wait });
  }).toPass({ timeout: 30_000 });
}

/** A hold on the script files that carry one component. */
export interface ChunksHold {
  /** Answers the held files and every later one. */
  release(): Promise<void>;
}

/** A hold on the script files that carry the select component. */
export type SelectChunksHold = ChunksHold;

/**
 * Holds every script file of the page whose text carries a marker (a class
 * name only that component's template writes), so the component cannot
 * land until the flow lets it. The context must block the service worker
 * (`serviceWorkers: 'block'`), which would answer the files from its own
 * cache once it claims the page. The test must end the hold's route with
 * `page.unrouteAll({ behavior: 'ignoreErrors' })` before it ends, since a
 * file still being fetched then would fail the worker.
 *
 * @param page - The page.
 * @param marker - The text that marks a held file.
 * @returns The hold.
 */
export async function holdChunks(page: Page, marker: string): Promise<ChunksHold> {
  const held: (() => Promise<void>)[] = [];
  let holding = true;
  await page.route('**/*.js', async (route) => {
    try {
      const response = await tmFetchRoute(route);
      const body = await response.text();
      const answer = () => route.fulfill({ response, body });
      if (holding && body.includes(marker)) {
        held.push(answer);
      } else {
        await answer();
      }
    } catch (error) {
      // A request the page cancels, as a navigation does to the files the last
      // page was still loading, disposes its fetched response before its body
      // is read. Nothing waits for that file any more, so it stays unanswered.
      if (!(error instanceof Error && error.message.includes('Response has been disposed'))) {
        throw error;
      }
    }
  });
  return {
    release: async () => {
      holding = false;
      await Promise.all(held.splice(0).map((answer) => answer()));
    },
  };
}

/**
 * Holds every script file of the page that carries the select component (its
 * trigger's class names it), so the pager's size select cannot land until
 * the flow lets it, under {@link holdChunks}' terms.
 *
 * @param page - The page.
 * @returns The hold.
 */
export function holdSelectChunks(page: Page): Promise<SelectChunksHold> {
  return holdChunks(page, 'tm-select__trigger');
}

/**
 * Holds every script file of the page that carries the segmented control
 * (its track's class names it), so the search page's view toggle cannot
 * land until the flow lets it, under {@link holdChunks}' terms.
 *
 * @param page - The page.
 * @returns The hold.
 */
export function holdSegmentedChunks(page: Page): Promise<ChunksHold> {
  return holdChunks(page, 'tm-segmented__track');
}

/** What the document looked like when its first frame was about to paint. */
export interface FirstPaint {
  /** `<html lang>`. */
  readonly lang: string;
  /** `<html dir>`. */
  readonly dir: string;
  /** `<html data-theme>`. */
  readonly theme: string | null;
}

/**
 * Records, in every document of the context, the `<html>` attributes at the
 * first animation frame, which runs before the first paint.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordFirstPaint(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    requestAnimationFrame(() => {
      const html = document.documentElement;
      (window as { __acmeFirstPaint?: FirstPaint }).__acmeFirstPaint = {
        lang: html.lang,
        dir: html.dir,
        theme: html.dataset['theme'] ?? null,
      };
    });
  });
}

/**
 * The first paint the page's current document recorded.
 *
 * @param page - The page.
 * @returns The attributes, once the first frame ran.
 */
export async function firstPaint(page: Page): Promise<FirstPaint> {
  await page.waitForFunction(
    () => (window as { __acmeFirstPaint?: FirstPaint }).__acmeFirstPaint !== undefined,
  );
  return page.evaluate(
    () => (window as unknown as { __acmeFirstPaint: FirstPaint }).__acmeFirstPaint,
  );
}

/**
 * Records, in every document of the context, whether an element matching a
 * selector was ever in the document, however briefly.
 *
 * @param context - The context.
 * @param selector - The selector.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordSeen(context: BrowserContext, selector: string): Promise<void> {
  await context.addInitScript((wanted) => {
    const seen = ((window as { __acmeSeen?: Record<string, boolean> }).__acmeSeen ??= {});
    const look = (): void => {
      if (document.querySelector(wanted)) {
        seen[wanted] = true;
      }
    };
    new MutationObserver(look).observe(document, {
      childList: true,
      subtree: true,
    });
  }, selector);
}

/**
 * Whether the page's current document ever held an element {@link recordSeen} watched for.
 *
 * @param page - The page.
 * @param selector - The selector.
 * @returns True when it was seen.
 */
export function wasSeen(page: Page, selector: string): Promise<boolean> {
  return page.evaluate(
    (wanted) => (window as { __acmeSeen?: Record<string, boolean> }).__acmeSeen?.[wanted] === true,
    selector,
  );
}

/**
 * Takes the browser's Web Locks away in every document of the context, as a
 * browser the app cannot run in.
 *
 * @param context - The context.
 * @returns A promise that settles once the removal is installed.
 */
export async function removeWebLocks(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    delete (Navigator.prototype as { locks?: unknown }).locks;
  });
}

/**
 * Answers the BFF's sign-in with an empty page of the app's origin, so a tab
 * that leaves to sign in stays where its stored state can be read.
 *
 * @param context - The context.
 * @returns A promise that settles once the route is installed.
 */
export async function stopAtSignIn(context: BrowserContext): Promise<void> {
  await context.route(
    (url) => url.pathname === '/bff/login',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><title>Sign-in stopped</title>',
      }),
  );
}

/**
 * Records, in every document of the context, each page heading that ever
 * shows: what a launch rendered on its way.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordHeadings(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const texts: string[] = [];
    (window as { __acmeHeadings?: string[] }).__acmeHeadings = texts;
    const look = (): void => {
      for (const heading of document.querySelectorAll('h1')) {
        const text = heading.textContent?.trim() ?? '';
        if (text && !texts.includes(text)) {
          texts.push(text);
        }
      }
    };
    new MutationObserver(look).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

/**
 * The headings {@link recordHeadings} saw in the page's current document.
 *
 * @param page - The page.
 * @returns Every heading text, in the order they showed.
 */
export function headings(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => (window as { __acmeHeadings?: string[] }).__acmeHeadings ?? []);
}

/**
 * Records, in every document of the context, each element that ever showed
 * the ellipsis that stands for a text whose strings are still loading, as its
 * text or its accessible name: what a page shows when the load of its code did
 * not name a feature it shows.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordMissingTexts(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const seen: string[] = [];
    (window as { __acmeMissingTexts?: string[] }).__acmeMissingTexts = seen;
    const look = (): void => {
      for (const element of document.querySelectorAll('body *')) {
        const text = element.childElementCount === 0 ? element.textContent?.trim() : '';
        if ([text, element.getAttribute('aria-label')].includes('…')) {
          seen.push(`${element.localName}.${element.className}`);
        }
      }
    };
    new MutationObserver(look).observe(document, {
      attributeFilter: ['aria-label'],
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

/**
 * The elements {@link recordMissingTexts} saw in the page's current document.
 *
 * @param page - The page.
 * @returns Each element's tag and classes, once for each time it was seen.
 */
export function missingTexts(page: Page): Promise<readonly string[]> {
  return page.evaluate(
    () => (window as { __acmeMissingTexts?: string[] }).__acmeMissingTexts ?? [],
  );
}

/** A request the app's document issued, and whether its shell had rendered by then. */
export interface IssuedRequest {
  /** The request's URL. */
  readonly url: string;
  /** Whether `tm-app` had rendered its first routed view when the app called `fetch`. */
  readonly afterShell: boolean;
}

/**
 * Records, in every document of the context, each `fetch` the page makes
 * and whether the app's first render, `tm-app` and its routed view, was in
 * the page at the call. The DOM is read in the call itself, so a request the
 * app issues in the same task that rendered counts as after the render, and
 * one issued before counts as before, with no clock between them.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordRequests(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const issued: { url: string; afterShell: boolean }[] = [];
    (window as { __acmeRequests?: typeof issued }).__acmeRequests = issued;
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      issued.push({
        url: new URL(url, location.href).href,
        // The router outlet's routed view is its next sibling.
        afterShell: document.querySelector('tm-app > router-outlet + *') !== null,
      });
      return fetch(input, init);
    };
  });
}

/**
 * The requests {@link recordRequests} saw the page's current document issue.
 *
 * @param page - The page.
 * @returns Every request, in the order the app issued them.
 */
export function issuedRequests(page: Page): Promise<readonly IssuedRequest[]> {
  return page.evaluate(() => (window as { __acmeRequests?: IssuedRequest[] }).__acmeRequests ?? []);
}

/**
 * Waits until the page's heading reads a text, and returns when it first
 * did, in milliseconds since the document's navigation started.
 *
 * @param page - The page.
 * @param text - The heading's text, or a pattern it matches.
 * @returns The time, checked on every animation frame.
 */
export async function headingShownAt(page: Page, text: string | RegExp): Promise<number> {
  const wanted = typeof text === 'string' ? { text } : { source: text.source, flags: text.flags };
  const handle = await page.waitForFunction(
    (wanted) => {
      const heading = document.querySelector('h1');
      const shown = heading?.textContent?.trim() ?? '';
      const matches =
        wanted.text !== undefined
          ? shown === wanted.text
          : new RegExp(wanted.source!, wanted.flags).test(shown);
      return matches && heading!.checkVisibility() ? performance.now() : false;
    },
    wanted as { text?: string; source?: string; flags?: string },
    { polling: 'raf' },
  );
  return (await handle.jsonValue()) as number;
}

/**
 * The CPU-bound timing budgets' multiplier: `TM_PERF_MULTIPLIER` when set,
 * else 2 on CI, whose shared runners are slower and noisier than a quiet
 * machine.
 */
export const ACME_PERF_MULTIPLIER = perfMultiplier(process.env['TM_PERF_MULTIPLIER']);

/**
 * Reads the timing budgets' multiplier.
 *
 * @param value - `TM_PERF_MULTIPLIER`, when set.
 * @returns The multiplier.
 * @throws When the value is set but is not a positive finite number, which
 *   would zero or void every budget.
 */
function perfMultiplier(value: string | undefined): number {
  if (value === undefined) {
    return process.env['CI'] ? 2 : 1;
  }
  const multiplier = Number(value);
  if (value.trim() === '' || !Number.isFinite(multiplier) || multiplier <= 0) {
    throw new Error(`TM_PERF_MULTIPLIER must be a positive number; it is '${value}'.`);
  }
  return multiplier;
}

/** How many times a timing gate measures before it judges the median. */
export const ACME_TIMING_SAMPLES = 3;

/**
 * The median of some samples: one slow sample on a busy machine moves it no
 * more than one fast sample does.
 *
 * @param samples - The samples; at least one.
 * @returns The middle sample, or the mean of the middle two.
 */
export function median(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
