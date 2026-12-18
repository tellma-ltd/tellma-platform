// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { TM_EMAIL_FRAME_POLICY, tmCspWatch } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { firstRow, landed, openTenant } from '../support/details';
import {
  countRemote,
  EMAIL_FONT,
  EMAIL_GREETING,
  EMAIL_ID,
  emailDocument,
  emailFrame,
  listenForMessages,
  messages,
  REMOTE_HOST,
  routeEmail,
  SCRIPT_RAN,
} from '../support/emails';
import { settleRead } from '../support/search';

// The outgoing email page's body viewer against the real app (spec 0032 §10.2, §13), over a routed
// email whose HTML sets every trap. While its read is held, the body's place is held; once it
// lands, the body shows in the sandboxed frame from a `blob:` URL. Both projects and Firefox and
// WebKit (in English) run that much, over the email without its traps, and then the frame's
// document, over the email with them: its Arabic line decoded as UTF-8 though the email declares
// no charset, its `cid:` image from the attachment's file, and nothing remote: no image, no style
// sheet, no refresh and no script, the page hearing nothing from the frame. Its `data:` font shows:
// the frame's own policy admits it, and so does the app's, which applies in the frame too. A link
// with no target opens a new tab and leaves the frame as it is. A link the email aims at the frame
// itself is refused by the app's frame-src, so nothing remote loads there either, and the frame
// shows the email again: Chromium shows its error page first under the click's entry, then the
// viewer shows the document again without an entry of its own; WebKit commits the document again
// and Firefox keeps it, neither adding an entry. Back returns to the document once for each entry
// the click added, then leaves the page, requesting nothing remote.
// Unrouted, the real server's emails: the list, its filter for the emails that need attention,
// and the development data's sample email, which waits pending, opened from its id: its state
// badge, its message and delivery cards, its body in the frame with its `cid:` image read from
// its attachment's file, and that file in the Attachments card, through the real file endpoint.

/** The subject of the development data's sample email, which no flow sends or changes. */
const SAMPLE_SUBJECT = 'Your Acme statement';

/** A line of the sample email's HTML body. */
const SAMPLE_TEXT = 'Your statement for this month is ready.';

/** The file name of the sample email's inline image, its one attachment. */
const SAMPLE_IMAGE = 'acme-logo.png';

/** The pending state's badge, in each project's language. */
const PENDING: Readonly<Record<AcmeLanguage, string>> = {
  en: 'Pending',
  ar: 'قيد الانتظار',
};

/** How long the flow watches for a refresh or a late remote load, in milliseconds. */
const WATCH_MS = 2_000;

/** How an engine shows a link the email aims at its frame, which the app's frame-src refuses. */
interface SelfLink {
  /** The frame's navigations after the click, given the document's URL. */
  readonly visits: (shown: string) => readonly string[];
  /** The history entries the click adds. */
  readonly entries: number;
  /** The frame's navigations once Back has gone through those entries. */
  readonly back: (shown: string) => readonly string[];
}

/** How each engine shows the refused link. */
const SELF_LINK: Readonly<Record<string, SelfLink>> = {
  // Its error page stands in for the refused one, then the viewer shows the document again; Back
  // shows the document for the click's entry and the viewer shows it once more.
  chromium: {
    visits: (shown) => ['chrome-error://chromewebdata/', shown],
    entries: 1,
    back: (shown) => ['chrome-error://chromewebdata/', shown, shown, shown],
  },
  // The frame keeps its document, and the click adds no entry.
  firefox: { visits: () => [], entries: 0, back: () => [] },
  // The frame commits its document again, and the click adds no entry.
  webkit: { visits: (shown) => [shown], entries: 0, back: (shown) => [shown] },
};

/** What a flow opened: the remote requests, the page before the email, and the email's frame. */
interface OpenedEmail {
  /** The remote requests so far. */
  readonly remote: () => readonly string[];
  /** The page's URL before the email opened. */
  readonly before: string;
  /** The email's frame. */
  readonly frame: Locator;
}

/**
 * Opens the routed email, holding its read until the body's place shows, and
 * checks the sandboxed frame it lands in.
 *
 * @param page - The page.
 * @param user - The user who opens it.
 * @param traps - Whether the email's HTML sets its traps.
 * @returns What the flow opened.
 */
async function openEmail(page: Page, user: string, traps: boolean): Promise<OpenedEmail> {
  await page.setViewportSize({ width: 1440, height: 900 });
  const remote = await countRemote(page.context());
  const email = await routeEmail(page.context(), traps);
  await openTenant(page, user);
  const before = page.url();
  await listenForMessages(page);
  await page.goto(`/1/outgoing-emails/${String(EMAIL_ID)}`);

  // --- While the read is held, the body's place is held ---
  await expect
    .poll(() => email.reads(), { message: 'the page reads the email' })
    .toBeGreaterThan(0);
  await expect(page.locator('tm-email-body [data-tm-email-pending]')).toBeVisible();
  await expect(emailFrame(page)).toHaveCount(0);
  email.release();
  await landed(page);

  // --- The sandboxed frame, from a blob: URL ---
  const frame = emailFrame(page);
  await expect(frame).toHaveAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
  await expect(frame).toHaveAttribute('src', /^blob:/u);
  return { remote, before, frame };
}

test.describe('the outgoing email page', () => {
  // Once the worker controls the page it carries the email's read and its
  // attachment's file, and only Chromium routes a worker's requests: in
  // Firefox and WebKit they would reach the server past the routes. There
  // the worker is blocked, so every request is the page's own; Chromium keeps
  // it, and with it the warm-up that signs in.
  test.use({
    serviceWorkers: async ({ browserName }, use) => {
      await use(browserName === 'chromium' ? 'allow' : 'block');
    },
  });

  test("holds the body's place while the email is read, then shows it in a sandboxed frame from a blob: URL @cross-engine", async ({
    page,
    cast,
  }) => {
    // Without the traps, so nothing in the frame's document is refused.
    const { remote } = await openEmail(page, cast.admin, false);
    expect(remote(), 'the remote requests').toEqual([]);
  });

  test('shows an HTML email in its sandboxed frame, its inline image resolved and nothing remote loaded @cross-engine', async ({
    page,
    cast,
  }) => {
    const { remote, frame } = await openEmail(page, cast.admin, true);

    // --- The frame's own policy, the one the suite's CSP watch knows as the frame's ---
    const body = emailDocument(page);
    await expect(body.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
      'content',
      TM_EMAIL_FRAME_POLICY,
    );

    // --- Its Arabic line, decoded as UTF-8, and its inline image from the attachment ---
    await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
    await expect
      .poll(() => body.locator('#inline').evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(1);
    // The remote host answers the pixel with a real PNG: a width of 0 means the frame refused it.
    expect(
      await body.locator('#remote').evaluate((image: HTMLImageElement) => image.naturalWidth),
    ).toBe(0);

    // --- Nothing remote, no refresh and no script, however long the frame is watched ---
    const shown = await frame.getAttribute('src');
    await page.waitForTimeout(WATCH_MS);
    expect(remote(), 'the remote requests').toEqual([]);
    await expect(frame).toHaveAttribute('src', shown!);
    await expect(body.locator('#remote-page')).toHaveCount(0);
    const heard = await messages(page);
    expect(heard, 'the page listens').not.toContain('(not listening)');
    expect(heard, "the email's script").not.toContain(SCRIPT_RAN);

    // --- A link with no target: a new tab, the frame left as it is ---
    const tab = page.context().waitForEvent('page');
    await body.locator('#plain').click();
    const opened = await tab;
    await expect.poll(() => opened.url()).toBe(`https://${REMOTE_HOST}/plain`);
    await opened.close();
    await expect(frame).toHaveAttribute('src', shown!);
    await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
    expect(remote(), 'the remote requests').toEqual([`https://${REMOTE_HOST}/plain`]);
  });

  test('refuses the remote page a link aims at the frame itself, then shows the email again in place @cross-engine', async ({
    browser,
    cast,
    browserName,
  }) => {
    const engine = SELF_LINK[browserName]!;
    // A context of its own, with a policy watch of its own: the app's frame-src refuses the
    // remote page, and that one violation is the policy at work, which the suite's watch would
    // count against the flow.
    const context = await browser.newContext({
      baseURL: test.info().project.use.baseURL,
      ignoreHTTPSErrors: true,
      locale: test.info().project.use.locale,
    });
    try {
      const watch = await tmCspWatch(context);
      const page = await context.newPage();
      const { remote, before, frame } = await openEmail(page, cast.admin, true);
      const body = emailDocument(page);
      await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
      const shown = await frame.getAttribute('src');

      // --- A link aimed at the frame itself: refused, then the document again, in place ---
      const visits: string[] = [];
      page.on('framenavigated', (navigated) => {
        if (navigated.parentFrame() === page.mainFrame()) {
          visits.push(navigated.url());
        }
      });
      const depth = await page.evaluate(() => history.length);
      await body.locator('#self').click();
      // Refused, then the email is back as the engine shows it.
      await expect.poll(() => watch.violations()).toHaveLength(1);
      await expect.poll(() => visits).toEqual(engine.visits(shown!));
      // A row an engine meets at once (Firefox's empty one, WebKit's single visit) would hide
      // a late navigation: the frame is watched a while longer, and its navigations must not
      // change.
      await page.waitForTimeout(WATCH_MS);
      expect(visits, 'the frame after the refusal').toEqual(engine.visits(shown!));
      await expect(frame).toHaveAttribute('src', shown!);
      await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
      await expect(body.locator('#remote-page')).toHaveCount(0);
      expect(remote(), 'the remote requests').toEqual([]);
      expect(watch.violations(), 'the refusal, against the app policy').toEqual([
        {
          page: page.url(),
          directive: 'frame-src',
          blocked: `https://${REMOTE_HOST}`,
          source: '',
        },
      ]);
      // The click's own entry, if the engine adds one, and none for the document shown again.
      expect(await page.evaluate(() => history.length)).toBe(depth + engine.entries);

      // --- Back: the document again for each entry of the click's, then the page it came from ---
      for (let entry = 0; entry < engine.entries; entry++) {
        await page.evaluate(() => history.back());
      }
      await expect.poll(() => visits).toEqual(engine.back(shown!));
      await page.waitForTimeout(WATCH_MS);
      expect(visits, 'the frame after Back').toEqual(engine.back(shown!));
      await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
      expect(page.url()).toContain(`/outgoing-emails/${String(EMAIL_ID)}`);
      await page.goBack();
      await expect(page).toHaveURL(before);
      expect(remote(), 'no remote request at all').toEqual([]);
      expect(watch.violations(), 'no other violation').toHaveLength(1);
    } finally {
      await context.close();
    }
  });

  test("shows an HTML email's data: font, which the frame's own policy admits @cross-engine", async ({
    page,
    cast,
  }) => {
    await openEmail(page, cast.admin, true);
    const body = emailDocument(page);
    await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);

    // The frame inherits the app's policy beside its own, whether the page is answered by the
    // server or by the service worker, and both admit the email's data: font.
    await expect
      .poll(() =>
        body
          .locator('#latin')
          .evaluate(() => [...document.fonts].map((face) => `${face.family}:${face.status}`)),
      )
      .toEqual([`${EMAIL_FONT}:loaded`]);
  });
});

test.describe("the real server's outgoing emails", () => {
  test('lists the emails, filters those that need attention, and opens a real email with its inline image and attachment', async ({
    page,
    cast,
    lang,
  }) => {
    const client = await openTenant(page, cast.admin);

    // --- The list, read from the server ---
    await settleRead(page, 'outgoing-emails', () => page.goto('/1/outgoing-emails'));
    await expect(page.locator('tm-banner-host [role="alert"]')).toHaveCount(0);

    // --- The emails that need attention: the filter's read is accepted ---
    await page.locator('tm-search-host [data-tm-filters]').click();
    await page.locator('[data-tm-filters-custom="attention"]').getByRole('switch').check();
    const filtered = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/outgoing-emails/query'),
    );
    await settleRead(page, 'outgoing-emails', () =>
      page.locator('[data-tm-filters-apply]').click(),
    );
    expect((await filtered).status()).toBe(200);
    await expect(page).toHaveURL(/[?&]x\.attention=1(?:&|$)/u);

    // --- The sample email, opened by its id: its state, its message and its delivery ---
    const [id] = await firstRow(
      page,
      client,
      'outgoing-emails',
      'Id',
      `Subject = '${SAMPLE_SUBJECT}'`,
    );
    expect(typeof id, 'the sample email').toBe('number');
    await page.goto(`/1/outgoing-emails/${String(id)}`);
    await landed(page);
    await expect(page.locator('[data-tm-email-badge="state"]')).toHaveText(PENDING[lang]);
    await expect(page.locator('tm-details-card#message')).toContainText(SAMPLE_SUBJECT);
    await expect(page.locator('tm-details-card#delivery')).toBeVisible();

    // --- Its body in the sandboxed frame, the inline image read from the attachment's file ---
    await expect(emailFrame(page)).toHaveAttribute('src', /^blob:/u);
    const body = emailDocument(page);
    await expect(body.locator('body')).toContainText(SAMPLE_TEXT);
    await expect
      .poll(() =>
        body
          .locator('img')
          .first()
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);

    // --- The attachment, whose link the file endpoint answers ---
    // The list's body loads once the card comes into view.
    const files = page.locator('tm-details-card#attachments tm-child-files');
    await files.scrollIntoViewIfNeeded();
    const attachment = files.getByRole('link', { name: SAMPLE_IMAGE });
    await expect(attachment).toBeVisible();
    const href = await attachment.getAttribute('href');
    // Playwright's own HTTP client can see a reset before any answer; a GET has no side effects, so retry it once.
    const file = await page.request.get(new URL(href!, page.url()).href, { maxRetries: 1 });
    expect(file.status()).toBe(200);
    expect(file.headers()['content-type']).toContain('image/png');
  });
});
