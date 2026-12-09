// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Download, Locator, Page, Response } from '@playwright/test';

import type { AcmeLanguage } from './acme';

// The search page's Export and Import, which the export and import flows
// share: the texts they match, the controls and the dialog, a POST to one
// of an entity's routes, and the sandbox customers each flow imports again.

/** The Export and Import texts the flows match, in a project's language. */
export interface TransferText {
  /** The Export menu's export of the grid as shown. */
  readonly exportGrid: string;
  /** The Export menu's export of every editable column, for an import. */
  readonly exportForImport: string;
  /** The import dialog's mode that updates the rows the file names. */
  readonly update: string;
  /** The toast of a job that started in the background. */
  readonly started: string;
}

/** The texts in each language, as the app's string packs word them. */
export const TRANSFER_TEXT: Readonly<Record<AcmeLanguage, TransferText>> = {
  en: {
    exportGrid: 'Export grid',
    exportForImport: 'Export for import',
    update: 'Update existing rows',
    started: 'Started in the background.',
  },
  ar: {
    exportGrid: 'تصدير الجدول',
    exportForImport: 'تصدير للاستيراد',
    update: 'تحديث الصفوف الموجودة',
    started: 'بدأ التنفيذ في الخلفية.',
  },
};

/**
 * The sandbox customers the flows import again, by code: one per flow and
 * project, so no two parallel runs write one row. An update import of a
 * customer's own export writes its values back unchanged.
 */
export const IMPORT_CODES: Readonly<
  Record<'mouse' | 'keyboard', Readonly<Record<AcmeLanguage, string>>>
> = {
  mouse: { en: 'C-050', ar: 'C-052' },
  keyboard: { en: 'C-054', ar: 'C-056' },
};

/**
 * The page header's Export: the menu's button, or the one button a menu of
 * one item becomes.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function exportButton(page: Page): Locator {
  return page.locator('tm-search-host [data-tm-export]');
}

/**
 * The page header's Import.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function importButton(page: Page): Locator {
  return page.locator('tm-search-host [data-tm-import]');
}

/**
 * The import dialog, in its modal at the document's root.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function importDialog(page: Page): Locator {
  return page.locator('tm-import-dialog');
}

/**
 * Whether a response answers a POST to one of an entity's routes in a tenant.
 *
 * @param response - The response.
 * @param tenant - The tenant's id.
 * @param route - The route under the entity's segment, such as `customers/export`.
 * @returns Whether it does.
 */
export function isPost(response: Response, tenant: number, route: string): boolean {
  return (
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === `/${tenant}/api/web/${route}`
  );
}

/**
 * Opens the Export menu with a click and clicks one of its items, which
 * downloads the file.
 *
 * @param page - The page.
 * @param item - The item's name.
 * @returns The download.
 */
export async function exportByMenu(page: Page, item: string): Promise<Download> {
  await exportButton(page).click();
  // Listening starts before the click, so a download that starts at once is not missed.
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: item }).click();
  return download;
}
