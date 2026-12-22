// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Location } from '@angular/common';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, type TmJsonObject, TmPermissions, type TmSecurableMetadata, TmUrls, ɵTmChunkRecovery } from '@tellma/core';
import { TmAccessPageHarness, type TmFakeApiCall, TmPageContextHarness } from '@tellma/core-testing';
import { TM_NOW } from '@tellma/core-ui';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../../src/session/tm-session.testing.util';

// The access page on its route, over the fake server: who holds
// acme.SalesInvoice · Save (the holders' grid with its links, ends, roles
// and filters, the hidden and capped counts, the Not in effect disclosure),
// the Everyone banner, a failed read and Try again; the picker, which finds
// a pair by label or raw names, replaces the URL and aborts the read a new
// pick replaces; By user over the Access tab's component, whose user pick
// replaces the URL; the page's and the picker's chunks that do not load,
// and Try again after one; and the page's `access` context.

/** 09:00 on 20 Nov 2026, three hours ahead of UTC. */
const NOW = Date.parse('2026-11-20T09:00:00+03:00');

/** The server's English labels the page reads. */
const LABELS = {
  Acme_SalesInvoice_Plural: 'Sales invoices',
  Access_Reason_self: 'Their own record',
  Access_Problem_UnknownAction: 'This action no longer exists.',
};

/**
 * A sales invoice's securable.
 *
 * @param action - The action.
 * @returns The securable.
 */
function invoices(action: string): TmSecurableMetadata {
  return {
    resource: 'acme.SalesInvoice',
    action,
    isSensitive: false,
    feature: 'acme',
    featureLabelKey: 'Feature',
    resourceLabelKey: 'Acme_SalesInvoice_Plural',
    actionLabelKey: `Action_${action}`,
  };
}

/**
 * What `access/holders` answers for a pair.
 *
 * @param patch - What differs from two holders, one more hidden, and a permission not in effect.
 * @returns The answer.
 */
function holders(patch: TmJsonObject = {}): TmJsonObject {
  return {
    resource: 'acme.SalesInvoice',
    action: 'Save',
    everyone: 'Denied',
    grants: [
      { permissionId: 31, roleId: 3, roleName: 'Clerk', isPublic: false },
      { permissionId: 41, roleId: 4, roleName: 'Auditor', isPublic: false, filter: 'Total > 100' },
    ],
    holders: [
      { userId: 7, outcome: 'Unrestricted', permissionIds: [31, 41] },
      { userId: 8, outcome: 'Filtered', permissionIds: [41], endsAt: '2026-11-20T15:00:00+03:00' },
    ],
    total: 3,
    capped: false,
    criteria: [],
    problems: [{ permissionId: 42, roleId: 4, resource: 'acme.SalesInvoice', action: 'Save', code: 'UnknownAction', diagnostics: [] }],
    related: {
      'core.User': [
        { id: 7, name1: 'Huda', imageId: null },
        { id: 8, name1: 'Omar', imageId: null },
      ],
    },
    ...patch,
  };
}

describe('the access page', () => {
  let rig: TmEntityRig;

  // The page's chunks load once, so the first test does not time their cold load.
  beforeAll(async () => {
    await Promise.all([import('./tm-access-page'), import('./tm-access-page-body'), import('./tm-user-access-body'), import('@tellma/core/entity-editing')]);
  });

  /**
   * Starts the app as the system user, with the sales invoices' securables.
   *
   * @param options - More of the rig's options.
   */
  async function start(options: TmEntityRigOptions = {}): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      securables: [invoices('Read'), invoices('Save')],
      labels: { en: LABELS },
      providers: [{ provide: TM_NOW, useValue: () => NOW }],
      ...options,
    });
    rig.names.remember('core.User', [
      { id: 7, name1: 'Huda' },
      { id: 9, name1: 'Billing clerk' },
    ]);
    rig.names.remember('core.Role', [
      { id: 3, name1: 'Clerk' },
      { id: 4, name1: 'Auditor' },
    ]);
  }

  /**
   * Opens an access page URL, and waits for its tabs.
   *
   * @param url - The URL.
   * @returns The page's harness.
   */
  async function open(url: string): Promise<TmAccessPageHarness> {
    await rig.router.navigateByUrl(url);
    await tmSettleUntil(() => document.querySelector('tm-access-page-body tm-tab-group') !== null, 'the tabs show');
    await tmSettle();
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmAccessPageHarness);
  }

  /** The `access/holders` calls so far. */
  function reads(): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === 'access/holders');
  }

  /** Whether the holders' grid lists its rows. */
  function listed(): boolean {
    return document.querySelector('tm-access-page-body [role="gridcell"][data-row="0"]') !== null;
  }

  it('answers who holds acme.SalesInvoice · Save', async () => {
    await start();
    rig.api.respond('access/holders', holders());
    const page = await open('/17/access?resource=acme.SalesInvoice&action=Save');
    await tmSettleUntil(listed, 'the holders show');
    const urls = TestBed.inject(TmUrls);

    expect(reads().map((call) => call.body)).toEqual([{ resource: 'acme.SalesInvoice', action: 'Save' }]);
    expect(await page.getTitle()).toBe('Access');
    expect(await page.getEveryone()).toBeNull();
    const [huda, omar] = await page.getHolders();
    expect(huda).toEqual({ name: 'Huda', href: `${urls.page('access')}?tab=user&user=7`, access: 'Allowed', roles: ['Clerk', 'Auditor'], filters: ['Total > 100'] });
    expect(omar!.name).toBe('Omar');
    expect(omar!.access).toMatch(/^Allowed for some records until \S/u);
    expect(omar!.roles).toEqual(['Auditor']);
    // One holder the reader can't see is counted only.
    expect(await page.getCounts()).toBe("1 more you can't see.");
    expect(await page.getProblemsSummary()).toBe('Not in effect (1)');
    expect(await page.getProblems()).toEqual(['Auditor acme.SalesInvoice · Save This action no longer exists.']);
    expect(rig.telemetry.recent().filter((item) => item.name === 'tm.admin.access.holders').map((item) => item.props)).toEqual([expect.objectContaining({ outcome: 'ok', capped: false })]);

    const context = TestBed.inject(TmPageContextHarness).current();
    expect(context?.kind).toBe('access');
    expect(context?.state).toEqual({ tab: 'permission', resource: 'acme.SalesInvoice', action: 'Save', user: null });
  });

  it('shows the Everyone banner with the public roles and criteria that grant every user, and a capped answer', async () => {
    await start();
    rig.api.respond(
      'access/holders',
      holders({
        everyone: 'Filtered',
        grants: [
          { permissionId: 11, roleId: 1, roleName: 'Everyone', isPublic: true, filter: 'CreatedById = Me' },
          { permissionId: 31, roleId: 3, roleName: 'Clerk', isPublic: false },
        ],
        criteria: [{ reason: 'self', filter: 'Id = Me' }],
        holders: [{ userId: 7, outcome: 'Unrestricted', permissionIds: [31] }],
        total: 500,
        capped: true,
        problems: [],
      }),
    );
    const page = await open('/17/access?resource=acme.SalesInvoice&action=Save');
    await tmSettleUntil(listed, 'the holders show');
    expect(await page.getEveryone()).toEqual({
      heading: 'Everyone has this for some records',
      reasons: ['Everyone Public role CreatedById = Me', 'Their own record Id = Me'],
    });
    expect(await page.getCounts()).toBe('Showing the first 1.');
    expect(await page.getProblemsSummary()).toBeNull();
  });

  it('says when no one holds a pair through their roles', async () => {
    await start();
    rig.api.respond('access/holders', holders({ grants: [], holders: [], total: 0, problems: [], related: {} }));
    const page = await open('/17/access?resource=acme.SalesInvoice&action=Read');
    await tmSettleUntil(() => document.querySelector('tm-access-page-body tm-grid') !== null, 'the grid shows');
    await tmSettle();
    expect(await page.getEmptyText()).toBe('No one holds this through their roles.');
    expect(await page.getCounts()).toBeNull();
  });

  it('finds a pair by its label or raw names, replaces the URL on a pick, and aborts the read a new pick replaces', async () => {
    await start();
    const held: TmFakeApiCall[] = [];
    rig.api.respond('access/holders', (call: TmFakeApiCall) => {
      held.push(call);
      return (call.body as { readonly action: string }).action === 'Read' ? new Promise(() => undefined) : holders();
    });
    const page = await open('/17/access');
    expect(await page.getLine()).toBe('Choose a permission to see who has it.');
    expect(reads()).toEqual([]);

    const permissions = TestBed.inject(TmPermissions);
    const read = permissions.label('acme.SalesInvoice', 'Read')();
    const save = permissions.label('acme.SalesInvoice', 'Save')();
    // The raw names find their pair alone; a label's words find it too.
    expect(await page.searchPermissions('acme.SalesInvoice Read')).toEqual([read]);
    expect(await page.searchPermissions(save)).toEqual([save]);

    await page.pickPermission('acme.SalesInvoice Read', read);
    await tmSettleUntil(() => reads().length === 1, 'the pick reads its holders');
    expect(TestBed.inject(Router).url).toBe('/17/access?resource=acme.SalesInvoice&action=Read');
    const first = (held[0]!.options as { readonly signal: AbortSignal }).signal;
    expect(first.aborted).toBe(false);

    await page.pickPermission(save);
    await tmSettleUntil(listed, 'the new pick shows its holders');
    expect(first.aborted).toBe(true);
    expect(TestBed.inject(Router).url).toBe('/17/access?resource=acme.SalesInvoice&action=Save');
  });

  it("shows a failed read's error, and reads again on Try again", async () => {
    await start();
    let fail = true;
    rig.api.respond('access/holders', () => {
      if (fail) {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server' });
      }
      return holders();
    });
    const page = await open('/17/access?resource=acme.SalesInvoice&action=Save');
    await tmSettleUntil(() => document.querySelector('tm-access-page-body tm-alert') !== null, 'the error shows');
    expect(await page.getError()).toContain("Couldn't load who has this.");
    expect(TestBed.inject(TmPageContextHarness).current()?.status).toBe('error');
    fail = false;
    await page.retry();
    await tmSettleUntil(listed, 'the holders show');
    expect(await page.getError()).toBeNull();
    expect(reads()).toHaveLength(2);
  });

  it('shows By user: the user picker and a link to their page over what they can do', async () => {
    await start();
    rig.api.respond('access/check', (call: TmFakeApiCall) =>
      (call.body as { readonly securables: readonly { readonly resource: string; readonly action: string }[] }).securables.map(({ resource, action }) => ({
        resource,
        action,
        outcome: 'Denied',
        isAllowed: false,
        grants: [],
        problems: [],
      })),
    );
    const page = await open('/17/access?tab=user&user=9');
    await tmSettleUntil(() => document.querySelector('tm-access-page-body tm-user-access .tm-user-access__row') !== null, 'the rows show');
    expect(await (await (await page.getTabs()).getSelectedTab())!.getLabel()).toBe('By user');
    expect(await (await page.getUserField())!.getText()).toBe('Billing clerk');
    expect(await page.getUserPageLink()).toBe(TestBed.inject(TmUrls).target('core.User', 9));
    expect(await page.getUserAccess()).not.toBeNull();
    expect(new Set(rig.api.calls().filter((call) => call.route === 'access/check').map((call) => (call.body as { readonly userId: number }).userId))).toEqual(new Set([9]));
    expect(TestBed.inject(TmPageContextHarness).current()?.state).toEqual({ tab: 'user', resource: null, action: null, user: 9 });
  });

  it('replaces the URL when a user is picked, adding no history entry', async () => {
    await start();
    rig.api.respond('access/check', (call: TmFakeApiCall) =>
      (call.body as { readonly securables: readonly TmJsonObject[] }).securables.map((pair) => ({ ...pair, outcome: 'Denied', isAllowed: false, grants: [], problems: [] })),
    );
    rig.api.respond('users/query', {
      rows: {
        columns: ['Id', 'Name1'].map((name) => ({ name, type: name === 'Id' ? 'Numeric' : 'String', nullable: false, path: [name], groupingKey: false })),
        rows: [[9, 'Billing clerk']],
      },
    });
    const page = await open('/17/access?tab=user');
    await tmSettleUntil(() => document.querySelector('tm-access-page-body tm-entity-field') !== null, 'the picker shows');
    // The test's location keeps its entries.
    const location = TestBed.inject(Location) as unknown as Location & { readonly _history: readonly unknown[] };
    const entries = location._history.length;
    await (await page.getUserField())!.pick('Billing clerk');
    await tmSettleUntil(() => TestBed.inject(Router).url === '/17/access?tab=user&user=9', 'the pick is in the URL');
    await tmSettleUntil(() => document.querySelector('tm-access-page-body tm-user-access .tm-user-access__row') !== null, "the user's rows show");
    expect(TestBed.inject(TmPageContextHarness).current()?.state).toEqual({ tab: 'user', resource: null, action: null, user: 9 });
    // The pick replaced the page's entry rather than adding one.
    expect(location._history).toHaveLength(entries);
  });

  it("says why when the page's chunk does not load, once the recovery reload declined it as a page's chunk", async () => {
    // A recovery that declines, recording what it was asked.
    const reload = vi.fn(() => false);
    await start({ deferBlocks: DeferBlockBehavior.Manual, providers: [{ provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } }] });
    await rig.router.navigateByUrl('/17/access');
    await tmSettleUntil(() => document.querySelector('tm-access-page') !== null, 'the shell shows');
    const [block] = await rig.router.fixture.getDeferBlocks();
    await block!.render(DeferBlockState.Error);
    await tmSettleUntil(() => document.querySelector('tm-access-page tm-route-error')?.textContent?.includes("You're offline") === true, 'the error view shows');
    expect(reload).toHaveBeenCalledExactlyOnceWith(expect.any(Error), 'lazy');
    expect(document.querySelector('tm-access-page tm-skeleton')).toBeNull();
    expect(document.querySelector('tm-access-page-body')).toBeNull();
  });

  it("loads the document again on Try again after the page's chunk did not load, and keeps the view while the browser is offline", async () => {
    const browser = new TmFakeSessionHost();
    await start({ deferBlocks: DeferBlockBehavior.Manual, providers: [{ provide: TM_NOW, useValue: () => NOW }, tmFakeSessionHostProvider(browser)] });
    await rig.router.navigateByUrl('/17/access');
    await tmSettleUntil(() => document.querySelector('tm-access-page') !== null, 'the shell shows');
    const [block] = await rig.router.fixture.getDeferBlocks();
    await block!.render(DeferBlockState.Error);
    await tmSettleUntil(() => document.querySelector('tm-access-page tm-route-error button') !== null, 'the error view shows');
    const said = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');

    // --- Offline: the view stays, and the app says it is offline ---
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      document.querySelector<HTMLButtonElement>('tm-access-page tm-route-error button')!.click();
      await tmSettle();
    } finally {
      offline.mockRestore();
    }
    expect(browser.reloads).toBe(0);
    expect(document.querySelector('tm-access-page tm-route-error')!.textContent).toContain("You're offline");
    expect(said).toHaveBeenCalledWith("You're offline");

    // --- Online: the document loads again ---
    document.querySelector<HTMLButtonElement>('tm-access-page tm-route-error button')!.click();
    await tmSettle();
    expect(browser.reloads).toBe(1);
  });

  it("says why when By user's picker does not load", async () => {
    await start({ deferBlocks: DeferBlockBehavior.Manual });
    await rig.router.navigateByUrl('/17/access?tab=user');
    await tmSettleUntil(() => document.querySelector('tm-access-page') !== null, 'the shell shows');
    const [body] = await rig.router.fixture.getDeferBlocks();
    await body!.render(DeferBlockState.Complete);
    await tmSettleUntil(() => document.querySelector('tm-access-page-body .tm-access-page-body__picker') !== null, "By user's placeholder shows");
    // With no user in the URL, the picker's is the one block inside the page's.
    const [picker] = await body!.getDeferBlocks();
    await picker!.render(DeferBlockState.Error);
    await tmSettleUntil(() => document.querySelector('tm-access-page-body tm-admin-chunk-error tm-route-error') !== null, 'the error view shows');
    expect(document.querySelector('tm-access-page-body tm-entity-field')).toBeNull();
  });

  it('remembers each tab\'s pick across a switch, in the URL', async () => {
    await start();
    rig.api.respond('access/holders', holders());
    const page = await open('/17/access?resource=acme.SalesInvoice&action=Save');
    await tmSettleUntil(listed, 'the holders show');
    await page.selectTab('By user');
    await tmSettleUntil(() => TestBed.inject(Router).url === '/17/access?tab=user', 'the URL shows By user');
    expect(await page.getLine()).toBe('Choose a user to see what they can do.');
    await page.selectTab('By permission');
    await tmSettleUntil(() => TestBed.inject(Router).url === '/17/access?resource=acme.SalesInvoice&action=Save', 'the pair comes back');
  });
});
