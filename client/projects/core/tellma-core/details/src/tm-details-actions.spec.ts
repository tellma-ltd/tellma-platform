// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { manualChangeDetection } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DeferBlockBehavior, type DeferBlockFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  type TmActionMetadata,
  TmApiError,
  type TmEntitiesChunk,
  tmEntity,
  type TmEntityActionDeclaration,
  type TmJsonObject,
  TmPageActions,
  TmUrls,
} from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { injectTmActionDialog, type TmActionDialogContext } from '@tellma/core/entity';
import { TmPageState, tmPageStateKey } from '@tellma/core/memory';
import { TmDetailsPageHarness, type TmFakeApiCall, TmPageContextHarness, tmTestEntities } from '@tellma/core-testing';
import { tmIsApplePlatform } from '@tellma/core-ui/keys';
import { TmConfirmHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmHoldTimers, tmLoadTestPage, tmSettle, tmSettleUntil, TmTestPage } from '../../src/routes/tm-app.testing.util';
import { ɵtmDetailsActionRunLoader } from './tm-details-actions';
import { injectTmDetails } from './tm-details-context';
import {
  TM_SALES_INVOICE,
  TM_SALES_INVOICE_LABELS,
  TM_SALES_INVOICE_RELATED,
  tmSalesInvoiceChunk,
  tmSalesInvoiceSummaries,
} from './tm-sales-invoice.testing.util';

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
// action with no declaration asking the default question, and a job's toast;
// a write that disables every other record action and Edit while it runs,
// from its invocation while its code loads, from the menu or from a dialog,
// and one whose code cannot load freeing the page; a refresh keeping the
// actions enabled, and a read-back that lands over it reading again;
// `visible` hiding a record action and an entity action; a sales invoice's
// promoted action, whose toolbar button shows busy in the click's frame and
// whose scrim follows after 200 ms; New and the trigger's reason when the
// actions' code cannot load; a delete the server refuses; a declined
// warning; and the F2 and Mod+S shortcuts.

/** A layout over the record: the server copy's name and credit limit. */
@Component({
  selector: 'tm-test-actions-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="tm-test-layout__value">{{ details.entity()?.['name1'] ?? '' }} {{ details.entity()?.['creditLimit'] ?? '' }}</p>`,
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
              action('run-now', { labelFallback: 'Run now', singleTarget: true, result: 'job' }),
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
        name1: `Customer ${id}`,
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

/**
 * The sales invoice's Entities chunk, whose invoice takes a promoted Close
 * that returns the invoice.
 *
 * @returns The chunk.
 */
function invoiceChunk(): TmEntitiesChunk {
  const chunk = tmSalesInvoiceChunk();
  return {
    ...chunk,
    entities: chunk.entities.map((entity) =>
      entity.name === 'acme.SalesInvoice' ? { ...entity, actions: [action('close', { labelKey: 'Acme_SalesInvoice_Action_close', labelFallback: 'Close', result: 'entities' })] } : entity,
    ),
  };
}

/**
 * The sales invoice as `sales-invoices/get` and its Close return it.
 *
 * @param patch - What differs from the recorded invoice.
 * @returns The result.
 */
function invoice(patch: TmJsonObject = {}): TmJsonObject {
  return { ids: [7], entities: [{ ...TM_SALES_INVOICE, ...patch }], related: TM_SALES_INVOICE_RELATED, extras: {} };
}

/** Whether the page behind the overlay is inert. */
function blocked(): boolean {
  return [...document.body.children].some((child) => (child as HTMLElement).inert);
}

/**
 * A 422 refusing to delete a record another one uses.
 *
 * @returns The error.
 */
function inUse(): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: {
      code: 'validation',
      status: 422,
      instance: 'trace-5',
      title: 'The request has errors',
      errors: [{ path: 'ids[0]', code: 'Fk.InUse', message: 'An invoice uses this customer.' }],
    },
  });
}

/** A deferred block's details, which tell whether it has an error state. */
interface TmDeferBlockDetails {
  /** The block as the fixture holds it. */
  readonly block: { readonly tDetails: { readonly errorTmplIndex: number | null } };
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
function grant(permission: string): { readonly resource: string; readonly action: string; readonly hasFilter: boolean; readonly hasDirectGrant: boolean } {
  return { resource: 'acme.Customer', action: permission, hasFilter: false, hasDirectGrant: true };
}

/** How long the overlay's scrim waits after a press that left nothing on screen to close. */
const SCRIM_DELAY_MS = 200;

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

/**
 * Makes a press that closes its own trigger, and checks that the overlay's
 * scrim shows at once, with no clock to measure it by: it waits on no timer,
 * the page is never blocked without it, and it is there one task after the
 * write is sent, before a load or a request started by then could end.
 *
 * @param rig - The app, whose answer to the write waits for the caller.
 * @param route - The write's route.
 * @param press - The press.
 * @returns Answers the write.
 */
async function expectScrimAtOnce(rig: TmEntityRig, route: string, press: () => Promise<void>): Promise<(value: unknown) => void> {
  // --- The write: held, and the scrim read in the task after it is sent ---
  let answer: ((value: unknown) => void) | undefined;
  let shown: boolean | undefined;
  rig.api.respond(route, () => {
    // A timer with no wait, which the held timers let run.
    setTimeout(() => {
      TestBed.tick();
      shown = scrim();
    });
    return new Promise((resolve) => (answer = resolve));
  });

  // --- The page: the overlay's host carries both of its states as classes, set in one render ---
  let bare = false;
  const watch = new MutationObserver(() => {
    bare ||= document.querySelector('.tm-busy-overlay--active:not(.tm-busy-overlay--scrim)') !== null;
  });
  watch.observe(document.body, { subtree: true, childList: true, attributeFilter: ['class'] });
  onTestFinished(() => watch.disconnect());

  tmHoldTimers();
  await press();
  await tmSettleUntil(() => shown !== undefined, 'the write is sent');
  expect(shown, 'the scrim shows as the write is sent').toBe(true);
  expect(bare, 'the page was blocked with no scrim').toBe(false);
  return answer!;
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

  /**
   * Opens the sales invoice, waits for it to land and for the record's actions to load.
   *
   * @returns The page's harness.
   */
  async function openInvoice(): Promise<TmDetailsPageHarness> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      chunk: invoiceChunk(),
      summaries: tmSalesInvoiceSummaries(),
      labels: { en: TM_SALES_INVOICE_LABELS },
      entities: [tmEntity('acme.SalesInvoice', { details: tmLoadTestPage, actions: [{ name: 'close', button: true }] })],
    });
    rig.api.respond('sales-invoices/get', invoice());
    await rig.router.navigateByUrl(TestBed.inject(TmUrls).details('acme.SalesInvoice', 7));
    await tmSettleUntil(() => TmTestActionsLayout.latest?.details.status() === 'ready', 'the invoice lands');
    await tmSettleUntil(() => document.querySelector('tm-details-actions') !== null, "the record's actions load");
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
  }

  /**
   * Invokes a page action as the assistant does.
   *
   * @param id - The action's id.
   * @returns How it ended.
   */
  function invoke(id: string): ReturnType<TmPageActions['invoke']> {
    return TestBed.inject(TmPageActions).invoke(id, {}, 'assistant');
  }

  /** Whether the Actions trigger is natively disabled. */
  function actionsDisabled(): boolean {
    return document.querySelector<HTMLButtonElement>('.tm-details__actions')?.disabled ?? true;
  }

  /** The open confirmation dialog, once its code has loaded and it shows. */
  async function confirmation(): Promise<TmConfirmHarness> {
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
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
      // The header is wide until measured; wait for the measure that moves New and the promoted action.
      await tmSettleUntil(() => document.querySelector('.tm-details__create') === null && document.querySelector('[data-tm-action]') === null, 'the header measures below lg');

      expect(await page.getButton('create')).toBeNull();
      expect(await page.getActionButton(SET_CREDIT_LIMIT)).toBeNull();
      const menu = await page.openActions();
      const [first] = await menu.getGroups();
      expect(await first!.getItemLabels()).toEqual(['New', 'Set credit limit']);
      expect(await menu.getLinkHref('New')).toContain(TestBed.inject(TmUrls).create('acme.Customer'));
    });

    it('show Edit as its icon alone below sm, named by its label', async () => {
      await browser.viewport(500, 900);
      await start();
      await openCustomer(5);
      await tmSettleUntil(() => document.querySelector('.tm-details__edit')?.textContent?.trim() === '', 'the header measures below sm');
      const edit = document.querySelector<HTMLButtonElement>('.tm-details__edit')!;
      expect(edit.getAttribute('aria-label')).toBe('Edit');
      expect(edit.querySelector('tm-icon')).not.toBeNull();
    });

    it("keep New on the toolbar below lg, and say why the trigger is disabled, when the actions' code cannot load", async () => {
      await browser.viewport(800, 900);
      await start();
      const page = await openCustomer(5);
      await tmSettleUntil(() => document.querySelector('.tm-details__create') === null && document.querySelector('[data-tm-action]') === null, 'the header measures below lg');

      // A failed load renders the block's error state; on this page only the toolbar's block has one.
      const blocks: DeferBlockFixture[] = [];
      const collect = async (found: readonly DeferBlockFixture[]): Promise<void> => {
        for (const block of found) {
          blocks.push(block);
          await collect(await block.getDeferBlocks());
        }
      };
      await collect(await rig.router.fixture.getDeferBlocks());
      const failing = blocks.filter((block) => (block as unknown as TmDeferBlockDetails).block.tDetails.errorTmplIndex !== null);
      expect(failing).toHaveLength(1);
      await failing[0]!.render(DeferBlockState.Error);
      await tmSettle();

      expect(document.querySelector('tm-details-actions')).toBeNull();
      expect(await page.isEnabled('create')).toBe(true);
      expect(await page.getDisabledReason('actions')).toBe("You're offline");
      expect(await invoke('details.delete')).toEqual({ outcome: 'refused', reason: 'not-found' });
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

    it("give the record's own refusals: outside-filter names the permission, a rule's code says its resource's text", async () => {
      await start(
        {
          access: { securables: ['Read', 'Save', 'Delete', 'Activate', 'SetCreditLimit'].map(grant) },
          labels: { en: { Acme_Rule_Closed: 'The period is closed.' } },
        },
        // The server sends a rule's code, dotted; its resource is the code with `.` as `_`.
        (id) => customer(id, {}, { delete: 'outside-filter', 'action:set-credit-limit': 'Acme.Rule.Closed' }),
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
      // The dispatcher refuses them too, as a shortcut or the assistant reaches them.
      for (const id of ['details.delete', 'details.deactivate', 'details.clone', 'acme.customer.archive']) {
        expect(await invoke(id)).toEqual({ outcome: 'refused', reason: 'disabled' });
      }
      expect(calls('customers/delete')).toEqual([]);
    });

    it("leave out a record action and an entity action the declaration's visible hides for the record", async () => {
      await start({
        actions: [...DECLARATIONS, { name: 'deactivate', visible: () => false }, { name: 'archive', visible: (record) => (record as { code?: string }).code !== 'C-005' }],
      });
      const page = await openCustomer(5);

      const menu = await page.openActions();
      const groups = await menu.getGroups();
      expect(await Promise.all(groups.map((group) => group.getItemLabels()))).toEqual([['Clone'], ['Invite', 'Run now'], ['Delete']]);
      expect(await invoke('details.deactivate')).toEqual({ outcome: 'refused', reason: 'not-found' });
    });

    it("offer an action the declaration's visible judges only once the record arrives", async () => {
      const answers: ((value: unknown) => void)[] = [];
      await start({ actions: [...DECLARATIONS, { name: 'archive', visible: () => true }] }, () => new Promise((resolve) => answers.push(resolve)));
      await rig.router.navigateByUrl('/17/customers/5');
      await tmSettleUntil(() => answers.length === 1 && document.querySelector('tm-details-actions') !== null, 'the read is sent and the actions load');

      // While the record loads, an action with no visible waits disabled; one whose visible reads the record is not offered.
      expect(await invoke(SET_CREDIT_LIMIT)).toEqual({ outcome: 'refused', reason: 'disabled' });
      expect(await invoke('acme.customer.archive')).toEqual({ outcome: 'refused', reason: 'not-found' });

      answers[0]!(customer(5));
      await tmSettleUntil(() => TmTestActionsLayout.latest?.details.status() === 'ready', 'the customer lands');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
      const menu = await page.openActions();
      const labels = (await Promise.all((await menu.getGroups()).map((group) => group.getItemLabels()))).flat();
      expect(labels).toContain('Archive');
    });

    it("hold no place, before the actions' code loads, for a promoted action the declaration's visible judges", async () => {
      // Every deferred block holds its placeholder until a test renders it, so the actions' code never lands.
      await start({
        deferBlocks: DeferBlockBehavior.Manual,
        actions: [
          { name: 'set-credit-limit', button: true },
          { name: 'archive', button: true, visible: () => true },
        ],
      });
      await rig.router.navigateByUrl('/17/customers/5');
      await tmSettleUntil(() => document.querySelector('.tm-details__promoted') !== null, 'the places are held');

      expect(document.querySelector('tm-details-actions')).toBeNull();
      const held = [...document.querySelectorAll<HTMLButtonElement>('.tm-details__promoted')];
      expect(held.map((button) => [button.getAttribute('aria-label'), button.disabled])).toEqual([['Set credit limit', true]]);
    });

    it('disable every other record action while one write runs, and enable them once it ends', async () => {
      await start();
      const page = await openCustomer(5);
      const answers: ((value: unknown) => void)[] = [];
      rig.api.respond('customers/deactivate', () => new Promise((resolve) => answers.push(resolve)));

      await page.openActions();
      await manualChangeDetection(async () => {
        await clickRow('Deactivate');
        await tmSettleUntil(() => answers.length === 1 && actionsDisabled(), 'the write is sent with the page busy');
        expect(await invoke('details.delete')).toEqual({ outcome: 'refused', reason: 'disabled' });
        expect(await invoke(SET_CREDIT_LIMIT)).toEqual({ outcome: 'refused', reason: 'disabled' });
        expect(calls('customers/delete')).toEqual([]);

        answers[0]!(customer(5, { isActive: false }));
        await tmSettleUntil(() => TmTestActionsLayout.latest!.details.entity()?.['isActive'] === false && !actionsDisabled(), 'the read-back lands');
      });
    });

    it('disable Edit and every other record action from the invocation, while the code of the first run still loads', async () => {
      await start();
      const page = await openCustomer(5);
      rig.api.respond('customers/deactivate', customer(5, { isActive: false }));
      const load = ɵtmDetailsActionRunLoader.load;
      const release: (() => void)[] = [];
      ɵtmDetailsActionRunLoader.load = () => new Promise((resolve) => release.push(() => resolve(load())));
      try {
        await manualChangeDetection(async () => {
          const deactivated = invoke('details.deactivate');
          await tmSettleUntil(() => release.length === 1, "the run's code is asked for");
          expect(TmTestActionsLayout.latest!.details.busy()).toBe(true);
          expect(document.querySelector<HTMLButtonElement>('.tm-details__edit')!.disabled).toBe(true);
          for (const id of ['details.edit', 'details.delete', SET_CREDIT_LIMIT]) {
            expect(await invoke(id)).toEqual({ outcome: 'refused', reason: 'disabled' });
          }

          release[0]!();
          await tmSettleUntil(() => calls('customers/deactivate').length === 1 && !TmTestActionsLayout.latest!.details.busy(), 'the write ends');
          expect(await deactivated).toEqual({ outcome: 'done' });
        });
      } finally {
        ɵtmDetailsActionRunLoader.load = load;
      }
      expect(calls('customers/deactivate')).toHaveLength(1);
      expect(calls('customers/delete')).toEqual([]);
      expect(await page.getMode()).toBe('view');
      expect(await page.isEnabled('edit')).toBe(true);
    });

    it("free the page when the run's code cannot load, presenting the failure as the action's", async () => {
      await start();
      const page = await openCustomer(5);
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
      const load = ɵtmDetailsActionRunLoader.load;
      ɵtmDetailsActionRunLoader.load = () => Promise.reject(new Error('The chunk failed to load.'));
      try {
        expect((await invoke('details.deactivate')).outcome).toBe('failed');
      } finally {
        ɵtmDetailsActionRunLoader.load = load;
      }

      // The answer does not wait for the presenter's own chunk.
      await vi.waitFor(() => expect(present).toHaveBeenCalledWith(expect.objectContaining({ kind: 'offline' }), { kind: 'action', entity: 'acme.Customer' }));
      expect(TmTestActionsLayout.latest!.details.busy()).toBe(false);
      expect(calls('customers/deactivate')).toEqual([]);
      expect(await page.isEnabled('edit')).toBe(true);
      expect(await page.isEnabled('actions')).toBe(true);
    });

    it('refuse a destructive action whose question closes after another write has started', async () => {
      await start();
      await openCustomer(5);
      const answers: ((value: unknown) => void)[] = [];
      rig.api.respond('customers/deactivate', () => new Promise((resolve) => answers.push(resolve)));
      rig.api.respond('customers/delete', null);
      const deleted = invoke('details.delete');
      await confirmation();

      // The assistant starts a write while the question is open, and the user chooses Delete in the same task.
      const deactivated = invoke('details.deactivate');
      [...modals().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].find((candidate) => candidate.textContent?.trim() === 'Delete')!.click();
      await manualChangeDetection(async () => {
        await tmSettleUntil(() => answers.length === 1 && modals().length === 0, 'the question closes and the write is sent');
        expect(await deleted).toEqual({ outcome: 'refused', reason: 'disabled' });
        answers[0]!(customer(5, { isActive: false }));
        expect(await deactivated).toEqual({ outcome: 'done' });
      });

      expect(calls('customers/delete')).toEqual([]);
      expect(TestBed.inject(Router).url).toBe('/17/customers/5');
    });

    it("refuse another record action as busy while an action's dialog is open", async () => {
      await start();
      const page = await openCustomer(5);
      rig.api.respond('customers/deactivate', customer(5, { isActive: false }));

      await (await page.openActions()).clickItem('Invite');
      await tmSettleUntil(() => invite !== null, 'the declared dialog opens');
      // Only the assistant reaches the page while the dialog is open; its invocation waits for the dialog.
      expect(await invoke('details.deactivate')).toEqual({ outcome: 'refused', reason: 'busy' });
      expect(calls('customers/deactivate')).toEqual([]);

      invite!.close();
      await tmSettleUntil(() => modals().length === 0 && telemetry('tm.details.action').length === 1, 'the dialog closes');
      expect(telemetry('tm.details.action')).toEqual([{ action: 'acme.customer.invite', outcome: 'dismissed' }]);
      const deactivated = invoke('details.deactivate');
      await tmSettleUntil(() => TmTestActionsLayout.latest!.details.entity()?.['isActive'] === false, 'the read-back lands');
      expect(await deactivated).toEqual({ outcome: 'done' });
    });

    it("expose a sales invoice's actions: its promoted Close on the toolbar, Clone, Deactivate and Delete in the menu", async () => {
      const page = await openInvoice();

      const close = (await page.getActionButton('acme.sales-invoice.close'))!;
      expect([await close.getText(), await close.isDisabled()]).toEqual(['Close', false]);
      const menu = await page.openActions();
      const groups = await menu.getGroups();
      // The invoice is activatable, so Deactivate joins Clone in the record's group.
      expect(await Promise.all(groups.map((group) => group.getItemLabels()))).toEqual([['Clone', 'Deactivate'], ['Delete']]);
      expect(await menu.getDisabledReason('Clone')).toBeNull();
      expect(await menu.getDisabledReason('Delete')).toBeNull();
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

      await (await page.openActions()).clickItem('Delete');
      const confirm = await confirmation();
      expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual(['Delete this record?', `${title} will be deleted. This can't be undone.`]);
      expect(await confirm.getChoiceLabels()).toEqual(['Cancel', 'Delete']);

      await manualChangeDetection(async () => {
        // The question has closed, so nothing else on screen shows the work.
        const answer = await expectScrimAtOnce(rig, 'customers/delete', () => choose('Delete'));
        expect(calls('customers/delete').map((call) => call.body)).toEqual([{ ids: [5] }]);

        answer(null);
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

    it("says a delete answered by a gateway error may have gone through, with no Try again, and stays on the record", async () => {
      await start();
      const page = await openCustomer(5);
      rig.api.respond('customers/delete', () => {
        throw new TmApiError({ kind: 'server', status: 502, code: 'unexpected-response' });
      });

      await (await page.openActions()).clickItem('Delete');
      await (await confirmation()).choose('Delete');
      // The real presenter shows its dialog.
      const shown = (): string => document.querySelector('tm-modal-shell')?.textContent ?? '';
      await tmSettleUntil(() => shown().includes("We couldn't confirm this"), 'the error dialog opens');

      expect(shown()).toContain('Check whether it went through before you try again.');
      expect(shown()).not.toContain('Try again');
      expect(TestBed.inject(Router).url).toBe('/17/customers/5');
      expect(calls('customers/delete')).toHaveLength(1);
    });

    it("presents any other refusal as the action's failure, and stays on the record", async () => {
      await start();
      const page = await openCustomer(5);
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
      const refusal = inUse();
      rig.api.respond('customers/delete', () => {
        throw refusal;
      });

      await (await page.openActions()).clickItem('Delete');
      await (await confirmation()).choose('Delete');
      await tmSettleUntil(() => present.mock.calls.length === 1, 'the presenter shows the failure');

      expect(present).toHaveBeenCalledWith(refusal, { kind: 'action', entity: 'acme.Customer', mutation: true });
      expect(TestBed.inject(Router).url).toBe('/17/customers/5');
      expect(calls('customers/get')).toHaveLength(1);
      expect(telemetry('tm.details.action')).toEqual([{ action: 'details.delete', outcome: 'error' }]);
      expect(await page.isEnabled('actions')).toBe(true);
    });

    it("lists a failed delete in the page context's errors, with its trace id", async () => {
      await start();
      const page = await openCustomer(5);
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
      rig.api.respond('customers/delete', () => {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server-error', traceId: 'trace-8' });
      });

      await (await page.openActions()).clickItem('Delete');
      await (await confirmation()).choose('Delete');
      await tmSettleUntil(() => present.mock.calls.length === 1, 'the presenter shows the failure');

      // A support dump or an assistant reading the page sees the failed write, not a clean record.
      expect(TestBed.inject(TmPageContextHarness).current()?.errors).toEqual([
        expect.objectContaining({ source: 'request', code: 'server-error', traceId: 'trace-8' }),
      ]);
    });

    it("drops a failed action from the page context's errors once another record shows", async () => {
      await start();
      await openCustomer(5);
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
      rig.api.respond('customers/deactivate', () => {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server-error', traceId: 'trace-8' });
      });
      const contexts = TestBed.inject(TmPageContextHarness);
      expect((await invoke('details.deactivate')).outcome).toBe('failed');
      expect(contexts.current()?.errors).toEqual([expect.objectContaining({ traceId: 'trace-8' })]);

      // Customer 6's context carries nothing of customer 5's failure.
      await openCustomer(6);
      await tmSettleUntil(() => TmTestActionsLayout.latest?.details.entity()?.['id'] === 6, 'customer 6 shows');
      expect(contexts.current()?.errors).toEqual([]);
    });

    it("drops a failed action from the page context's errors once a write succeeds", async () => {
      await start();
      await openCustomer(5);
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
      const answers: (() => unknown)[] = [
        () => {
          throw new TmApiError({ kind: 'server', status: 500, code: 'server-error', traceId: 'trace-8' });
        },
        () => customer(5, { isActive: false }),
      ];
      rig.api.respond('customers/deactivate', () => answers.shift()!());
      const contexts = TestBed.inject(TmPageContextHarness);
      expect((await invoke('details.deactivate')).outcome).toBe('failed');
      expect(contexts.current()?.errors).toEqual([expect.objectContaining({ traceId: 'trace-8' })]);

      expect(await invoke('details.deactivate')).toEqual({ outcome: 'done' });
      expect(contexts.current()?.errors).toEqual([]);
    });

    it('offers Delete with descendants on a tree, asking about everything under the record', async () => {
      await start();
      rig.api.respond('centers/get', (call: TmFakeApiCall) => ({
        entities: [{ id: (call.body as { readonly id: number }).id, name: 'Head office', isActive: true, parentId: null }],
        related: {},
        extras: { permissions: [] },
      }));
      rig.api.respond('centers/delete-with-descendants', null);
      await rig.router.navigateByUrl(TestBed.inject(TmUrls).details('test.Center', 3));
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
      expect(await confirm.getChoiceLabels()).toEqual(['Cancel', 'Delete with descendants']);
      await confirm.choose('Delete with descendants');
      await tmSettleUntil(() => TestBed.inject(Router).url === TestBed.inject(TmUrls).search('test.Center'), 'the list replaces the page');

      expect(calls('centers/delete-with-descendants').map((call) => call.body)).toEqual([{ ids: [3] }]);
      expect(calls('centers/delete')).toEqual([]);
    });
  });

  describe('activate and deactivate', () => {
    it('deactivates under the overlay at once, takes the read-back as the record with no read, and offers Activate', async () => {
      await start();
      const page = await openCustomer(5);
      const stale = vi.spyOn(TestBed.inject(TmPageState), 'markStale');

      await page.openActions();
      await manualChangeDetection(async () => {
        // The menu has closed, so nothing else on screen shows the work.
        const answer = await expectScrimAtOnce(rig, 'customers/deactivate', () => clickRow('Deactivate'));
        answer(customer(5, { isActive: false }));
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

    it("changes nothing when the server's warning is declined, recording the answer", async () => {
      await start();
      const page = await openCustomer(5);
      rig.api.respond('customers/deactivate', () => {
        throw warning('Acme_Customer_HasOpenInvoices');
      });

      const deactivated = invoke('details.deactivate');
      await tmSettleUntil(() => modals().length === 1 && calls('customers/deactivate').length === 1, 'the warning asks');
      await choose('Cancel');

      expect(await deactivated).toEqual({ outcome: 'cancelled' });
      expect(calls('customers/deactivate')).toHaveLength(1);
      expect(calls('customers/get')).toHaveLength(1);
      expect(await page.getBadges()).toEqual(['Active']);
      expect(telemetry('tm.details.action')).toEqual([{ action: 'details.deactivate', outcome: 'declined' }]);
      expect(telemetry('tm.details.confirm')).toEqual([{ choice: 'cancel', warnings: '1' }]);
    });

    it('stays enabled over a refresh of the record, and reads again when its read-back lands over that read', async () => {
      const held: ((value: unknown) => void)[] = [];
      let hold = false;
      let active = true;
      await start({}, (id) => (hold ? new Promise((resolve) => held.push(resolve)) : customer(id, { isActive: active })));
      const page = await openCustomer(5);
      rig.api.respond('customers/deactivate', () => {
        active = false;
        return customer(5, { isActive: false });
      });

      await manualChangeDetection(async () => {
        hold = true;
        expect(await invoke('details.refresh')).toEqual({ outcome: 'done' });
        await tmSettleUntil(() => held.length === 1, 'the refresh reads');
        hold = false;
        // A read over the record on screen keeps its actions enabled.
        expect(await page.isEnabled('actions')).toBe(true);
        expect(await (await page.getActionButton(SET_CREDIT_LIMIT))!.isDisabled()).toBe(false);

        const deactivated = invoke('details.deactivate');
        await tmSettleUntil(() => calls('customers/get').length === 3 && TmTestActionsLayout.latest!.details.status() === 'ready', 'a newer read lands');
        expect(await deactivated).toEqual({ outcome: 'done' });
        // The refresh's read answers last, with the record as it was before the write.
        held[0]!(customer(5));
        await tmSettle();
      });
      expect(TmTestActionsLayout.latest!.details.entity()?.['isActive']).toBe(false);
      expect(await page.getBadges()).toEqual(['Inactive']);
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
    it("shows a promoted button busy in the click's frame and the scrim only after 200 ms, then takes the read-back", async () => {
      const page = await openInvoice();
      const answers: ((value: unknown) => void)[] = [];
      rig.api.respond('sales-invoices/close', () => new Promise((resolve) => answers.push(resolve)));

      await manualChangeDetection(async () => {
        const delay = tmHoldTimers(SCRIM_DELAY_MS);
        const button = document.querySelector<HTMLButtonElement>('[data-tm-action="acme.sales-invoice.close"]')!;
        button.click();
        // A frame callback asked for after the click runs after the render the click scheduled, before the paint.
        const frame = await new Promise<boolean>((resolve) => requestAnimationFrame(() => resolve(button.getAttribute('aria-busy') === 'true')));
        expect(frame).toBe(true);
        await tmSettleUntil(() => answers.length === 1 && blocked(), 'the action is sent with the page blocked');
        await delay.pass(SCRIM_DELAY_MS - 1);
        expect(scrim()).toBe(false);
        await delay.pass(1);
        expect(scrim()).toBe(true);

        answers[0]!(invoice({ name1: 'March retainer (closed)' }));
        await tmSettleUntil(() => TmTestActionsLayout.latest!.details.entity()?.['name1'] === 'March retainer (closed)', 'the read-back lands');
      });
      expect(calls('sales-invoices/close').map((call) => call.body)).toEqual([{ ids: [7], returnEntities: true, include: [] }]);
      expect(calls('sales-invoices/get')).toHaveLength(1);
      expect(await (await page.getActionButton('acme.sales-invoice.close'))!.isDisabled()).toBe(false);
    });

    it("keeps the page busy while a dialog's write runs, so the other record actions wait for it", async () => {
      await start();
      const page = await openCustomer(5);
      const answers: ((value: unknown) => void)[] = [];
      rig.api.respond('customers/invite', () => new Promise((resolve) => answers.push(resolve)));

      await (await page.openActions()).clickItem('Invite');
      await tmSettleUntil(() => invite !== null, 'the declared dialog opens');
      const ran = invite!.run({ message: 'Hi' });
      await tmSettleUntil(() => answers.length === 1 && actionsDisabled(), 'the write runs with the page busy');
      expect(await invoke('details.delete')).toEqual({ outcome: 'refused', reason: 'disabled' });

      answers[0]!({ invited: 1 });
      await ran;
      invite!.close();
      await tmSettleUntil(() => calls('customers/get').length === 2 && !actionsDisabled(), 'the record is read again and the page is idle');
    });

    beforeAll(async () => {
      // The dialogs' editors load once, before the first test waits on a modal.
      await import('@tellma/core/entity-editing' as string);
    });

    it('runs the promoted action in its generated dialog and takes the read-back as the record', async () => {
      await start();
      const page = await openCustomer(5);
      // The read-back names the user who changed the record, whom the display names then never ask for.
      const related = { 'core.User': [{ id: 7, name1: 'Bilal' }] };
      rig.api.respond('customers/set-credit-limit', { ...customer(5, { creditLimit: '250000' }), related });
      const remembered = vi.spyOn(rig.names, 'rememberRelated');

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
      expect(remembered.mock.calls).toEqual([[related]]);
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

      await (await page.openActions()).clickItem('Archive');
      const confirm = await confirmation();
      expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual(['Run “Archive” on this item?', "This can't be undone."]);
      expect(await confirm.getChoiceLabels()).toEqual(['Cancel', 'Archive']);

      await manualChangeDetection(async () => {
        const answer = await expectScrimAtOnce(rig, 'customers/archive', () => choose('Archive'));
        answer(null);
        await tmSettleUntil(() => calls('customers/get').length === 2, 'the record is read again');
      });
      expect(calls('customers/archive')[0]!.body).toEqual({ ids: [5] });
    });

    it('reads the record again over a commit whose result was lost, at once or from a dialog, and presents it with no retry', async () => {
      await start();
      const page = await openCustomer(5);
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
      const stale = vi.spyOn(TestBed.inject(TmPageState), 'markStale');
      const lost = new TmApiError({ kind: 'server', status: 500, code: 'committed-result-lost' });
      const fail = (): never => {
        throw lost;
      };
      rig.api.respond('customers/run-now', fail);
      rig.api.respond('customers/invite', fail);

      // --- At once ---
      await (await page.openActions()).clickItem('Run now');
      await tmSettleUntil(() => present.mock.calls.length === 1 && calls('customers/get').length === 2 && !actionsDisabled(), 'the failure shows over a new read');
      expect(present).toHaveBeenCalledWith(lost, { kind: 'action', entity: 'acme.Customer', mutation: true });
      expect(stale).toHaveBeenCalledWith({ tenantId: 17, entity: 'acme.Customer' });

      // --- From a dialog, which closes first ---
      await (await page.openActions()).clickItem('Invite');
      await tmSettleUntil(() => invite !== null, 'the declared dialog opens');
      expect(await invite!.run({ message: 'Hi' })).toBeNull();
      await tmSettleUntil(() => present.mock.calls.length === 2 && calls('customers/get').length === 3, 'the failure shows over a new read');
      expect(modals()).toEqual([]);
      expect(telemetry('tm.details.action').map((event) => event['outcome'])).toEqual(['error', 'error']);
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

    it("toasts no job for an action whose own result looks like a started job's, and reads the record again", async () => {
      await start();
      const page = await openCustomer(5);
      const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted');
      rig.api.respond('customers/invite', { jobId: 12, resourceId: 5 });

      await (await page.openActions()).clickItem('Invite');
      await tmSettleUntil(() => invite !== null, 'the declared dialog opens');
      expect(await invite!.run({ message: 'Hi' })).toEqual({ kind: 'own', result: { jobId: 12, resourceId: 5 } });
      await tmSettleUntil(() => telemetry('tm.details.action').length === 1 && calls('customers/get').length === 2, 'the action ends over a new read');

      expect(telemetry('tm.details.action').map((event) => event['outcome'])).toEqual(['ok']);
      expect(started).not.toHaveBeenCalled();
    });
  });

  describe('the shortcuts', () => {
    /**
     * Presses a key on the focused element, bubbling and cancelable as a real one is.
     *
     * @param init - The key.
     */
    function press(init: KeyboardEventInit): void {
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    }

    /**
     * Mod+S on this platform: Cmd on Apple's, Ctrl elsewhere.
     *
     * @returns The key.
     */
    function modS(): KeyboardEventInit {
      return { key: 's', code: 'KeyS', ...(tmIsApplePlatform() ? { metaKey: true } : { ctrlKey: true }) };
    }

    it('enter edit mode on F2 and save on Mod+S, which does nothing in view mode', async () => {
      await start();
      const page = await openCustomer(5);
      rig.api.respond('customers/save', () => customer(5, { name1: 'Renamed' }));

      press(modS());
      await tmSettle();
      expect(await page.getMode()).toBe('view');
      expect(calls('customers/save')).toEqual([]);

      press({ key: 'F2', code: 'F2' });
      await tmSettleUntil(() => TmTestActionsLayout.latest!.details.mode() === 'edit', 'F2 enters edit mode');
      TmTestActionsLayout.latest!.details.update((model) => ({ ...model, name1: 'Renamed' }));
      press(modS());
      await tmSettleUntil(() => TmTestActionsLayout.latest!.details.mode() === 'view', 'Mod+S saves');

      expect(calls('customers/save')).toHaveLength(1);
      expect(TmTestActionsLayout.latest!.details.entity()?.['name1']).toBe('Renamed');
    });
  });
});
