// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  HANG,
  attentionButton,
  attentionPanel,
  attentionStored,
  assignmentsSummary,
  hubEvents,
  inboxSummary,
  serveSummaries,
  serveVerbs,
  servedNotice,
} from '../support/attention';
import { launcherField } from '../support/shell';

// The attention surfaces never block (spec 0028 §5, §6.2, §13 Non-blocking):
// with every read of the inbox summary hanging, one of them set off by the
// server's inbox event, the bell's panel opens with the device's rows,
// closes, and opens again, the tray's panel opens, and the app moves
// between pages as ever. The summaries and the verbs are served, so the
// user's real inbox never changes.

/** A launcher query that finds Customers in each language. */
const CUSTOMERS_QUERY: Readonly<Record<AcmeLanguage, string>> = { en: 'cust', ar: 'عمل' };

test.describe('a hung inbox summary', () => {
  test('delays neither the panels nor navigating', async ({ page, cast, text, lang }) => {
    // --- Warm, with the inbox's rows on the device ---
    const summaries = {
      inbox: inboxSummary(2, [], [servedNotice(9_301), servedNotice(9_302)]),
      assignments: assignmentsSummary(0),
    };
    await serveSummaries(page.context(), summaries);
    await serveVerbs(page.context());
    const hub = await hubEvents(page);
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await attentionStored(page, { unseen: 2 });

    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();

    // --- From here on, every read of the inbox summary hangs; the server's event sets one off ---
    summaries.inbox = HANG;
    let hung = 0;
    await page.context().route(
      (url) => url.pathname === '/1/api/web/inbox/summary',
      async (route) => {
        hung++;
        await route.fallback();
      },
    );
    await hub.send('inbox.changed');
    await expect.poll(() => hung, { message: 'the inbox was read' }).toBeGreaterThan(0);

    // --- The bell opens with the device's rows while the read hangs, and again ---
    for (let round = 0; round < 2; round++) {
      await attentionButton(page, 'bell').click();
      await expect(attentionPanel(page, 'bell').locator('[data-tm-row]')).toHaveCount(2);
      await page.keyboard.press('Escape');
      await expect(attentionPanel(page, 'bell')).toHaveCount(0);
    }
    await attentionButton(page, 'tray').click();
    await expect(attentionPanel(page, 'tray')).toBeVisible();
    await page.keyboard.press('Escape');

    // --- The app moves between pages, and back ---
    await page.keyboard.press('ControlOrMeta+K');
    await expect(launcherField(page)).toBeFocused();
    await page.keyboard.type(CUSTOMERS_QUERY[lang]);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/1\/customers(?:[?#]|$)/);
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await attentionButton(page, 'bell').click();
    await expect(attentionPanel(page, 'bell').locator('[data-tm-row]')).toHaveCount(2);
  });
});
