// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page, type Response } from '@playwright/test';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { stepUp, withPasskey } from '../support/admin';
import { toasts } from '../support/attention';
import { DETAILS, DETAILS_TEXT, enterEdit, field, landed } from '../support/details';
import { callWeb } from '../support/tabs';
import { TRANSFER_TEXT } from '../support/transfer';

// The schedule page against the real server (spec 0032 §9, §13): a
// platform built-in schedule shows its "Built-in" badge and its status
// aside, whose next run the scheduler set (a time, and how long until it),
// from the read's state extra; its Actions menu offers no Take over or Deactivate and disables
// Delete with the server's reason, from the read's `permissions` extra; in
// edit mode, every field but its names, cron expression and time zone shows
// the lock, and the cron expression takes input; and Run now starts its job,
// whose toast says so, and reads the schedule again. A run is sensitive:
// the first is refused until the session steps up, which the steward's
// passkey answers, as a save of a user is. Both projects run it, each as the
// steward whose account reads its language, and each on a built-in of its
// own: a built-in schedule refuses Run now while a job of its is still
// going, so two projects running one schedule at once would race. Before
// Run now, the flow waits until no earlier run of its schedule is still
// going.

/** The built-in schedule each project opens: the notification retention and the tree check, seeded in every tenant. */
const BUILT_IN: Readonly<Record<AcmeLanguage, number>> = { en: 2, ar: 6 };

/** The fields a built-in schedule locks in edit mode, by the paths the page marks them with, in order. */
const LOCKED = [
  'Code',
  'HandlerKey',
  'MissedPolicy',
  'OverlapPolicy',
  'CatchUpWindowMinutes',
  'RunAsUserId',
  'ArgumentsJson',
];

/** A job's states before it ends, in which its schedule refuses Run now. */
const LIVE_STATES = ['Pending', 'Running', 'Held', 'PendingConfirmation'];

/**
 * Counts a schedule's jobs that have not ended, through tenant 1's API.
 *
 * @param page - A page of the signed-in context.
 * @param schedule - The schedule's id.
 * @returns How many.
 */
async function liveJobs(page: Page, schedule: number): Promise<number> {
  const response = await callWeb(page.context(), 'jobs/query', {
    select: 'Id',
    filters: [
      `ScheduleId = ${String(schedule)}`,
      `Status in (${LIVE_STATES.map((state) => `'${state}'`).join(', ')})`,
    ],
    take: 10,
  });
  const answer = (await response.json()) as { rows?: { rows: unknown[][] } };
  return answer.rows?.rows.length ?? 0;
}

/**
 * Waits for the next answer to the schedule's read in tenant 1.
 *
 * @param page - The page.
 * @returns The answer.
 */
function nextRead(page: Page): Promise<Response> {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/1/api/web/schedules/get',
  );
}

/**
 * Waits for the next answer to Run now in tenant 1.
 *
 * @param page - The page.
 * @returns The answer.
 */
function nextRun(page: Page): Promise<Response> {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/1/api/web/schedules/run-now',
  );
}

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
  /** The status aside's next run while the schedule has none. */
  readonly notScheduled: string;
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
    notScheduled: 'Not scheduled',
  },
  ar: {
    builtIn: 'مدمج',
    runNow: 'تشغيل الآن',
    takeOver: 'تولي الجدول',
    deactivate: 'إلغاء التفعيل',
    immutable:
      'هذا الجدول مدمج: لا يتغير منه إلا أسماؤه وتعبير cron والمنطقة الزمنية، ولا يمكن حذفه أو تولي ملكيته.',
    notScheduled: 'غير مجدول',
  },
};

test.describe('the schedule page', () => {
  test("shows a built-in schedule's badge, status and locks, refuses its Delete with the server's reason, and runs it now", async ({
    page,
    cast,
    lang,
  }) => {
    const words = SCHEDULES_TEXT[lang];
    const schedule = BUILT_IN[lang];
    // From lg, Run now is on the toolbar and the aside is a column of its own.
    await page.setViewportSize({ width: 1440, height: 900 });
    await withPasskey(page, cast.steward, `/1/schedules/${String(schedule)}`);
    await landed(page);

    // --- The title row's badge and the status aside ---
    await expect(page.locator('[data-tm-schedule-built-in]')).toHaveText(words.builtIn);
    await expect(page.locator(`${DETAILS.aside} tm-schedule-status dt`)).toHaveCount(5);
    // The next run, from the state extra: the scheduler sets it on its first pass, so a fresh
    // database's page reads again until it has.
    const next = page.locator(`${DETAILS.aside} [data-tm-schedule-next]`);
    await expect(async () => {
      if ((await next.locator('tm-relative-time').count()) === 0) {
        await page.reload();
        await landed(page);
      }
      await expect(next.locator('tm-relative-time')).toHaveCount(1, { timeout: 1_000 });
    }).toPass({ timeout: 60_000 });
    await expect(next).not.toContainText(words.notScheduled);
    await expect(next.locator('tm-value')).toHaveText(/[0-9\u0660-\u0669]/u);
    await expect(next.locator('tm-relative-time')).not.toHaveText('');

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

    // --- Edit: the built-in's locks, and the cron expression that takes input ---
    await enterEdit(page);
    const card = page.locator('tm-details-card').first();
    await expect
      .poll(() =>
        card
          .locator('[data-tm-field]:has(.tm-field__lock)')
          .evaluateAll((fields) => fields.map((each) => each.getAttribute('data-tm-field'))),
      )
      .toEqual(LOCKED);
    await expect(field(page, 'CronExpression').locator('input')).toBeEditable();
    await page.locator(DETAILS.cancel).click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();

    // --- Run now, once no earlier run of the schedule is still going ---
    await expect
      .poll(() => liveJobs(page, schedule), {
        message: 'no earlier run of the schedule is still going',
        timeout: 30_000,
      })
      .toBe(0);

    const runNow = page.getByRole('button', { name: words.runNow, exact: true });
    let run = nextRun(page);
    let reread = nextRead(page);
    await runNow.click();
    if ((await run).status() === 401) {
      // The step-up, then Run now again under the stronger sign-in.
      await stepUp(page, lang);
      await landed(page);
      run = nextRun(page);
      reread = nextRead(page);
      await runNow.click();
    }

    // The job's toast, and the schedule read again.
    expect((await run).status(), 'the run-now answer').toBe(202);
    await expect(toasts(page).filter({ hasText: TRANSFER_TEXT[lang].started })).toBeVisible();
    expect((await reread).ok(), 'the re-read').toBe(true);
    await landed(page);
  });
});
