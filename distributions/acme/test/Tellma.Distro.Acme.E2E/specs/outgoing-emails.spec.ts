// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { expect, test } from '../support/acme';
import { landed, openTenant } from '../support/details';
import {
  countRemote,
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
// attachment's file, and nothing remote: no image, no style sheet, no
// refresh and no script, the page hearing nothing from the frame. A link
// the email aims at the frame itself sends its one request when clicked,
// then the viewer shows the document again. Both projects run it, and
// Firefox and WebKit run it in English.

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

    // --- Its Arabic line, decoded as UTF-8, and its inline image from the attachment ---
    await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
    await expect
      .poll(() => body.locator('#inline').evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(1);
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

    // --- A link aimed at the frame itself: its one request, then the document again ---
    await body.locator('#self').click();
    await expect(frame).not.toHaveAttribute('src', shown!);
    await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
    await expect(body.locator('#remote-page')).toHaveCount(0);
    expect(remote(), 'the remote requests').toEqual([`https://${REMOTE_HOST}/self`]);
  });
});
