// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page, type Response } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { ACME_TENANTS, type AcmeLanguage, expect, test } from '../support/acme';

// The settings page against the real server (spec 0032 §7): the
// administrator opens the Invoicing tab, changes one key and saves it, then
// resets it to its default and saves again, the key's Default chip
// following the stored row. Invoicing is not the General category, whose
// save is the one sensitive settings save, so an entries-only save passes
// this suite's email-code sign-in without a step-up (spec 0014 §4.3). Each
// project edits a key of its own, the English the invoice prefix and the
// Arabic its padding, so the projects run in parallel: a save expects each
// listed entry's own stamp, and two keys never conflict (spec 0032 §7.6).
// The flow saves on the sandbox tenant: each save moves the tenant's
// settings tag, which every page connected to the tenant syncs on (spec
// 0032 §7.7), and the flows that count a page's syncs run on the live one.

/** The key each project edits, and the value it writes, by the project's language. */
interface AcmeEditedSetting {
  /** The key's name. */
  readonly key: string;
  /** The key's default, which the reset writes back. */
  readonly defaultValue: string | number;
  /**
   * The value the save writes, different from the one the field holds.
   *
   * @param current - The field's text before the edit.
   * @returns The text to type.
   */
  readonly next: (current: string) => string;
}

/** The key each project edits. */
const EDITED: Readonly<Record<AcmeLanguage, AcmeEditedSetting>> = {
  en: {
    key: 'acme.invoicing.prefix',
    defaultValue: 'INV-',
    next: () => `E2E${Date.now() % 100_000}-`,
  },
  ar: {
    key: 'acme.invoicing.padding',
    defaultValue: 5,
    next: (current) => (latin(current).trim() === '7' ? '8' : '7'),
  },
};

/**
 * Text with Arabic-Indic digits as Latin ones, as a number field in Arabic may show them.
 *
 * @param text - The text.
 * @returns The text with Latin digits.
 */
function latin(text: string): string {
  return text.replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x660));
}

/** The editor's view a save answers with, as far as the flow reads it. */
interface AcmeSettingsSaved {
  /** The editor's view after the save. */
  readonly details: {
    /** The values, by key. */
    readonly values: Readonly<Record<string, unknown>>;
    /** The keys a row is stored for. */
    readonly setKeys: readonly string[];
  };
}

/**
 * Clicks Save and waits for the settings save's answer.
 *
 * @param page - The page.
 * @param save - The Save button's name.
 * @returns The answer.
 */
async function save(page: Page, save: string): Promise<Response> {
  const saved = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith('/settings/save'),
  );
  await page.getByRole('button', { name: save, exact: true }).click();
  return saved;
}

test.describe('settings', () => {
  test('saves one invoicing key, then resets it to its default', async ({
    page,
    cast,
    text,
    lang,
  }) => {
    const edited = EDITED[lang];
    await signInAs(page, cast.admin);
    await page.goto(`/${ACME_TENANTS.sandbox}/settings/invoicing`);
    const field = page.locator(`[data-tm-setting="${edited.key}"]`);
    const chip = field.locator('.tm-setting-field__default--shown');
    await expect(field).toBeVisible();

    // --- Edit: a new value in the key's control ---
    await page.getByRole('button', { name: text.edit, exact: true }).click();
    const input = field.locator('tm-field-editor input').first();
    await expect(input).toBeEditable();
    const value = edited.next(await input.inputValue());
    await input.fill(value);
    await input.blur();

    // --- Save: the entry alone, under its own stamp, needs no step-up ---
    const first = await save(page, text.save);
    expect(first.status()).toBe(200);
    const written = (await first.json()) as AcmeSettingsSaved;
    expect(String(written.details.values[edited.key])).toBe(value);
    expect(written.details.setKeys).toContain(edited.key);
    await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
    await expect(chip).toHaveCount(0);

    // --- Reset to default, and Save: the stored row goes, and the Default chip shows ---
    await page.getByRole('button', { name: text.edit, exact: true }).click();
    await field.locator('.tm-setting-field__reset-button--shown').click();
    const second = await save(page, text.save);
    expect(second.status()).toBe(200);
    const reset = (await second.json()) as AcmeSettingsSaved;
    expect(reset.details.values[edited.key]).toBe(edited.defaultValue);
    expect(reset.details.setKeys).not.toContain(edited.key);
    await expect(chip).toHaveCount(1);
  });
});
