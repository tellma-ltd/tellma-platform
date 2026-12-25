// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page } from '@playwright/test';

import {
  ADMIN_TEXT,
  nextSave,
  permissionCell,
  saveStepped,
  saveSteppingUp,
  withPasskey,
} from '../support/admin';
import { ACME_TENANTS, type AcmeLanguage, expect, test } from '../support/acme';
import { DETAILS, openTenant } from '../support/details';

// The stock admin pages from the keyboard (spec 0032 §14, WCAG AA): Tab
// moves between the controls, Enter and Space press them, the arrows move
// within a radio group and across a grid's cells, F2 opens a cell's popup,
// Tab moves inside it and Mod+Enter commits it, and a dialog keeps the focus
// until it closes. On every pull request the administrator changes an
// Invoicing setting and resets it to its default, and gives a new user's
// membership a one-hour window, neither of which is saved. Nightly, the
// steward, which steps up with a passkey of its own, adds a filtered
// permission whose filter the save refuses and fixes it from the error
// summary, then invites a person and issues and copies a service account's
// credentials. A flow may click a field to type in it, as a pointer does
// nothing a key could not; every press of a control is a key. Tab cycles
// inside the Invite dialog, and each dialog gives the focus back to the
// button that opened it. Both projects
// run every flow, the arrows across a grid's cells following the reading
// direction.

/** The words the flows match beyond the admin strings, in a project's language. */
interface KeyboardText {
  /** The Customers resource's label. */
  readonly customers: string;
  /** The Read action's label. */
  readonly read: string;
  /** The Individual option of a user's Kind. */
  readonly individual: string;
  /** The Service account option of a user's Kind. */
  readonly service: string;
  /** The Issue credentials action. */
  readonly issueCredentials: string;
}

/** The words in each language, as the server's labels and the platform's strings word them. */
const KEYBOARD_TEXT: Readonly<Record<AcmeLanguage, KeyboardText>> = {
  en: {
    customers: 'Customers',
    read: 'Read',
    individual: 'Individual',
    service: 'Service account',
    issueCredentials: 'Issue credentials',
  },
  ar: {
    customers: 'العملاء',
    read: 'قراءة',
    individual: 'فرد',
    service: 'حساب خدمة',
    issueCredentials: 'إصدار بيانات الاعتماد',
  },
};

/** The invoice prefix's default, which Reset writes back. */
const DEFAULT_PREFIX = 'INV-';

/** A filter that names no field of a customer, which the save refuses. */
const BAD_FILTER = 'Nmae = 1';

/** A filter the server accepts on customers. */
const GOOD_FILTER = 'CreditLimit > 0';

/**
 * Presses a key until a condition holds, up to a limit.
 *
 * @param page - The page.
 * @param key - The key, such as `Tab`.
 * @param done - The condition.
 * @param limit - The most presses.
 */
async function pressUntil(
  page: Page,
  key: string,
  done: () => Promise<boolean>,
  limit = 40,
): Promise<void> {
  for (let press = 0; press < limit && !(await done()); press++) {
    await page.keyboard.press(key);
  }
  expect(await done(), `${key} reached its target within ${limit} presses`).toBe(true);
}

/**
 * Whether an element has the focus.
 *
 * @param locator - The element.
 * @returns Whether it is the document's active element.
 */
function focused(locator: Locator): () => Promise<boolean> {
  return () => locator.evaluate((element) => element === document.activeElement).catch(() => false);
}

/** The most Tab presses a dialog's cycle may take before it comes back to where it started. */
const DIALOG_TAB_LIMIT = 20;

/**
 * Checks that a dialog traps Tab: pressed again and again from the control
 * that has the focus, Tab never leaves the dialog, and passes from its last
 * control back to its first, so it comes back to where it started.
 *
 * @param page - The page, the focus inside the dialog.
 * @param dialog - The dialog.
 */
async function expectTabCycle(page: Page, dialog: Locator): Promise<void> {
  const inside = (): Promise<boolean> =>
    dialog.evaluate((element) => element.contains(document.activeElement));
  expect(await inside(), 'the focus starts inside the dialog').toBe(true);
  // The control the cycle starts from carries a mark, read after each press.
  await page.evaluate(() => document.activeElement?.setAttribute('data-e2e-tab-start', ''));
  let presses = 0;
  let back = false;
  while (!back && presses < DIALOG_TAB_LIMIT) {
    await page.keyboard.press('Tab');
    presses++;
    expect(await inside(), `Tab ${presses} keeps the focus inside the dialog`).toBe(true);
    back = await page.evaluate(
      () => document.activeElement?.hasAttribute('data-e2e-tab-start') === true,
    );
  }
  await page.evaluate(() =>
    document.querySelector('[data-e2e-tab-start]')?.removeAttribute('data-e2e-tab-start'),
  );
  expect(back, `Tab comes back to where it started within ${DIALOG_TAB_LIMIT} presses`).toBe(true);
  expect(presses, 'the dialog has more than one control to Tab between').toBeGreaterThan(1);
}

/**
 * Checks a radio of the focused group with ArrowDown, one press at a time:
 * each press checks the radio it moves to, and the next waits until it has,
 * so a group that wraps never steps past the target.
 *
 * @param page - The page, the focus in the radio's group.
 * @param radio - The radio.
 * @param limit - The most presses.
 */
async function arrowTo(page: Page, radio: Locator, limit: number): Promise<void> {
  const focusedChecked = (): Promise<boolean> =>
    page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.checked === true);
  for (let press = 0; press < limit && !(await radio.isChecked()); press++) {
    await page.keyboard.press('ArrowDown');
    await expect.poll(focusedChecked).toBe(true);
  }
  await expect(radio).toBeChecked();
}

/**
 * The key that moves to the next cell of a row in the reading direction.
 *
 * @param lang - The project's language.
 * @returns The key.
 */
function nextCell(lang: AcmeLanguage): string {
  return lang === 'ar' ? 'ArrowLeft' : 'ArrowRight';
}

/**
 * Picks an option of an open grid cell's picker from the keyboard: a search picker by typing its
 * label, a select by stepping down its list; then Enter.
 *
 * @param page - The page, its picker open.
 * @param label - The option's label.
 */
async function pickByKeyboard(page: Page, label: string): Promise<void> {
  // The cell's picker loads with the grid's editing part: typing waits until its box has the focus.
  const box = page.locator(':focus');
  await expect(box).toHaveAttribute('role', 'combobox');
  const match = new RegExp(`^${label}`, 'u');
  // The active option, by the box's active descendant: its id and its text.
  const active = (): Promise<{ id: string; text: string }> =>
    box.evaluate((element) => {
      const id = element.getAttribute('aria-activedescendant') ?? '';
      return { id, text: document.getElementById(id)?.textContent?.trim() ?? '' };
    });
  if (await box.evaluate((element) => element instanceof HTMLInputElement)) {
    // A search picker's box: it filters on the typed label after a pause.
    await page.keyboard.type(label);
  } else {
    // A select's list: step down it to the option, since a label in another script types as text input, not keys.
    // The list sorts by label, and labels can arrive after it opens: the stepping waits until the option
    // shows its own, which the match reads. A re-sort under the walk keeps the highlight on its option,
    // so the walk goes on from there.
    await expect(page.getByRole('option', { name: match }).first()).toBeVisible();
    // The box names the active option a render after the key moved it, so each step waits for the new
    // name before it reads: a read in between finds the option before, and a match read there would let
    // Enter pick the one after it.
    let now = await active();
    for (let step = 0; step < 40 && !match.test(now.text); step++) {
      const before = now.id;
      await page.keyboard.press('ArrowDown');
      await expect.poll(async () => (now = await active()).id).not.toBe(before);
    }
  }
  await expect.poll(async () => (await active()).text).toMatch(match);
  await page.keyboard.press('Enter');
}

test.describe('the admin pages from the keyboard', () => {
  test('changes an Invoicing setting, then resets it to its default', async ({ page, cast }) => {
    await openTenant(page, cast.admin);
    await page.goto(`/${ACME_TENANTS.sandbox}/settings/invoicing`);
    const edit = page.locator(DETAILS.edit);
    await expect(edit).toBeVisible();

    // --- Tab to Edit and press it ---
    await pressUntil(page, 'Tab', focused(edit));
    await page.keyboard.press('Enter');
    await expect(page.locator(DETAILS.save)).toBeVisible();

    // --- Tab to the prefix, type a new one, then Tab to its Reset and press it ---
    const prefix = page.locator('[data-tm-setting="acme.invoicing.prefix"]');
    const input = prefix.locator('input').first();
    await pressUntil(page, 'Tab', focused(input));
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(`KB-${Date.now() % 1000}`);
    const reset = prefix.locator('.tm-setting-field__reset-button');
    await expect(reset).toHaveClass(/tm-setting-field__reset-button--shown/);
    await pressUntil(page, 'Tab', focused(reset), 5);
    await page.keyboard.press('Enter');
    // Back at its default: the field holds it, and Reset hides and leaves the tab order.
    await expect(input).toHaveValue(DEFAULT_PREFIX);
    await expect(reset).not.toHaveClass(/tm-setting-field__reset-button--shown/);
    await expect(reset).toHaveAttribute('tabindex', '-1');
  });

  test("gives a new user's membership a one-hour window from its cell's popup", async ({
    page,
    cast,
    lang,
  }) => {
    const words = ADMIN_TEXT[lang];
    await openTenant(page, cast.admin);
    await page.goto('/1/users/new');
    await expect(page.locator(DETAILS.save)).toBeVisible();

    // --- The placeholder row's Role: Enter opens its picker, the role is typed and picked ---
    const memberships = page.locator('tm-user-memberships');
    await memberships.locator('.tm-grid__row--placeholder [role="gridcell"]').first().click();
    await page.keyboard.press('Enter');
    await pickByKeyboard(page, words.auditors);
    const row = memberships.locator('[role="row"]').filter({ hasText: words.auditors }).first();
    await expect(row).toBeVisible();

    // --- The Period cell: the next cell in the reading direction, whose popup F2 opens ---
    const period = row.locator('[role="gridcell"]').nth(1);
    await pressUntil(page, nextCell(lang), focused(period), 3);
    await page.keyboard.press('F2');
    const pane = page.locator('[data-tm-popup]');
    await expect(pane).toBeVisible();

    // --- Inside the popup: Time-limited, then one hour, each by its group's arrows ---
    const limited = pane.getByRole('radio', { name: words.timeLimited, exact: true });
    const inGroupOf = (radio: Locator) => () =>
      radio.evaluate(
        (element) =>
          element.closest('[role="radiogroup"]')?.contains(document.activeElement) ?? false,
      );
    await pressUntil(page, 'Tab', inGroupOf(limited), 8);
    await arrowTo(page, limited, 2);
    const hour = pane.getByRole('radio', { name: words.hour, exact: true });
    await pressUntil(page, 'Tab', inGroupOf(hour), 8);
    await arrowTo(page, hour, 6);

    // --- Mod+Enter commits: the pane closes, the cell reads the window, and the focus is back on it ---
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(pane).toBeHidden();
    await expect(period).toContainText(words.activeUntil);
    await expect.poll(focused(period)).toBe(true);
  });

  test.describe('the steward', () => {
    // One steward per project, stepping up once per flow.
    test.describe.configure({ mode: 'serial' });

    test('adds a filtered permission the save refuses, and fixes it from the summary @nightly', async ({
      page,
      cast,
      lang,
    }) => {
      const words = KEYBOARD_TEXT[lang];
      test.slow();
      await withPasskey(page, cast.steward, '/1/roles/new');
      await page
        .locator('[data-tm-field="Name"] input')
        .first()
        .fill(`E2E keyboard role ${Date.now()}`);

      // --- Resource, Action and Filter: each cell's picker or popup, from the keyboard ---
      const permissions = page.locator('tm-role-permissions');
      await (
        await permissionCell(permissions.locator('.tm-grid__row--placeholder'), 'resource')
      ).click();
      await page.keyboard.press('Enter');
      await pickByKeyboard(page, words.customers);
      const row = permissions.locator('[role="row"]').filter({ hasText: words.customers }).first();
      await expect(row).toBeVisible();
      const action = await permissionCell(row, 'action');
      await pressUntil(page, nextCell(lang), focused(action), 3);
      await page.keyboard.press('Enter');
      await pickByKeyboard(page, words.read);
      await expect(action).toContainText(words.read);
      const filter = await permissionCell(row, 'filter');
      await pressUntil(page, nextCell(lang), focused(filter), 3);
      await page.keyboard.press('F2');
      const pane = page.locator('[data-tm-popup]');
      const editor = pane.locator('textarea.tm-expression-editor__input');
      await expect(editor).toBeFocused();
      await page.keyboard.type(BAD_FILTER);
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(pane).toBeHidden();

      // --- Save: the step-up, then the server's refusal of the filter, in the summary ---
      expect((await saveSteppingUp(page, 'roles', lang)).status()).toBe(422);
      const summary = page.locator('tm-details-summary');
      await expect(summary).toBeVisible();

      // --- The failed save opens the summary's list with the focus on its heading: Tab to its item, Enter ---
      // The Filter cell's popup opens over the row.
      const item = summary.locator('.tm-details-summary__link').first();
      await expect(item).toBeVisible();
      await pressUntil(page, 'Tab', focused(item), 5);
      await page.keyboard.press('Enter');
      await expect(editor).toBeVisible();
      await expect(editor).toBeFocused();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type(GOOD_FILTER);
      await expect(editor).not.toHaveAttribute('aria-invalid', 'true');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(pane).toBeHidden();
      await expect(filter).toContainText(GOOD_FILTER);

      // --- Save again, from the keyboard: it lands ---
      const saved = nextSave(page, 'roles', 'the Save from the keyboard');
      await pressUntil(page, 'Tab', focused(page.locator(DETAILS.save)));
      await page.keyboard.press('Enter');
      expect((await saved).status()).toBe(200);
      await expect(page.locator(DETAILS.edit)).toBeVisible();
    });

    test("invites a person, then issues and copies a service account's credentials @nightly", async ({
      page,
      cast,
      lang,
    }) => {
      const words = ADMIN_TEXT[lang];
      const keys = KEYBOARD_TEXT[lang];
      const stamp = Date.now();
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      test.slow();

      // --- A person, saved after stepping up ---
      await withPasskey(page, cast.steward, '/1/users/new');
      await page.locator('[data-tm-field="Name"] input').first().fill(`E2E keyboard user ${stamp}`);
      await page.locator('[data-tm-field="Kind"]').getByRole('combobox').click();
      await page.getByRole('option', { name: keys.individual, exact: true }).click();
      await page.locator('[data-tm-field="Email"] input').fill(`e2e-kb-${stamp}@example.com`);
      expect((await saveSteppingUp(page, 'users', lang)).status()).toBe(200);
      const edit = page.locator(DETAILS.edit);
      await expect(edit).toBeFocused();

      // --- Invite: Tab to it, Enter; inside the dialog, Tab to its Invite and Enter ---
      const inviteButton = page.getByRole('button', { name: words.invite, exact: true });
      await pressUntil(page, 'Tab', focused(inviteButton), 10);
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      // --- Tab cycles inside the dialog, from its last control back to its first ---
      await expectTabCycle(page, dialog);
      const send = dialog.getByRole('button', { name: words.invite, exact: true });
      await pressUntil(page, 'Tab', focused(send), 6);
      const invited = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/users/invite'),
      );
      await page.keyboard.press('Enter');
      expect((await invited).status()).toBe(200);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // The focus comes back to the button that opened the dialog.
      await expect.poll(focused(inviteButton)).toBe(true);

      // --- A service account, saved under the stepped-up session ---
      await page.goto('/1/users/new');
      await expect(page.locator(DETAILS.save)).toBeVisible();
      await page
        .locator('[data-tm-field="Name"] input')
        .first()
        .fill(`E2E keyboard service ${stamp}`);
      await page.locator('[data-tm-field="Kind"]').getByRole('combobox').click();
      await page.getByRole('option', { name: keys.service, exact: true }).click();
      expect((await saveStepped(page, 'users', lang)).status()).toBe(200);
      await expect(edit).toBeFocused();

      // --- Issue credentials: Tab and Enter, confirmed from the keyboard ---
      const issue = page.getByRole('button', { name: keys.issueCredentials, exact: true });
      await pressUntil(page, 'Tab', focused(issue), 10);
      await page.keyboard.press('Enter');
      const confirm = page.getByRole('dialog');
      const confirmIssue = confirm.getByRole('button', {
        name: keys.issueCredentials,
        exact: true,
      });
      // The dialog arrives in a chunk of its own and reads the account before
      // its Issue credentials button can take the focus: disabled until then,
      // Tab passes it by, so the presses start once the dialog is ready.
      await expect(confirmIssue).toBeEnabled();
      await pressUntil(page, 'Tab', focused(confirmIssue), 6);
      await page.keyboard.press('Enter');

      // --- Copy both, then Done ---
      const shown = page
        .getByRole('dialog')
        .filter({ has: page.getByRole('button', { name: words.copyBoth }) });
      await expect(shown).toBeVisible();
      const copyBoth = shown.getByRole('button', { name: words.copyBoth });
      await pressUntil(page, 'Tab', focused(copyBoth), 10);
      await page.keyboard.press('Enter');
      // The clipboard holds both lines: the client id's and the secret's.
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toMatch(/^[^\n]+\n[^\n]+$/u);
      const done = shown.getByRole('button', { name: words.done, exact: true });
      await pressUntil(page, 'Tab', focused(done), 6);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // The focus comes back to the button that opened the first of the two dialogs.
      await expect.poll(focused(issue)).toBe(true);
    });
  });
});
