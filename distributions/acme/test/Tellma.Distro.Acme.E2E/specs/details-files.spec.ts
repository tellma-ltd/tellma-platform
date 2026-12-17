// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';

import { blockServiceWorkerOffChromium, expect, test } from '../support/acme';
import {
  customerId,
  DETAILS,
  DETAILS_CUSTOMERS,
  DETAILS_INVOICES,
  DETAILS_TEXT,
  enterEdit,
  field,
  firstRow,
  invoiceId,
  landed,
  openTenant,
} from '../support/details';

// Files on the details page against the real server (spec 0031 §6.4, §6.6,
// §8.1): a customer's picture is picked, fitted, uploaded and saved, then
// replaced the same way, each save storing a new file; and a file dropped on
// an invoice's Attachments tab uploads at once and is listed once the
// invoice is saved. Each flow edits a record of its own in each language,
// so the projects run in parallel and again on a database a previous run
// kept, which keeps every earlier picture and attachment.

/**
 * A square PNG of one colour, drawn by the page's own canvas.
 *
 * @param page - A page of the app.
 * @param colour - The CSS colour.
 * @returns The file's bytes.
 */
async function squarePng(page: Page, colour: string): Promise<Buffer> {
  // A document canvas, which every engine has, unlike an offscreen one.
  const encoded = await page.evaluate((colour) => {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const context = canvas.getContext('2d')!;
    context.fillStyle = colour;
    context.fillRect(0, 0, 96, 96);
    return canvas.toDataURL('image/png').slice('data:image/png;base64,'.length);
  }, colour);
  return Buffer.from(encoded, 'base64');
}

/**
 * Picks a picture in the customer's Picture field, fits it as it opens and
 * waits for its upload, which starts with the pick: the staged picture then
 * shows before any save, either as the uploaded file or, when the upload
 * landed while the fit pane was still open, as the picked file's local
 * preview.
 *
 * @param page - The page, in edit mode.
 * @param png - The picture's bytes.
 * @param name - The file's name.
 */
async function pickPicture(page: Page, png: Buffer, name: string): Promise<void> {
  const picture = field(page, 'ImageId');
  // The uploaded file or the local preview: the box shows one or the other.
  const image = picture.locator('tm-image img');
  // The picture shown before the pick, if any, which the staged one must replace.
  const before = (await image.count()) > 0 ? await image.getAttribute('src') : null;
  // The image's chrome picks through its Replace button, empty or not.
  const chooser = page.waitForEvent('filechooser');
  await picture.locator('[data-tm-image-action="replace"]').click();
  await (await chooser).setFiles({ name, mimeType: 'image/png', buffer: png });
  // The fit pane opens on the picked picture; Done keeps the fit it starts with.
  await picture.locator('.tm-image__done').click();
  await expect(picture.locator('tm-image-edit-pane')).toHaveCount(0);
  await expect(picture.locator('tm-progress-ring')).toHaveCount(0);
  // The staged picture shows before the save, in place of the one shown before.
  await expect(image).toBeVisible();
  await expect.poll(() => image.getAttribute('src')).not.toBe(before);
}

/**
 * Saves the record and waits for its answer and for view mode.
 *
 * @param page - The page, in edit mode.
 * @param segment - The entity's segment.
 */
async function save(page: Page, segment: string): Promise<void> {
  const saved = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith(`/${segment}/save`),
  );
  await page.locator(DETAILS.save).click();
  expect((await saved).status()).toBe(200);
  await expect(page.locator(DETAILS.edit)).toBeFocused();
}

test.describe('details files', () => {
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();

  test("a customer's picture is picked, fitted and saved, then replaced @cross-engine", async ({
    page,
    cast,
    lang,
  }) => {
    const code = DETAILS_CUSTOMERS[lang].picture;
    const client = await openTenant(page, cast.admin);
    const id = await customerId(page, client, code);
    const imageOf = async (): Promise<unknown> =>
      (await firstRow(page, client, 'customers', 'ImageId', `Code = '${code}'`))[0];
    await page.goto(`/1/customers/${id}`);
    await landed(page);

    // --- A first picture: picked, fitted, uploaded, saved, then shown in view mode ---
    const before = await imageOf();
    await enterEdit(page);
    await pickPicture(page, await squarePng(page, '#1e6fd9'), 'first.png');
    await save(page, 'customers');
    const first = await imageOf();
    expect(first).not.toBeNull();
    expect(first).not.toBe(before);
    await expect(field(page, 'ImageId').locator('img.tm-image__img')).toBeVisible();

    // --- Replaced: another picture, through the field's Replace, stored as another file ---
    await enterEdit(page);
    // The stored picture loads in the editor first: a load that fails shows a notice instead.
    await expect(field(page, 'ImageId').locator('img.tm-image__img')).toBeVisible();
    await expect(field(page, 'ImageId').locator('.tm-image__notice--visible')).toHaveCount(0);
    await pickPicture(page, await squarePng(page, '#d9861e'), 'second.png');
    await save(page, 'customers');
    const second = await imageOf();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    await expect(field(page, 'ImageId').locator('img.tm-image__img')).toBeVisible();
  });

  test("a file dropped on an invoice's Attachments tab uploads and is listed once saved", async ({
    page,
    cast,
    lang,
  }) => {
    const words = DETAILS_TEXT[lang];
    const client = await openTenant(page, cast.admin);
    const id = await invoiceId(page, client, DETAILS_INVOICES[lang]);
    const name = `notes-${lang}-${Date.now()}.txt`;
    await page.goto(`/1/sales-invoices/${id}`);
    await landed(page);

    // --- The Attachments tab, in edit mode: the file uploads as it is chosen ---
    await enterEdit(page);
    await page.getByRole('tab', { name: new RegExp(`^${words.attachments}`) }).click();
    const chooser = page.waitForEvent('filechooser');
    // The drop zone is itself the button that opens the file chooser.
    await page.locator('tm-child-files tm-dropzone').click();
    await (
      await chooser
    ).setFiles({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(`Attached by the ${lang} flow.\n`),
    });
    const row = page.locator('.tm-child-files-editor__item').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).not.toHaveAttribute('aria-busy', 'true');

    // --- Saved: the file is listed in view mode, under its tab ---
    await save(page, 'sales-invoices');
    await expect(page.locator('tm-child-files').getByText(name)).toBeVisible();
  });
});
