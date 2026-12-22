// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  expectNoAxeViolations,
  fakeProblem,
  signInAs,
  tmPolledBootFacts,
} from '@tellma/core-testing/e2e';

import {
  type AcmeLanguage,
  blockServiceWorker,
  expect,
  expireInApp,
  removeWebLocks,
  sessionEndedDialog,
  test,
} from '../support/acme';
import {
  customerId,
  DETAILS,
  DETAILS_CUSTOMERS,
  enterEdit,
  field,
  landed,
} from '../support/details';
import { openReadingClient } from '../support/entity';

// Keyboard use of the error surfaces (spec 0024 §14): the session-ended
// alert dialog takes the focus, keeps it, ignores Escape and leads on with
// Enter; the boot page is a landmark whose heading takes the focus; an
// in-app navigation moves the focus to the new page's title; and the error
// dialog of a failed save takes the focus on its primary button, closes
// with Escape and gives the focus back to the button that saved. The dialog
// offers Try again only when the server said that nothing was saved; when
// the save may have gone through, it offers Close alone.

/** A failed save's dialogs: their titles and buttons; an Arabic imperative takes either gender's form. */
const SAVE_ERROR: Readonly<
  Record<
    AcmeLanguage,
    {
      /** The title when nothing was saved. */
      readonly busy: string;
      /** The title when the save may have gone through. */
      readonly unknown: string;
      /** Try again. */
      readonly retry: string | RegExp;
    }
  >
> = {
  en: { busy: 'Acme is busy', unknown: "We couldn't confirm this", retry: 'Try again' },
  ar: {
    busy: 'Acme مشغول',
    unknown: 'تعذّر علينا التأكد من ذلك',
    retry: /^(?:حاول|حاولي) مرة أخرى$/u,
  },
};

test.describe('keyboard and errors', () => {
  // The worker's install would hold the next lazy chunk a test waits for (the home page's after
  // the picker, the session flows' after an expiry). None of these tests is about the worker.
  blockServiceWorker();

  test('the session-ended dialog takes and keeps the focus, ignores Escape and signs in with Enter', async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await expireInApp(page);

    const dialog = sessionEndedDialog(page);
    const signIn = dialog.getByRole('button', { name: text.signIn });
    await expect(signIn).toBeFocused();
    await expectNoAxeViolations(page);

    // Escape and Tab keep the dialog open and the focus inside it.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    for (let step = 0; step < 3; step++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(
        true,
      );
    }

    await signIn.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/1/customers');
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await tmPolledBootFacts(page)).state).toBe('run');
  });

  test('the boot page is a landmark whose heading takes the focus, and Try again reloads', async ({
    page,
  }) => {
    await removeWebLocks(page.context());
    await page.goto('/1');

    const main = page.getByRole('main');
    await expect(main).toHaveClass(/tm-boot-page/);
    await expect(main.getByRole('heading', { level: 1 })).toBeFocused();

    await page.keyboard.press('Tab');
    const tryAgain = main.getByRole('button');
    await expect(tryAgain).toBeFocused();
    const reloaded = page.waitForEvent('load');
    await page.keyboard.press('Enter');
    await reloaded;
    await expect(page.locator('main.tm-boot-page h1')).toBeFocused();
  });

  test("an in-app navigation moves the focus to the new page's title", async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await page.goto('/tenants');
    await expect(page.getByRole('heading', { level: 1, name: text.chooseTenant })).toBeVisible();

    await page.getByRole('link', { name: 'Acme', exact: true }).focus();
    await page.keyboard.press('Enter');

    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeFocused();
  });

  test('an error dialog takes the focus, closes with Escape and returns the focus', async ({
    page,
    lang,
    text,
    cast,
  }) => {
    // The save is answered by the test, so nothing is written: the geometry flow's customer, which no flow saves.
    // The worker is blocked here, so the tenant opens cold, with no warm-up.
    await signInAs(page, cast.editor);
    const client = await openReadingClient(page, '/1');
    const id = await customerId(page, client, DETAILS_CUSTOMERS[lang].geometry);
    await page.goto(`/1/customers/${id}`);
    await landed(page);
    await enterEdit(page);
    // A save with no change only leaves edit mode: an edit the server never sees gives it something to send.
    await field(page, 'Code').locator('input').fill(`${DETAILS_CUSTOMERS[lang].geometry}-K`);
    const stop = await fakeProblem(page, 'web/customers/save', {
      status: 503,
      code: 'dependency-unavailable',
    });

    // --- Save from the keyboard: nothing was saved, so the dialog opens with the focus on Try again ---
    const save = page.locator(DETAILS.save);
    await save.focus();
    await page.keyboard.press('Enter');
    const words = SAVE_ERROR[lang];
    const dialog = page.getByRole('alertdialog', { name: words.busy, exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: words.retry })).toBeFocused();

    // --- Escape closes it, and the focus is back on Save ---
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(save).toBeFocused();
    await stop();

    // --- A save that may have gone through: no Try again, and the focus is on Close all the same ---
    await fakeProblem(page, 'web/customers/save', { status: 500, code: 'internal-error' });
    await page.keyboard.press('Enter');
    const unknown = page.getByRole('alertdialog', { name: words.unknown, exact: true });
    await expect(unknown).toBeVisible();
    await expect(unknown.getByRole('button', { name: words.retry })).toHaveCount(0);
    await expect(unknown.getByRole('button').last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(unknown).toHaveCount(0);
    await expect(save).toBeFocused();
    // --- The edit is discarded, so no draft of it stays ---
    await page.locator(DETAILS.cancel).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
  });
});
