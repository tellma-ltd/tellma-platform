// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page, type Response } from '@playwright/test';
import { ADMIN_TEXT } from '../support/admin';
import { ACME_TENANTS, type AcmeText, expect, test } from '../support/acme';
import { openTenant } from '../support/details';

// The settings page against the real server (spec 0032 §7, §13, §14). None
// of these flows saves the General category, the one sensitive settings
// save, so their entries-only saves pass this suite's email-code sign-in
// without a step-up (spec 0014 §4.3). They save on the sandbox tenant: each
// save moves the tenant's settings tag, which every page connected to the
// tenant syncs on (spec 0032 §7.7), and the flows that count a page's syncs
// run on the live one.
//
// The invoicing keys are the English project's alone, and its flows on them
// run one at a time: one administrator saves a key and resets it; two save
// different keys in turn and neither is asked anything (a save expects each
// listed entry's own stamp, spec 0032 §7.6); two save the same key and the
// second is offered Overwrite. The Arabic project replaces and clears the
// Marmin integration's secret, a key of its own. Both projects watch Acme's
// own Invoicing tab preview the next invoice number as they type, and leave
// without saving.

/**
 * Signs in, warms the app up, and opens the sandbox's settings page of a
 * category, once its Edit shows.
 *
 * @param page - A fresh page.
 * @param user - The principal.
 * @param category - The category, such as `invoicing`.
 */
async function openSettings(page: Page, user: string, category: string): Promise<void> {
  await openTenant(page, user);
  await page.goto(`/${ACME_TENANTS.sandbox}/settings/${category}`);
  await expect(page.locator('.tm-details__edit')).toBeVisible();
}

/** The editor's view a save answers with, as far as the flows read it. */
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
 * @param text - The project's texts.
 * @returns The answer.
 */
async function save(page: Page, text: AcmeText): Promise<Response> {
  const saved = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith('/settings/save'),
  );
  await page.getByRole('button', { name: text.save, exact: true }).click();
  return saved;
}

/**
 * A key's field on the page.
 *
 * @param page - The page.
 * @param key - The key's name.
 * @returns Its locator.
 */
function setting(page: Page, key: string): Locator {
  return page.locator(`[data-tm-setting="${key}"]`);
}

/**
 * Enters edit mode and types a value in a key's text input.
 *
 * @param page - The page, in view mode.
 * @param text - The project's texts.
 * @param key - The key's name.
 * @param value - The value.
 */
async function editKey(page: Page, text: AcmeText, key: string, value: string): Promise<void> {
  await page.getByRole('button', { name: text.edit, exact: true }).click();
  const input = setting(page, key).locator('tm-field-editor input').first();
  await expect(input).toBeEditable();
  await input.fill(value);
  await input.blur();
}

/** A prefix no earlier run left, ending as every prefix these flows write ends. */
function freshPrefix(tag: string): string {
  return `${tag}${Date.now() % 100_000}-`;
}

test.describe('settings', () => {
  test.describe('the invoicing keys', () => {
    // The English project owns the invoicing keys, and its flows on them run one at a time.
    test.describe.configure({ mode: 'serial' });
    test.beforeEach(({ lang }) => {
      test.skip(lang !== 'en', 'The invoicing keys are the English project’s alone.');
    });

    test('saves one invoicing key, then resets it to its default', async ({ page, cast, text }) => {
      const key = 'acme.invoicing.prefix';
      await openSettings(page, cast.admin, 'invoicing');
      const chip = setting(page, key).locator('.tm-setting-field__default--shown');
      await expect(setting(page, key)).toBeVisible();

      // --- Save: the entry alone, under its own stamp, needs no step-up ---
      const value = freshPrefix('E2E');
      await editKey(page, text, key, value);
      const first = await save(page, text);
      expect(first.status()).toBe(200);
      const written = (await first.json()) as AcmeSettingsSaved;
      expect(written.details.values[key]).toBe(value);
      expect(written.details.setKeys).toContain(key);
      await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
      await expect(chip).toHaveCount(0);

      // --- Reset to default, and Save: the stored row goes, and the Default chip shows ---
      await page.getByRole('button', { name: text.edit, exact: true }).click();
      await setting(page, key).locator('.tm-setting-field__reset-button--shown').click();
      const second = await save(page, text);
      expect(second.status()).toBe(200);
      const reset = (await second.json()) as AcmeSettingsSaved;
      expect(reset.details.values[key]).toBe('INV-');
      expect(reset.details.setKeys).not.toContain(key);
      await expect(chip).toHaveCount(1);
    });

    test('two administrators save different keys in turn, and neither is asked anything', async ({
      page,
      cast,
      text,
      newContext,
    }) => {
      // Two administrators' sign-ins and warm-ups come before the flow itself.
      test.slow();
      const other = await (await newContext()).newPage();
      await openSettings(page, cast.admin, 'invoicing');
      await openSettings(other, cast.steward, 'invoicing');

      // --- Both edit at once: the first the prefix, the second the padding ---
      const prefix = freshPrefix('TWO');
      const padding = String(4 + (Date.now() % 4));
      await editKey(page, text, 'acme.invoicing.prefix', prefix);
      await editKey(other, text, 'acme.invoicing.padding', padding);

      // --- The second saves first, then the first: each save lists its own key alone ---
      expect((await save(other, text)).status()).toBe(200);
      const answer = await save(page, text);
      expect(answer.status()).toBe(200);
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      const saved = (await answer.json()) as AcmeSettingsSaved;
      expect(saved.details.values['acme.invoicing.prefix']).toBe(prefix);
      expect(saved.details.values['acme.invoicing.padding']).toBe(Number(padding));
    });

    test('two administrators save the same key, and the second is offered Overwrite', async ({
      page,
      cast,
      text,
      newContext,
    }) => {
      const key = 'acme.invoicing.prefix';
      // Two administrators' sign-ins and warm-ups come before the flow itself.
      test.slow();
      const other = await (await newContext()).newPage();
      await openSettings(page, cast.admin, 'invoicing');
      await openSettings(other, cast.steward, 'invoicing');
      const theirs = freshPrefix('THEM');
      const mine = freshPrefix('MINE');
      await editKey(other, text, key, theirs);
      await editKey(page, text, key, mine);

      // --- The other administrator's save lands first; this one's meets the stamp it moved ---
      expect((await save(other, text)).status()).toBe(200);
      const refused = await save(page, text);
      expect(refused.status()).toBe(409);
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();

      // --- Overwrite: the same entry again, over the other's value ---
      const overwritten = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/settings/save'),
      );
      await dialog.getByRole('button', { name: text.overwrite, exact: true }).click();
      const answer = await overwritten;
      expect(answer.status()).toBe(200);
      expect(((await answer.json()) as AcmeSettingsSaved).details.values[key]).toBe(mine);
      await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
    });
  });

  test('previews the next invoice number as a key changes, and leaves without saving', async ({
    page,
    cast,
    text,
    lang,
  }) => {
    await openSettings(page, cast.admin, 'invoicing');
    const preview = page.locator('.acme-invoicing-tab__preview');
    // The stored prefix and padding, whatever the English flows left: the number ends in 42.
    await expect(preview).toContainText(/\d*42/u);

    // --- Edit: the preview follows the working copy, keystroke by keystroke ---
    if (lang === 'en') {
      await editKey(page, text, 'acme.invoicing.prefix', 'PV-');
      await expect(preview).toContainText(/PV-0*42/u);
    } else {
      await editKey(page, text, 'acme.invoicing.padding', '3');
      // Every prefix the flows write ends in a hyphen, and the padding pads 42 to three digits.
      await expect(preview).toContainText('-042');
    }

    // --- Cancel, and discard the change: nothing was saved ---
    await page.getByRole('button', { name: text.cancel, exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: text.discard }).click();
    await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
  });

  test('replaces a secret without ever showing it, then clears it', async ({
    page,
    cast,
    text,
    lang,
  }) => {
    // The Marmin integration's secret is the Arabic project's alone.
    test.skip(lang !== 'ar', 'The integration secret is the Arabic project’s alone.');
    const words = ADMIN_TEXT[lang];
    const key = 'acme.integration.marminApiKey';
    const secret = `e2e-secret-${Date.now()}`;
    await openSettings(page, cast.admin, 'integration');
    const field = setting(page, key);
    await expect(field).toBeVisible();

    // --- Replace: a stored secret offers Replace; an unset one shows its empty input at once ---
    await page.getByRole('button', { name: text.edit, exact: true }).click();
    const replace = field.getByRole('button', { name: words.replace, exact: true });
    if (await replace.isVisible()) {
      await replace.click();
    }
    const input = field.locator('input[type="password"]');
    await input.fill(secret);
    const first = await save(page, text);
    expect(first.status()).toBe(200);
    // The answer and the page say a secret is stored, never what it is.
    expect(await first.text()).not.toContain(secret);
    // Not set reads Set within it in some languages, so the flow checks it is gone.
    await expect(field).not.toContainText(words.notSet);
    await expect(field).toContainText(words.set);
    await expect(page.locator('body')).not.toContainText(secret);

    // --- Clear: the save deletes it ---
    await page.getByRole('button', { name: text.edit, exact: true }).click();
    await field.getByRole('button', { name: words.clear, exact: true }).click();
    const second = await save(page, text);
    expect(second.status()).toBe(200);
    await expect(field).toContainText(words.notSet);
  });

  // Adding a language reshapes every name field of the tenant, and the run's
  // two tenants are shared by flows that type into those fields in parallel.
  test.fixme('adds a content language, whose name field then appears (needs an isolated tenant)', () => {});
});
