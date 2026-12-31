// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestKey } from '@angular/cdk/testing';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TmApiError, type TmJson, type TmJsonObject, type TmSecurableMetadata } from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import { ɵTM_DETAILS_RECORD, type ɵTmDetailsRecordState } from '@tellma/core/details';
import type { TmQueryexWireDiagnostic } from '@tellma/core/expression-editor';
import { TmDetailsPageHarness, type TmFakeApiCall, type TmFakeDetails, TmFakeDiscover, TmFieldHarness, TmPermissionsEditorHarness, TmRoleMembersHarness, tmFakeDetails } from '@tellma/core-testing';
import { TM_NOW } from '@tellma/core-ui';
import { TmConfirmHarness, TmTabGroupHarness } from '@tellma/core-ui-testing';
import { tmIsApplePlatform } from '@tellma/core-ui/keys';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil, tmSwitchLanguage } from '../../../src/routes/tm-app.testing.util';
import { TmRoleDetails } from './tm-role-details';

// The role page over the recorded role model, its layout rendered in a fake
// details record: the Administrator's notice and locks, its full grant kept
// from the delete commands, the permissions grid with its pickers and the
// resource change that clears an action as one undo step however it is
// written, a picker left without a pick on the placeholder row adding
// nothing, the Filter cell's
// pane checking a filter live as a role save would, read-only with F2 in
// view mode and spilling past the grid's edge in the top layer, the stored
// problems' banner and markers, counted once per read in view mode and
// dropped once a row's pair or filter changes or the role stops being
// public, a server error on its Resource or Filter cell with the summary
// opening the Filter's pane and one on the row itself on its marker, the
// access page's link at each row's end, and the Members tab in each of its
// states, its frame fixed by the read and its Period re-rendered at a
// window's start.

/** 09:00 on 20 Nov 2026, three hours ahead of UTC. */
const NOW = Date.parse('2026-11-20T09:00:00+03:00');

/** The permissions grid's columns. */
const FILTER = 3;

/**
 * A securable of the test distribution.
 *
 * @param resource - The resource.
 * @param action - The action.
 * @param patch - What differs from a filterless, insensitive securable.
 * @returns The securable.
 */
function securable(resource: string, action: string, patch: Partial<TmSecurableMetadata> = {}): TmSecurableMetadata {
  const customers = resource === 'acme.Customer';
  return {
    resource,
    action,
    isSensitive: false,
    feature: customers ? 'acme' : 'core',
    featureLabelKey: customers ? 'Feature_acme' : 'Feature_core',
    resourceLabelKey: customers ? 'Acme_Customer_Plural' : 'SettingCategory_general',
    actionLabelKey: `Action_${action}`,
    ...patch,
  };
}

/** The securables: customers filter on themselves, setting a credit limit is sensitive and takes no filter. */
const SECURABLES: readonly TmSecurableMetadata[] = [
  securable('acme.Customer', 'Read', { filterRoot: 'acme.Customer' }),
  securable('acme.Customer', 'Save', { filterRoot: 'acme.Customer' }),
  securable('acme.Customer', 'SetCreditLimit', { isSensitive: true, actionLabelKey: 'Acme_Customer_SetCreditLimit', actionLabelFallback: 'Set credit limit' }),
  securable('core.Settings.General', 'Read'),
  securable('core.Settings.General', 'Save', { isSensitive: true }),
];

/** The server's strings the page reads. */
const LABELS: Readonly<Record<string, string>> = {
  Feature_acme: 'Sales',
  Feature_core: 'Administration',
  Access_Problem_UnknownResource: 'This resource no longer exists.',
  Access_Problem_WildcardResourceOnPublicRole: 'A public role can’t have a permission on everything.',
  Access_Problem_VersionUnsupported: 'This filter was written using an older version of the expression language. Review and confirm it.',
  Access_Problem_FilterInvalid: 'The filter isn’t valid: {diagnostic}',
  Queryex_QX2001: 'No field is named {name}',
};

/** A filter the fake server finds no field in. */
const BAD_FILTER = 'Nmae = 1';

/**
 * A role as `roles/get` returns it.
 *
 * @param patch - What differs from a private role with three permissions.
 * @returns The role.
 */
function role(patch: TmJsonObject = {}): TmJsonObject {
  return {
    id: 5,
    name1: 'Sales',
    code: 'S',
    isPublic: false,
    isActive: true,
    permissions: [
      { id: 51, roleId: 5, resource: 'acme.Customer', action: 'Read', filter: 'CreatedById = me()', filterQueryexVersion: 1, notes: null },
      { id: 52, roleId: 5, resource: 'acme.Customer', action: 'SetCreditLimit', filter: null, filterQueryexVersion: null, notes: 'Managers' },
      { id: 53, roleId: 5, resource: 'acme.Gone', action: 'Read', filter: null, filterQueryexVersion: null, notes: null },
    ],
    createdAt: '2026-11-01T08:00:00.0000000+00:00',
    createdById: 1,
    modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
    modifiedById: 1,
    ...patch,
  };
}

/** A member row of the `members` extra, before its user's columns. */
interface TmTestMember {
  /** The membership's id. */
  readonly id: number;
  /** The user's id. */
  readonly userId: number;
  /** The user's name. */
  readonly name: string;
  /** The user's state. */
  readonly state?: string;
  /** The window's start. */
  readonly startsAt?: string | null;
  /** The window's end. */
  readonly endsAt?: string | null;
}

/**
 * The `members` extra, as the server's query returns it.
 *
 * @param members - The members.
 * @returns The extra.
 */
function members(members: readonly TmTestMember[]): TmJson {
  const columns = ['Id', 'RoleId', 'UserId', 'User.Name1', 'User.Email', 'User.ImageId', 'User.IsActive', 'User.State', 'StartsAt', 'EndsAt', 'Notes'];
  return {
    columns: columns.map((name) => ({ name })),
    rows: members.map((member) => [
      member.id,
      5,
      member.userId,
      member.name,
      `${member.name.toLowerCase().replaceAll(' ', '.')}@example.com`,
      null,
      true,
      member.state ?? 'Joined',
      member.startsAt ?? null,
      member.endsAt ?? null,
      null,
    ]),
  };
}

/** The extras a read of the role returns: its stored problem, and two members. */
function extras(): Readonly<Record<string, TmJson>> {
  return {
    problems: [{ permissionId: 53, code: 'UnknownResource', diagnostics: [] }],
    members: members([
      { id: 81, userId: 7, name: 'Huda', state: 'Joined' },
      { id: 82, userId: 8, name: 'Omar', state: 'Invited', startsAt: '2026-11-25T14:00:00+03:00', endsAt: '2026-11-25T15:00:00+03:00' },
    ]),
  };
}

/**
 * Presses a key with the platform's modifier on an element.
 *
 * @param target - The element.
 * @param key - The key.
 */
function modKey(target: Element, key: string): void {
  const apple = tmIsApplePlatform();
  target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: !apple, metaKey: apple, bubbles: true, cancelable: true }));
}

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-role-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestRoleHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/** What a spec drives once the layout renders. */
interface TmTestRendered {
  /** The fake details context. */
  readonly details: TmFakeDetails<TmJsonObject>;
  /** The record's state behind it. */
  readonly record: ɵTmDetailsRecordState<TmJsonObject>;
  /** The fixture. */
  readonly fixture: ComponentFixture<TmTestRoleHost>;
  /** The fixture's harness loader. */
  readonly loader: HarnessLoader;
  /** The record's injector, to render the layout again over the same record. */
  readonly injector: Injector;
}

describe('the role page', () => {
  let rig: TmEntityRig;
  let discover: TmFakeDiscover;

  // The tabs' deferred blocks and the edit side load once, so a test that waits for the permissions grid does not
  // time their cold load.
  beforeAll(async () => {
    await Promise.all([import('./tm-role-permissions'), import('./tm-role-members'), import('./tm-filter-review'), import('@tellma/core/entity-editing')]);
  }, 60_000);

  /**
   * Starts the app as the system user, the fake server finding no field in {@link BAD_FILTER}.
   *
   * @param options - The rig's options.
   */
  async function start(options: TmEntityRigOptions = {}): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      providers: [{ provide: TM_NOW, useValue: () => NOW }],
      metadata: { securables: SECURABLES },
      labels: { en: LABELS },
      ...options,
    });
    rig.names.remember('core.User', [
      { id: 7, name1: 'Huda' },
      { id: 8, name1: 'Omar' },
    ]);
    discover = TestBed.inject(TmFakeDiscover);
    const problem: TmQueryexWireDiagnostic = { clause: 'filters[0]', code: 'QX2001', start: 0, length: 4, arguments: { name: 'Nmae' } };
    discover.respond((request) => ({ diagnostics: request.filters?.[0] === BAD_FILTER ? [problem] : [], parameters: [], paths: [], usesAggregation: false }));
  }

  /**
   * Renders the role layout over a role.
   *
   * @param record - The role, or `null` for a new one.
   * @param read - The extras the read returned.
   * @param mode - The mode the page opens in, such as `edit` for a restored draft.
   * @param edits - Whether the user may save the role.
   * @returns What the spec drives.
   */
  async function render(
    record: TmJsonObject | null = role(),
    read: Readonly<Record<string, TmJson>> = extras(),
    mode: 'view' | 'edit' = 'view',
    edits = true,
  ): Promise<TmTestRendered> {
    const details = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>(record === null ? { entity: 'core.Role', mode: 'create' } : { entity: 'core.Role', mode, can: { edit: edits }, record: { entity: record, related: {}, extras: read } }),
    );
    const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
    const fixture = await layout(injector);
    return { details, record: injector.get(ɵTM_DETAILS_RECORD) as ɵTmDetailsRecordState<TmJsonObject>, fixture, loader: TestbedHarnessEnvironment.loader(fixture), injector };
  }

  /**
   * Renders the role layout in a record's injector and waits for its grid.
   *
   * @param injector - The record's injector.
   * @returns The fixture.
   */
  async function layout(injector: Injector): Promise<ComponentFixture<TmTestRoleHost>> {
    const fixture = TestBed.createComponent(TmTestRoleHost);
    fixture.componentRef.setInput('layout', TmRoleDetails);
    fixture.componentRef.setInput('injector', injector);
    await tmSettleUntil(() => fixture.nativeElement.querySelector('tm-role-permissions tm-grid') !== null, 'the permissions grid loads');
    await tmSettle();
    return fixture;
  }

  /**
   * Pastes text onto the permissions grid's active cell.
   *
   * @param rendered - The rendering.
   * @param text - The clipboard's text.
   */
  async function paste(rendered: TmTestRendered, text: string): Promise<void> {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const scroller: HTMLElement = rendered.fixture.nativeElement.querySelector('tm-role-permissions .tm-grid__scroller');
    scroller.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    await tmSettle();
  }

  /**
   * Switches to edit mode and waits for the placeholder row.
   *
   * @param rendered - The rendering.
   */
  async function edit(rendered: TmTestRendered): Promise<void> {
    rendered.details.edit();
    await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-role-permissions .tm-grid__row--placeholder') !== null, 'the grid edits');
    await tmSettle();
  }

  /**
   * The permissions in the working copy.
   *
   * @param rendered - The rendering.
   * @returns The rows.
   */
  function permissions(rendered: TmTestRendered): TmJsonObject[] {
    return rendered.details.model()['permissions'] as TmJsonObject[];
  }

  /**
   * The header of the permissions grid's active cell.
   *
   * @param rendered - The rendering.
   * @returns The header's text.
   */
  function activeColumn(rendered: TmTestRendered): string | undefined {
    const root: HTMLElement = rendered.fixture.nativeElement.querySelector('tm-role-permissions');
    const col = root.querySelector('[role="gridcell"][tabindex="0"]')?.getAttribute('data-col');
    return root.querySelector(`[data-tm-colhdr][data-col="${col}"]`)?.textContent?.trim();
  }

  /**
   * Undoes the permissions grid's last change with Mod+Z on its active cell.
   *
   * @param rendered - The rendering.
   */
  async function undo(rendered: TmTestRendered): Promise<void> {
    modKey(rendered.fixture.nativeElement.querySelector('tm-role-permissions [role="gridcell"][tabindex="0"]')!, 'z');
    await tmSettle();
  }

  /**
   * The problems telemetry's counts, oldest first.
   *
   * @returns The counts.
   */
  function problemCounts(): unknown[] {
    return rig.telemetry
      .recent()
      .filter((item) => item.name === 'tm.admin.roles.problems')
      .map(({ props }) => props);
  }

  /**
   * Shows the Members tab and waits for its list.
   *
   * @param rendered - The rendering.
   * @returns Its harness.
   */
  async function membersTab(rendered: TmTestRendered): Promise<TmRoleMembersHarness> {
    const tabs = await rendered.loader.getHarness(TmTabGroupHarness);
    await tabs.selectTab('Members');
    await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-role-members') !== null, 'the members list loads');
    await tmSettle();
    return rendered.loader.getHarness(TmRoleMembersHarness);
  }

  describe('the layout', () => {
    it('puts the Permissions and Members tabs inside the card, below the name, code and public switch', async () => {
      await start();
      const rendered = await render();
      const card: HTMLElement = rendered.fixture.nativeElement.querySelector('tm-details-card');
      expect(card.querySelector('tm-role-fields')).not.toBeNull();
      expect(card.querySelector('tm-role-tabs tm-details-tabs')).not.toBeNull();
      const paths = await Promise.all((await rendered.loader.getAllHarnesses(TmFieldHarness)).map((field) => field.getPath()));
      // The audit card's fields follow.
      expect(paths.slice(0, 3)).toEqual(['Name', 'Code', 'IsPublic']);
      const tabs = await rendered.loader.getHarness(TmTabGroupHarness);
      const labels = await Promise.all((await tabs.getTabs()).map(async (tab) => (await tab.getLabel()).trim()));
      expect(labels[1]).toBe('Members');
      // Only the Administrator role shows the notice.
      expect(rendered.fixture.nativeElement.querySelector('tm-role-details > tm-alert')).toBeNull();
    });

    it("says the Administrator role grants everything, and locks its public switch and its full grant", async () => {
      await start();
      const administrator = role({
        id: 1,
        name1: 'Administrator',
        permissions: [
          { id: 11, roleId: 1, resource: '*', action: '*', filter: null, filterQueryexVersion: null, notes: null },
          { id: 12, roleId: 1, resource: 'acme.Customer', action: 'Read', filter: null, filterQueryexVersion: null, notes: null },
        ],
      });
      const rendered = await render(administrator, { problems: [], members: members([]) });
      const notice: HTMLElement = rendered.fixture.nativeElement.querySelector('tm-role-details > tm-alert');
      expect(notice.textContent).toContain('This role always grants everything. You can rename it and add permissions.');
      await edit(rendered);
      const field = await rendered.loader.getHarness(TmFieldHarness.with({ path: 'IsPublic' }));
      expect(await field.isLocked()).toBe(true);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getCellText(0, 'resource')).toBe('All resources');
      expect(await grid.getCellText(0, 'action')).toBe('All actions');
      for (const column of ['resource', 'action', 'filter', 'notes'] as const) {
        expect(await grid.isReadonly(0, column), column).toBe(true);
      }
      // Another row on the same role edits.
      expect(await grid.isReadonly(1, 'resource')).toBe(false);

      // The grid's delete commands keep the full grant: alone, Delete is disabled…
      const cells = await grid.getGrid();
      let menu = await cells.openContextMenu(0, 1);
      const items = await menu.getItems();
      const labels = await Promise.all(items.map((item) => item.getText()));
      expect(await items[labels.indexOf('Delete 1 row')]!.isDisabled()).toBe(true);
      await (await menu.host()).sendKeys(TestKey.ESCAPE);
      await tmSettle();
      // …and with the other row, it counts only that one, and says it kept the grant.
      await cells.clickCell(0, 1);
      await cells.shiftClickCell(1, 1);
      menu = await cells.openContextMenu();
      await menu.clickItem('Delete 1 row');
      await tmSettle();
      expect(permissions(rendered).map((row) => row['id'])).toEqual([11]);
      const announced = (): string => document.querySelector('.cdk-live-announcer-element')?.textContent?.trim() ?? '';
      await tmSettleUntil(() => announced().includes('deleted'), 'the announcement');
      expect(announced()).toBe("1 row deleted; 1 can't be deleted");
    });
  });

  describe('the permissions', () => {
    it('labels each pair, marks a sensitive one, and links a concrete pair to who has it', async () => {
      await start();
      const rendered = await render();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getRowCount()).toBe(3);
      expect(await grid.getCellText(0, 'resource')).toBe('Customers');
      expect(await grid.getCellText(0, 'action')).toBe('Read');
      expect(await grid.getCellText(0, 'filter')).toBe('CreatedById = me()');
      expect(await grid.isSensitive(0)).toBe(false);
      expect(await grid.isSensitive(1)).toBe(true);
      // A pair that takes no filter reads "All records".
      expect(await grid.getCellText(1, 'filter')).toBe('All records');
      const link = await grid.getWhoHasThis(0);
      expect(link?.href).toContain('/access?resource=acme.Customer&action=Read');
      expect(link?.label).toBe('Who has Customers: Read');
      // The tooltip says the same words, so no description repeats the name.
      const anchor: HTMLElement = rendered.fixture.nativeElement.querySelector('tm-role-permissions .tm-role-permissions__who');
      expect(anchor.hasAttribute('aria-describedby')).toBe(false);
    });

    it('offers the resources by feature, "All resources" first, disabled on a public role', async () => {
      await start();
      const rendered = await render(role({ isPublic: true }), { problems: [] });
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      const choices = await grid.getChoices(3, 'resource');
      expect(choices.map((choice) => choice.label)).toEqual(['All resources', 'Settings: General', 'Customers']);
      expect(choices[0]!.disabled).toBe(true);
      expect(choices.slice(1).every((choice) => !choice.disabled)).toBe(true);

      // Labels alone: the list is the cell's width, so no raw name shows beside a label. With no row marked, the
      // status column is not drawn and Resource is the first column.
      await (await grid.getGrid()).openEditor(3, 0, 'enter');
      expect([document.querySelectorAll('.tm-permission-choice-editor__label').length, document.querySelectorAll('.tm-permission-choice-editor__description').length]).toEqual([3, 0]);
      await (await grid.getGrid()).pressKeys(TestKey.ESCAPE);
    });

    it("offers the resource's actions, then \"All actions\"", async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect((await grid.getChoices(0, 'action')).map((choice) => choice.label)).toEqual(['Read', 'Create and edit', 'Set credit limit', 'All actions']);
    });

    it("clears an action the new resource lacks, as one undo step, and keeps one it has", async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      // General has no SetCreditLimit: the action clears with the resource's change.
      await grid.pick(1, 'resource', 'Settings: General');
      await tmSettle();
      expect(permissions(rendered)[1]).toEqual(expect.objectContaining({ resource: 'core.Settings.General', action: null }));
      // One undo restores both.
      await undo(rendered);
      expect(permissions(rendered)[1]).toEqual(expect.objectContaining({ resource: 'acme.Customer', action: 'SetCreditLimit' }));
      // General has Read: the action stays.
      await grid.pick(0, 'resource', 'Settings: General');
      await tmSettle();
      expect(permissions(rendered)[0]).toEqual(expect.objectContaining({ resource: 'core.Settings.General', action: 'Read' }));
    });

    it('clears an action the new resource lacks when the resource is pasted, filled down or deleted', async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      const cells = await grid.getGrid();
      const second = (): TmJsonObject => permissions(rendered)[1]!;

      // Paste: General has no SetCreditLimit.
      await cells.clickCell(1, 1);
      await paste(rendered, 'Settings: General');
      expect(second()).toEqual(expect.objectContaining({ resource: 'core.Settings.General', action: null }));
      await undo(rendered);
      expect(second()).toEqual(expect.objectContaining({ resource: 'acme.Customer', action: 'SetCreditLimit' }));

      // Fill down from a row on General.
      await grid.pick(0, 'resource', 'Settings: General');
      await tmSettle();
      await cells.clickCell(0, 1);
      await cells.shiftClickCell(1, 1);
      modKey(rendered.fixture.nativeElement.querySelector('tm-role-permissions [role="gridcell"][tabindex="0"]')!, 'd');
      await tmSettle();
      expect(second()).toEqual(expect.objectContaining({ resource: 'core.Settings.General', action: null }));
      await undo(rendered);
      expect(second()).toEqual(expect.objectContaining({ resource: 'acme.Customer', action: 'SetCreditLimit' }));

      // Delete: no resource has no action.
      await cells.clickCell(1, 1);
      await cells.pressKeys(TestKey.DELETE);
      await tmSettle();
      expect(second()).toEqual(expect.objectContaining({ resource: null, action: null }));
      await undo(rendered);
      expect(second()).toEqual(expect.objectContaining({ resource: 'acme.Customer', action: 'SetCreditLimit' }));
    });

    it("adds no row when the placeholder row's Resource picker closes without a pick", async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const cells = await (await rendered.loader.getHarness(TmPermissionsEditorHarness)).getGrid();
      await cells.openEditor(3, 1, 'enter');
      await tmSettle();
      expect(await cells.isEditorOpen()).toBe(true);
      // Focus leaves the grid for the Name field, which commits the cell.
      (rendered.fixture.nativeElement.querySelector('tm-role-fields input') as HTMLInputElement).focus();
      await tmSettle();
      expect(await cells.isEditorOpen()).toBe(false);
      expect(permissions(rendered).map((row) => row['id'])).toEqual([51, 52, 53]);
    });

    it('opens the Filter pane read-only with F2 in view mode, with its hint', async () => {
      await start();
      const rendered = await render();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      const pane = await grid.openFilter(0, 'f2');
      expect(await pane.isReadonly()).toBe(true);
      expect(await (await grid.getFilterEditor()).getValue()).toBe('CreatedById = me()');
      expect(await grid.getFilterHint()).toContain('Records of Customers this permission covers.');
    });

    it('locks the Filter of a pair that takes none, and opens its pane read-only with F2', async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.isReadonly(1, 'filter')).toBe(true);
      const pane = await grid.openFilter(1, 'f2');
      expect(await pane.isReadonly()).toBe(true);
      expect(await grid.getFilterHint()).toBe("This permission can't be limited to some records.");
    });

    it("checks a filter as the user types, as a role's save would, and commits it to the row", async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      await grid.openFilter(0);
      const editor = await grid.getFilterEditor();
      await editor.setValue(BAD_FILTER);
      await tmSettleUntil(() => discover.requests().some((request) => request.filters?.[0] === BAD_FILTER), 'the check of the typed filter');
      await tmSettle();
      expect(discover.requests().at(-1)).toEqual(expect.objectContaining({ root: 'acme.Customer', profile: 'Permission' }));
      expect(await editor.getStatusText()).toBe('Line 1: No field is named Nmae');
      await editor.setValue('Name1 = 1');
      await tmSettleUntil(() => discover.requests().some((request) => request.filters?.[0] === 'Name1 = 1'), 'the check of the fixed filter');
      await tmSettle();
      expect(await editor.getStatusText()).toBe('No problems');
      await grid.commitFilter();
      await tmSettle();
      expect(await grid.getFilterPane()).toBeNull();
      expect(permissions(rendered)[0]!['filter']).toBe('Name1 = 1');
    });

    it("opens the last row's Filter pane in the top layer, hosted by its cell, so it spills past the grid's edge", async () => {
      await start();
      const readable = { id: 54, roleId: 5, resource: 'acme.Customer', action: 'Save', filter: null, filterQueryexVersion: null, notes: null };
      const rendered = await render(role({ permissions: [...(role()['permissions'] as TmJsonObject[]).slice(0, 2), readable] }), { problems: [] });
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      await grid.openFilter(2);
      await tmSettle();
      const pane: HTMLElement = rendered.fixture.nativeElement.querySelector('[data-tm-popup]');
      // The top layer paints over the grid's edge and whatever follows it; no ancestor's overflow clips it.
      expect(pane.closest('[popover]')?.matches(':popover-open')).toBe(true);
      // The cell hosts it, so focus in the pane is focus in the grid.
      expect(pane.closest('[role="gridcell"]')?.getAttribute('data-row')).toBe('2');
    });
  });

  describe('the problems', () => {
    it('counts the stored permissions that grant nothing, marks each, and drops a row once it changes, and the status column with the last mark', async () => {
      await start();
      const rendered = await render();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      const headers = async (): Promise<string[]> => (await (await grid.getGrid()).getHeaderTexts()).map((header) => header.trim());
      expect(await headers()).toEqual(['Status', 'Core_Permission_Resource', 'Core_Permission_Action', 'Core_Permission_Filter', 'Core_Permission_Notes']);
      expect(await grid.getDriftBanner()).toBe("1 permission isn't in effect. Fix or remove it.");
      expect(await grid.getStatus(2)).toBe('This resource no longer exists.');
      expect(await grid.isStatusError(2)).toBe(false);
      expect(await grid.getStatus(0)).toBeNull();
      expect(rig.telemetry.recent().filter((item) => item.name === 'tm.admin.roles.problems').map(({ props }) => props)).toEqual([{ count: '1' }]);

      await edit(rendered);
      await grid.pick(2, 'resource', 'Customers');
      await tmSettle();
      expect(await grid.getDriftBanner()).toBeNull();
      expect(await grid.getStatus(2)).toBeNull();
      // No row is marked, so the status column is not drawn.
      expect(await headers()).toEqual(['Core_Permission_Resource', 'Core_Permission_Action', 'Core_Permission_Filter', 'Core_Permission_Notes']);
    });

    it('keeps the active cell on its own column when the status column comes, and writes the next key there', async () => {
      await start();
      const rendered = await render(role({ permissions: (role()['permissions'] as TmJsonObject[]).slice(0, 2) }), { problems: [] });
      await edit(rendered);
      const cells = await (await rendered.loader.getHarness(TmPermissionsEditorHarness)).getGrid();
      expect((await cells.getHeaderTexts())[0]!.trim()).toBe('Core_Permission_Resource');
      // Action is the second column; clearing it marks the row, which draws the status column before it.
      await cells.clickCell(0, 1);
      await cells.pressKeys(TestKey.DELETE);
      await tmSettle();
      expect((await cells.getHeaderTexts())[0]!.trim()).toBe('Status');
      expect(activeColumn(rendered)).toBe('Core_Permission_Action');
      await paste(rendered, 'Create and edit');
      expect(permissions(rendered)[0]).toEqual(expect.objectContaining({ resource: 'acme.Customer', action: 'Save', filter: 'CreatedById = me()' }));
    });

    it('keeps the active cell on its own column when the status column goes, and writes the next key there', async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      const cells = await grid.getGrid();
      // The last marked row is mended, so the status column before Resource goes.
      await grid.pick(2, 'resource', 'Customers');
      await tmSettle();
      expect((await cells.getHeaderTexts())[0]!.trim()).toBe('Core_Permission_Resource');
      expect(activeColumn(rendered)).toBe('Core_Permission_Resource');
      await paste(rendered, 'Settings: General');
      expect(permissions(rendered)[2]).toEqual(expect.objectContaining({ resource: 'core.Settings.General', action: 'Read' }));
    });

    it('counts a read once, not again when Edit then Cancel returns to view mode, nor when the tab renders again', async () => {
      await start();
      const rendered = await render();
      expect(problemCounts()).toEqual([{ count: '1' }]);
      await edit(rendered);
      await rendered.details.cancel();
      await tmSettle();
      expect(rendered.details.mode()).toBe('view');
      expect(problemCounts()).toEqual([{ count: '1' }]);
      // The same read in a newly rendered tab body.
      rendered.fixture.destroy();
      await layout(rendered.injector);
      expect(problemCounts()).toEqual([{ count: '1' }]);
    });

    it('counts a read that arrives in edit mode once the page returns to view mode', async () => {
      await start();
      const rendered = await render(role(), extras(), 'edit');
      expect(problemCounts()).toEqual([]);
      await rendered.details.cancel();
      await tmSettle();
      expect(problemCounts()).toEqual([{ count: '1' }]);
    });

    it("drops a stored \"All resources\" problem once the role stops being public", async () => {
      await start();
      const everything = { id: 51, roleId: 5, resource: '*', action: 'Read', filter: null, filterQueryexVersion: null, notes: null };
      const rendered = await render(role({ isPublic: true, permissions: [everything] }), { problems: [{ permissionId: 51, code: 'WildcardResourceOnPublicRole', diagnostics: [] }] });
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getDriftBanner()).toBe("1 permission isn't in effect. Fix or remove it.");
      expect(await grid.getStatus(0)).toBe('A public role can’t have a permission on everything.');
      await edit(rendered);
      rendered.details.update((model) => ({ ...model, isPublic: false }));
      await tmSettle();
      expect(await grid.getDriftBanner()).toBeNull();
      expect(await grid.getStatus(0)).toBeNull();
    });

    it("drops a stored invalid filter from the banner once the filter's text changes", async () => {
      await start();
      const rendered = await render(role(), {
        problems: [{ permissionId: 51, code: 'FilterInvalid', diagnostics: [{ clause: 'filter', code: 'QX2001', start: 0, length: 4, arguments: { name: 'Nmae' } }] }],
      });
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getDriftBanner()).toBe("1 permission isn't in effect. Fix or remove it.");
      await edit(rendered);
      await grid.openFilter(0);
      await (await grid.getFilterEditor()).setValue('Name1 = 1');
      await grid.commitFilter();
      await tmSettle();
      expect(permissions(rendered)[0]!['filter']).toBe('Name1 = 1');
      expect(await grid.getDriftBanner()).toBeNull();
      expect(await grid.getStatus(0)).toBeNull();
    });

    it('lands a save error on the row itself on its status marker, and on no cell', async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      // The server adds only the Administrator's lock at the row's own path.
      const message = 'The administrator role can’t be made public, deactivated, deleted or restricted.';
      rendered.record.errors.set([{ segments: ['permissions', 0], value: permissions(rendered)[0]!, error: { kind: 'server', message } }]);
      rendered.record.form().markAsTouched();
      await tmSettle();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getStatus(0)).toBe(message);
      expect(await grid.isStatusError(0)).toBe(true);
      expect(await grid.getErrorCells()).toEqual([]);
    });

    it("lands an escalation on the Resource cell, where the server puts it, and on the row's marker", async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      rendered.record.errors.set([
        { segments: ['permissions', 0, 'resource'], value: permissions(rendered)[0]!['resource']!, error: { kind: 'server', message: "You can't grant more than you hold." } },
      ]);
      rendered.record.form().markAsTouched();
      await tmSettle();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getErrorCells()).toEqual([{ row: 0, column: 'resource' }]);
      expect(await grid.getStatus(0)).toBe("You can't grant more than you hold.");
      expect(await grid.isStatusError(0)).toBe(true);
    });

    it("words an invalid stored filter by its first diagnostic", async () => {
      await start();
      const rendered = await render(role(), {
        problems: [{ permissionId: 51, code: 'FilterInvalid', diagnostics: [{ clause: 'filter', code: 'QX2001', start: 0, length: 4, arguments: { name: 'Nmae' } }] }],
      });
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getStatus(0)).toBe('The filter isn’t valid: No field is named Nmae');
    });

    it("lands a server error on its Filter cell, and the summary's item opens the cell's pane", async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const rows = permissions(rendered);
      rendered.record.errors.set([
        { segments: ['permissions', 0, 'filter'], value: rows[0]!['filter']!, error: { kind: 'server', message: 'No field is named Nmae.' } },
      ]);
      // A failed save touches the form, which shows its errors.
      rendered.record.form().markAsTouched();
      await tmSettle();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getErrorCells()).toEqual([{ row: 0, column: 'filter' }]);
      expect(await grid.getStatus(0)).toBe('No field is named Nmae.');
      expect(await grid.isStatusError(0)).toBe(true);

      // The save summary reveals the row at the error's member: the Filter cell's pane opens.
      rendered.record.collections().get('Permissions')!.reveal(51, { column: 'Filter' });
      await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('[data-tm-popup] tm-expression-editor') !== null, "the Filter cell's pane");
      expect(await (await grid.getGrid()).getActiveCell()).toEqual({ row: 0, col: FILTER });
      expect(await (await grid.getFilterEditor()).getValue()).toBe('CreatedById = me()');
    });
  });

  describe('a filter written in an older version of the expression language', () => {
    /** The filter of the stored permission to review. */
    const STALE = 'CreatedById = me()';

    /** What the pane says over it. */
    const NOTICE = 'This filter was written using an older version of the expression language. Review it before confirming that it should use the current version.';

    /** What the pane adds while an unsaved edit keeps it from being confirmed. */
    const PUT_BACK = "To confirm it, change the permission's resource and action and the role's Public setting back to what was saved. Or change the filter's text.";

    /** The extras of a role whose first permission is to review. */
    const DRIFTED: Readonly<Record<string, TmJson>> = { problems: [{ permissionId: 51, code: 'VersionUnsupported', diagnostics: [] }] };

    /** When the role was last modified once the filter is confirmed. */
    const CONFIRMED_AT = '2026-11-20T06:00:00.0000000+00:00';

    /** The rows a confirmation's answer relates to the role: the user who confirmed it. */
    const RELATED = { 'core.User': [{ id: 7, name1: 'Bilal' }] };

    /**
     * Answers a confirmation with the role as it then stands.
     *
     * @param problems - The problems left.
     */
    function answer(problems: TmJson = []): void {
      rig.api.respond('roles/confirm-filters', { entities: [role({ modifiedAt: CONFIRMED_AT })], related: RELATED, extras: { problems } });
    }

    /**
     * The bodies of the confirmations sent.
     *
     * @returns The bodies, oldest first.
     */
    function confirmations(): unknown[] {
      return rig.api
        .calls()
        .filter((call) => call.route === 'roles/confirm-filters')
        .map((call) => call.body);
    }

    /**
     * Opens the first permission's filter through its Review and confirm button.
     *
     * @param grid - The permissions grid.
     */
    async function review(grid: TmPermissionsEditorHarness): Promise<void> {
      expect(await grid.reviewFilter(0)).toBe(true);
      await tmSettleUntil(() => document.querySelector('[data-tm-popup] tm-expression-editor') !== null, "the Filter cell's pane");
    }

    /**
     * Presses Confirm and waits for the answer.
     *
     * @param grid - The permissions grid.
     */
    async function confirm(grid: TmPermissionsEditorHarness): Promise<void> {
      await (await grid.getConfirmButton())!.click();
      await tmSettleUntil(() => document.querySelector('tm-filter-review [aria-busy="true"]') === null && confirmations().length > 0, 'the server answers');
      await tmSettle();
    }

    it('opens in its pane from the row, and leaves the banner once the server confirms the text the user read', async () => {
      await start();
      answer();
      const rendered = await render(role(), DRIFTED);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getDriftBanner()).toBe("1 permission isn't in effect. Fix or remove it.");
      expect(await grid.getStatus(0)).toBe('This filter was written using an older version of the expression language. Review and confirm it.');
      expect(await grid.reviewFilter(1)).toBe(false);

      await review(grid);
      expect(await grid.getReviewNotice()).toBe(NOTICE);
      expect(await (await grid.getFilterEditor()).getValue()).toBe(STALE);
      expect(confirmations()).toEqual([]);

      // The answer names the user who confirmed the filter, whom the display names then never ask for.
      const remembered = vi.spyOn(rig.names, 'rememberRelated');
      await confirm(grid);
      expect(remembered.mock.calls).toEqual([[RELATED]]);
      expect(confirmations()).toEqual([
        expect.objectContaining({ ids: [5], arguments: { filters: [{ permissionId: 51, resource: 'acme.Customer', action: 'Read', isPublic: false, filter: STALE, modifiedAt: '2026-11-02T08:00:00.0000000+00:00' }] }, returnEntities: true }),
      ]);
      expect(await grid.getFilterPane()).toBeNull();
      expect(await grid.getDriftBanner()).toBeNull();
      expect(await grid.getStatus(0)).toBeNull();
      expect(rendered.record.mode()).toBe('view');
      expect((rendered.record.entity() as TmJsonObject)['modifiedAt']).toBe(CONFIRMED_AT);
    });

    it('stays as it was when the server refuses it, with every reason in its pane', async () => {
      await start();
      rig.api.respond('roles/confirm-filters', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: {
            code: 'validation',
            status: 422,
            instance: 'trace-3',
            errors: [
              { path: 'arguments.filters[0].filter', code: 'Permissions.FilterInvalid', message: 'No field is named Nmae.' },
              { path: 'arguments.filters[0].filter', code: 'Permissions.EscalationBeyondSelf', message: "You can't grant more than you hold." },
            ],
          },
        });
      });
      const rendered = await render(role(), DRIFTED);
      const before = rendered.record.entity();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      await review(grid);
      await confirm(grid);
      expect(await grid.getConfirmErrors()).toEqual(['No field is named Nmae.', "You can't grant more than you hold."]);
      expect(await grid.getReviewNotice()).toBe(NOTICE);
      expect(await grid.getDriftBanner()).toBe("1 permission isn't in effect. Fix or remove it.");
      expect(rendered.record.entity()).toBe(before);
    });

    it("is confirmed while the role is edited: every unsaved edit stays, over the confirmed role", async () => {
      await start();
      answer();
      const rendered = await render(role(), DRIFTED);
      await edit(rendered);
      rendered.details.update((model) => ({ ...model, code: 'SLS' }));
      await tmSettle();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      await review(grid);
      await confirm(grid);
      expect(await grid.getFilterPane()).toBeNull();
      expect(await grid.getDriftBanner()).toBeNull();
      expect(rendered.record.mode()).toBe('edit');
      expect([rendered.details.model()['code'], permissions(rendered)[0]!['filter']]).toEqual(['SLS', STALE]);
      expect(rendered.record.dirty()).toBe(true);
      expect((rendered.record.base() as TmJsonObject)['modifiedAt']).toBe(CONFIRMED_AT);
    });

    it('leaves an edit without changes clean', async () => {
      await start();
      answer();
      const rendered = await render(role(), DRIFTED);
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      await review(grid);
      await confirm(grid);
      expect(await grid.getDriftBanner()).toBeNull();
      expect([rendered.record.mode(), rendered.record.dirty()]).toEqual(['edit', false]);
    });

    it("that a failed save refused shows the notice where the save summary leads, and its error goes once it is confirmed", async () => {
      await start();
      answer();
      const rendered = await render(role(), { problems: [] });
      await edit(rendered);
      rendered.details.update((model) => ({ ...model, code: 'SLS' }));
      const message = 'This filter was written using an older version of the expression language. Review and confirm it.';
      rendered.record.errors.set([
        { segments: ['permissions', 0, 'filter'], value: STALE, error: { kind: 'server', message, code: 'Permissions.FilterVersionUnsupported' } as never },
        { segments: ['permissions', 1, 'notes'], value: 'Managers', error: { kind: 'server', message: 'Too long.' } },
      ]);
      rendered.record.form().markAsTouched();
      await tmSettle();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect([await grid.getStatus(0), await grid.getStatus(1)]).toEqual([message, 'Too long.']);
      rendered.record.collections().get('Permissions')!.reveal(51, { column: 'Filter' });
      await tmSettleUntil(() => document.querySelector('[data-tm-popup] tm-expression-editor') !== null, "the Filter cell's pane");
      expect(await grid.getReviewNotice()).toBe(NOTICE);

      await confirm(grid);
      expect(await grid.getStatus(0)).toBeNull();
      expect(await grid.getStatus(1)).toBe('Too long.');
    });

    it('is not confirmed once its text is edited, which a Save writes in the current version', async () => {
      await start();
      const rendered = await render(role(), DRIFTED);
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      await review(grid);
      expect(await (await grid.getConfirmButton())!.isDisabled()).toBe(false);
      await (await grid.getFilterEditor()).setValue('CreatedById = 7');
      expect(await (await grid.getConfirmButton())!.isDisabled()).toBe(true);
      await grid.commitFilter();
      await tmSettle();
      expect(await grid.getDriftBanner()).toBeNull();
      expect(await grid.reviewFilter(0)).toBe(false);
    });

    /** Edits that change what the stored permission grants, by what they change. */
    const MOVES: readonly (readonly [string, TmJsonObject, TmJsonObject])[] = [
      ['resource', {}, { resource: 'acme.Gone' }],
      ['action', {}, { action: 'Save' }],
      ['public switch', { isPublic: true }, {}],
    ];

    /**
     * A role's working copy with an edit of the role and of its first permission.
     *
     * @param model - The working copy.
     * @param role - The role's edit.
     * @param permission - The permission's edit.
     * @returns The copy.
     */
    function moved(model: TmJsonObject, role: TmJsonObject, permission: TmJsonObject): TmJsonObject {
      const [first, ...others] = model['permissions'] as TmJsonObject[];
      return { ...model, ...role, permissions: [{ ...first, ...permission }, ...others] };
    }

    it.each(MOVES)("is not confirmed while the page shows another %s than the stored one, and says what to put back", async (_name, roleEdit, permissionEdit) => {
      await start();
      const rendered = await render(role(), DRIFTED);
      await edit(rendered);
      const before = rendered.details.model();
      rendered.details.update((model) => moved(model, roleEdit, permissionEdit));
      await tmSettle();
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      await review(grid);
      expect(await grid.getReviewNotice()).toBe(`${NOTICE} ${PUT_BACK}`);
      expect(await (await grid.getConfirmButton())!.isDisabled()).toBe(true);

      // Put back, the filter on screen is the stored one again.
      rendered.details.update(() => before);
      await tmSettle();
      expect(await grid.getReviewNotice()).toBe(NOTICE);
      expect(await (await grid.getConfirmButton())!.isDisabled()).toBe(false);
      expect(confirmations()).toEqual([]);
    });

    describe('on the page of its role', () => {
      /** The page of the role. */
      let page: TmDetailsPageHarness;

      /** Its permissions grid. */
      let grid: TmPermissionsEditorHarness;

      /**
       * Opens the role's page, its first filter to review.
       */
      async function openPage(): Promise<void> {
        await start();
        rig.api.respond('roles/get', () => read(role(), DRIFTED['problems']!));
        await rig.router.navigateByUrl('/17/roles/5');
        await tmSettleUntil(() => document.querySelector('tm-role-permissions tm-grid') !== null, 'the permissions grid loads');
        await tmSettle();
        const loader = TestbedHarnessEnvironment.loader(rig.router.fixture);
        page = await loader.getHarness(TmDetailsPageHarness);
        grid = await loader.getHarness(TmPermissionsEditorHarness);
      }

      /**
       * The role as `roles/get` and `roles/save` return it.
       *
       * @param entity - The role.
       * @param problems - Its problems.
       * @returns The result.
       */
      function read(entity: TmJsonObject, problems: TmJson): TmJsonObject {
        return { entities: [entity], related: {}, extras: { problems, members: members([]), permissions: [{ id: 5, refused: {} }] } };
      }

      /** The page's record. */
      function record(): ɵTmDetailsRecordState<TmJsonObject> {
        const permissions = rig.router.fixture.debugElement.query((node) => (node.nativeNode as Element).localName === 'tm-role-permissions');
        return permissions.injector.get(ɵTM_DETAILS_RECORD) as ɵTmDetailsRecordState<TmJsonObject>;
      }

      /**
       * Edits the role.
       *
       * @param recipe - The next working copy from the current one.
       */
      async function change(recipe: (model: TmJsonObject) => TmJsonObject): Promise<void> {
        await page.click('edit');
        await tmSettleUntil(() => document.querySelector('tm-role-permissions .tm-grid__row--placeholder') !== null, 'the grid edits');
        record().model.update(recipe);
        await tmSettle();
      }

      /** The calls to a route. */
      function calls(route: string): readonly TmFakeApiCall[] {
        return rig.api.calls().filter((call) => call.route === route);
      }

      /** The draft the tab holds of the role. */
      function draft(): TmJsonObject | null {
        return TestBed.inject(TmDrafts).load(record().source.draftKey()!) as TmJsonObject | null;
      }

      it('keeps the confirmed stamp in its draft, and sends it with the next Save', async () => {
        await openPage();
        answer();
        await change((model) => ({ ...model, code: 'SLS' }));
        await tmSettleUntil(() => (draft()?.['model'] as TmJsonObject | undefined)?.['code'] === 'SLS', 'the draft is written');
        await review(grid);
        await confirm(grid);
        // Nothing was typed since, so the draft moves with its base alone.
        await tmSettleUntil(() => draft()?.['baseModifiedAt'] === CONFIRMED_AT, "the draft takes the confirmed role's stamp");

        rig.api.respond('roles/save', () => read(role({ code: 'SLS', modifiedAt: '2026-11-20T06:01:00.0000000+00:00' }), []));
        await page.click('save');
        await tmSettleUntil(() => calls('roles/save').length === 1, 'the save leaves');
        const [sent] = (calls('roles/save')[0]!.body as { readonly entities: readonly TmJsonObject[] }).entities;
        expect([sent!['code'], sent!['modifiedAt']]).toEqual(['SLS', CONFIRMED_AT]);
      });

      it('is not confirmed on an action the user narrowed and a save refused: Confirm is disabled, and Cancel leaves the stored grant off', async () => {
        await openPage();
        const message = 'This filter was written using an older version of the expression language. Review and confirm it.';
        rig.api.respond('roles/save', () => {
          throw new TmApiError({
            kind: 'validation',
            status: 422,
            code: 'validation',
            problem: { code: 'validation', status: 422, instance: 'trace-4', errors: [{ path: 'entities[0].permissions[0].filter', code: 'Permissions.FilterVersionUnsupported', message }] },
          });
        });
        await change((model) => moved(model, {}, { action: 'Save' }));
        await page.click('save');
        await tmSettleUntil(() => document.querySelector('tm-role-permissions [aria-invalid="true"]') !== null, 'the refusal lands on the filter');
        await tmSettle();

        await review(grid);
        expect(await grid.getReviewNotice()).toBe(`${NOTICE} ${PUT_BACK}`);
        const button = (await grid.getConfirmButton())!;
        expect(await button.isDisabled()).toBe(true);
        await button.click();
        await tmSettle();
        await grid.commitFilter();
        await tmSettle();

        await page.click('cancel');
        await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'Cancel asks');
        await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Discard changes');
        await tmSettleUntil(() => record().mode() === 'view', 'the edit ends');
        expect(confirmations()).toEqual([]);
        expect(await grid.getDriftBanner()).toBe("1 permission isn't in effect. Fix or remove it.");
      });

      it.each(['view', 'edit'] as const)('stays confirmed when a read sent before it answers after it, in %s mode', async (mode) => {
        await openPage();
        answer();
        if (mode === 'edit') {
          await change((model) => ({ ...model, code: 'SLS' }));
        }
        await review(grid);
        // A re-read leaves, and its answer waits: it holds the role as it was before the confirmation.
        const older: (() => void)[] = [];
        rig.api.respond('roles/get', () => new Promise<TmJsonObject>((resolve) => older.push(() => resolve(read(role(), DRIFTED['problems']!)))));
        record().refresh({ quiet: true });
        await tmSettleUntil(() => older.length === 1, 'the read leaves');

        // A harness waits for the held read, so Confirm is pressed directly.
        rig.api.respond('roles/get', () => read(role({ modifiedAt: CONFIRMED_AT }), []));
        document.querySelector<HTMLElement>('tm-filter-review button')!.click();
        await tmSettleUntil(() => (record().entity() as TmJsonObject)['modifiedAt'] === CONFIRMED_AT, 'the confirmed role lands');
        older[0]!();
        await tmSettleUntil(() => record().status() === 'ready', 'the reads settle');
        await tmSettle();

        expect(await grid.getDriftBanner()).toBeNull();
        expect((record().entity() as TmJsonObject)['modifiedAt']).toBe(CONFIRMED_AT);
        expect(await grid.reviewFilter(0)).toBe(false);
      });
    });

    it('is only marked for a user who may not save the role', async () => {
      await start();
      const rendered = await render(role(), DRIFTED, 'view', false);
      const grid = await rendered.loader.getHarness(TmPermissionsEditorHarness);
      expect(await grid.getStatus(0)).toBe('This filter was written using an older version of the expression language. Review and confirm it.');
      expect(await grid.reviewFilter(0)).toBe(false);
      await grid.openFilter(0, 'f2');
      expect(await grid.getReviewNotice()).toBeNull();
      expect(await grid.getConfirmButton()).toBeNull();
    });
  });

  describe('the members', () => {
    it("lists each member's state and window, linked to their page, and how to add one", async () => {
      await start();
      const rendered = await render();
      const list = await membersTab(rendered);
      expect(await list.getNames()).toEqual(['Huda', 'Omar']);
      expect(await list.getStates()).toEqual(['Joined', 'Invited']);
      const periods = await list.getPeriods();
      expect(periods[0]).toBe('Permanent');
      expect(periods[1]).toMatch(/^Scheduled/u);
      expect(await list.getLinks()).toEqual(['/17/users/7', '/17/users/8']);
      expect(await list.hasSearch()).toBe(false);
      expect(await list.getLines()).toEqual(["Add a role to a user from the user's page."]);
    });

    it("heads the names with the metadata's own label, in the reader's language", async () => {
      await start({ language: 'ar' });
      const rendered = await render();
      await membersTab(rendered);
      const headers = [...(rendered.fixture.nativeElement as HTMLElement).querySelectorAll('tm-role-members [role="columnheader"]')];
      expect(headers.map((header) => header.textContent?.trim()).find((text) => text !== '')).toBe('الاسم');
    });

    it('reads the members again, quietly, when the names turn to another language, whichever tab shows', async () => {
      await start({ languages: 2 });
      const rendered = await render();
      expect(rendered.details.refreshes()).toEqual([]);
      await tmSwitchLanguage('ar');
      expect(rendered.details.refreshes()).toEqual([{ quiet: true }]);
      await tmSwitchLanguage('en');
      expect(rendered.details.refreshes()).toEqual([{ quiet: true }, { quiet: true }]);
    });

    it('reads the members again when the page comes back from memory after a switch made elsewhere, and not after none', async () => {
      await start({ languages: 2 });
      const held = extras();
      (await render(role(), held)).fixture.destroy();

      // Back in the same language: the members held are in its order.
      const same = await render(role(), held);
      expect(same.details.refreshes()).toEqual([]);
      same.fixture.destroy();

      // Back after a switch on another page: they are in the other language's.
      await tmSwitchLanguage('ar');
      expect((await render(role(), held)).details.refreshes()).toEqual([{ quiet: true }]);
    });

    it('reads nothing again for a role of one member, whose list has one order', async () => {
      await start({ languages: 2 });
      const rendered = await render(role(), { problems: [], members: members([{ id: 81, userId: 7, name: 'Huda' }]) });
      await tmSwitchLanguage('ar');
      expect(rendered.details.refreshes()).toEqual([]);
    });

    it('searches a long list by name, and says when the list is cut at 500', async () => {
      await start();
      const many = Array.from({ length: 500 }, (_, index) => ({ id: 1000 + index, userId: 2000 + index, name: `Member ${String(index).padStart(3, '0')}` }));
      const rendered = await render(role(), { problems: [], members: members(many) });
      const list = await membersTab(rendered);
      expect(await list.hasSearch()).toBe(true);
      expect(await list.getLines()).toEqual(['Showing the first 500 members.', "Add a role to a user from the user's page."]);
      // The frame keeps the read's height, 12 rows, while the search narrows them.
      const shownRows = (): string => (rendered.fixture.nativeElement.querySelector('tm-role-members') as HTMLElement).style.getPropertyValue('--tm-role-members-rows');
      expect(shownRows()).toBe('12');
      await list.search('member 042');
      await tmSettle();
      expect(await list.getNames()).toEqual(['Member 042']);
      expect(shownRows()).toBe('12');
      await list.search('nobody');
      await tmSettle();
      expect(await list.getEmptyText()).toBe('No members match.');
      expect(shownRows()).toBe('12');
    });

    it("re-renders a member's Period at their window's start, without a read", async () => {
      // The page's clock and its timers are both the test's: the timers still
      // run with real time, so rendering settles, until the jump to the start.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        let now = NOW;
        await start({ providers: [{ provide: TM_NOW, useValue: () => now }] });
        const startsAt = new Date(NOW + 3_600_000).toISOString();
        const rendered = await render(role(), { problems: [], members: members([{ id: 82, userId: 8, name: 'Omar', startsAt }]) });
        const list = await membersTab(rendered);
        expect((await list.getPeriods())[0]).toMatch(/^Scheduled/u);
        now = NOW + 3_600_001;
        await vi.advanceTimersByTimeAsync(3_600_001);
        await tmSettle();
        expect((await list.getPeriods())[0]).toMatch(/^Active since /u);
      } finally {
        vi.useRealTimers();
      }
    });

    it('reads a member who arrives with a window started just past a minute boundary as active, not scheduled', async () => {
      // The list draws its rows before the minute turns, and a read after it brings a member
      // whose window starts at that minute, which is after the instant the rows were drawn at:
      // no boundary lies ahead of the read to draw the words again, so the new row's words must
      // read the clock as they are written.
      let now = NOW - 10_000;
      await start({ providers: [{ provide: TM_NOW, useValue: () => now }] });
      const rendered = await render(role(), { problems: [], members: members([{ id: 81, userId: 7, name: 'Huda' }]) });
      const list = await membersTab(rendered);
      expect(await list.getPeriods()).toEqual(['Permanent']);

      now = NOW + 5_000;
      const startsAt = new Date(NOW).toISOString();
      const endsAt = new Date(NOW + 3_600_000).toISOString();
      rendered.details.land({
        entity: role(),
        related: {},
        extras: { problems: [], members: members([{ id: 81, userId: 7, name: 'Huda' }, { id: 82, userId: 8, name: 'Omar', startsAt, endsAt }]) },
      });
      await tmSettle();
      const periods = await list.getPeriods();
      expect(periods).toHaveLength(2);
      expect(periods[1]).toMatch(/^Active until /u);
    });

    it('tells a reader who may read some users alone that the list holds the members they may see, and says no more when it holds none', async () => {
      const access: TmEntityRigOptions['access'] = {
        isSystem: false,
        securables: [
          { resource: 'core.Role', action: 'Read', hasFilter: false, hasDirectGrant: true },
          { resource: 'core.User', action: 'Read', hasFilter: true, hasDirectGrant: true },
        ],
      };
      await start({ access });
      let list = await membersTab(await render());
      expect(await list.getNames()).toEqual(['Huda', 'Omar']);
      expect(await list.getLines()).toEqual(['You can only see members you have permission to view.', "Add a role to a user from the user's page."]);

      TestBed.resetTestingModule();
      await start({ access });
      list = await membersTab(await render(role(), { problems: [], members: members([]) }));
      expect(await list.getEmptyText()).toBe('No members are visible to you.');
      expect(await list.getLines()).toEqual(["Add a role to a user from the user's page."]);
    });

    it("says a role has no members, a reader who may read no user can't see them, and a public role has none", async () => {
      await start();
      let list = await membersTab(await render(role(), { problems: [], members: members([]) }));
      expect(await list.getEmptyText()).toBe('This role has no members.');

      TestBed.resetTestingModule();
      await start();
      list = await membersTab(await render(role(), { problems: [] }));
      expect(await list.getGrid()).toBeNull();
      expect(await list.getLines()).toEqual(["You can't see this role's members."]);

      TestBed.resetTestingModule();
      await start();
      list = await membersTab(await render(role({ isPublic: true }), { problems: [] }));
      expect(await list.getLines()).toEqual(['A public role applies to every active user and has no members.']);
    });
  });
});
