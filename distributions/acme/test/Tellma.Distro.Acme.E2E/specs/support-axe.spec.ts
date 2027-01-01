// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { expectNoAxeViolations, fakeProblem, goOffline, signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { animationsFinished, gridRows } from '../support/entity';
import { openSessionMenu, SHELL_TEXT } from '../support/shell';
import {
  fakeCapture,
  isSubmit,
  openCustomers,
  openDiagnostics,
  openSupport,
  SUPPORT_TEXT,
  supportDialog,
  takeScreenshot,
  uniqueMessage,
} from '../support/support';

// The support tools pass axe (spec 0026 §14, WCAG AA) in both themes, in
// each project's language and direction: the support dialog in each of its
// states (compose, with a screenshot and the diagnostic information shown,
// failed, sent, and download only), the Diagnostics panel, and the Support
// requests pages, the list and a request's details.

/** The themes. */
const THEMES = ['light', 'dark'] as const;

/** The support dialog's scope for a scan. */
const DIALOG = '[role="dialog"]:has(tm-support-host)';

/**
 * Scans once every entrance has finished: mid-fade, a dialog's text reads as
 * faded as it is drawn.
 *
 * @param page - The page.
 * @param selector - The scan's scope; the whole page when omitted.
 */
async function scan(page: Page, selector?: string): Promise<void> {
  await animationsFinished(page);
  await expectNoAxeViolations(page, selector);
}

test.describe('the support tools pass axe', () => {
  // The dialog's, the panel's and the pages' chunks load here, which the worker's install would hold.
  blockServiceWorker();

  for (const theme of THEMES) {
    test.describe(theme, () => {
      test.use({ colorScheme: theme });

      test.beforeEach(async ({ page, cast }) => {
        await fakeCapture(page.context());
        await signInAs(page, cast.user);
        await openCustomers(page);
      });

      test('the support dialog in each of its states, then the Support requests pages', async ({
        page,
        lang,
      }) => {
        const text = SUPPORT_TEXT[lang];

        // --- Compose ---
        let dialog = await openSupport(page, lang);
        await scan(page, DIALOG);

        // --- Compose with a screenshot and the diagnostic information shown ---
        const message = uniqueMessage('Axe');
        await dialog.getByRole('textbox', { name: text.message }).fill(message);
        await takeScreenshot(dialog, lang);
        await dialog.getByRole('button', { name: text.view, exact: true }).click();
        await expect(dialog.locator('pre[role="region"]')).toBeVisible();
        await scan(page, DIALOG);

        // --- Failed: the submit refused by a server error ---
        const stop = await fakeProblem(page, 'web/support-requests/submit', {
          status: 500,
          code: 'server.internal',
        });
        await dialog.getByRole('button', { name: text.send, exact: true }).click();
        await expect(dialog.locator('.tm-support-dialog__failure')).toBeVisible();
        await scan(page, DIALOG);
        await stop();

        // --- Sent: the retry goes through ---
        const answered = page.waitForResponse((response) => isSubmit(response.url()));
        await dialog.getByRole('button', { name: text.retry, exact: true }).click();
        const receipt = (await (await answered).json()) as { id: number };
        await expect(
          dialog.getByRole('button', { name: text.close, exact: true }).last(),
        ).toBeFocused();
        await scan(page, DIALOG);
        await page.keyboard.press('Enter');
        await expect(dialog).toHaveCount(0);

        // --- Download only: offline ---
        const online = await goOffline(page);
        const menu = await openSessionMenu(page, lang);
        await menu.getByRole('menuitem', { name: SHELL_TEXT[lang].reportProblem }).click();
        dialog = supportDialog(page, lang);
        await expect(dialog.locator('.tm-support-dialog__download-only')).toBeVisible();
        await scan(page, DIALOG);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await online();

        // --- The Support requests list, then the request's details ---
        await page.goto('/1/support-requests');
        await expect(gridRows(page).filter({ hasText: message })).toHaveCount(1);
        await scan(page);
        await page.goto(`/1/support-requests/${receipt.id}`);
        await expect(page.locator('tm-support-dump-summary')).toBeVisible();
        await expect(page.getByText(message, { exact: true })).toBeVisible();
        await scan(page);
      });

      test('the Diagnostics panel', async ({ page, lang }) => {
        await openDiagnostics(page, lang);
        await scan(page, '[role="dialog"]:has(tm-diagnostics)');
      });
    });
  }
});
