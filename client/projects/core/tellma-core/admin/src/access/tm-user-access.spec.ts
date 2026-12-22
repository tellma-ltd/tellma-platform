// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { type ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { ɵTM_API_UPDATES, TmApiError, type TmJsonObject, TmLocalization, TmPermissions, type TmSecurableMetadata, TmUrls } from '@tellma/core';
import { type TmFakeApiCall, TmUserAccessHarness } from '@tellma/core-testing';
import { TM_NOW } from '@tellma/core-ui';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { TmUserAccess } from './tm-user-access';

// The Access tab over the fake server: every securable but the wildcard,
// in the registry's order, checked in chunks of 200 with two in flight;
// each row named as TmPermissions names it, under its resource, with its
// raw pair; the search by label or raw pair, the filter, Refresh, a failed
// chunk and Try again; the reasons a row expands to (roles with their
// links, ends and filters, a criterion's reason, the system user, a
// permission not in effect) and its link to the access page; a language
// switch, which renders the rows again with no request; the chunk that does
// not load, which says why; and leaving the page, which aborts the checks in
// flight. The user page's tab switches are the user page spec's.

/** 09:00 on 20 Nov 2026, three hours ahead of UTC. */
const NOW = Date.parse('2026-11-20T09:00:00+03:00');

/** The server's English labels the reasons read. */
const LABELS = {
  Access_Reason_self: 'Their own record',
  Access_Problem_UnknownAction: 'This action no longer exists.',
  Acme_Widget_Plural: 'Widgets',
};

/**
 * Securables beside the rig's own: a widget's actions, then a wildcard the tab skips.
 *
 * @param count - How many widget actions.
 * @returns The securables.
 */
function widgets(count: number): TmSecurableMetadata[] {
  const action = (name: string): TmSecurableMetadata => ({
    resource: 'acme.Widget',
    action: name,
    isSensitive: false,
    feature: 'acme',
    featureLabelKey: 'Feature',
    resourceLabelKey: 'Acme_Widget_Plural',
    actionLabelKey: `Acme_Widget_${name}`,
    actionLabelFallback: `Step ${name}`,
  });
  return [...Array.from({ length: count }, (_, index) => action(`S${String(index + 1).padStart(3, '0')}`)), action('*')];
}

/**
 * The decision the fake server makes on a pair.
 *
 * @param pair - The pair.
 * @param pair.resource - Its resource.
 * @param pair.action - Its action.
 * @returns The decision, as `access/check` words it.
 */
function decide({ resource, action }: { readonly resource: string; readonly action: string }): TmJsonObject {
  const base = { resource, action, grants: [], problems: [] };
  if (resource !== 'acme.Customer') {
    return { ...base, outcome: 'Denied', isAllowed: false };
  }
  switch (action) {
    case 'Read':
      return {
        ...base,
        outcome: 'Unrestricted',
        isAllowed: true,
        grants: [
          { kind: 'role', permissionId: 31, roleId: 3, roleName: 'Clerk', isPublic: false, endsAt: '2026-11-20T15:00:00+03:00' },
          { kind: 'role', permissionId: 11, roleId: 1, roleName: 'Everyone', isPublic: true },
        ],
      };
    case 'Save':
      return {
        ...base,
        outcome: 'Filtered',
        isAllowed: true,
        grants: [
          { kind: 'role', permissionId: 41, roleId: 4, roleName: 'Auditor', isPublic: false, filter: 'Total > 100' },
          { kind: 'bespoke', reason: 'self', filter: 'Id = Me' },
        ],
      };
    case 'Delete':
      return {
        ...base,
        outcome: 'Denied',
        isAllowed: false,
        problems: [{ permissionId: 42, roleId: 4, resource, action, code: 'UnknownAction', diagnostics: [] }],
      };
    default:
      return { ...base, outcome: 'Denied', isAllowed: false };
  }
}

/**
 * Answers `access/check` by deciding each pair, in request order.
 *
 * @param call - The call.
 * @returns The decisions.
 */
function check(call: TmFakeApiCall): TmJsonObject[] {
  return (call.body as { readonly securables: readonly { readonly resource: string; readonly action: string }[] }).securables.map(decide);
}

describe('the Access tab', () => {
  let rig: TmEntityRig;
  let fixture: ComponentFixture<TmUserAccess>;

  /**
   * Starts the app as the system user, with more securables.
   *
   * @param extra - The securables beside the rig's own.
   * @param options - More of the rig's options.
   */
  async function start(extra: readonly TmSecurableMetadata[] = [], options: TmEntityRigOptions = {}): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      securables: extra,
      labels: { en: LABELS },
      ...options,
      providers: [{ provide: TM_NOW, useValue: () => NOW }, ...(options.providers ?? [])],
    });
    rig.names.remember('core.Role', [
      { id: 1, name1: 'Everyone' },
      { id: 3, name1: 'Clerk' },
      { id: 4, name1: 'Auditor' },
    ]);
  }

  /**
   * Renders the tab for a user.
   *
   * @param user - The user.
   * @returns The tab's harness.
   */
  async function render(user = 9): Promise<TmUserAccessHarness> {
    fixture = TestBed.createComponent(TmUserAccess);
    fixture.componentRef.setInput('user', user);
    await tmSettle();
    return TestbedHarnessEnvironment.harnessForFixture(fixture, TmUserAccessHarness);
  }

  /** The `access/check` calls so far. */
  function checks(): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === 'access/check');
  }

  /**
   * The pairs a call checks, as raw names.
   *
   * @param call - The call.
   * @returns The pairs.
   */
  function pairsOf(call: TmFakeApiCall): string[] {
    return (call.body as { readonly securables: readonly { readonly resource: string; readonly action: string }[] }).securables.map(
      ({ resource, action }) => `${resource} · ${action}`,
    );
  }

  // The tab's chunk loads once, so the first test does not time its cold load.
  beforeAll(async () => {
    await import('./tm-user-access-body');
  });

  it('checks every securable but the wildcard, in the registry order, in chunks of 200 with two in flight', async () => {
    await start(widgets(390));
    const held: (() => void)[] = [];
    rig.api.respond('access/check', (call: TmFakeApiCall) => new Promise((resolve) => held.push(() => resolve(check(call)))));
    await render();
    await tmSettleUntil(() => checks().length === 2, 'two chunks are in flight');
    await tmSettle();
    // A third waits for a lane: only two are ever in flight.
    expect(checks()).toHaveLength(2);
    expect(checks().map((call) => (call.body as { readonly userId: number }).userId)).toEqual([9, 9]);
    held.shift()!();
    await tmSettleUntil(() => checks().length === 3, 'the third chunk follows');
    held.splice(0).forEach((release) => release());
    await tmSettleUntil(() => held.length === 0 && fixture.nativeElement.querySelectorAll('.tm-user-access__row').length === 12 + 390, 'every row shows');
    const sent = checks().flatMap(pairsOf);
    expect(checks().map((call) => pairsOf(call).length)).toEqual([200, 200, 2]);
    expect(sent).not.toContain('acme.Widget · *');
    expect(sent.slice(0, 4)).toEqual(['acme.Customer · Read', 'acme.Customer · Save', 'acme.Customer · Delete', 'acme.Customer · SetCreditLimit']);
    expect(sent.at(-1)).toBe('acme.Widget · S390');
    expect(rig.telemetry.recent().filter((item) => item.name === 'tm.admin.users.access').map((item) => item.props)).toEqual([expect.objectContaining({ chunks: 3 })]);
  }, 30_000);

  it("names each row as the permissions do, under its resource's name, with its raw pair", async () => {
    await start();
    rig.api.respond('access/check', check);
    const tab = await render();
    await tmSettleUntil(() => fixture.nativeElement.querySelector('.tm-user-access__row') !== null, 'the rows show');
    const permissions = TestBed.inject(TmPermissions);
    const rows = await tab.getRows();
    const raws = await Promise.all(rows.map((row) => row.getRaw()));
    const labels = await Promise.all(rows.map((row) => row.getLabel()));
    expect(labels).toEqual(
      raws.map((raw) => {
        const [resource, action] = raw.split(' · ') as [string, string];
        return permissions.label(resource, action)();
      }),
    );
    expect(await tab.getGroups()).toEqual(
      ['acme.Customer', 'core.Settings.General', 'core.Settings.invoicing', 'core.Settings.sales', 'core.Settings.integration'].map((resource) => permissions.label(resource)()),
    );
    expect(await Promise.all((await tab.getRows({ raw: 'acme.Customer · Save' })).map((row) => row.getOutcome()))).toEqual(['Allowed for some records']);
  });

  it('finds a row by its label or its raw pair, and filters by the outcome', async () => {
    await start();
    rig.api.respond('access/check', check);
    const tab = await render();
    await tmSettleUntil(() => fixture.nativeElement.querySelector('.tm-user-access__row') !== null, 'the rows show');
    const raws = async (): Promise<string[]> => Promise.all((await tab.getRows()).map((row) => row.getRaw()));

    // A raw pair finds its row alone.
    await tab.search('acme.Customer Save');
    expect(await raws()).toEqual(['acme.Customer · Save']);
    // A label's words find it too.
    const label = TestBed.inject(TmPermissions).label('acme.Customer', 'Delete')();
    await tab.search(label);
    expect(await raws()).toEqual(['acme.Customer · Delete']);
    await tab.search('nothing like this');
    expect(await tab.getNoMatch()).toBe('No permissions match.');

    await tab.search('acme.Customer');
    await tab.filter('Allowed');
    expect(await raws()).toEqual(['acme.Customer · Read', 'acme.Customer · Save']);
    await tab.filter('Not allowed');
    expect(await raws()).toEqual(['acme.Customer · Delete', 'acme.Customer · SetCreditLimit']);
  });

  it('expands a row to its reasons and a link to who else has it', async () => {
    await start();
    rig.api.respond('access/check', check);
    const tab = await render();
    await tmSettleUntil(() => fixture.nativeElement.querySelector('.tm-user-access__row') !== null, 'the rows show');
    const urls = TestBed.inject(TmUrls);

    const read = await tab.getRow('acme.Customer · Read');
    expect(await read.isExpanded()).toBe(false);
    expect(await read.getReasons()).toEqual([]);
    await read.toggle();
    expect(await read.isExpanded()).toBe(true);
    const [clerk, everyone] = await read.getReasons();
    expect(await clerk!.getKind()).toBe('role');
    expect(await clerk!.getHref()).toBe(urls.target('core.Role', 3));
    expect(await clerk!.getText()).toMatch(/^Clerk until \S/u);
    expect(await everyone!.getText()).toBe('Everyone Everyone has this role');
    expect(await read.getWhoElse()).toBe(`${urls.page('access')}?resource=acme.Customer&action=Read`);

    const save = await tab.getRow('acme.Customer · Save');
    await save.toggle();
    const [auditor, own] = await save.getReasons();
    expect(await auditor!.getFilters()).toEqual(['Total > 100']);
    expect(await own!.getKind()).toBe('bespoke');
    expect(await own!.getText()).toBe('Their own record Id = Me');

    const remove = await tab.getRow('acme.Customer · Delete');
    await remove.toggle();
    const [drift] = await remove.getReasons();
    expect(await drift!.getKind()).toBe('problem');
    expect(await drift!.getText()).toBe('Not in effect Auditor This action no longer exists.');

    const limit = await tab.getRow('acme.Customer · SetCreditLimit');
    await limit.toggle();
    expect(await (await limit.host()).text()).toContain('No role grants this.');
    // Collapsing hides the reasons again.
    await read.toggle();
    expect(await read.getReasons()).toEqual([]);
  });

  it("names the system user's grant", async () => {
    await start();
    rig.api.respond('access/check', (call: TmFakeApiCall) =>
      check(call).map((decision) => ({ ...decision, outcome: 'Unrestricted', isAllowed: true, grants: [{ kind: 'system' }], problems: [] })),
    );
    const tab = await render(1);
    await tmSettleUntil(() => fixture.nativeElement.querySelector('.tm-user-access__row') !== null, 'the rows show');
    const row = await tab.getRow('acme.Customer · Read');
    await row.toggle();
    expect(await Promise.all((await row.getReasons()).map((reason) => reason.getText()))).toEqual(['System user']);
  });

  it('keeps the rows that landed when a chunk fails, and checks again on Try again or Refresh', async () => {
    await start(widgets(250));
    // The second chunk fails once the first has landed.
    let fail: (() => void) | null = null;
    rig.api.respond('access/check', (call: TmFakeApiCall) =>
      checks().length === 2 && fail === null && pairsOf(call)[0] === 'acme.Widget · S189'
        ? new Promise((_, reject) => (fail = () => reject(new TmApiError({ kind: 'server', status: 500, code: 'server' }))))
        : check(call),
    );
    const tab = await render();
    await tmSettleUntil(() => fixture.nativeElement.querySelectorAll('.tm-user-access__row').length === 200 && fail !== null, 'the first chunk lands');
    (fail as unknown as () => void)();
    await tmSettleUntil(() => fixture.nativeElement.querySelector('tm-alert') !== null, 'the failure shows');
    expect(await tab.getError()).toContain("Couldn't check this user's access.");
    expect((await tab.getRows()).length).toBe(200);
    await tab.retry();
    await tmSettleUntil(() => fixture.nativeElement.querySelectorAll('.tm-user-access__row').length === 262, 'every row shows');
    expect(await tab.getError()).toBeNull();
    await tab.refresh();
    await tmSettleUntil(() => checks().length === 6, 'Refresh checks again');
  });

  it('renders the rows again in a new language, with no request', async () => {
    await start(widgets(2), {
      languages: 2,
      labels: { en: LABELS, ar: { Acme_Widget_Plural: 'الأدوات', Acme_Widget_S001: 'الخطوة الأولى' } },
      tmStrings: { ar: { admin: { userAccess: { denied: 'غير مسموح' } } } },
    });
    rig.api.respond('access/check', check);
    const tab = await render();
    await tmSettleUntil(() => fixture.nativeElement.querySelector('.tm-user-access__row') !== null, 'the rows show');
    const permissions = TestBed.inject(TmPermissions);
    const row = await tab.getRow('acme.Widget · S001');
    const english = await row.getLabel();
    expect(await row.getOutcome()).toBe('Not allowed');
    const sent = checks().length;

    TestBed.inject(TmLocalization).setLanguage('ar');
    await tmSettleUntil(() => document.documentElement.dir === 'rtl', 'Arabic applies');
    await tmSettle();
    // The label, the group and the outcome follow the language; the raw pair stays.
    expect(await row.getLabel()).not.toBe(english);
    expect(await row.getLabel()).toBe(permissions.label('acme.Widget', 'S001')());
    expect(await row.getLabel()).toContain('الخطوة الأولى');
    expect(await tab.getGroups()).toContain(permissions.label('acme.Widget')());
    expect(await row.getOutcome()).toBe('غير مسموح');
    expect(await row.getRaw()).toBe('acme.Widget · S001');
    expect(checks()).toHaveLength(sent);
    TestBed.inject(TmLocalization).setLanguage('en');
    await tmSettleUntil(() => document.documentElement.dir === 'ltr', 'English applies again');
  });

  describe('when its chunk does not load', () => {
    /**
     * Renders the tab with its chunk failing, and waits for the view that says why.
     *
     * @param text - Text the view shows.
     */
    async function fail(text: string): Promise<void> {
      fixture = TestBed.createComponent(TmUserAccess);
      fixture.componentRef.setInput('user', 9);
      const [block] = await fixture.getDeferBlocks();
      await block!.render(DeferBlockState.Error);
      await tmSettleUntil(() => fixture.nativeElement.querySelector('tm-route-error')?.textContent?.includes(text) === true, 'the error view shows');
      expect(fixture.nativeElement.querySelector('tm-skeleton')).toBeNull();
      expect(fixture.nativeElement.querySelector('tm-user-access-body')).toBeNull();
    }

    it('says offline with Try again, and reports it', async () => {
      await start([], { deferBlocks: DeferBlockBehavior.Manual });
      await fail("You're offline");
      expect(fixture.nativeElement.querySelector('tm-route-error button')?.textContent?.trim()).toBe('Try again');
      expect(rig.telemetry.recent().some((item) => item.kind === 'error')).toBe(true);
      expect(checks()).toEqual([]);
    });

    it('says the client was updated when the worker has an update', async () => {
      await start([], { deferBlocks: DeferBlockBehavior.Manual, providers: [{ provide: ɵTM_API_UPDATES, useValue: { check: () => Promise.resolve('ready') } }] });
      await fail('was updated');
    });
  });

  it('aborts the checks in flight when the page is left', async () => {
    await start(widgets(250));
    rig.api.respond('access/check', () => new Promise(() => undefined));
    await render();
    await tmSettleUntil(() => checks().length === 2, 'both chunks are in flight');
    const signals = checks().map((call) => (call.options as { readonly signal: AbortSignal }).signal);
    expect(signals.map((signal) => signal.aborted)).toEqual([false, false]);
    fixture.destroy();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
  });
});
