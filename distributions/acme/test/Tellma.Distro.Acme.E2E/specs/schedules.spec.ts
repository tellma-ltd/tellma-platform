// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { toasts } from '../support/attention';
import { DETAILS, DETAILS_TEXT, landed } from '../support/details';
import { TRANSFER_TEXT } from '../support/transfer';

// The schedule page against the real server (spec 0032 §9, §13): the
// platform's built-in notification retention schedule (id 2, in every
// tenant) shows its "Built-in" badge and its status aside; its Actions menu
// offers no Take over or Deactivate and disables Delete with the server's
// reason, from the read's `permissions` extra; and Run now starts its job,
// whose toast says so, and reads the schedule again. Both projects run it,
// each as an administrator whose account reads its language.

/** The built-in schedule the flow opens: the notification retention, seeded in every tenant. */
const BUILT_IN = 2;

/** The schedule page's words the flow matches, in a project's language. */
interface SchedulesText {
  /** The built-in badge. */
  readonly builtIn: string;
  /** Run now's label. */
  readonly runNow: string;
  /** Take over's label. */
  readonly takeOver: string;
  /** Deactivate's label. */
  readonly deactivate: string;
  /** The server's reason a built-in schedule refuses Delete. */
  readonly immutable: string;
}

/** The words in each language, as the server's labels and the platform's strings word them. */
const SCHEDULES_TEXT: Readonly<Record<AcmeLanguage, SchedulesText>> = {
  en: {
    builtIn: 'Built-in',
    runNow: 'Run now',
    takeOver: 'Take over',
    deactivate: 'Deactivate',
    immutable:
      'This schedule is built in: only its names, cron expression and time zone can change, and it cannot be deleted or taken over.',
  },
  ar: {
    builtIn: 'مدمج',
    runNow: 'تشغيل الآن',
    takeOver: 'تولي الجدول',
    deactivate: 'إلغاء التفعيل',
    immutable:
      'هذا الجدول مدمج: لا يتغير منه إلا أسماؤه وتعبير cron والمنطقة الزمنية، ولا يمكن حذفه أو تولي ملكيته.',
  },
};

test.describe('the schedule page', () => {
  test("shows a built-in schedule's badge and status, refuses its Delete with the server's reason, and runs it now", async ({
    page,
    cast,
    lang,
  }) => {
    const words = SCHEDULES_TEXT[lang];
    // From lg, Run now is on the toolbar and the aside is a column of its own.
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, cast.admin);
    await warmUp(page, '/1');
    await page.goto(`/1/schedules/${String(BUILT_IN)}`);
    await landed(page);

    // --- The title row's badge and the status aside ---
    await expect(page.locator('[data-tm-schedule-built-in]')).toHaveText(words.builtIn);
    await expect(page.locator(`${DETAILS.aside} tm-schedule-status dt`)).toHaveCount(5);

    // --- The Actions menu: no Take over or Deactivate, and Delete disabled with its reason ---
    await page.locator('.tm-details__actions').click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: words.takeOver })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: words.deactivate })).toHaveCount(0);
    const remove = menu.locator('.tm-menu__item').filter({ hasText: DETAILS_TEXT[lang].delete });
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await expect(remove.locator('.tm-menu__description')).toHaveText(words.immutable);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // --- Run now: the job's toast, and the schedule read again ---
    const reread = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/1/api/web/schedules/get',
    );
    const run = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/1/api/web/schedules/run-now',
    );
    await page.getByRole('button', { name: words.runNow, exact: true }).click();
    expect((await run).status(), 'the run-now answer').toBe(202);
    await expect(toasts(page).filter({ hasText: TRANSFER_TEXT[lang].started })).toBeVisible();
    expect((await reread).ok(), 'the re-read').toBe(true);
    await landed(page);
  });
});
