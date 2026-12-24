// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { TmApiError, type TmAccessSummary, type TmJsonObject } from '@tellma/core';
import { TmEntityActions, type TmEntityActionOutcome } from '@tellma/core/entity';
import { tmTestMetadata, TmShareDialogHarness, type TmFakeApiCall } from '@tellma/core-testing';
import { TmConfirmHarness } from '@tellma/core-ui-testing';
import { ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import type { TmShareAudience, TmShareGrantView, TmShareList } from './tm-sharing-wire';

// The share dialog over a stored report on the recorded entity model, with
// a scripted server: the open reads (the row with the `shares` extra beside
// `permissions`, and the audience); staged grants saved as at most one
// `share` and one `publish`, each only when its grants changed, and a
// Publish-only caller's roles saved with no `share`; Add people searching
// active individual members only; the Everyone switch from its row; a
// failing second call, which keeps the first's effect and the dialog open,
// reads the audience again and says so on close; a read-back without the
// `shares` extra, which keeps what was sent; the warnings from `cannotRead`
// with Show who, the badge and its chip; Inactive for a person whose grant
// reaches no member, never for a role, with the server's reason when it
// refuses a change to that grant; the owner never staged from Add people;
// Service account; a capped audience; the members hidden from
// a caller who may not read roles; Cancel's question; and, over a
// dashboard, warnings that name the tiles behind each data securable.

/** The report the dialog shares: a summary of customers that Ahmad owns. */
const REPORT: TmJsonObject = {
  id: 5,
  title1: 'Sales by region',
  kind: 'Summary',
  root: 'acme.Customer',
  ownerId: 1,
  isActive: true,
  modifiedAt: '2026-12-01T08:00:00.0000000+00:00',
};

/** The users and roles the reads name. */
const RELATED: Readonly<Record<string, readonly TmJsonObject[]>> = {
  'core.User': [
    { id: 1, name1: 'Ahmad', kind: 'Individual' },
    { id: 2, name1: 'Omar', kind: 'Individual' },
    { id: 3, name1: 'Farah', kind: 'Individual' },
    { id: 4, name1: 'Nightly sync', kind: 'Service' },
  ],
  'core.Role': [
    { id: 10, name1: 'Sales' },
    { id: 11, name1: 'Finance' },
  ],
};

/**
 * A grant on the report.
 *
 * @param id - The grant's id.
 * @param grantee - The user or role it names; neither for Everyone.
 * @param access - The access.
 * @returns The grant.
 */
function grant(id: number, grantee: { readonly userId?: number; readonly roleId?: number }, access: 'View' | 'Edit' = 'View'): TmShareGrantView {
  return { id, ...grantee, access, sharedById: 1, sharedAt: '2026-10-12T08:00:00Z' };
}

/** Omar can view. */
const OMAR = grant(100, { userId: 2 });

/** Sales can edit. */
const SALES = grant(101, { roleId: 10 }, 'Edit');

/**
 * The report's audience: Ahmad owns it, Omar was shared it and can't read
 * customers, Sales' 9 members include 2 who can't, and Nightly sync, a
 * service account, reads it through Finance's permission.
 *
 * @param overrides - What a test changes.
 * @returns The audience.
 */
function audience(overrides: Partial<TmShareAudience> = {}): TmShareAudience {
  return {
    total: 4,
    capped: false,
    cannotRead: [1],
    members: [
      { userId: 1, access: 'Owner', reasons: [{ kind: 'Owner', access: 'Owner', filtered: false }], cannotRead: [] },
      { userId: 2, access: 'View', reasons: [{ kind: 'UserShare', access: 'View', sharedById: 1, sharedAt: '2026-10-12T08:00:00Z', filtered: false }], cannotRead: [0] },
      { userId: 3, access: 'Edit', reasons: [{ kind: 'RoleShare', access: 'Edit', roleId: 10, filtered: false }], cannotRead: [] },
      { userId: 4, access: 'View', reasons: [{ kind: 'Permission', access: 'View', roleId: 11, filtered: false }], cannotRead: [] },
    ],
    grants: [
      { kind: 'UserShare', userId: 2, access: 'View', members: 1, cannotRead: [1], dependsOnViewer: false },
      { kind: 'RoleShare', roleId: 10, access: 'Edit', members: 9, cannotRead: [2], dependsOnViewer: false },
    ],
    related: RELATED,
    ...overrides,
  };
}

/**
 * The report read with its grants and its refusals, as `get` and each action return it.
 *
 * @param grants - The grants on the row.
 * @returns The result.
 */
function read(grants: readonly TmShareGrantView[] = [OMAR, SALES]): TmJsonObject {
  const shares: TmShareList = { id: 5, grants };
  return { entities: [REPORT], related: RELATED, extras: { shares: [shares], permissions: [{ id: 5, refused: {} }] } } as unknown as TmJsonObject;
}

/**
 * A picker's query answer: the columns it selects, from each row's id and name.
 *
 * @param call - The picker's query.
 * @param rows - The rows, as an id and a name.
 * @returns The answer.
 */
function named(call: TmFakeApiCall, ...rows: readonly (readonly [number, string])[]): TmJsonObject {
  const select = String((call.body as TmJsonObject)['select']).split(',');
  return {
    rows: {
      columns: select.map((name) => ({ name, type: name === 'Id' ? 'Numeric' : 'String', nullable: name !== 'Id', path: [name], groupingKey: false })),
      rows: rows.map(([id, name]) => select.map((column) => (column === 'Id' ? id : column === 'Name1' ? name : null))),
    },
  } as unknown as TmJsonObject;
}

/** How a test opens the dialog. */
interface TmShareOpen {
  /** The caller's grants; a system user when omitted. */
  readonly access?: Partial<TmAccessSummary>;
  /** The audience the server answers. */
  readonly audience?: TmShareAudience;
}

describe('the share dialog', () => {
  let rig: TmEntityRig;
  let dialog: TmShareDialogHarness;
  let outcome: Promise<TmEntityActionOutcome | null>;

  /**
   * Starts the app, scripts the reads and opens the dialog on report 5 as
   * its `share` action does.
   *
   * @param options - The caller's grants and the audience.
   */
  async function open(options: TmShareOpen = {}): Promise<void> {
    rig = await tmEntityRig({ access: options.access ?? { isSystem: true } });
    rig.api.respond('reports/get', () => read());
    rig.api.respond('reports/audience', () => options.audience ?? audience());
    outcome = TestBed.inject(TmEntityActions).dialog('core.Report', 'share', [5]);
    await tmSettleUntil(() => document.querySelector('tm-share-dialog-body[data-tm-state="ready"]') !== null, 'the dialog reads the row');
    await tmSettle();
    dialog = await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmShareDialogHarness);
  }

  /**
   * The calls to a route.
   *
   * @param route - The route.
   * @returns The calls, oldest first.
   */
  function calls(route: string): readonly TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === route);
  }

  /**
   * The arguments of each call to an action.
   *
   * @param action - `share` or `publish`.
   * @returns Each call's arguments, oldest first.
   */
  function sent(action: 'share' | 'publish'): unknown[] {
    return calls(`reports/${action}`).map((call) => (call.body as TmJsonObject)['arguments']);
  }

  /** Clicks Save and waits for the save to land: the audience read again, or a failure shown. */
  async function save(): Promise<void> {
    const before = calls('reports/audience').length;
    await dialog.save();
    await tmSettleUntil(() => calls('reports/audience').length > before || document.querySelector('.tm-action-dialog__failure') !== null, 'the save lands');
    await tmSettle();
  }

  afterEach(async () => {
    // --- Focus leaves while the app is alive ---
    // A test may end with focus in the people picker and text typed in it. Removing a focused
    // element makes Chromium fire its focusout, so a teardown that removed the picker would run
    // the picker's departure, which resolves that text and reads translations, after the app's
    // injector is gone. Blurring first runs that departure here, and the settle lets it finish.
    (document.activeElement as HTMLElement | null)?.blur();
    await tmSettle();
    TestBed.resetTestingModule();
  });

  it('reads the row with the shares extra beside its own, and the audience, at once', async () => {
    await open();
    expect(calls('reports/get').map((call) => call.body)).toEqual([expect.objectContaining({ id: 5, include: ['shares', 'permissions'] })]);
    expect(calls('reports/audience').map((call) => call.body)).toEqual([{ id: 5 }]);
    expect(await dialog.getTabs()).toEqual(['Sharing', 'Who can see this']);
    expect(await dialog.getOwner()).toBe('Ahmad');
    expect(await dialog.getGrants('people')).toEqual([{ name: 'Omar', access: 'Can view', inactive: false }]);
    expect(await dialog.getGrants('roles')).toEqual([{ name: 'Sales', access: 'Can edit', inactive: false }]);
    expect(await dialog.isSaveEnabled()).toBe(false);
    expect(await dialog.getCancelLabel()).toBe('Close');
  });

  it('saves the staged grants as one share and one publish with only what changed, and stays open', async () => {
    await open();
    rig.api.respond('reports/share', () => read([grant(102, { userId: 3 }, 'Edit'), SALES]));
    rig.api.respond('reports/publish', () => read([grant(102, { userId: 3 }, 'Edit'), grant(103, { roleId: 11 })]));
    rig.api.respond('users/query', (call: TmFakeApiCall) => named(call, [3, 'Farah']));
    rig.api.respond('roles/query', (call: TmFakeApiCall) => named(call, [11, 'Finance']));
    // Omar goes, Farah joins and can edit; Sales goes, Finance joins.
    await (await dialog.getGrant('people', 'Omar')).remove();
    await dialog.add('people', 'Farah');
    await tmSettle();
    await (await dialog.getGrant('people', 'Farah')).setAccess('Can edit');
    await (await dialog.getGrant('roles', 'Sales')).remove();
    await dialog.add('roles', 'Finance');
    await tmSettle();
    expect(await dialog.getCancelLabel()).toBe('Cancel');
    await save();

    expect(sent('share')).toEqual([{ set: [{ userId: 3, access: 'Edit' }], remove: [2] }]);
    expect(sent('publish')).toEqual([{ set: [{ roleId: 11, access: 'View' }], remove: [10] }]);
    // The audience is read again, and the dialog stays open with nothing staged.
    expect(calls('reports/audience')).toHaveLength(2);
    expect(await dialog.getGrants('people')).toEqual([{ name: 'Farah', access: 'Can edit', inactive: false }]);
    expect(await dialog.getGrants('roles')).toEqual([{ name: 'Finance', access: 'Can view', inactive: false }]);
    expect(await dialog.isSaveEnabled()).toBe(false);
    expect(
      rig.telemetry
        .recent()
        .filter((item) => item.kind === 'event' && item.name === 'tm.report.share-saved')
        .map((item) => item.props),
    ).toEqual([{ users: '1', roles: '1', everyone: 'false' }]);

    // Close reports the last run, and says so politely rather than with a toast.
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await dialog.cancel();
    expect((await outcome)?.kind).toBe('entities');
    await tmSettle();
    expect(announce).toHaveBeenCalledWith('Sharing updated.', 'polite');
    expect(document.querySelector('tm-toast')).toBeNull();
  });

  it('sends only a publish when only the roles changed, and only a share when only the users did', async () => {
    await open();
    rig.api.respond('reports/publish', () => read([OMAR, { ...SALES, access: 'View' }]));
    await (await dialog.getGrant('roles', 'Sales')).setAccess('Can view');
    await save();
    expect(sent('share')).toEqual([]);
    expect(sent('publish')).toEqual([{ set: [{ roleId: 10, access: 'View' }] }]);

    rig.api.respond('reports/share', () => read([{ ...OMAR, access: 'Edit' }, { ...SALES, access: 'View' }]));
    await (await dialog.getGrant('people', 'Omar')).setAccess('Can edit');
    await save();
    expect(sent('share')).toEqual([{ set: [{ userId: 2, access: 'Edit' }] }]);
    expect(sent('publish')).toHaveLength(1);
  });

  it('lets a caller who holds Publish but not Share save roles with no share, and reads no audience', async () => {
    await open({
      access: {
        securables: [
          { resource: 'core.Report', action: 'Read', hasFilter: false },
          { resource: 'core.Report', action: 'Publish', hasFilter: false },
        ],
      },
    });
    expect(calls('reports/audience')).toEqual([]);
    expect(await dialog.hasSection('people')).toBe(false);
    expect(await dialog.hasSection('roles')).toBe(true);
    expect(await dialog.getTabs()).toEqual(['Sharing']);
    rig.api.respond('reports/publish', () => read([OMAR]));
    await (await dialog.getGrant('roles', 'Sales')).remove();
    await dialog.save();
    await tmSettleUntil(() => calls('reports/publish').length > 0, 'the publish lands');
    await tmSettle();
    expect(sent('share')).toEqual([]);
    expect(sent('publish')).toEqual([{ remove: [10] }]);
    expect(await dialog.isSaveEnabled()).toBe(false);
  });

  it('offers active individual members only in Add people', async () => {
    await open();
    rig.api.respond('users/query', (call: TmFakeApiCall) => named(call));
    await (await dialog.getPicker('people')).search('Far');
    await tmSettleUntil(() => calls('users/query').length > 0, 'the picker searches');
    const body = JSON.stringify(calls('users/query').at(-1)!.body);
    expect(body).toContain("Kind = 'Individual'");
    // A query leaves inactive rows out unless it asks for them.
    expect(body).not.toMatch(/"includeInactive":true/);
  });

  it('turns the Everyone grant on from its switch, which reflects the row', async () => {
    await open();
    const everyone = (await dialog.getEveryone())!;
    expect(await everyone.isChecked()).toBe(false);
    expect(await everyone.getLabelText()).toContain('Everyone in');
    rig.api.respond('reports/publish', () => read([OMAR, SALES, grant(104, {})]));
    await everyone.toggle();
    await save();
    expect(sent('publish')).toEqual([{ everyone: true }]);
    expect(await everyone.isChecked()).toBe(true);
    expect(await dialog.isSaveEnabled()).toBe(false);
  });

  it('keeps the share applied and the dialog open with the error when the publish fails', async () => {
    await open();
    rig.api.respond('reports/share', () => read([SALES]));
    rig.api.respond('reports/publish', () => {
      throw new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: 'trace-9' });
    });
    await (await dialog.getGrant('people', 'Omar')).remove();
    await (await dialog.getGrant('roles', 'Sales')).remove();
    await save();
    await tmSettleUntil(() => calls('reports/audience').length === 2, 'the audience is read again');
    expect(sent('share')).toEqual([{ remove: [2] }]);
    expect(sent('publish')).toEqual([{ remove: [10] }]);
    // The failure shows in the dialog, which stays open with only the role change staged.
    expect(await dialog.getFailure()).not.toBeNull();
    expect(await dialog.getGrants('people')).toEqual([]);
    expect(await dialog.getGrants('roles')).toEqual([]);
    expect(await dialog.isSaveEnabled()).toBe(true);

    // Saving again sends only the publish.
    rig.api.respond('reports/publish', () => read([]));
    await save();
    expect(sent('share')).toHaveLength(1);
    expect(sent('publish')).toEqual([{ remove: [10] }, { remove: [10] }]);
    expect(await dialog.isSaveEnabled()).toBe(false);
  });

  it('says sharing was updated on close after a save whose share landed and whose publish failed', async () => {
    await open();
    rig.api.respond('reports/share', () => read([SALES]));
    rig.api.respond('reports/publish', () => {
      throw new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: 'trace-9' });
    });
    await (await dialog.getGrant('people', 'Omar')).remove();
    await (await dialog.getGrant('roles', 'Sales')).remove();
    await save();
    await tmSettleUntil(() => calls('reports/audience').length === 2, 'the audience is read again');
    expect(await dialog.getFailure()).not.toBeNull();

    // Close drops the staged role change, reports the share's run and says sharing was updated.
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await dialog.cancel();
    await tmSettleUntil(() => document.body.textContent.includes('Discard changes?'), 'Cancel asks first');
    await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Discard');
    expect((await outcome)?.kind).toBe('entities');
    await tmSettle();
    expect(announce).toHaveBeenCalledWith('Sharing updated.', 'polite');
  });

  it("asks each call for the shares extra, and keeps what it sent when the read-back carries none", async () => {
    await open();
    rig.api.respond('reports/share', () => ({ entities: [REPORT], related: RELATED, extras: { permissions: [{ id: 5, refused: {} }] } }) as unknown as TmJsonObject);
    await (await dialog.getGrant('people', 'Omar')).setAccess('Can edit');
    await save();
    expect(calls('reports/share').map((call) => (call.body as TmJsonObject)['include'])).toEqual([['shares', 'permissions']]);
    // The server holds what was sent: Omar can edit, and nothing is staged.
    expect(await dialog.getGrants('people')).toEqual([{ name: 'Omar', access: 'Can edit', inactive: false }]);
    expect(await dialog.isSaveEnabled()).toBe(false);
  });

  it("warns who can't read the data, and Show who opens the members with the chip on", async () => {
    await open();
    expect(await dialog.getWarnings()).toEqual(["Omar can't read Customers and will see an empty report.", "2 of 9 members of Sales can't read Customers."]);
    await dialog.showWho();
    await tmSettle();
    expect(await dialog.getSelectedTab()).toBe('Who can see this');
    expect(await dialog.getTotal()).toBe("4 people, 1 of them can't read Customers");
    expect(await dialog.getCannotReadChip()).toEqual({ text: "Can't read the data (1)", pressed: true });
    expect(await dialog.getMembers()).toEqual([
      { name: 'Omar', line: expect.stringMatching(/^Can view · Shared by Ahmad on /) as unknown as string, service: false, cannotRead: "Can't read Customers" },
    ]);

    // With the chip off every member shows, each with the reasons.
    await dialog.toggleCannotRead();
    await tmSettle();
    expect((await dialog.getMembers()).map(({ name, line }) => [name, line])).toEqual([
      ['Ahmad', 'Owner · Owner'],
      ['Omar', expect.stringMatching(/^Can view · Shared by Ahmad on /)],
      ['Farah', 'Can edit · Member of Sales (can edit)'],
      ['Nightly sync', 'Can view · Finance role permission'],
    ]);
    await dialog.search('far');
    await tmSettle();
    expect((await dialog.getMembers()).map(({ name }) => name)).toEqual(['Farah']);
  });

  it("drops a grant's warning once the grant is staged for removal", async () => {
    await open();
    await (await dialog.getGrant('people', 'Omar')).remove();
    await tmSettle();
    expect(await dialog.getWarnings()).toEqual(["2 of 9 members of Sales can't read Customers."]);
  });

  /** The audience once Omar was deactivated: his grant reaches no member, and Sales has no members. */
  function deactivated(): TmShareAudience {
    return audience({
      grants: [
        { kind: 'UserShare', userId: 2, access: 'View', members: 0, cannotRead: [0], dependsOnViewer: false },
        { kind: 'RoleShare', roleId: 10, access: 'Edit', members: 0, cannotRead: [0], dependsOnViewer: false },
      ],
    });
  }

  it('marks a person whose grant reaches no member Inactive, never a role, and a service user Service account', async () => {
    // The wire's own shape: the related users carry no isActive.
    await open({ audience: deactivated() });
    expect(await dialog.getGrants('people')).toEqual([{ name: 'Omar', access: 'Can view', inactive: true }]);
    // A role with no members is not Inactive: it may simply have none yet.
    expect(await dialog.getGrants('roles')).toEqual([{ name: 'Sales', access: 'Can edit', inactive: false }]);
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect((await dialog.getMembers()).filter((member) => member.service).map(({ name }) => name)).toEqual(['Nightly sync']);
  });

  it("shows the server's reason when it refuses a change to an inactive person's grant", async () => {
    await open({ audience: deactivated() });
    const reason = 'Only active individual members can be shared with.';
    rig.api.respond('reports/share', () => {
      throw new TmApiError({
        kind: 'validation',
        status: 422,
        code: 'validation',
        problem: { code: 'validation', status: 422, instance: 'trace-6', errors: [{ path: 'arguments.set[0].userId', code: 'Sharing.UserInvalid', message: reason }] },
      });
    });
    await (await dialog.getGrant('people', 'Omar')).setAccess('Can edit');
    await save();
    expect(await dialog.getFailure()).toContain(reason);
    expect(await dialog.getGrants('people')).toEqual([{ name: 'Omar', access: 'Can edit', inactive: true }]);
  });

  it('stages nothing when Add people picks the owner, who already has full access', async () => {
    await open();
    rig.api.respond('users/query', (call: TmFakeApiCall) => named(call, [1, 'Ahmad']));
    await dialog.add('people', 'Ahmad');
    await tmSettle();
    expect(await dialog.getOwner()).toBe('Ahmad');
    expect(await dialog.getGrants('people')).toEqual([{ name: 'Omar', access: 'Can view', inactive: false }]);
    expect(await dialog.isSaveEnabled()).toBe(false);
  });

  it('says how many people a capped audience lists', async () => {
    await open({ audience: audience({ total: 2431, capped: true }) });
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect(await dialog.getTotal()).toMatch(/^2,431 people/);
    expect(await dialog.getCapped()).toBe('Showing 4 of 2,431 people');
  });

  /** Auditors' stored permission, whose filter reads the current user, so it confirms no one. */
  const CONDITIONAL = { kind: 'Permission', permissionId: 40, roleId: 12, access: 'View', members: 0, cannotRead: [0], dependsOnViewer: true } as const;

  it('counts confirmed viewers only, and says others may have access, when a grant depends on the viewer', async () => {
    await open({ audience: audience({ cannotRead: [0], grants: [...audience().grants, CONDITIONAL] }) });
    // The conditional grant's zero shows nowhere: the Sharing tab says what it said without the grant.
    expect(await dialog.getWarnings()).toHaveLength(2);
    expect(await dialog.getGrants('people')).toEqual([{ name: 'Omar', access: 'Can view', inactive: false }]);
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect(await dialog.getTotal()).toBe('4 confirmed viewers. Additional users may have access depending on their individual permissions.');
  });

  it("keeps who can't read the data in the confirmed count, and says one viewer in the singular", async () => {
    await open({ audience: audience({ total: 1, members: null, grants: [CONDITIONAL] }) });
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect(await dialog.getTotal()).toBe(
      "1 confirmed viewer, 1 of them can't read Customers. Additional users may have access depending on their individual permissions.",
    );
  });

  it("states an exact total beside an Everyone grant, where the server marks no grant as the viewer's", async () => {
    const everyone = { kind: 'Everyone', access: 'View', members: 4, cannotRead: [0], dependsOnViewer: false } as const;
    await open({ audience: audience({ cannotRead: [0], grants: [everyone, { ...CONDITIONAL, dependsOnViewer: false }] }) });
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect(await dialog.getTotal()).toBe('4 people');
  });

  it('shows a caller who may not read roles the total but no members, and no Show who', async () => {
    await open({ audience: audience({ members: null }) });
    expect(await dialog.getWarnings()).toHaveLength(2);
    expect(await dialog.hasShowWho()).toBe(false);
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect(await dialog.getTotal()).toBe("4 people, 1 of them can't read Customers");
    expect(await dialog.getHidden()).toBe('Only someone who may read roles sees who these people are.');
    expect(await dialog.getMembers()).toEqual([]);
    expect(await dialog.getCannotReadChip()).toBeNull();
  });

  it('asks before Cancel drops staged changes, and keeps them when the user stays', async () => {
    await open();
    expect(ɵtmModalsUnsaved()).toEqual([false]);
    await (await dialog.getGrant('people', 'Omar')).remove();
    await tmSettle();
    expect(ɵtmModalsUnsaved()).toEqual([true]);
    await dialog.cancel();
    await tmSettleUntil(() => document.body.textContent.includes('Discard changes?'), 'the question opens');
    // The question's own Cancel keeps the dialog and what it stages.
    const stay = [...document.querySelectorAll<HTMLButtonElement>('tm-modal-shell button')].find(
      (button) => button.textContent.trim() === 'Cancel' && !button.hasAttribute('data-tm-cancel'),
    )!;
    stay.click();
    await tmSettle();
    expect(document.querySelector('tm-share-dialog')).not.toBeNull();
    expect(await dialog.getGrants('people')).toEqual([]);
    expect(await dialog.isSaveEnabled()).toBe(true);
  });

  /**
   * Opens the share dialog on a dashboard of five tiles over three data securables, out of id
   * order: a stored tile with its own title, the coded credit exposure tile, a stored tile, a
   * list, and a tile whose report is gone.
   *
   * @param answer - The audience's members, grants, counts and echoed securables.
   */
  async function openDashboard(answer: Partial<TmShareAudience>): Promise<void> {
    // Credit exposure needs Update on customers, so it has a securable of its own.
    const [coded] = tmTestMetadata().codedReports;
    rig = await tmEntityRig({
      access: { isSystem: true },
      labels: { en: { Acme_Report_CreditExposure: 'Credit exposure' } },
      metadata: { codedReports: [{ ...coded!, securable: ['acme.Customer', 'Update'] }] },
    });
    const tile = (id: number, report: TmJsonObject): TmJsonObject => ({ id, dashboardId: 7, type: 'core.report', x: 0, y: 0, w: 6, h: 9, ...report });
    const dashboard: TmJsonObject = {
      id: 7,
      title1: 'Sales overview',
      ownerId: 1,
      isActive: true,
      modifiedAt: '2026-12-01T08:00:00.0000000+00:00',
      widgets: [
        tile(4, { reportId: 6, title1: 'Margins' }),
        tile(3, { reportKey: 'acme-credit-exposure' }),
        tile(1, { reportId: 5 }),
        { ...tile(2, {}), type: 'core.recents' },
        tile(5, { reportId: 9 }),
      ],
    };
    const summary = (id: number, title: string): TmJsonObject => ({ id, title1: title, kind: 'Summary', root: 'acme.Customer', parameters: [], isActive: true, readable: true });
    const view = {
      widgets: [
        { widgetId: 1, missingAccess: null, report: summary(5, 'Sales by region') },
        { widgetId: 2, missingAccess: null, report: null },
        { widgetId: 3, missingAccess: null, report: null },
        { widgetId: 4, missingAccess: null, report: summary(6, 'Margin by month') },
        { widgetId: 5, missingAccess: null, report: null },
      ],
    };
    const shares: TmShareList = { id: 7, grants: [OMAR, SALES] };
    rig.api.respond('dashboards/get', () => ({ entities: [dashboard], related: RELATED, extras: { shares: [shares], view, permissions: [{ id: 7, refused: {} }] } }) as unknown as TmJsonObject);
    rig.api.respond('dashboards/audience', () => audience(answer));
    outcome = TestBed.inject(TmEntityActions).dialog('core.Dashboard', 'share', [7]);
    await tmSettleUntil(() => document.querySelector('tm-share-dialog-body[data-tm-state="ready"]') !== null, 'the dialog reads the dashboard');
    await tmSettle();
    dialog = await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmShareDialogHarness);
  }

  /** The dashboard's two data securables, as the server echoes them: the stored tiles' root, then the coded tile's own. */
  const DASHBOARD_DATA = [
    { resource: 'acme.Customer', action: 'Read' },
    { resource: 'acme.Customer', action: 'Update' },
  ];

  it("warns, on a dashboard, who can't see the tiles behind each data securable, a coded one marked built-in", async () => {
    await openDashboard({
      data: DASHBOARD_DATA,
      cannotRead: [1, 1],
      members: [
        { userId: 1, access: 'Owner', reasons: [{ kind: 'Owner', access: 'Owner', filtered: false }], cannotRead: [] },
        { userId: 2, access: 'View', reasons: [{ kind: 'UserShare', access: 'View', sharedById: 1, sharedAt: '2026-10-12T08:00:00Z', filtered: false }], cannotRead: [0, 1] },
      ],
      grants: [
        { kind: 'UserShare', userId: 2, access: 'View', members: 1, cannotRead: [1, 1], dependsOnViewer: false },
        { kind: 'RoleShare', roleId: 10, access: 'Edit', members: 9, cannotRead: [2, 0], dependsOnViewer: false },
      ],
    });

    // --- The read asks for the view extra; the warnings name the tiles, by the server's order of their securables ---
    expect(calls('dashboards/get').map((call) => call.body)).toEqual([expect.objectContaining({ id: 7, include: expect.arrayContaining(['view', 'shares']) as unknown })]);
    expect(await dialog.getWarnings()).toEqual([
      "Omar can't see Sales by region and Margins.",
      "Omar can't see Credit exposure (built-in; access through roles).",
      "2 of 9 members of Sales can't see Sales by region and Margins.",
    ]);

    // --- Who can see this words the tiles alike, each securable's list apart from the next ---
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect(await dialog.getTotal()).toBe(
      "4 people, 1 of them can't see Sales by region and Margins; 1 of them can't see Credit exposure (built-in; access through roles)",
    );
    expect(await dialog.getCannotReadChip()).toEqual({ text: "Can't see some tiles (1)", pressed: false });
    expect((await dialog.getMembers()).map(({ name, cannotRead }) => [name, cannotRead])).toEqual([
      ['Ahmad', null],
      ['Omar', "Can't see Sales by region and Margins; Credit exposure (built-in; access through roles)"],
    ]);
  });

  it('counts confirmed viewers only on a dashboard too, for a tile or a row seen through whose grant depends on the viewer', async () => {
    await openDashboard({
      data: DASHBOARD_DATA,
      cannotRead: [0, 0],
      members: null,
      grants: [{ kind: 'Through', throughId: 3, access: 'View', members: 2, cannotRead: [0, 0], dependsOnViewer: true }],
    });
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect(await dialog.getTotal()).toBe('4 confirmed viewers. Additional users may have access depending on their individual permissions.');
  });

  it("names a dashboard's counts by the securables the server echoes, and a securable the dialog doesn't know as some tiles", async () => {
    // The server's list holds a securable the dialog's tiles don't (a tile another editor added) ahead of
    // the coded tile's, and lacks the stored tiles' root (whose tiles were removed): no count goes under
    // another securable's tiles, and none is dropped.
    await openDashboard({
      data: [{ resource: 'acme.Invoice', action: 'Read' }, DASHBOARD_DATA[1]!],
      cannotRead: [1, 1],
      members: [
        { userId: 2, access: 'View', reasons: [{ kind: 'UserShare', access: 'View', sharedById: 1, sharedAt: '2026-10-12T08:00:00Z', filtered: false }], cannotRead: [0, 1] },
      ],
      grants: [{ kind: 'UserShare', userId: 2, access: 'View', members: 1, cannotRead: [1, 1], dependsOnViewer: false }],
    });
    expect(await dialog.getWarnings()).toEqual(["Omar can't see some tiles.", "Omar can't see Credit exposure (built-in; access through roles)."]);

    // --- A longer list than the dialog's: the count past its own is named generically too ---
    await dialog.selectTab('Who can see this');
    await tmSettle();
    expect((await dialog.getMembers()).map(({ cannotRead }) => cannotRead)).toEqual(["Can't see some tiles; Credit exposure (built-in; access through roles)"]);
  });

  it("names a dashboard's counts generically past the dialog's own list when the server echoes no securables", async () => {
    // A server that names no securables is matched by position, and a third count, which the dialog's
    // two securables can't name, still warns.
    await openDashboard({
      cannotRead: [0, 0, 1],
      members: [],
      grants: [{ kind: 'UserShare', userId: 2, access: 'View', members: 1, cannotRead: [0, 1, 1], dependsOnViewer: false }],
    });
    expect(await dialog.getWarnings()).toEqual(["Omar can't see Credit exposure (built-in; access through roles).", "Omar can't see some tiles."]);
  });

  it('shows a failed read with Try again, which reads both again', async () => {
    rig = await tmEntityRig({ access: { isSystem: true } });
    let fail = true;
    rig.api.respond('reports/get', () => {
      if (fail) {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server' });
      }
      return read();
    });
    rig.api.respond('reports/audience', () => audience());
    outcome = TestBed.inject(TmEntityActions).dialog('core.Report', 'share', [5]);
    await tmSettleUntil(() => document.querySelector('tm-share-dialog-body[data-tm-state="error"]') !== null, 'the read fails');
    dialog = await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmShareDialogHarness);
    expect(await dialog.getState()).toBe('error');
    fail = false;
    [...document.querySelectorAll<HTMLButtonElement>('tm-share-dialog-body button')].find((button) => button.textContent.trim() === 'Try again')!.click();
    await tmSettleUntil(() => document.querySelector('tm-share-dialog-body[data-tm-state="ready"]') !== null, 'the read lands');
    expect(await dialog.getState()).toBe('ready');
    expect(calls('reports/get')).toHaveLength(2);
    expect(calls('reports/audience')).toHaveLength(2);
  });
});
