// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { manualChangeDetection } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type TmActionMetadata, TmApiError, type TmEntitiesChunk, type TmEntityActionDeclaration, type TmJsonObject, TmUrls } from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { injectTmActionDialog, type TmActionDialogContext } from '@tellma/core/entity';
import { TmPageState, tmPageStateKey } from '@tellma/core/memory';
import { TmDetailsPageHarness, type TmFakeApiCall, tmTestEntities } from '@tellma/core-testing';
import { TmConfirmHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmLoadTestPage, tmSettle, tmSettleUntil, TmTestPage } from '../../src/routes/tm-app.testing.util';
import { ɵtmEntityActionPrefix } from './tm-details-actions';
import { injectTmDetails } from './tm-details-context';

// The record's actions on the routed details host over the recorded
// customer model, with Acme's own customer actions: every metadata action
// registered with its enablement, the disabled reasons in their order (the
// tenant's ReadOnly and Frozen states over a missing grant, the record's
// own refusals by outside-filter and by a rule key), the step that disables
// them while another record loads, the menu's groups and New's move into
// it below lg, delete (its question, the overlay at once, the lists marked
// stale, the snapshot forgotten, the list replacing the page, the polite
// announcement, a server warning's answer, a record already gone) and
// delete with descendants on a tree, activate's read-back, clone, and the
// entity actions: the generated dialog, a declared dialog, a destructive
// action with no declaration asking the default question, and a job's toast.

/** A layout over the record: the server copy's name and credit limit. */
@Component({
  selector: 'tm-test-actions-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="tm-test-layout__value">{{ details.entity()?.['name'] ?? '' }} {{ details.entity()?.['creditLimit'] ?? '' }}</p>`,
})
class TmTestActionsLayout {
  /** The latest instance. */
  static latest: TmTestActionsLayout | null = null;

  /** The record. */
  readonly details = injectTmDetails<TmJsonObject>();

  /** Keeps itself for the test. */
  constructor() {
    TmTestActionsLayout.latest = this;
  }
}

/** The context the declared invite dialog was opened with, for the test to drive. */
let invite: TmActionDialogContext<{ message: string }> | null = null;

/** The invite action's declared dialog: it hands the test its context. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="stub-invite">Invite {{ context.ids.length }}</p>`,
})
class TmStubInviteDialog {
  /** The dialog's context. */
  readonly context = injectTmActionDialog<{ message: string }>();

  /** Hands the context to the test. */
  constructor() {
    invite = this.context;
  }
}

/** Acme's customer action declarations: set-credit-limit promoted to a button, and the invite's own dialog. */
const DECLARATIONS: readonly TmEntityActionDeclaration<'acme.Customer'>[] = [
  { name: 'set-credit-limit', button: true },
  { name: 'invite', dialog: () => Promise.resolve(TmStubInviteDialog) },
];

/**
 * An entity action's metadata, with the defaults Acme's actions share.
 *
 * @param name - The action's name.
 * @param patch - What differs from the defaults.
 * @returns The metadata.
 */
function action(name: string, patch: Partial<TmActionMetadata>): TmActionMetadata {
  return {
    name,
    kind: 'entity',
    builtIn: false,
    action: null,
    labelKey: `Acme_Customer_Action_${name}`,
    mutation: true,
    idempotent: false,
    destructive: false,
    singleTarget: false,
    supportsFilter: false,
    result: 'own',
    ...patch,
  };
}

/**
 * The recorded Entities chunk, with Acme's customer actions: the built-in
 * ones, set-credit-limit with its one argument, an invite whose dialog is
 * declared, an archive with no arguments that can't be undone, and a
 * single-target run-now that starts a job.
 *
 * @returns The chunk.
 */
function acmeChunk(): TmEntitiesChunk {
  const { chunk } = tmTestEntities();
  return {
    ...chunk,
    entities: chunk.entities.map((entity) =>
      entity.name !== 'acme.Customer'
        ? entity
        : {
            ...entity,
            actions: [
              ...entity.actions.filter((candidate) => candidate.builtIn),
              action('set-credit-limit', {
                action: 'SetCreditLimit',
                labelFallback: 'Set credit limit',
                allowWhenReadOnly: true,
                supportsFilter: true,
                result: 'entities',
                arguments: { type: 'object' },
                fields: [
                  {
                    name: 'creditLimit',
                    labelKey: 'Acme_Customer_CreditLimit',
                    labelFallback: 'Credit limit',
                    required: true,
                    value: { type: 'decimal', nullable: false, scale: 4 },
                  },
                ],
              }),
              action('invite', {
                labelFallback: 'Invite',
                arguments: { type: 'object' },
                fields: [{ name: 'message', labelKey: 'Invite_Message', required: false, value: { type: 'string', nullable: true } }],
              }),
              action('archive', { labelFallback: 'Archive', destructive: true, result: 'none' }),
              action('run-now', { labelFallback: 'Run now', singleTarget: true }),
            ],
          },
    ),
  };
}

/**
 * A customer as `customers/get` and the actions' read-backs return it.
 *
 * @param id - The customer's id.
 * @param patch - What differs from the defaults.
 * @param refused - What the record's own permissions refuse, by ability.
 * @returns The result.
 */
function customer(id: number, patch: TmJsonObject = {}, refused?: Readonly<Record<string, string>>): TmJsonObject {
  return {
    entities: [
      {
        id,
        code: `C-00${id}`,
        name: `Customer ${id}`,
        customerType: 'Retail',
        creditLimit: '0',
        isActive: true,
        modifiedAt: '2026-11-20T08:00:00.0000000+00:00',
        ...patch,
      },
    ],
    related: {},
    extras: { permissions: refused === undefined ? [] : [{ id, refused }] },
  };
}

/**
 * A 409 asking to confirm one warning on customer 5.
 *
 * @param key - The warning's key.
 * @returns The error.
 */
function warning(key: string): TmApiError {
  return new TmApiError({
    kind: 'confirmation',
    status: 409,
    code: 'confirmation-required',
    problem: {
      code: 'confirmation-required',
      status: 409,
      instance: 'trace-4',
      title: 'Confirmation required',
      detail: 'The customer has open invoices.',
      errors: [],
      errorDetails: { confirmations: [{ key, ids: [5] }] },
    },
  });
}

/** A 404, as the API client raises it. */
function notFound(): TmApiError {
  return new TmApiError({ kind: 'not-found', status: 404, code: 'not-found' });
}

/**
 * The grant of a customer permission.
 *
 * @param permission - The permission's action.
 * @returns The grant.
 */
function grant(permission: string): { readonly resource: string; readonly action: string; readonly hasFilter: boolean } {
  return { resource: 'acme.Customer', action: permission, hasFilter: false };
}

/** Whether the overlay's scrim shows. */
function scrim(): boolean {
  return document.querySelector('.tm-busy-overlay')?.classList.contains('tm-busy-overlay--scrim') ?? false;
}

/** The open modals, topmost last. */
function modals(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('tm-modal-shell')];
}

/**
 * Clicks a button of the topmost modal by its text, and settles.
 *
 * @param text - The button's text.
 */
async function choose(text: string): Promise<void> {
  const button = [...modals().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].find((candidate) => candidate.textContent?.trim() === text);
  expect(button, `a button "${text}"`).toBeDefined();
  button!.click();
  await tmSettle();
}

/**
 * Clicks a row of the open menu by its text, as the user does, and settles.
 *
 * @param text - The row's label.
 */
async function clickRow(text: string): Promise<void> {
  const row = [...document.querySelectorAll<HTMLElement>('.tm-menu__panel .tm-menu__item')].find((candidate) => candidate.textContent?.trim().startsWith(text));
  expect(row, `a menu row "${text}"`).toBeDefined();
  row!.click();
  await tmSettle();
}

describe("the details page's record actions", () => {
  let rig: TmEntityRig;
  /** The viewport before the test widened it, restored after it. */
  let viewport: readonly [number, number];

  /**
   * Starts the app with Acme's customer actions and the customer reads answered.
   *
   * @param options - The rig's options: a system user when they name no access.
   * @param read - The answer to a customer's read.
   */
  async function start(options: TmEntityRigOptions = {}, read: (id: number) => unknown = (id) => customer(id)): Promise<void> {
    rig = await tmEntityRig({ access: { isSystem: true }, chunk: acmeChunk(), actions: DECLARATIONS, ...options });
    rig.api.respond('customers/get', (call: TmFakeApiCall) => read((call.body as { readonly id: number }).id));
  }

  /**
   * Opens a customer, waits for it to land and for the record's actions to load.
   *
   * @param id - The customer's id.
   * @returns The page's harness.
   */
  async function openCustomer(id: number): Promise<TmDetailsPageHarness> {
    await rig.router.navigateByUrl(`/17/customers/${id}`);
    await tmSettleUntil(() => TmTestActionsLayout.latest?.details.status() === 'ready', 'the customer lands');
    await tmSettleUntil(() => document.querySelector('tm-details-actions') !== null, "the record's actions load");
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
  }

  /**
   * The calls to a route so far.
   *
   * @param route - The route.
   * @returns The calls.
   */
  function calls(route: string): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === route);
  }

  /**
   * The telemetry items of a name, by their properties.
   *
   * @param name - The item's name.
   * @returns Their properties.
   */
  function telemetry(name: string): Readonly<Record<string, unknown>>[] {
    return rig.telemetry
      .recent()
      .filter((item) => item.name === name)
      .map(({ props }) => props);
  }

  /** The open confirmation dialog. */
  function confirmation(): Promise<TmConfirmHarness> {
    return TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness);
  }

  /** The id of set-credit-limit's page action. */
  const SET_CREDIT_LIMIT = 'acme.customer.set-credit-limit';

  // The actions' run loads once, so a test that times the overlay does not time its cold load.
  beforeAll(async () => {
    await import('./tm-details-action-run');
  });

  beforeEach(async () => {
    TmTestActionsLayout.latest = null;
    invite = null;
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestActionsLayout));
    viewport = [window.innerWidth, window.innerHeight];
    // From lg, the promoted actions and New are on the toolbar.
    await browser.viewport(1280, 900);
  });

  afterEach(async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPage));
    await browser.viewport(...viewport);
  });

  describe('the id prefix of an entity action', () => {
    it("is the schema and the entity's name in kebab case, an acronym's run kept whole", () => {
      expect(ɵtmEntityActionPrefix('acme.Customer')).toBe('acme.customer');
      expect(ɵtmEntityActionPrefix('acme.SalesInvoice')).toBe('acme.sales-invoice');
      expect(ɵtmEntityActionPrefix('gl.HTMLTemplate')).toBe('gl.html-template');
      expect(ɵtmEntityActionPrefix('Acme.Line2Item')).toBe('acme.line2-item');
    });
  });

  describe('the toolbar and the Actions menu', () => {
    it('expose every metadata action of the customer: the promoted one on the toolbar, the rest in their groups', async () => {
      await start();
      const page = await openCustomer(5);

      const promoted = (await page.getActionButton(SET_CREDIT_LIMIT))!;
      expect(await promoted.getText()).toBe('Set credit limit');
      expect(await promoted.isDisabled()).toBe(false);
      expect(await page.isEnabled('create')).toBe(true);

      const menu = await page.openActions();
      const groups = await menu.getGroups();
      expect(await Promise.all(groups.map((group) => group.getItemLabels()))).toEqual([['Clone', 'Deactivate'], ['Invite', 'Archive', 'Run now'], ['Delete']]);
      for (const label of ['Clone', 'Deactivate', 'Invite', 'Archive', 'Run now', 'Delete']) {
        expect(await menu.getDisabledReason(label)).toBeNull();
      }
    });

    it("move New and the promoted action into the menu's first group below lg", async () => {
      await browser.viewport(800, 900);
      await start();
      const page = await openCustomer(5);

      expect(await page.getButton('create')).toBeNull();
      expect(await page.getActionButton(SET_CREDIT_LIMIT)).toBeNull();
      const menu = await page.openActions();
      const [first] = await menu.getGroups();
      expect(await first!.getItemLabels()).toEqual(['New', 'Set credit limit']);
      expect(await menu.getLinkHref('New')).toContain(TestBed.inject(TmUrls).create('acme.Customer'));
    });

    it('disable each action whose grant is missing, saying which permission it needs', async () => {
      await start({ access: { securables: [grant('Read'), grant('Save')] } });
      const page = await openCustomer(5);
      const reason = (operation: 'delete' | 'activate' | 'action:set-credit-limit'): string | null => rig.permissions.disabledReason('acme.Customer', operation)();

      expect(reason('delete')).toMatch(/^Needs “.+”\. Ask your administrator to grant it\.$/);
      expect(await (await page.getActionButton(SET_CREDIT_LIMIT))!.getDisabledReason()).toBe(reason('action:set-credit-limit'));
      const menu = await page.openActions();
      expect(await menu.getDisabledReason('Deactivate')).toBe(reason('activate'));
      expect(await menu.getDisabledReason('Delete')).toBe(reason('delete'));
      // An action with no securable, and Clone over the Save grant, stay enabled.
      expect(await menu.getDisabledReason('Archive')).toBeNull();
      expect(await menu.getDisabledReason('Clone')).toBeNull();
    });

    it("give a ReadOnly tenant's reason over a missing grant, except to an action allowed when read-only", async () => {
      await start({ access: { securables: [grant('Read'), grant('Save')] }, state: 'ReadOnly' });
      const page = await openCustomer(5);

      const menu = await page.openActions();
      expect(await menu.getDisabledReason('Delete')).toBe('Acme Trading is read-only.');
      expect(await menu.getDisabledReason('Deactivate')).toBe('Acme Trading is read-only.');
      expect(await menu.getDisabledReason('Archive')).toBe('Acme Trading is read-only.');
      // set-credit-limit is allowed when read-only, so its missing grant is the reason.
      expect(await (await page.getActionButton(SET_CREDIT_LIMIT))!.getDisabledReason()).toMatch(/^Needs “.+”\./);
    });

    it("give a Frozen tenant's reason over a missing grant, to every write", async () => {
      await start({ access: { securables: [grant('Read')] }, state: 'Frozen' });
      const page = await openCustomer(5);

      expect(await (await page.getActionButton(SET_CREDIT_LIMIT))!.getDisabledReason()).toBe('Acme Trading is under maintenance.');
      const menu = await page.openActions();
      expect(await menu.getDisabledReason('Delete')).toBe('Acme Trading is under maintenance.');
      expect(await menu.getDisabledReason('Deactivate')).toBe('Acme Trading is under maintenance.');
      expect(await menu.getDisabledReason('Clone')).toBe('Acme Trading is under maintenance.');
    });

    it("give the record's own refusals: outside-filter names the permission, a rule key says the server's text", async () => {
      await start(
        {
          access: { securables: ['Read', 'Save', 'Delete', 'Activate', 'SetCreditLimit'].map(grant) },
          labels: { en: { Acme_Rule_Closed: 'The period is closed.' } },
        },
        (id) => customer(id, {}, { delete: 'outside-filter', 'action:set-credit-limit': 'Acme_Rule_Closed' }),
      );
      const page = await openCustomer(5);

      const permission = rig.permissions.label('acme.Customer', 'Delete')();
      const menu = await page.openActions();
      expect(await menu.getDisabledReason('Delete')).toBe(`Your “${permission}” permission doesn't cover this record.`);
      expect(await menu.getDisabledReason('Deactivate')).toBeNull();
      expect(await (await page.getActionButton(SET_CREDIT_LIMIT))!.getDisabledReason()).toBe('The period is closed.');
    });

    it('disable every record action while a step loads another record, with no reason, until it lands', async () => {
      const held: { resolve?: (value: unknown) => void } = {};
      await start({}, (id) => (id === 6 ? new Promise((resolve) => (held.resolve = resolve)) : customer(id)));
      const page = await openCustomer(5);
      expect(await page.isEnabled('actions')).toBe(true);

      await manualChangeDetection(async () => {
        await rig.router.navigateByUrl('/17/customers/6');
        await tmSettleUntil(() => held.resolve !== undefined, 'the step reads the next customer');
        expect(await page.isEnabled('actions')).toBe(false);
        expect(await (await page.getActionButton(SET_CREDIT_LIMIT))!.isDisabled()).toBe(true);
        expect(await (await page.getActionButton(SET_CREDIT_LIMIT))!.getDisabledReason()).toBeNull();

        held.resolve!(customer(6));
        await tmSettleUntil(() => TmTestActionsLayout.latest?.details.id() === 6 && TmTestActionsLayout.latest.details.status() === 'ready', 'the step lands');
      });
      expect(await page.isEnabled('actions')).toBe(true);
      expect(await (await page.getActionButton(SET_CREDIT_LIMIT))!.isDisabled()).toBe(false);
    });

    it('disable the record actions in edit mode, where the menu is not shown', async () => {
      await start();
      const page = await openCustomer(5);
      await page.click('edit');
      await tmSettle();

      expect(await page.getButton('actions')).toBeNull();
      expect(await page.getActionButton(SET_CREDIT_LIMIT)).toBeNull();
    });
  });

  describe('delete', () => {
    it("asks first, then deletes under the overlay at once, marks the lists stale, forgets the snapshot and replaces the page with the list's", async () => {
      await start();
      const page = await openCustomer(5);
      const title = await page.getTitle();
      const state = TestBed.inject(TmPageState);
      const stale = vi.spyOn(state, 'markStale');
      const forget = vi.spyOn(state, 'forget');
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
      const answers: ((value: unknown) => void)[] = [];
      rig.api.respond('customers/delete', () => new Promise((resolve) => answers.push(resolve)));

      await (await page.openActions()).clickItem('Delete');
      const confirm = await confirmation();
      expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual(['Delete this record?', `${title} will be deleted. This can't be undone.`]);
      expect(await confirm.getChoiceLabels()).toEqual(['Delete', 'Cancel']);

      await manualChangeDetection(async () => {
        const chosen = performance.now();
        await choose('Delete');
        // The question has closed, so the overlay's scrim shows at once.
        await tmSettleUntil(() => scrim(), 'the scrim shows');
        expect(performance.now() - chosen).toBeLessThan(200);
        await tmSettleUntil(() => answers.length === 1, 'the delete is sent under the scrim');
        expect(calls('customers/delete').map((call) => call.body)).toEqual([{ ids: [5] }]);

        answers[0]!(null);
        await tmSettleUntil(() => TestBed.inject(Router).url === '/17/customers', 'the list replaces the page');
      });
      expect(stale).toHaveBeenCalledWith({ tenantId: 17, entity: 'acme.Customer' });
      expect(forget).toHaveBeenCalledWith(tmPageStateKey(TestBed.inject(TmUrls).details('acme.Customer', 5)));
      expect(announce).toHaveBeenCalledWith('Customer deleted.', 'polite');
      expect(telemetry('tm.details.action')).toEqual([{ action: 'details.delete', outcome: 'ok' }]);
      // The deleted record's page is replaced, so Back does not return to it.
      expect(TestBed.inject(Router).url).toBe('/17/customers');
    });

    it('sends nothing when the question is cancelled', async () => {
      await start();
      const page = await openCustomer(5);
      rig.api.respond('customers/delete', null);

      await (await page.openActions()).clickItem('Delete');
      await (await confirmation()).choose('Cancel');
      await tmSettle();

      expect(calls('customers/delete')).toEqual([]);
      expect(TestBed.inject(Router).url).toBe('/17/customers/5');
    });

    it("answers the server's warning in its dialog, recording the answer, and deletes on Continue", async () => {
      await start();
      const page = await openCustomer(5);
      const answers: (() => unknown)[] = [
        () => {
          throw warning('Acme_Customer_HasOpenInvoices');
        },
        () => null,
      ];
      rig.api.respond('customers/delete', () => answers.shift()!());

      await (await page.openActions()).clickItem('Delete');
      await (await confirmation()).choose('Delete');
      await tmSettleUntil(() => modals().length === 1 && calls('customers/delete').length === 1, 'the warning asks');
      await choose('Continue');
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/customers', 'the list replaces the page');

      expect(calls('customers/delete').map((call) => (call.options as { confirmations?: readonly string[] }).confirmations ?? [])).toEqual([
        [],
        ['Acme_Customer_HasOpenInvoices'],
      ]);
      expect(telemetry('tm.details.confirm')).toEqual([{ choice: 'continue', warnings: '1' }]);
    });

    it('reads a record already gone again, whose answer shows the not-found state', async () => {
      let gone = false;
      await start({}, (id) => {
        if (gone) {
          throw notFound();
        }
        return customer(id);
      });
      const page = await openCustomer(5);
      rig.api.respond('customers/delete', () => {
        gone = true;
        throw notFound();
      });

      await (await page.openActions()).clickItem('Delete');
      await (await confirmation()).choose('Delete');
      await tmSettleUntil(() => document.querySelector('tm-error-state') !== null, 'the not-found state shows');

      expect(calls('customers/get')).toHaveLength(2);
      expect(telemetry('tm.details.action')).toEqual([{ action: 'details.delete', outcome: 'not-found' }]);
    });

    it('offers Delete with descendants on a tree, asking about everything under the record', async () => {
      await start();
      rig.api.respond('centers/get', (call: TmFakeApiCall) => ({
        entities: [{ id: (call.body as { readonly id: number }).id, name: 'Head office', isActive: true, parentId: null }],
        related: {},
        extras: { permissions: [] },
      }));
      rig.api.respond('centers/delete-with-descendants', null);
      await rig.router.navigateByUrl(TestBed.inject(TmUrls).details('gl.Center', 3));
      await tmSettleUntil(() => TmTestActionsLayout.latest?.details.status() === 'ready', 'the center lands');
      await tmSettleUntil(() => document.querySelector('tm-details-actions') !== null, "the record's actions load");
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
      const title = await page.getTitle();

      const menu = await page.openActions();
      const groups = await menu.getGroups();
      expect(await groups.at(-1)!.getItemLabels()).toEqual(['Delete', 'Delete with descendants']);
      await menu.clickItem('Delete with descendants');
      const confirm = await confirmation();
      expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual([`Delete ${title} and everything under it?`, "This can't be undone."]);
      expect(await confirm.getChoiceLabels()).toEqual(['Delete with descendants', 'Cancel']);
      await confirm.choose('Delete with descendants');
      await tmSettleUntil(() => TestBed.inject(Router).url === TestBed.inject(TmUrls).search('gl.Center'), 'the list replaces the page');

      expect(calls('centers/delete-with-descendants').map((call) => call.body)).toEqual([{ ids: [3] }]);
      expect(calls('centers/delete')).toEqual([]);
    });
  });

  describe('activate and deactivate', () => {
    it('deactivates under the overlay at once, takes the read-back as the record with no read, and offers Activate', async () => {
      await start();
      const page = await openCustomer(5);
      const stale = vi.spyOn(TestBed.inject(TmPageState), 'markStale');
      const answers: ((value: unknown) => void)[] = [];
      rig.api.respond('customers/deactivate', () => new Promise((resolve) => answers.push(resolve)));

      await page.openActions();
      await manualChangeDetection(async () => {
        const chosen = performance.now();
        await clickRow('Deactivate');
        // The menu has closed, so the overlay's scrim shows at once.
        await tmSettleUntil(() => scrim(), 'the scrim shows');
        expect(performance.now() - chosen).toBeLessThan(200);
        await tmSettleUntil(() => answers.length === 1, 'the write is sent under the scrim');
        answers[0]!(customer(5, { isActive: false }));
        await tmSettleUntil(() => TmTestActionsLayout.latest!.details.entity()?.['isActive'] === false, 'the read-back lands');
      });

      expect(calls('customers/deactivate').map((call) => call.body)).toEqual([{ ids: [5], returnEntities: true, include: ['permissions'] }]);
      expect(calls('customers/get')).toHaveLength(1);
      expect(await page.getBadges()).toEqual(['Inactive']);
      expect(stale).toHaveBeenCalledWith({ tenantId: 17, entity: 'acme.Customer' });
      expect(telemetry('tm.details.action')).toEqual([{ action: 'details.deactivate', outcome: 'ok' }]);
      const after = await page.openActions();
      expect(await (await after.getGroups())[0]!.getItemLabels()).toEqual(['Clone', 'Activate']);
    });

    it("activates an inactive customer, and takes the read-back's refusals with it", async () => {
      await start({}, (id) => customer(id, { isActive: false }));
      const page = await openCustomer(5);
      rig.api.respond('customers/activate', customer(5, {}, { delete: 'Acme_Rule_Closed' }));

      await (await page.openActions()).clickItem('Activate');
      await tmSettleUntil(() => TmTestActionsLayout.latest!.details.entity()?.['isActive'] === true, 'the read-back lands');

      expect(await page.getBadges()).toEqual(['Active']);
      const menu = await page.openActions();
      expect(await menu.getDisabledReason('Delete')).not.toBeNull();
    });
  });

  describe('clone', () => {
    it('opens the create page over a copy of the record', async () => {
      await start();
      const page = await openCustomer(5);

      await (await page.openActions()).clickItem('Clone');
      await tmSettleUntil(() => TestBed.inject(Router).url === TestBed.inject(TmUrls).create('acme.Customer', { clone: 5 }), 'the create page opens');
      expect(telemetry('tm.details.action')).toEqual([{ action: 'details.clone', outcome: 'ok' }]);
    });
  });

  describe("the entity's own actions", () => {
    beforeAll(async () => {
      // The dialogs' editors load once, before the first test waits on a modal.
      await import('@tellma/core/entity-editing' as string);
    });

    it('runs the promoted action in its generated dialog and takes the read-back as the record', async () => {
      await start();
      const page = await openCustomer(5);
      rig.api.respond('customers/set-credit-limit', customer(5, { creditLimit: '250000' }));

      await (await page.getActionButton(SET_CREDIT_LIMIT))!.click();
      await tmSettleUntil(() => modals().length === 1 && modals()[0]!.querySelector('input') !== null, 'the dialog opens');
      const input = modals()[0]!.querySelector<HTMLInputElement>('input')!;
      input.focus();
      input.value = '250000';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.blur();
      await tmSettle();
      await choose('Set credit limit');
      await tmSettleUntil(() => TmTestActionsLayout.latest!.details.entity()?.['creditLimit'] === '250000', 'the read-back lands');

      const [call] = calls('customers/set-credit-limit');
      expect(call!.body).toEqual({ ids: [5], returnEntities: true, include: ['permissions'], arguments: { creditLimit: '250000' } });
      expect(calls('customers/get')).toHaveLength(1);
      expect(telemetry('tm.details.action')).toEqual([{ action: SET_CREDIT_LIMIT, outcome: 'ok' }]);
    });

    it('opens a declared dialog over the record and reads the record again after its run', async () => {
      await start();
      const page = await openCustomer(5);
      rig.api.respond('customers/invite', { invited: 1 });

      await (await page.openActions()).clickItem('Invite');
      await tmSettleUntil(() => invite !== null, 'the declared dialog opens');
      expect(invite!.ids).toEqual([5]);
      await invite!.run({ message: 'Hi' });
      invite!.close();
      await tmSettleUntil(() => calls('customers/get').length === 2, 'the record is read again');

      expect(calls('customers/invite')[0]!.body).toEqual({ ids: [5], arguments: { message: 'Hi' } });
      expect(telemetry('tm.details.action')).toEqual([{ action: 'acme.customer.invite', outcome: 'ok' }]);
    });

    it('asks the default question before a destructive action with no declaration, then runs it under the overlay at once', async () => {
      await start();
      const page = await openCustomer(5);
      const answers: ((value: unknown) => void)[] = [];
      rig.api.respond('customers/archive', () => new Promise((resolve) => answers.push(resolve)));

      await (await page.openActions()).clickItem('Archive');
      const confirm = await confirmation();
      expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual(['Run “Archive” on this item?', "This can't be undone."]);
      expect(await confirm.getChoiceLabels()).toEqual(['Archive', 'Cancel']);

      await manualChangeDetection(async () => {
        const chosen = performance.now();
        await choose('Archive');
        await tmSettleUntil(() => scrim(), 'the scrim shows');
        expect(performance.now() - chosen).toBeLessThan(200);
        await tmSettleUntil(() => answers.length === 1, 'the action is sent under the scrim');
        answers[0]!(null);
        await tmSettleUntil(() => calls('customers/get').length === 2, 'the record is read again');
      });
      expect(calls('customers/archive')[0]!.body).toEqual({ ids: [5] });
    });

    it('toasts the job an action started, with the lists marked stale', async () => {
      await start();
      const page = await openCustomer(5);
      const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted');
      const stale = vi.spyOn(TestBed.inject(TmPageState), 'markStale');
      rig.api.respond('customers/run-now', { jobId: 12, resourceId: 5 });

      await (await page.openActions()).clickItem('Run now');
      await tmSettleUntil(() => started.mock.calls.length === 1, 'the job toasts');

      expect(started).toHaveBeenCalledWith(12);
      expect(stale).toHaveBeenCalledWith({ tenantId: 17, entity: 'acme.Customer' });
    });
  });
});
