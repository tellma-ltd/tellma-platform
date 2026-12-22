// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page } from '@playwright/test';

import { expect, test } from '../support/acme';
import { ADMIN_TEXT } from '../support/admin';
import { DETAILS, firstRow, landed, openTenant } from '../support/details';

// The signature's paper at every width (spec 0032 §4.7): 480 by 220 where it
// fits, and narrower with its ratio on a phone, where the editor's buttons
// and the crop bar must stay on screen and usable. The flow edits a user's
// Signature tab and My settings' signature card at a laptop's and two
// phones' widths, picks a picture, crops it and reaches its three actions.
// Nothing is saved: each edit is cancelled, which drops the staged picture.

/** The viewport widths, in CSS pixels, and whether the paper fits at its full size. */
const WIDTHS = [
  { width: 1280, full: true },
  { width: 390, full: false },
  { width: 320, full: false },
] as const;

/** The paper's full size, in CSS pixels. */
const PAPER = { width: 480, height: 220 } as const;

/** A PNG of a size, drawn by the page. */
async function picture(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 200;
    canvas.getContext('2d')!.fillRect(100, 80, 400, 40);
    return canvas.toDataURL('image/png');
  });
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/**
 * Edits the page's signature: picks a picture, crops it with the bar, and
 * reaches each of its actions, then cancels the edit.
 *
 * @param page - The page, in view mode with the signature on screen.
 * @param full - Whether the paper fits at its full size.
 * @param discard - The words of the button that drops the edit.
 */
async function editSignature(page: Page, full: boolean, discard: string): Promise<void> {
  const signature = page.locator('tm-signature-field');
  await expect(signature).toBeVisible();
  await page.locator(DETAILS.edit).click();
  const image = signature.locator('tm-image');
  await expect(image).toBeVisible();

  // --- The paper: its full size where it fits, else its ratio within the screen ---
  await image.scrollIntoViewIfNeeded();
  const box = (await image.boundingBox())!;
  if (full) {
    expect([box.width, box.height]).toEqual([PAPER.width, PAPER.height]);
  } else {
    expect(box.width).toBeLessThan(page.viewportSize()!.width);
    expect(box.width / box.height).toBeCloseTo(PAPER.width / PAPER.height, 1);
  }

  // --- A trial click passes only on a control that is on screen, unclipped and uncovered ---
  const usable = (control: Locator): Promise<void> => control.click({ trial: true });

  // --- Pick a picture, then crop it: the bar's slider and Done ---
  await usable(signature.locator('[data-tm-image-action="replace"]'));
  const uploaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().includes('/blobs/user-signature'),
  );
  await signature.locator('input[type="file"]').setInputFiles({
    name: 'signature.png',
    mimeType: 'image/png',
    buffer: await picture(page),
  });
  await usable(signature.locator('.tm-image__zoom'));
  // The pick uploads at once. Until it has landed the edit holds no change to
  // discard, and one that lands after Done puts the stored picture, which has
  // no Crop, in the pick's place.
  expect((await uploaded).ok()).toBe(true);
  await expect(signature.locator('.tm-value-editor__blob')).not.toHaveAttribute('aria-busy');
  await signature.locator('.tm-image__done').click();

  // --- The picked signature's three actions, the last of them used ---
  await usable(signature.locator('[data-tm-image-action="replace"]'));
  await usable(signature.locator('[data-tm-image-action="adjust"]'));
  await usable(signature.locator('[data-tm-image-action="remove"]'));

  // --- Cancel, dropping the picked signature ---
  await page.locator(DETAILS.cancel).click();
  await page.getByRole('alertdialog').getByRole('button', { name: discard }).click();
  await expect(page.locator(DETAILS.edit)).toBeVisible();
}

test.describe('the signature on its paper', () => {
  for (const { width, full } of WIDTHS) {
    test(`edits on a user's Signature tab and on My settings at ${width} px`, async ({
      page,
      cast,
      lang,
      text,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const client = await openTenant(page, cast.admin);

      // --- A person's Signature tab ---
      const [user] = await firstRow(page, client, 'users', 'Id', "Email = 'new-user@example.com'");
      await page.goto(`/1/users/${String(user)}`);
      await landed(page);
      await page.getByRole('tab', { name: ADMIN_TEXT[lang].signatureTab, exact: true }).click();
      await editSignature(page, full, text.discard);

      // --- My settings' signature card ---
      await page.goto('/1/me/profile');
      await landed(page);
      await editSignature(page, full, text.discard);
    });
  }
});
