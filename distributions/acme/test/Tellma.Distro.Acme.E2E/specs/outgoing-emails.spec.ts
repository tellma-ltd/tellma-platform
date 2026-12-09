// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TM_EMAIL_FRAME_POLICY } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { landed, openTenant } from '../support/details';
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

// The outgoing email page's body viewer against the real app (spec 0032
// §10.2, §13), over a routed email whose HTML sets every trap: while its
// read is held, the body's place is held; once it lands, the body shows in
// the sandboxed frame from a `blob:` URL, its Arabic line decoded as UTF-8
// though the email declares no charset, its `cid:` image from the
// attachment's file, its `data:` font, and nothing remote: no image, no style sheet, no
// refresh and no script, the page hearing nothing from the frame. A link
// with no target opens a new tab and leaves the frame as it is. A link the
// email aims at the frame itself loads the remote page when clicked, then
// the viewer shows the document again without a history entry of its own,
// so Back returns to the document once, for the click's own entry, then
// leaves the page, requesting nothing remote again. Both projects run it,
// and Firefox and WebKit run it in English.

/** How long the flow watches for a refresh or a late remote load, in milliseconds. */
const WATCH_MS = 2_000;

test.describe('the outgoing email page', () => {
  test('shows an HTML email in its sandboxed frame, its inline image resolved and nothing remote loaded @cross-engine', async ({
    page,
    cast,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const remote = await countRemote(page.context());
    const email = await routeEmail(page.context());
    await openTenant(page, cast.admin);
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
    const body = emailDocument(page);
    // The policy the frame's document carries is the one the suite's CSP watch knows as the frame's own.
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

    // --- Its data: font, which neither the frame's policy nor the app's refuses ---
    await expect
      .poll(() =>
        body
          .locator('#latin')
          .evaluate(() => [...document.fonts].map((face) => `${face.family}:${face.status}`)),
      )
      .toEqual([`${EMAIL_FONT}:loaded`]);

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

    // --- A link aimed at the frame itself: the remote page, then the document again, in place ---
    const visits: string[] = [];
    page.on('framenavigated', (navigated) => {
      if (navigated.parentFrame() === page.mainFrame()) {
        visits.push(navigated.url());
      }
    });
    const depth = await page.evaluate(() => history.length);
    await body.locator('#self').click();
    await expect.poll(() => visits).toEqual([`https://${REMOTE_HOST}/self`, shown]);
    await expect(frame).toHaveAttribute('src', shown!);
    await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
    await expect(body.locator('#remote-page')).toHaveCount(0);
    expect(remote(), 'the remote requests').toEqual([
      `https://${REMOTE_HOST}/plain`,
      `https://${REMOTE_HOST}/self`,
    ]);
    // The click's own entry, and none for the document shown again.
    expect(await page.evaluate(() => history.length)).toBe(depth + 1);

    // --- Back: the document again for the click's entry, then the page it came from ---
    await page.evaluate(() => history.back());
    await expect.poll(() => visits).toEqual([`https://${REMOTE_HOST}/self`, shown, shown, shown]);
    await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
    expect(page.url()).toContain(`/outgoing-emails/${String(EMAIL_ID)}`);
    await page.goBack();
    await expect(page).toHaveURL(before);
    expect(remote(), 'no remote request again').toHaveLength(2);
  });
});
