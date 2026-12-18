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
// kept, which keeps every earlier picture and attachment. A PDF attached in
// edit mode opens in the file viewer's frame in every engine, under the
// app's own content security policy, and is never saved.

/** The open invoice the PDF flow attaches a file to, in every project; the flow never saves it. */
const PREVIEW_INVOICE = 10;

/** What a browser with no PDF viewer of its own does with the PDF the viewer frames. */
interface PdfOutcome {
  /**
   * Whether the frame's load of the PDF ends "Frame load interrupted": WebKit's
   * word for a response it has admitted to the frame and then declines to
   * display. A frame the app's policy refuses ends "Load request cancelled"
   * instead, and commits an empty document in the PDF's place.
   */
  readonly interrupted: boolean;
  /** Whether the browser hands the PDF to a download. */
  readonly downloaded: boolean;
}

/**
 * What each engine does with the framed PDF on the system the suite runs on.
 * No headless engine here shows a PDF in a frame. Chromium and Firefox hand
 * it to a download on every system, before any policy applies to the frame.
 * WebKit admits the frame first, under the app's policy, then interrupts the
 * load; on Windows it hands the PDF to a download, and on Linux it does not.
 *
 * @param engine - The browser engine's name.
 * @returns The outcome the flow requires there.
 */
function pdfOutcome(engine: string): PdfOutcome {
  return engine === 'webkit'
    ? { interrupted: true, downloaded: process.platform === 'win32' }
    : { interrupted: false, downloaded: true };
}

/** How long the flow watches the frame after its load ends, for a late download or document. */
const PDF_SETTLE_MS = 2_000;

/**
 * A one-page PDF that shows a line of text, its cross-reference offsets
 * counted from its own bytes.
 *
 * @param text - The line, in ASCII.
 * @returns The file's bytes.
 */
function onePagePdf(text: string): Buffer {
  const content = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  // --- The body, noting where each object starts ---
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  // --- The cross-reference table and the trailer ---
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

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

  test('a PDF attached to an invoice opens in the file viewer, framed by the app @cross-engine', async ({
    page,
    browserName,
    cast,
    lang,
  }) => {
    const outcome = pdfOutcome(browserName);
    const downloads: string[] = [];
    page.on('download', (download) => {
      downloads.push(download.url());
    });
    // The object URLs whose loads failed, each with the engine's reason.
    const failed: string[] = [];
    page.on('requestfailed', (request) => {
      if (request.url().startsWith('blob:')) {
        failed.push(`${request.url()}: ${request.failure()?.errorText ?? ''}`);
      }
    });
    // The viewer frames a PDF only where the browser reports a viewer of its
    // own, which a headless browser may not; the frame is what is tested.
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true }),
    );
    // A frame the app's policy refuses to its own page shows only on the console.
    const refusals: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('frame-ancestors')) {
        refusals.push(message.text());
      }
    });
    const client = await openTenant(page, cast.admin);
    const id = await invoiceId(page, client, PREVIEW_INVOICE);
    await page.goto(`/1/sales-invoices/${id}`);
    await landed(page);

    // --- A PDF, chosen on the Attachments tab in edit mode: it uploads at once ---
    await enterEdit(page);
    await page.getByRole('tab', { name: new RegExp(`^${DETAILS_TEXT[lang].attachments}`) }).click();
    const name = `preview-${test.info().project.name}-${Date.now()}.pdf`;
    const chooser = page.waitForEvent('filechooser');
    await page.locator('tm-child-files tm-dropzone').click();
    await (
      await chooser
    ).setFiles({ name, mimeType: 'application/pdf', buffer: onePagePdf('Previewed by the flow') });
    const row = page.locator('.tm-child-files-editor__item').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row).not.toHaveAttribute('aria-busy', 'true');

    // --- Its chip opens the viewer, whose frame shows the PDF's object URL ---
    await row.locator('a').first().click();
    const frame = page.locator('tm-file-preview-content iframe.tm-preview__frame');
    await expect(frame).toHaveAttribute('src', /^blob:/u);
    // The browser's own viewer is trusted UI, which no sandbox may hold.
    await expect(frame).not.toHaveAttribute('sandbox');
    const url = await frame.getAttribute('src');
    // The document reaches the browser as the engine takes it on this system.
    // A frame the app's policy refuses never gets that far: WebKit cancels its
    // load, commits an empty document at the PDF's URL and downloads nothing.
    if (outcome.interrupted) {
      await expect.poll(() => failed).toEqual([`${url}: Frame load interrupted`]);
    }
    if (outcome.downloaded) {
      await expect.poll(() => downloads).toEqual([url]);
    }
    await page.waitForTimeout(PDF_SETTLE_MS);
    expect(downloads, 'the downloads of the PDF').toEqual(outcome.downloaded ? [url] : []);
    expect(
      page.frames().map((each) => each.url()),
      'no document committed at the PDF URL',
    ).not.toContain(url);
    expect(refusals).toEqual([]);
  });
});
