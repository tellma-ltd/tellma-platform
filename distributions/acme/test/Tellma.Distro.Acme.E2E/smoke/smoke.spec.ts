// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmBootFacts, tmSignInToIdentityAs } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, ACME_TEXT, expect, test } from '../support/acme';
import { FIRST_CUSTOMER } from '../support/entity';
import { cellOf, gridRows, searchField, settleRead } from '../support/search';
import { SHELL_TEXT } from '../support/shell';
import { SMOKE_TENANT } from './smoke-tenant';

// The smoke of a clean clone: the one journey that shows a deployment of the
// reference distribution works end to end. The host has migrated the catalog,
// the identity store and the seed's tenants with their development data,
// provisioned a live tenant of the smoke's own through the migrator's provision
// command, and started the web host with the in-process identity engine. The
// flow then signs the development administrator in through that engine and
// opens the provisioned tenant's home, a search page, a record's details and
// the stock admin pages. It reads English, the language every development
// account starts in.
//
// The first run on a database signs in with an emailed code, read from the
// host's mail drop; a later run on a kept database signs in with the identity
// engine's sign-in that the first one kept, so reruns spend no codes (the
// engine sends at most five a user an hour).

/** The texts the flow matches, as the app's English string packs word them. */
const TEXT = ACME_TEXT.en;

/** The shell's texts the flow matches, in English. */
const SHELL = SHELL_TEXT.en;

// A first visit, as on a clean clone's first run, has no service worker yet. On a localhost scope
// the Angular worker prefetches its whole shell group before it answers any fetch, so a worker
// registered mid-journey would hold the next page's lazy chunk behind that prefetch, which a
// production scope runs at idle instead. The browser suite covers the worker; the smoke does not.
test.use({ serviceWorkers: 'block' });

test('a fresh deployment signs its administrator in and serves search, details and the admin pages', async ({
  page,
  newContext,
}) => {
  const tenant = `/${SMOKE_TENANT.id}`;

  // A browser of its own: a tab left at the sign-in page carries the app's sign-in mark, and the
  // app takes a later return without a session to that tab as a failed sign-in.
  await test.step("a signed-out visit goes to the identity engine's sign-in page", async () => {
    const visitor = await (await newContext()).newPage();
    await visitor.goto('/');
    await expect(visitor).toHaveURL(/\/id\/Identity\/Account\/Login(?:$|[?#])/);
    await expect(visitor.getByLabel('Email')).toBeVisible();
    await expect(visitor.getByRole('button', { name: 'Email me a sign-in code' })).toBeVisible();
  });

  await test.step('the administrator signs in through the in-process identity engine', async () => {
    await tmSignInToIdentityAs(page.context(), ACME_PRINCIPALS.admin);
    await page.goto('/');
    // The administrator holds two live tenants, the seed's Acme and the smoke's, so a launch
    // lands on the tenant picker.
    await expect(page).toHaveURL('/tenants');
    await expect(page.getByRole('heading', { level: 1, name: TEXT.chooseTenant })).toBeVisible();
    expect((await tmBootFacts(page)).email).toBe(ACME_PRINCIPALS.admin);
  });

  await test.step('the picker lists the provisioned tenant, and Connect opens its home', async () => {
    for (const name of ['Acme', 'Acme Sandbox', SMOKE_TENANT.name]) {
      await expect(
        page.getByRole('link', { name: SHELL.connectTo(name), exact: true }),
      ).toBeVisible();
    }
    await page.getByRole('link', { name: SHELL.connectTo(SMOKE_TENANT.name), exact: true }).click();
    await expect(page).toHaveURL(tenant);
    await expect(page.locator('tm-app-bar .tm-app-bar__tenant')).toHaveText(SMOKE_TENANT.name);
    await expect(page.getByRole('heading', { level: 1, name: TEXT.home })).toBeVisible();
  });

  await test.step('the customers search page lists the sample customers and searches them', async () => {
    await settleRead(page, 'customers', () => page.goto(`${tenant}/customers`));
    await expect(page.getByRole('heading', { level: 1, name: TEXT.customers })).toBeVisible();
    await expect(gridRows(page).first()).toBeVisible();
    // The customer is also first by code before any search, so the check is that the search
    // narrows the page to exactly that one row, not just that the row is there.
    await settleRead(page, 'customers', () => searchField(page).fill(FIRST_CUSTOMER.en.name));
    await expect(gridRows(page)).toHaveCount(1);
    await expect(gridRows(page).first()).toContainText(FIRST_CUSTOMER.en.name);
  });

  await test.step("a click on a row opens the customer's details", async () => {
    const row = gridRows(page).filter({ hasText: FIRST_CUSTOMER.en.name }).first();
    await (await cellOf(page, row, 'Code')).click();
    await expect(page).toHaveURL(new RegExp(`^[^?#]*${tenant}/customers/\\d+$`));
    await expect(page.locator('tm-details-host')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: FIRST_CUSTOMER.en.name }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: TEXT.edit, exact: true })).toBeVisible();
  });

  await test.step('the users page lists the administrator', async () => {
    await settleRead(page, 'users', () => page.goto(`${tenant}/users`));
    await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    await expect(gridRows(page).filter({ hasText: ACME_PRINCIPALS.admin })).toHaveCount(1);
  });

  await test.step('the roles page lists the Administrator role', async () => {
    await settleRead(page, 'roles', () => page.goto(`${tenant}/roles`));
    await expect(page.getByRole('heading', { level: 1, name: 'Roles' })).toBeVisible();
    await expect(gridRows(page).filter({ hasText: 'Administrator' }).first()).toBeVisible();
  });

  await test.step("the settings page shows the tenant's settings, ready to edit", async () => {
    await page.goto(`${tenant}/settings`);
    // The General section opens first, its name the page's title, and reads the tenant's own name back from its settings.
    await expect(page.getByRole('heading', { level: 1, name: 'General' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'General' }),
    ).toHaveAttribute('aria-current', 'page');
    const general = page.locator('[data-tm-settings-section="general"]');
    await expect(general.getByRole('heading', { level: 2, name: 'Organization' })).toBeVisible();
    await expect(general).toContainText(SMOKE_TENANT.name);
    await expect(page.getByRole('button', { name: TEXT.edit, exact: true })).toBeVisible();
  });
});
