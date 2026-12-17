// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { expect, test } from '../support/acme';
import { landed, openTenant } from '../support/details';
import {
  EMAIL_GREETING,
  EMAIL_ID,
  EMAIL_LATIN,
  emailDocument,
  emailFrame,
  routeEmail,
} from '../support/emails';

// The outgoing email page's body right to left (spec 0032 §14): the Arabic
// project's administrator opens the routed email at a phone's, a tablet's,
// a small laptop's and the desktop width. The page runs right to left and
// never scrolls sideways; the frame keeps the email's own direction, its
// Arabic line right to left by its own `dir` and its Latin line left to
// right, whatever the page's; and the frame holds its fixed height, 320 px
// below sm and 480 px from it, inside the page's width. The flows run
// nightly, in the Arabic project alone.

/** The widths, in CSS pixels: a phone's, a tablet's, a small laptop's and the desktop's. */
const WIDTHS = [390, 768, 992, 1440] as const;

/** The viewport's height at every width. */
const HEIGHT = 900;

/** The slack, in CSS pixels, a measured edge may sit past the viewport's by rounding. */
const SLACK = 1;

test.describe("the email body's direction at each width", () => {
  test.beforeEach(({ lang }) => {
    test.skip(lang !== 'ar', 'The right-to-left widths are the Arabic project’s alone.');
  });

  for (const width of WIDTHS) {
    test(`the frame keeps the email's own direction at ${width} px @nightly`, async ({
      page,
      cast,
    }) => {
      await page.setViewportSize({ width, height: HEIGHT });
      const email = await routeEmail(page.context());
      email.release();
      await openTenant(page, cast.admin);
      await page.goto(`/1/outgoing-emails/${String(EMAIL_ID)}`);
      await landed(page);

      // --- The page right to left, never scrolling sideways ---
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `the page scrolls sideways by ${overflow} px`).toBeLessThanOrEqual(SLACK);

      // --- The email's own direction inside the frame ---
      const body = emailDocument(page);
      await expect(body.locator('#greeting')).toHaveText(EMAIL_GREETING);
      const direction = (selector: string): Promise<string> =>
        body.locator(selector).evaluate((element) => getComputedStyle(element).direction);
      expect(await direction('#greeting'), 'the Arabic line').toBe('rtl');
      expect(await direction('#latin'), 'the Latin line').toBe('ltr');
      await expect(body.locator('#latin')).toHaveText(EMAIL_LATIN);

      // --- The frame's fixed height, inside the page's width ---
      const box = (await emailFrame(page).boundingBox())!;
      expect(box.height, 'the frame height').toBe(width < 576 ? 320 : 480);
      expect(box.x, "the frame's left edge").toBeGreaterThanOrEqual(-SLACK);
      expect(box.x + box.width, "the frame's right edge").toBeLessThanOrEqual(width + SLACK);
    });
  }
});
