// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { Component, computed, type ElementRef, inject, Injector, type Provider, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type FieldTree, required, type SchemaPath, type SchemaPathTree } from '@angular/forms/signals';
import { manualChangeDetection } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { By, Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import type { RouterTestingHarness } from '@angular/router/testing';
import { TmApiError, type TmBlobDescriptor, type TmJsonObject, TmPageActions, TmPageContexts, ɵTmChunkRecovery, ɵtmReloadSafety } from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import { TmDetailsPageHarness, type TmFakeApiCall } from '@tellma/core-testing';
import { TmCardHarness, TmConfirmHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmLoadTestPage, tmSettle, tmSettleUntil, TmTestPage } from '../../src/routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../src/session/tm-session.testing.util';
import { injectTmDetails } from './tm-details-context';
import { TmDetailsController } from './tm-details-controller';
import { ɵtmDetailsDialogsLoader } from './tm-details-dialogs';
import { TmDetailsKit } from './tm-details-kit';
import { TM_DETAILS_RECORD } from './tm-details-record';

// The routed details host over the recorded customer model, with a layout
// that registers one field: the load, view → edit → cancel with no request,
// the Discard changes question, the held record under the bar on a refresh,
// a step and a stale return, the empty record while nothing is held, the
// quiet refresh, the permission reasons, the read failure's way out, a
// failed refresh in view and edit mode, a layout that fails to load (loaded
// again in place, or the document again after its module failed), an id
// no record can have, create and clone, Save waiting for the form's
// uploads, a picked file that still uploads or waits for a retry counting as
// an unsaved change, and a page left while Save runs.

/** A layout over the record: a name input it registers as its first field, and the server copy's name. */
@Component({
  selector: 'tm-test-details-layout',
  template: `
    <label>
      Name
      <input #name class="tm-test-layout__name" [readOnly]="details.mode() === 'view'" [value]="details.model()['name1'] ?? ''" (input)="write($event)" />
    </label>
    <p class="tm-test-layout__value">{{ details.entity()?.['name1'] ?? '' }}</p>
  `,
})
class TmTestDetailsLayout {
  /** Every instance, in creation order. */
  static readonly instances: TmTestDetailsLayout[] = [];

  /** The record. */
  readonly details = injectTmDetails<TmJsonObject>();

  /** The record's state behind it, whose uploads the test drives. */
  readonly record = inject(TM_DETAILS_RECORD);

  /** The name input. */
  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('name');

  /** Registers the name field. */
  constructor() {
    TmTestDetailsLayout.instances.push(this);
    this.details.registerField('Name1', {
      labelKey: 'Name',
      label: signal('Name'),
      editable: computed(() => this.details.mode() !== 'view'),
      focus: () => this.input().nativeElement.focus(),
    });
  }

  /**
   * Writes the typed name to the working copy.
   *
   * @param event - The input event.
   */
  protected write(event: Event): void {
    const name = (event.target as HTMLInputElement).value;
    this.details.update((model) => ({ ...model, name1: name }));
  }
}

/** A layout in the kit: a half card, an aside and a title extra. */
@Component({
  selector: 'tm-test-kit-layout',
  imports: [TmDetailsKit],
  template: `
    <tm-details-card width="half"><tm-field path="Code" /></tm-details-card>
    <tm-details-card width="half"><tm-field path="Name" /></tm-details-card>
    <tm-details-aside titleKey="Code"><p class="tm-test-layout__aside">Related</p></tm-details-aside>
    <ng-template tmDetailsTitleExtra><span class="tm-test-layout__extra">Draft</span></ng-template>
  `,
})
class TmTestKitLayout {}

/** A layout in the kit whose fields sit in a collapsed card and on a tab, which keeps its record for the test. */
@Component({
  selector: 'tm-test-dots-layout',
  imports: [TmDetailsKit],
  template: `
    <tm-details-card id="terms" titleKey="Code" collapsible collapsed><tm-field path="Code" /></tm-details-card>
    <tm-details-tabs>
      <tm-details-tab id="general" labelKey="Name">
        <ng-template tmDetailsTabContent><tm-field path="Name" /></ng-template>
      </tm-details-tab>
    </tm-details-tabs>
  `,
})
class TmTestDotsLayout {
  /** The latest instance. */
  static latest: TmTestDotsLayout | null = null;

  /** The record. */
  readonly details = injectTmDetails<TmJsonObject>();

  /** Keeps itself for the test. */
  constructor() {
    TmTestDotsLayout.latest = this;
  }
}

/** A layout of the users who created and last modified the record. */
@Component({
  selector: 'tm-test-audit-page-layout',
  imports: [TmDetailsKit],
  template: `
    <tm-details-card>
      <tm-field path="CreatedBy" readonly />
      <tm-field path="ModifiedBy" readonly />
    </tm-details-card>
  `,
})
class TmTestAuditPageLayout {}

/** A read the test answers when it chooses. */
interface TmPendingRead {
  /** The read's call. */
  readonly call: TmFakeApiCall;
  /** Answers it with a customer, or with the result given. */
  resolve(id: number, result?: TmJsonObject): void;
  /** Fails it. */
  reject(error: unknown): void;
}

/**
 * A customer as `customers/get` returns it.
 *
 * @param id - The customer's id.
 * @returns The result.
 */
function customer(id: number): TmJsonObject {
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
        contacts: [{ id: 100 + id, customerId: id, name: 'Huda' }],
      },
    ],
    related: {},
    extras: { permissions: [] },
  };
}

/**
 * A customer as `customers/save` returns it, renamed.
 *
 * @param id - The customer's id.
 * @param name - The saved name.
 * @returns The result.
 */
function saved(id: number, name: string): TmJsonObject {
  const result = customer(id);
  const [entity] = result['entities'] as TmJsonObject[];
  return { ...result, entities: [{ ...entity, name1: name }] };
}

/**
 * A model as the wire would carry it, without the nulls the working copy
 * holds for each member the client writes, which give every member a form field.
 *
 * @param model - The model.
 * @returns Its JSON, nulls dropped.
 */
function valued(model: TmJsonObject): unknown {
  return JSON.parse(JSON.stringify(model, (_key, value: unknown) => (value === null ? undefined : value)));
}

/**
 * A declaration's own rule: the currency, which is nullable, is required.
 *
 * @param p - The customer form's schema path tree.
 */
function currencyRule(p: SchemaPathTree<TmJsonObject>): void {
  required((p as unknown as Readonly<Record<string, SchemaPath<unknown>>>)['currencyId']!);
}

/** An offline failure, as the API client raises it. */
function offline(): never {
  throw new TmApiError({ kind: 'offline' });
}

/** The grant of a customer permission. */
function grant(action: string): { readonly resource: string; readonly action: string; readonly hasFilter: boolean; readonly hasDirectGrant: boolean } {
  return { resource: 'acme.Customer', action, hasFilter: false, hasDirectGrant: true };
}

describe('the details host', () => {
  let rig: TmEntityRig;
  let router: RouterTestingHarness;
  /** The reads waiting for an answer, when the test answers them itself. */
  let pending: TmPendingRead[];
  /** Whether reads wait for the test, rather than answering at once. */
  let hold: boolean;

  /**
   * Starts the app with the customer permissions given.
   *
   * @param actions - The customer actions granted.
   * @param declaration - More of the customer's declaration.
   * @param providers - Providers beside the app's, such as a test's own browser.
   * @param more - Securables granted beside the customer's.
   */
  async function start(
    actions: readonly string[] = ['Read', 'Save'],
    declaration: TmEntityRigOptions['customer'] = {},
    providers: readonly Provider[] = [],
    more: readonly ReturnType<typeof grant>[] = [],
  ): Promise<void> {
    rig = await tmEntityRig({ access: { securables: [...actions.map(grant), ...more] }, customer: declaration, providers });
    rig.api.respond('customers/get', (call: TmFakeApiCall) => {
      const id = (call.body as { readonly id: number }).id;
      if (!hold) {
        return customer(id);
      }
      return new Promise((resolve, reject) =>
        pending.push({ call, resolve: (answer, result) => resolve(result ?? customer(answer)), reject }),
      );
    });
    router = rig.router;
  }

  /** The reads of customers so far. */
  function reads(): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === 'customers/get');
  }

  /** Every request the page sent to the customers API so far. */
  function customerCalls(): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route.startsWith('customers/'));
  }

  /**
   * Navigates and waits for the details page's frame.
   *
   * @param url - The URL.
   * @returns The page's harness.
   */
  async function open(url: string): Promise<TmDetailsPageHarness> {
    await router.navigateByUrl(url);
    await tmSettleUntil(() => document.querySelector('.tm-details__title') !== null, 'the details frame renders');
    return TestbedHarnessEnvironment.loader(router.fixture).getHarness(TmDetailsPageHarness);
  }

  /**
   * Opens a customer and waits for it to land.
   *
   * @param id - The customer's id.
   * @returns The page's harness.
   */
  async function openCustomer(id: number): Promise<TmDetailsPageHarness> {
    const page = await open(`/17/customers/${id}`);
    await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the customer lands');
    return page;
  }

  /**
   * Waits for the band's error state.
   *
   * @param what - What the wait is for, named in its failure.
   */
  async function errorState(what: string): Promise<void> {
    await tmSettleUntil(() => document.querySelector('tm-error-state') !== null, what);
  }

  /**
   * The error state's button of a label.
   *
   * @param label - The button's label.
   * @returns The button.
   */
  function errorButton(label: string): HTMLButtonElement {
    return [...document.querySelectorAll<HTMLButtonElement>('tm-error-state button')].find((button) => button.textContent?.trim() === label)!;
  }

  /**
   * Opens a record whose read lands after its kit layout renders, empties
   * the card's field and the tab's, and reads the card's and the tab's
   * error state.
   *
   * @param url - The page's URL: a record's id, or a clone.
   * @returns Whether the card's dot shows, and the tab's name.
   */
  async function lateErrors(url: string): Promise<{ readonly card: boolean; readonly tab: string | null }> {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestDotsLayout));
    await start();
    hold = true;
    // The held read keeps the page unstable, so the harness must not wait for it.
    const page = await manualChangeDetection(() => open(url));
    await tmSettleUntil(() => TmTestDotsLayout.latest !== null && pending.length === 1, 'the layout renders before the read lands');
    pending[0]!.resolve(5);
    await tmSettleUntil(() => TmTestDotsLayout.latest!.details.model()['code'] !== undefined, 'the read lands');
    if (TmTestDotsLayout.latest!.details.mode() === 'view') {
      await page.click('edit');
    }
    await tmSettleUntil(() => document.querySelector('[data-tm-field="Name"] tm-form-field') !== null, 'the controls load');
    const form = TmTestDotsLayout.latest!.details.form as unknown as Readonly<Record<string, FieldTree<unknown>>>;
    for (const json of ['code', 'name1']) {
      form[json]!().value.set('');
      form[json]!().markAsTouched();
    }
    await tmSettle();
    const card = await TestbedHarnessEnvironment.loader(router.fixture).getHarness(TmCardHarness);
    return { card: await card.isInvalid(), tab: document.querySelector('.tm-details-tabs__name')?.textContent?.trim() ?? null };
  }

  /** What the page's polite status region says. */
  function live(): string {
    return document.querySelector('.tm-details__live')?.textContent?.trim() ?? '';
  }

  /** What the status strip's notice says, or `null` while it shows none. */
  function notice(): string | null {
    return document.querySelector('.tm-details__notice')?.textContent?.trim() ?? null;
  }

  /**
   * Waits for the question before changes are lost, and answers it, for a
   * test that settles the page itself.
   *
   * @param answer - The answer's label.
   */
  async function answerDiscard(answer: string): Promise<void> {
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question before changes are lost opens');
    await (await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmConfirmHarness)).choose(answer);
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') === null, 'the question closes');
  }

  /** The latest layout instance. */
  function latest(): TmTestDetailsLayout | undefined {
    return TmTestDetailsLayout.instances.at(-1);
  }

  /**
   * The title the page gives a customer.
   *
   * @param id - The customer's id.
   * @returns The display name.
   */
  function nameOf(id: number): string {
    const entity = (customer(id)['entities'] as TmJsonObject[])[0]!;
    return rig.names.of('acme.Customer', entity)();
  }

  beforeEach(() => {
    TmTestDetailsLayout.instances.length = 0;
    TmTestDotsLayout.latest = null;
    pending = [];
    hold = false;
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestDetailsLayout));
  });

  /** The viewport a test widened from, restored after it; `null` while none did. */
  let widened: readonly [number, number] | null = null;

  /** Widens the viewport past the large breakpoint, where New is on the toolbar rather than in the Actions menu. */
  async function widen(): Promise<void> {
    widened ??= [window.innerWidth, window.innerHeight];
    await browser.viewport(1280, 900);
  }

  afterEach(async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPage));
    if (widened !== null) {
      await browser.viewport(...widened);
      widened = null;
    }
  });

  it('loads the record with every extra and shows the crumb, its name, its badge and the layout over it', async () => {
    await start();
    const page = await openCustomer(5);

    expect(reads().map((call) => call.body)).toEqual([{ id: 5, include: ['permissions'] }]);
    expect(await page.getCrumb()).toBe('Customers');
    expect(await page.getTitle()).toBe(nameOf(5));
    expect(await page.getBadges()).toEqual(['Active']);
    expect(await page.getMode()).toBe('view');
    expect(await page.isEnabled('edit')).toBe(true);
    expect(document.querySelector('.tm-test-layout__value')?.textContent).toBe('Customer 5');
    expect(TestBed.inject(Title).getTitle()).toBe(`${nameOf(5)} · Acme`);
    expect(await page.isBusy()).toBe(false);
  });

  it('enters edit mode sending nothing, focuses the first field, and returns on Cancel sending nothing', async () => {
    await start();
    const page = await openCustomer(5);
    const before = customerCalls().length;

    await page.click('edit');
    await tmSettle();
    expect(await page.getMode()).toBe('edit');
    expect(document.activeElement).toBe(document.querySelector('.tm-test-layout__name'));
    expect(await page.getStatus()).toBe(`Editing ${nameOf(5)}`);
    expect(await page.getBadges()).toEqual(['Active']);

    await page.click('cancel');
    await tmSettle();
    expect(await page.getMode()).toBe('view');
    expect(await (await page.getButton('edit'))!.isFocused()).toBe(true);
    expect(customerCalls()).toHaveLength(before);
    expect(TmTestDetailsLayout.instances).toHaveLength(1);
  });

  it('asks before discarding changes: Keep editing stays, Discard changes resets to the server copy', async () => {
    await start();
    const page = await openCustomer(5);
    const root = TestbedHarnessEnvironment.documentRootLoader(router.fixture);
    await page.click('edit');
    latest()!.details.update((model) => ({ ...model, name1: 'Renamed' }));
    await tmSettle();
    expect(await page.getBadges()).toEqual(['Active', 'Unsaved changes']);

    await page.click('cancel');
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question opens');
    let confirm = await root.getHarness(TmConfirmHarness);
    expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual(['Discard changes?', 'Your changes to this record will be lost.']);
    expect(await confirm.getChoiceLabels()).toEqual(['Discard changes', 'Keep editing']);
    expect(await confirm.getFocusedChoiceLabel()).toBe('Keep editing');
    await confirm.choose('Keep editing');
    await tmSettle();
    expect([await page.getMode(), latest()!.details.dirty()]).toEqual(['edit', true]);

    await page.click('cancel');
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question opens');
    confirm = await root.getHarness(TmConfirmHarness);
    await confirm.choose('Discard changes');
    await tmSettle();
    expect(await page.getMode()).toBe('view');
    expect(latest()!.details.model()['name1']).toBe('Customer 5');
    expect(customerCalls().map((call) => call.route)).toEqual(['customers/get']);
  });

  it("keeps the edit and says that a reload is needed when Cancel's question stays lost online", async () => {
    const load = ɵtmDetailsDialogsLoader.load;
    onTestFinished(() => void (ɵtmDetailsDialogsLoader.load = load));
    ɵtmDetailsDialogsLoader.load = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
    await start();
    const page = await openCustomer(5);
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const describe = vi.spyOn(TestBed.inject(TmErrorPresenter), 'describe');
    await page.click('edit');
    latest()!.details.update((model) => ({ ...model, name1: 'Renamed' }));
    await tmSettle();

    // The toast alone, which says how to keep the changes: the browser is online, so nothing says it is not.
    await page.click('cancel');
    await tmSettleUntil(() => document.querySelector('.tm-toast') !== null, 'the toast says why');
    expect(document.querySelector('.tm-toast')!.textContent).toContain('This needs a reload, which could lose unsaved work. Save your changes');
    await tmSettle();
    expect(document.querySelector('.tm-error-dialog, [role="alertdialog"]')).toBeNull();
    expect(describe).not.toHaveBeenCalled();
    expect([await page.getMode(), latest()!.details.model()['name1']]).toEqual(['edit', 'Renamed']);
  });

  it("keeps the edit and says why when Cancel's question cannot load offline, and asks once it can", async () => {
    const load = ɵtmDetailsDialogsLoader.load;
    onTestFinished(() => void (ɵtmDetailsDialogsLoader.load = load));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onTestFinished(() => void vi.restoreAllMocks());
    ɵtmDetailsDialogsLoader.load = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
    await start();
    const page = await openCustomer(5);
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
    await page.click('edit');
    latest()!.details.update((model) => ({ ...model, name1: 'Renamed' }));
    await tmSettle();

    await page.click('cancel');
    await tmSettleUntil(() => present.mock.calls.length === 1, 'the presenter says why');
    expect(present.mock.calls[0]).toMatchObject([{ kind: 'offline' }, { kind: 'action' }]);
    expect([await page.getMode(), latest()!.details.model()['name1']]).toEqual(['edit', 'Renamed']);
    // The load's failure is no failed write: the page context lists none.
    expect(TestBed.inject(TmPageContexts).current()?.errors()).toEqual([]);

    ɵtmDetailsDialogsLoader.load = load;
    await page.click('cancel');
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question opens');
    const confirm = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmConfirmHarness);
    expect(await confirm.getTitle()).toBe('Discard changes?');
    await confirm.choose('Keep editing');
  });

  it('holds the record under the bar on Refresh, with Edit disabled, and keeps its layout when the read lands', async () => {
    await start();
    const page = await openCustomer(5);
    hold = true;

    await manualChangeDetection(async () => {
      await page.click('refresh');
      await tmSettleUntil(() => pending.length === 1, 'the refresh reads');
      expect(await page.isProgressShown()).toBe(true);
      expect(await page.isBusy()).toBe(true);
      expect(await page.isEnabled('edit')).toBe(false);
      expect(await page.getTitle()).toBe(nameOf(5));
      pending[0]!.resolve(5);
      await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the refresh lands');
    });

    expect(await page.isBusy()).toBe(false);
    expect(await page.isEnabled('edit')).toBe(true);
    expect(TmTestDetailsLayout.instances).toHaveLength(1);
  });

  it('holds the previous record on a step until the next one lands, then re-keys the layout', async () => {
    await start();
    const page = await openCustomer(5);
    hold = true;

    await manualChangeDetection(async () => {
      await router.navigateByUrl('/17/customers/6');
      await tmSettleUntil(() => pending.length === 1, 'the step reads');
      expect(await page.getTitle()).toBe(nameOf(5));
      expect(await page.isProgressShown()).toBe(true);
      expect(await page.isEnabled('edit')).toBe(false);
      expect(TmTestDetailsLayout.instances).toHaveLength(1);
      expect(latest()!.details.entity()?.['id']).toBe(5);

      pending[0]!.resolve(6);
      await tmSettleUntil(() => latest()?.details.entity()?.['id'] === 6, 'the step lands');
    });

    expect(await page.getTitle()).toBe(nameOf(6));
    expect(TmTestDetailsLayout.instances).toHaveLength(2);
    expect(await page.isEnabled('edit')).toBe(true);
  });

  it('holds the record on a stale return, aborting the step it returns from', async () => {
    await start();
    const page = await openCustomer(5);
    hold = true;

    await manualChangeDetection(async () => {
      await router.navigateByUrl('/17/customers/6');
      await tmSettleUntil(() => pending.length === 1, 'the step reads');
      await router.navigateByUrl('/17/customers/5');
      await tmSettleUntil(() => pending.length === 2, 'the return reads again');
      expect((pending[0]!.call.options as { readonly signal: AbortSignal }).signal.aborted).toBe(true);
      expect(await page.getTitle()).toBe(nameOf(5));
      expect(await page.isProgressShown()).toBe(true);
      expect(await page.isEnabled('edit')).toBe(false);

      pending[1]!.resolve(5);
      await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the return lands');
    });

    expect(TmTestDetailsLayout.instances).toHaveLength(1);
    expect(await page.isEnabled('edit')).toBe(true);
  });

  it('renders the layout over an empty record while loading with nothing held: busy, with no bar, a title skeleton, the band named Loading and Edit disabled', async () => {
    // From lg New is on the toolbar, so the Actions menu holds only the record's actions, which wait for the read.
    await widen();
    await start();
    hold = true;

    await manualChangeDetection(async () => {
      const page = await open('/17/customers/5');
      await tmSettleUntil(() => latest() !== undefined && pending.length === 1, 'the layout renders while the read runs');
      const details = latest()!.details;
      expect([details.status(), details.entity(), details.model()]).toEqual(['loading', undefined, {}]);
      expect(await page.isTitleLoading()).toBe(true);
      // The skeleton sits on the title's line, so the h1 is as tall as the title it waits for.
      const title = document.querySelector<HTMLElement>('.tm-details__title')!;
      const waiting = title.getBoundingClientRect().height;
      // A title drawn as its skeleton names nothing, so until the name lands the band, a region throughout, is named
      // "Loading" rather than pointing its label at the title.
      const band = document.querySelector<HTMLElement>('.tm-details__band')!;
      expect(band.hasAttribute('aria-labelledby')).toBe(false);
      expect(band.getAttribute('aria-label')).toBe('Loading');
      expect(await page.isProgressShown()).toBe(false);
      expect(await page.isBusy()).toBe(true);
      expect(await page.getStatus()).toBe('Loading');
      expect(await page.isEnabled('edit')).toBe(false);
      await tmSettleUntil(() => document.querySelector('.tm-details__create') !== null, 'New is on the toolbar');
      expect(await page.isEnabled('actions')).toBe(false);

      pending[0]!.resolve(5);
      await tmSettleUntil(() => details.status() === 'ready', 'the read lands');
      expect(await page.getTitle()).toBe(nameOf(5));
      expect(band.getAttribute('aria-labelledby')).toBe(title.id);
      expect(band.hasAttribute('aria-label')).toBe(false);
      expect(title.getBoundingClientRect().height).toBeCloseTo(waiting, 0);
      expect(await page.getStatus()).toBe('');
    });
    expect(TmTestDetailsLayout.instances).toHaveLength(1);
  });

  it('reads quietly when asked: no bar and no busy band', async () => {
    await start();
    const page = await openCustomer(5);
    hold = true;

    await manualChangeDetection(async () => {
      latest()!.details.refresh({ quiet: true });
      await tmSettleUntil(() => pending.length === 1, 'the quiet refresh reads');
      expect(await page.isProgressShown()).toBe(false);
      expect(await page.isBusy()).toBe(false);
      pending[0]!.resolve(5);
      await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the quiet refresh lands');
    });
    expect(reads()).toHaveLength(2);
  });

  describe('Edit during a quiet read', () => {
    /** What the presses answered. */
    let outcomes: () => unknown[];

    afterEach(() => vi.restoreAllMocks());

    /** The edits the telemetry counted. */
    const counted = (): number => rig.telemetry.recent().filter((item) => item.name === 'tm.details.edit').length;

    /**
     * Opens customer 5, starts a quiet read of it that waits for the test,
     * and presses Edit meanwhile, watching what the press answers.
     *
     * @returns The page's harness.
     */
    async function pressDuringQuietRead(): Promise<TmDetailsPageHarness> {
      await start();
      const page = await openCustomer(5);
      // The page's own scope runs its actions, so the spy watches every scope's.
      const { mock } = vi.spyOn(TmPageActions.prototype, 'invoke');
      outcomes = () => mock.settledResults.filter((result) => result.type === 'fulfilled').map((result) => result.value);
      hold = true;
      latest()!.details.refresh({ quiet: true });
      // One turn of the page at a time: a harness waits for the page to settle, which the held read keeps from it.
      await manualChangeDetection(async () => {
        await tmSettleUntil(() => pending.length === 1, 'the quiet refresh reads');
        expect(await page.isEnabled('edit')).toBe(true);
        await page.click('edit');
        await tmSettle();
        // The press is taken, and shows as running until the read lands.
        expect(await (await page.getButton('edit'))!.isPending()).toBe(true);
        expect(latest()!.details.mode()).toBe('view');
      });
      return page;
    }

    it('stays enabled, and a press edits the record the read brings', async () => {
      const page = await pressDuringQuietRead();
      const fresh = customer(5);
      pending[0]!.resolve(5, { ...fresh, entities: [{ ...(fresh['entities'] as TmJsonObject[])[0], name1: 'Renamed elsewhere' }] });
      await tmSettleUntil(() => latest()!.details.mode() === 'edit', 'the edit starts');
      expect(latest()!.details.model()['name1']).toBe('Renamed elsewhere');
      expect(latest()!.details.dirty()).toBe(false);
      expect(await page.getMode()).toBe('edit');
      expect(reads()).toHaveLength(2);
      expect([outcomes(), counted()]).toEqual([[{ outcome: 'done' }], 1]);
    });

    it('drops a press whose read fails, showing the failure and reporting no edit', async () => {
      await pressDuringQuietRead();
      pending[0]!.reject(new TmApiError({ kind: 'server', status: 500, code: 'internal' }));
      await errorState('the failure shows');
      expect(latest()!.details.mode()).toBe('view');
      expect([outcomes(), counted()]).toEqual([[{ outcome: 'cancelled' }], 0]);
    });

    it('drops a press that a write of another action overtakes, reporting no edit', async () => {
      await pressDuringQuietRead();
      const controller = rig.router.fixture.debugElement.query(By.css('tm-details-host')).injector.get(TmDetailsController);
      controller.ɵbusy.set(true);
      pending[0]!.resolve(5);
      await tmSettleUntil(() => outcomes().length === 1, 'the press ends');
      await tmSettle();
      expect([latest()!.details.mode(), outcomes(), counted()]).toEqual(['view', [{ outcome: 'cancelled' }], 0]);
      controller.ɵbusy.set(false);
    });

    it('drops a press the user leaves behind, reporting no edit, and the next page takes its own', async () => {
      await pressDuringQuietRead();
      hold = false;
      await router.navigateByUrl('/17');
      await tmSettle();
      expect([outcomes(), counted()]).toEqual([[{ outcome: 'cancelled' }], 0]);
      const page = await openCustomer(6);
      expect(await page.getMode()).toBe('view');
      await page.click('edit');
      expect(await page.getMode()).toBe('edit');
      expect(latest()!.details.entity()?.['id']).toBe(6);
    });
  });

  it('reads as background work only when the refresh asks, and the next read is the user’s again', async () => {
    await start();
    await openCustomer(5);

    latest()!.details.refresh({ quiet: true, background: true });
    await tmSettleUntil(() => reads().length === 2, 'the background refresh reads');
    await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the background refresh lands');
    latest()!.details.refresh({ quiet: true });
    await tmSettleUntil(() => reads().length === 3, 'the quiet refresh reads');

    expect(reads().map((call) => (call.options as { readonly background?: boolean }).background === true)).toEqual([false, true, false]);
  });

  it('disables Edit and New without the Save permission, saying why', async () => {
    await widen();
    await start(['Read']);
    const page = await openCustomer(5);
    const reason = rig.permissions.disabledReason('acme.Customer', 'save')();

    expect(reason).toMatch(/^Needs “.+”\. Ask your administrator to grant it\.$/);
    expect(await page.getDisabledReason('edit')).toBe(reason);
    expect(await page.getDisabledReason('create')).toBe(reason);
    expect(await page.isEnabled('edit')).toBe(false);

    await page.click('edit');
    await tmSettle();
    expect(await page.getMode()).toBe('view');
  });

  it('replaces the body with the error state on a missing record, with a way out to the list', async () => {
    await widen();
    await start();
    rig.api.respond('customers/get', () => {
      throw new TmApiError({ kind: 'not-found', status: 404, code: 'not-found' });
    });
    const page = await open('/17/customers/9');
    await tmSettleUntil(() => document.querySelector('tm-error-state a') !== null, 'the error state renders');

    expect(await (await page.getErrorState())!.getHeading()).not.toBe('');
    const link = (await page.getErrorLink())!;
    expect(await link.getText()).toBe('Customers');
    expect(await page.getTitle()).toBe('Customer');
    expect(await page.getCrumb()).toBe('Customers');
    expect(await page.isEnabled('create')).toBe(true);
    expect(document.querySelector('tm-test-details-layout')).toBeNull();

    await link.click();
    await tmSettle();
    expect(TestBed.inject(Router).url).toBe('/17/customers');
  });

  it('shows the bar in New’s click, before the router reaches the create page, and clears it there', async () => {
    await widen();
    await start();
    const page = await openCustomer(5);
    await tmSettleUntil(() => document.querySelector('a.tm-details__create') !== null, 'New is on the toolbar');

    await manualChangeDetection(async () => {
      // The click and its own change detection, in one turn: the router has not moved yet.
      document.querySelector<HTMLElement>('a.tm-details__create')!.click();
      router.fixture.detectChanges();
      expect(TestBed.inject(Router).url).toBe('/17/customers/5');
      expect(await page.isProgressShown()).toBe(true);
      expect(await page.getTitle()).toBe(nameOf(5));
    });

    await tmSettleUntil(() => latest()?.details.mode() === 'create', 'the create page renders');
    expect(TestBed.inject(Router).url).toBe('/17/customers/new');
    // The bar clears once the create page is there, after its least time on screen.
    await tmSettleUntil(() => document.querySelector('.tm-details__bar')?.classList.contains('tm-progress-bar--hidden') === true, 'the bar clears');
    const arrived = await TestbedHarnessEnvironment.loader(router.fixture).getHarness(TmDetailsPageHarness);
    expect(await arrived.isProgressShown()).toBe(false);
  });

  it('clears the bar from New’s click once a guard cancels the navigation, the record kept', async () => {
    await widen();
    await start();
    const page = await openCustomer(5);
    await tmSettleUntil(() => document.querySelector('a.tm-details__create') !== null, 'New is on the toolbar');
    // A guard on the record's route refuses to leave it, until the test ends.
    let route = TestBed.inject(Router).routerState.snapshot.root;
    while (route.firstChild !== null) {
      route = route.firstChild;
    }
    const config = route.routeConfig!;
    const guards = config.canDeactivate;
    config.canDeactivate = [() => false, ...(guards ?? [])];
    onTestFinished(() => {
      config.canDeactivate = guards;
    });

    await manualChangeDetection(async () => {
      document.querySelector<HTMLElement>('a.tm-details__create')!.click();
      router.fixture.detectChanges();
      expect(await page.isProgressShown()).toBe(true);
    });

    await tmSettleUntil(() => document.querySelector('.tm-details__bar')?.classList.contains('tm-progress-bar--hidden') === true, 'the bar clears');
    expect(TestBed.inject(Router).url).toBe('/17/customers/5');
    expect(await page.isProgressShown()).toBe(false);
    expect(await page.getTitle()).toBe(nameOf(5));
  });

  it('starts a new record from its defaults with no request, and leaves it on Cancel', async () => {
    await start();
    const page = await open('/17/customers/new');
    await tmSettleUntil(() => latest() !== undefined, 'the layout renders');

    expect(customerCalls()).toEqual([]);
    expect(await page.getTitle()).toBe('New customer');
    expect(await page.getMode()).toBe('edit');
    expect(await page.getBadges()).toEqual([]);
    expect(valued(latest()!.details.model())).toEqual({ contacts: [] });

    // The app opened another page before this one, so Cancel goes Back to it;
    // the history moves, which the testing router does not follow.
    await page.click('cancel');
    await tmSettle();
    expect(TestBed.inject(Location).path()).toBe('/17');
  });

  it('starts a clone from the stripped copy of the record it reads', async () => {
    await start();
    const page = await open('/17/customers/new?clone=5');
    await tmSettleUntil(() => latest()?.details.model()['name1'] !== undefined, 'the copy lands');

    expect(reads().map((call) => call.body)).toEqual([{ id: 5, include: ['permissions'] }]);
    expect(await page.getTitle()).toBe('New customer');
    const details = latest()!.details;
    expect([details.mode(), details.id(), details.dirty()]).toEqual(['create', null, false]);
    // The form tracks each child row by a symbol of its own, which the wire never carries.
    expect(valued(details.model())).toEqual({ code: 'C-005', name1: 'Customer 5', customerType: 'Retail', creditLimit: '0', contacts: [{ id: -1, name: 'Huda' }] });
  });

  it("saves a clone's child rows without a key to the parent, exactly as the body is sent", async () => {
    await start();
    const page = await open('/17/customers/new?clone=5');
    await tmSettleUntil(() => latest()?.details.model()['name1'] !== undefined, 'the copy lands');
    const details = latest()!.details;
    // A change of its own, so the copy is written as edited.
    details.update((model) => ({ ...model, customerType: 'Corporate' }));
    rig.api.respond('customers/save', () => saved(6, 'Customer 5'));

    await page.click('save');
    await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'customers/save'), 'the save writes');

    // The raw body, nulls included: a null for the contact's customerId is a value the server refuses.
    const body = JSON.stringify(rig.api.calls().find((call) => call.route === 'customers/save')!.body);
    expect(body).not.toContain('customerId');
    expect(JSON.parse(body)).toEqual(expect.objectContaining({ entities: [expect.objectContaining({ contacts: [{ id: -1, name: 'Huda', email: null }] })] }));
  });

  it("shows the card's and the tab's error state on a record opened at its id that lands after its layout renders", async () => {
    expect(await lateErrors('/17/customers/5')).toEqual({ card: true, tab: 'Name, has errors' });
  });

  it("shows the card's and the tab's error state on a clone whose copy lands after its layout renders", async () => {
    expect(await lateErrors('/17/customers/new?clone=5')).toEqual({ card: true, tab: 'Name, has errors' });
  });

  it("saves a new record's defaulted member exactly as the body is sent: left out while empty, sent once filled", async () => {
    await start();
    const page = await open('/17/customers/new');
    await tmSettleUntil(() => latest() !== undefined, 'the layout renders');
    const details = latest()!.details;
    details.update((model) => ({ ...model, code: 'C-009', name1: 'Customer 9', customerType: 'Retail', creditLimit: '0' }));
    rig.api.respond('customers/save', () => saved(9, 'Customer 9'));

    await page.click('save');
    await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'customers/save'), 'the save writes');

    // The raw body, nulls included: the rank is left for the server to fill, and every other empty member is sent as null.
    const [entity] = (JSON.parse(JSON.stringify(rig.api.calls().find((call) => call.route === 'customers/save')!.body)) as { entities: TmJsonObject[] }).entities;
    expect(Object.keys(entity!)).not.toContain('rank');
    expect(entity).toEqual(expect.objectContaining({ code: 'C-009', currencyId: null }));
  });

  it("sends a new record's defaulted member the user filled", async () => {
    await start();
    const page = await open('/17/customers/new');
    await tmSettleUntil(() => latest() !== undefined, 'the layout renders');
    latest()!.details.update((model) => ({ ...model, code: 'C-009', name1: 'Customer 9', customerType: 'Retail', creditLimit: '0', rank: 'A' }));
    rig.api.respond('customers/save', () => saved(9, 'Customer 9'));

    await page.click('save');
    await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'customers/save'), 'the save writes');

    const body = rig.api.calls().find((call) => call.route === 'customers/save')!.body as { entities: TmJsonObject[] };
    expect(body.entities[0]!['rank']).toBe('A');
  });

  it('keeps Save disabled while the copied record loads', async () => {
    await start();
    hold = true;

    await manualChangeDetection(async () => {
      const page = await open('/17/customers/new?clone=5');
      await tmSettleUntil(() => pending.length === 1, 'the copy reads');
      expect(await page.getMode()).toBe('edit');
      expect(await page.isEnabled('save')).toBe(false);

      pending[0]!.resolve(5);
      await tmSettleUntil(() => latest()?.details.model()['name1'] !== undefined, 'the copy lands');
      expect(await page.isEnabled('save')).toBe(true);
    });
  });

  it('shows the error state with its way out when the copied record is missing, never an empty new record', async () => {
    await start();
    rig.api.respond('customers/get', () => {
      throw new TmApiError({ kind: 'not-found', status: 404, code: 'not-found' });
    });
    const page = await open('/17/customers/new?clone=9');
    await errorState('the error state renders');

    expect(await (await page.getErrorLink())!.getText()).toBe('Customers');
    expect(document.querySelector('tm-test-details-layout')).toBeNull();
    expect(customerCalls().map((call) => call.route)).toEqual(['customers/get']);
  });

  it('shows the not-found state, never a new record, at an id no record of the key can have', async () => {
    await start();
    const page = await open('/17/customers/99999999999999999');
    await errorState('the error state renders');

    expect(await (await page.getErrorLink())!.getText()).toBe('Customers');
    expect(await page.getTitle()).toBe('Customer');
    expect(document.querySelector('tm-test-details-layout')).toBeNull();
    expect(customerCalls()).toEqual([]);
  });

  it('replaces the record with the error state when a refresh fails in view mode, and brings it back on Try again', async () => {
    await start();
    const page = await openCustomer(5);
    rig.api.respond('customers/get', offline);

    await page.click('refresh');
    await errorState('the error state renders');
    expect(document.querySelector('tm-test-details-layout')).toBeNull();

    rig.api.respond('customers/get', () => customer(5));
    errorButton('Try again').click();
    await tmSettleUntil(
      () => document.querySelector('tm-test-details-layout') !== null && latest()?.details.status() === 'ready',
      'the record lands again',
    );
    expect(await page.getErrorState()).toBeNull();
    expect(await page.getTitle()).toBe(nameOf(5));
  });

  it('keeps the edit when a refresh fails in edit mode, says so in the strip, and shows the saved record after Save', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    latest()!.details.update((model) => ({ ...model, name1: 'Renamed' }));
    rig.api.respond('customers/get', offline);

    latest()!.details.refresh();
    await tmSettleUntil(() => notice() !== null, 'the strip shows the failure');
    expect(notice()).toBe("This record couldn't be refreshed. Your changes are kept.");
    expect(await page.getErrorState()).toBeNull();
    expect([await page.getMode(), latest()!.details.model()['name1'], latest()!.details.status()]).toEqual(['edit', 'Renamed', 'ready']);

    rig.api.respond('customers/save', () => saved(5, 'Renamed'));
    await page.click('save');
    await tmSettleUntil(() => latest()?.details.mode() === 'view', 'the save lands');
    expect(await page.getErrorState()).toBeNull();
    expect(notice()).toBeNull();
    expect(document.querySelector('.tm-test-layout__value')?.textContent).toBe('Renamed');
  });

  it('gives a message a row of its own over the band only while it shows, so none covers the layout', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const box = (selector: string): DOMRect => document.querySelector(selector)!.getBoundingClientRect();
    /** How far the band starts below the header. */
    const room = (): number => Math.round(box('.tm-details__band').top - box('tm-page-header').bottom);
    expect(room()).toBe(0);

    rig.api.respond('customers/get', offline);
    latest()!.details.refresh();
    await tmSettleUntil(() => notice() !== null, 'the strip shows the failure');
    expect(room()).toBe(Math.round(box('.tm-details__strip').height));
    expect(room()).toBeGreaterThan(0);

    await page.click('cancel');
    await tmSettle();
    expect(room()).toBe(0);
  });

  it('labels Cancel where Edit is labelled, and draws its icon alone below sm', async () => {
    await start();
    await widen();
    const page = await openCustomer(5);
    await page.click('edit');
    const cancel = (): HTMLElement => document.querySelector<HTMLElement>('.tm-details__cancel')!;
    // Between sm and xl, where New and the promoted actions are icons alone.
    for (const [width, label] of [
      [1280, 'Cancel'],
      [700, 'Cancel'],
      [412, ''],
    ] as const) {
      await browser.viewport(width, 900);
      await tmSettleUntil(() => cancel().textContent!.trim() === label, `Cancel's label at ${width} px`);
      expect(cancel().getAttribute('aria-label')).toBe(label === '' ? 'Cancel' : null);
    }
  });

  it('keeps the server copy after Cancel when a refresh failed in edit mode', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    rig.api.respond('customers/get', offline);
    latest()!.details.refresh();
    await tmSettleUntil(() => notice() !== null, 'the strip shows the failure');

    await page.click('cancel');
    await tmSettle();
    expect(await page.getMode()).toBe('view');
    expect(await page.getErrorState()).toBeNull();
    expect(notice()).toBeNull();
    expect(document.querySelector('.tm-test-layout__value')?.textContent).toBe('Customer 5');
  });

  it('shows the error state when the layout fails to load, and loads it on Try again', async () => {
    await start();
    tmLoadTestPage.mockImplementation(() => Promise.reject(new Error('The chunk failed to load.')));
    const page = await open('/17/customers/5');
    await errorState('the error state renders');
    expect(document.querySelector('tm-test-details-layout')).toBeNull();
    expect(await page.getErrorLink()).toBeNull();

    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestDetailsLayout));
    errorButton('Try again').click();
    await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the layout loads');
    expect(await page.getErrorState()).toBeNull();
    expect(await page.getTitle()).toBe(nameOf(5));
  });

  it("hands the layout's lost module to the recovery reload, then loads the document again on Try again, importing and reading nothing more, and not on a background refresh", async () => {
    const browserPage = new TmFakeSessionHost();
    await start(undefined, undefined, [tmFakeSessionHostProvider(browserPage)]);
    // The test providers' recovery declines; the spy records what it was asked.
    const reload = vi.spyOn(TestBed.inject(ɵTmChunkRecovery), 'reload');
    const lost = new TypeError('Failed to fetch dynamically imported module');
    tmLoadTestPage.mockImplementation(() => Promise.reject(lost));
    await open('/17/customers/5');
    await errorState('the error state renders');
    await tmSettleUntil(() => reload.mock.calls.length > 0, 'the recovery is asked');
    expect(reload).toHaveBeenCalledExactlyOnceWith(lost, 'lazy');
    // A module that did not come is the connection's doing, and no fault to report.
    expect(document.querySelector('tm-error-state')!.textContent).toContain("You're offline");
    expect(rig.telemetry.errors()).toEqual([]);
    const loads = tmLoadTestPage.mock.calls.length;
    const read = reads().length;

    // A refresh the user did not ask for never loads the document again.
    rig.router.fixture.debugElement.query(By.css('tm-details-host')).injector.get(TmDetailsController).refresh({ background: true });
    await tmSettle();
    expect(browserPage.reloads).toBe(0);

    errorButton('Try again').click();
    await tmSettle();
    expect(browserPage.reloads).toBe(1);
    expect([tmLoadTestPage.mock.calls.length, reads().length]).toEqual([loads, read]);
    expect(document.querySelector('tm-error-state')).not.toBeNull();
  });

  it("keeps the error state on Try again after the layout's module failed to load while the browser is offline", async () => {
    const browserPage = new TmFakeSessionHost();
    await start(undefined, undefined, [tmFakeSessionHostProvider(browserPage)]);
    tmLoadTestPage.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    await open('/17/customers/5');
    await errorState('the error state renders');
    const loads = tmLoadTestPage.mock.calls.length;

    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      errorButton('Try again').click();
      await tmSettle();
    } finally {
      offline.mockRestore();
    }
    expect([browserPage.reloads, tmLoadTestPage.mock.calls.length]).toEqual([0, loads]);
    expect(document.querySelector('tm-error-state')).not.toBeNull();
  });

  it("renders a kit layout's cards as the band's grid items, its aside in a labelled column and its title extra after the badges", async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestKitLayout));
    await start();
    await open('/17/customers/5');
    await tmSettleUntil(() => document.querySelector('.tm-details__aside .tm-test-layout__aside') !== null, 'the aside renders');

    const layout = document.querySelector<HTMLElement>('.tm-details__cards > tm-test-kit-layout')!;
    const aside = document.querySelector<HTMLElement>('aside.tm-details__aside')!;
    expect(getComputedStyle(layout).display).toBe('contents');
    expect(document.querySelectorAll('.tm-details__cards > tm-test-kit-layout > .tm-details-card--half')).toHaveLength(2);
    expect(document.querySelector('.tm-details__columns')!.classList).toContain('tm-details__columns--aside');
    expect(aside.getAttribute('aria-label')).toBe('Code');
    expect(document.querySelector('tm-test-kit-layout .tm-test-layout__aside')).toBeNull();
    expect(document.querySelector('[tmpagetitleextra] .tm-test-layout__extra, .tm-details__badge .tm-test-layout__extra')).not.toBeNull();
  });

  it("applies the declaration's own rules, which load with the layout, after the platform's: the layout renders once both are in hand", async () => {
    let answer!: (rules: { readonly default: typeof currencyRule }) => void;
    await start(undefined, { validate: () => new Promise((resolve) => (answer = resolve as never)) });
    await open('/17/customers/5');
    await tmSettle();
    expect(latest()).toBeUndefined();

    answer({ default: currencyRule });
    await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the layout renders');
    const form = latest()!.details.form as unknown as Readonly<Record<string, FieldTree<unknown>>>;
    // The currency is nullable, so only the declaration's rule requires it; the code keeps the platform's.
    expect(form['currencyId']!().errors().map((error) => error.kind)).toEqual(['required']);
    expect(form['code']!().errors()).toEqual([]);
  });

  it("shows the error state when the declaration's rules fail to load, and loads both on Try again", async () => {
    let fail = true;
    await start(undefined, {
      validate: () => (fail ? Promise.reject(new Error('The chunk failed to load.')) : Promise.resolve({ default: currencyRule as never })),
    });
    await open('/17/customers/5');
    await errorState('the error state renders');
    expect(document.querySelector('tm-test-details-layout')).toBeNull();

    fail = false;
    errorButton('Try again').click();
    await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the layout loads');
    const form = latest()!.details.form as unknown as Readonly<Record<string, FieldTree<unknown>>>;
    expect(form['currencyId']!().errors().map((error) => error.kind)).toEqual(['required']);
  });

  it.each([
    ['nothing', undefined],
    ['a module with no default export', {}],
    ['a default export that is no rules function', { default: { currencyId: 'required' } }],
  ])("shows the error state when the declaration's rules loader resolves with %s, and loads both on Try again", async (_, answer) => {
    let empty = true;
    const validate = vi.fn(() => Promise.resolve((empty ? answer : { default: currencyRule }) as never));
    await start(undefined, { validate });
    const layouts = tmLoadTestPage.mock.calls.length;
    const page = await open('/17/customers/5');
    await errorState('the error state renders');
    expect(document.querySelector('tm-test-details-layout')).toBeNull();
    expect([validate.mock.calls.length, tmLoadTestPage.mock.calls.length - layouts]).toEqual([1, 1]);
    // The fault is the app's, not the connection's: the page says so, and telemetry hears of it.
    expect(document.querySelector('tm-error-state')!.textContent).toContain('Something went wrong');
    expect(rig.telemetry.errors()).toEqual([expect.objectContaining({ message: 'No rules loaded.' })]);

    // Still without rules, Try again loads both and shows the error state again.
    errorButton('Try again').click();
    await tmSettleUntil(() => validate.mock.calls.length === 2, 'the rules load again');
    await tmSettle();
    await errorState('the error state renders again');
    expect(document.querySelector('tm-test-details-layout')).toBeNull();
    expect(tmLoadTestPage.mock.calls.length - layouts).toBe(2);

    empty = false;
    errorButton('Try again').click();
    await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the layout loads');
    expect(await page.getErrorState()).toBeNull();
    const form = latest()!.details.form as unknown as Readonly<Record<string, FieldTree<unknown>>>;
    expect(form['currencyId']!().errors().map((error) => error.kind)).toEqual(['required']);
  });

  it("saves no new record whose declaration's rules did not load, and offers Save once they have", async () => {
    let empty = true;
    await start(undefined, { validate: () => Promise.resolve((empty ? {} : { default: currencyRule }) as never) });
    await open('/17/customers/new');
    await errorState('the error state renders');
    const save = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('.tm-details__save');
    const controller = router.fixture.debugElement.query(By.css('tm-details-host')).injector.get(TmDetailsController);
    expect(document.querySelector('tm-test-details-layout')).toBeNull();
    expect(save()?.disabled ?? true).toBe(true);
    expect(await controller.save()).toBe(false);
    expect(rig.api.calls().some((call) => call.route === 'customers/save')).toBe(false);

    empty = false;
    errorButton('Try again').click();
    await tmSettleUntil(() => latest()?.details.status() === 'ready', 'the layout loads');
    await tmSettleUntil(() => save()?.disabled === false, 'Save is offered');
    const form = latest()!.details.form as unknown as Readonly<Record<string, FieldTree<unknown>>>;
    expect(form['currencyId']!().errors().map((error) => error.kind)).toEqual(['required']);
  });

  it.each([
    ['the first load', false],
    ['Try again', true],
  ])("saves no clone while the declaration's rules are on their way, at %s, and keeps its edits for the Save they allow", async (_, retried) => {
    let answer!: (rules: unknown) => void;
    await start(undefined, { validate: () => new Promise((resolve) => (answer = resolve as never)) });
    const page = await open('/17/customers/new?clone=5');
    const controller = router.fixture.debugElement.query(By.css('tm-details-host')).injector.get(TmDetailsController);
    await tmSettleUntil(() => controller.record()?.landed() === true, 'the copy lands');
    controller.update((model) => ({ ...(model as TmJsonObject), name1: 'Typed' }));
    if (retried) {
      answer({});
      await errorState('the error state renders');
      errorButton('Try again').click();
      await tmSettleUntil(() => document.querySelector('tm-error-state') === null, 'the load runs again');
    }
    const saves = (): unknown[] => rig.api.calls().filter((call) => call.route === 'customers/save');
    rig.api.respond('customers/save', () => saved(6, 'Typed'));

    // --- The copy is on screen and could be written, but its rules are not in: every way to save is off ---
    await tmSettleUntil(() => controller.status() === 'ready', 'the record rests');
    expect(document.querySelector('tm-test-details-layout')).toBeNull();
    expect(await page.isEnabled('save')).toBe(false);
    const { outcome } = await TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
    expect(outcome).not.toBe('done');
    expect(await controller.save()).toBe(false);
    await tmSettle();
    expect(saves()).toEqual([]);

    // --- The rules land: the edit stands, a value they refuse is not written, and one they take is ---
    answer({ default: currencyRule });
    await tmSettleUntil(() => latest() !== undefined, 'the layout renders');
    expect([latest()!.details.model()['name1'], latest()!.details.dirty(), await page.isEnabled('save')]).toEqual(['Typed', true, true]);
    expect(await controller.save()).toBe(false);
    expect(saves()).toEqual([]);
    latest()!.details.update((model) => ({ ...model, currencyId: 1 }));
    await tmSettle();
    await page.click('save');
    await tmSettleUntil(() => saves().length === 1, 'the save writes');
    expect(saves()).toEqual([expect.objectContaining({ body: expect.objectContaining({ entities: [expect.objectContaining({ name1: 'Typed', currencyId: 1 })] }) })]);
  });

  it("waits for the form's uploads before Save writes, and writes once they settle", async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    latest()!.details.update((model) => ({ ...model, name1: 'Renamed' }));
    rig.api.respond('customers/save', () => saved(5, 'Renamed'));
    let finish!: (blob: TmBlobDescriptor) => void;
    const blob = { id: 88, kind: 'customer-image', fileName: 'logo.png', contentType: 'image/png', size: '512' } as unknown as TmBlobDescriptor;

    await manualChangeDetection(async () => {
      // An image still uploading holds Save: nothing is written while it runs.
      void latest()!.record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>((resolve) => (finish = resolve)));
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettle();
      expect(rig.api.calls().some((call) => call.route === 'customers/save')).toBe(false);
      expect(latest()!.details.mode()).toBe('edit');

      // Once it settles, Save goes on with the write.
      finish(blob);
      expect(await invoked).toEqual({ outcome: 'done' });
    });
    expect(rig.api.calls().filter((call) => call.route === 'customers/save')).toHaveLength(1);
    expect(latest()!.details.mode()).toBe('view');
  });

  it("waits in a clean edit for an upload in flight, then writes the file it staged", async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const layout = latest()!;
    rig.api.respond('customers/save', () => saved(5, 'Acme'));
    let finish!: (blob: TmBlobDescriptor) => void;
    const blob = { id: 88, kind: 'customer-image', fileName: 'logo.png', contentType: 'image/png', size: '512' } as unknown as TmBlobDescriptor;

    await manualChangeDetection(async () => {
      // The pick is the edit's only change, and it has not arrived yet: Save neither leaves nor writes.
      const run = layout.record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>((resolve) => (finish = resolve)));
      // As the image's editor does, the staged id becomes the field's value.
      void run.then((staged) => layout.details.update((model) => ({ ...model, imageId: staged.id })));
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettle();
      expect(layout.details.mode()).toBe('edit');
      expect(rig.api.calls().some((call) => call.route === 'customers/save')).toBe(false);

      finish(blob);
      expect(await invoked).toEqual({ outcome: 'done' });
    });
    const writes = rig.api.calls().filter((call) => call.route === 'customers/save');
    expect(writes).toHaveLength(1);
    expect(JSON.stringify(writes[0]!.body)).toContain('"imageId":88');
  });

  it('discards an upload in flight on Cancel: its late result writes nothing, and the next Save waits on nothing', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const layout = latest()!;
    const record = layout.record;
    let finish!: (blob: TmBlobDescriptor) => void;
    let aborted = false;
    let wrote = false;
    const blob = { id: 88, kind: 'customer-image', fileName: 'logo.png', contentType: 'image/png', size: '512' } as unknown as TmBlobDescriptor;

    await manualChangeDetection(async () => {
      const run = record.uploads.start('imageId', (signal) => {
        signal.addEventListener('abort', () => (aborted = true));
        return new Promise<TmBlobDescriptor>((resolve) => (finish = resolve));
      });
      // As the image's editor does, a result would become the field's value.
      const settled = run.then(
        () => (wrote = true),
        (error: unknown) => error,
      );

      // --- Cancel aborts the upload; its result, arriving after, is ignored ---
      await page.click('cancel');
      await answerDiscard('Discard changes');
      await tmSettle();
      expect(layout.details.mode()).toBe('view');
      expect(aborted).toBe(true);
      expect(record.uploads.running().size).toBe(0);
      finish(blob);
      expect(await settled).toMatchObject({ name: 'AbortError' });
    });
    expect(wrote).toBe(false);
    expect(record.uploads.staged('imageId')).toBeUndefined();
    expect(record.model()).toBe(record.entity());

    // --- The next edit's Save writes at once: nothing the cancelled edit started holds it ---
    await page.click('edit');
    layout.details.update((model) => ({ ...model, name1: 'Renamed' }));
    rig.api.respond('customers/save', () => saved(5, 'Renamed'));
    expect(await TestBed.inject(TmPageActions).invoke('details.save', {}, 'user')).toEqual({ outcome: 'done' });
    expect(rig.api.calls().filter((call) => call.route === 'customers/save')).toHaveLength(1);
    expect(layout.details.mode()).toBe('view');
  });

  it('writes nothing when the upload a dirty edit waited for fails, and holds Save until the file is tried again', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const layout = latest()!;
    layout.details.update((model) => ({ ...model, name1: 'Renamed' }));
    rig.api.respond('customers/save', () => saved(5, 'Renamed'));
    let fail!: (error: unknown) => void;

    await manualChangeDetection(async () => {
      const run = layout.record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>((_, reject) => (fail = reject)));
      void run.catch(() => undefined);
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettle();
      fail(new TmApiError({ kind: 'server', status: 500 }));
      expect(await invoked).toEqual({ outcome: 'cancelled' });
      await tmSettle();
    });
    // The edit stays, so the field keeps its failure in view, and the page says why nothing was saved.
    expect(rig.api.calls().some((call) => call.route === 'customers/save')).toBe(false);
    expect(layout.details.mode()).toBe('edit');
    expect([...layout.record.uploads.failed()]).toEqual(['imageId']);
    expect(live()).toBe("Nothing was saved: a file didn't upload.");

    // --- While the file stays failed, Save refuses at once ---
    expect(await TestBed.inject(TmPageActions).invoke('details.save', {}, 'user')).toEqual({ outcome: 'cancelled' });
    expect(rig.api.calls().some((call) => call.route === 'customers/save')).toBe(false);

    // --- Once the file uploads again, Save writes it ---
    const blob = { id: 88, kind: 'customer-image', fileName: 'logo.png', contentType: 'image/png', size: '512' } as unknown as TmBlobDescriptor;
    await layout.record.uploads.start('imageId', () => Promise.resolve(blob)).then((staged) => layout.details.update((model) => ({ ...model, imageId: staged.id })));
    expect(await TestBed.inject(TmPageActions).invoke('details.save', {}, 'user')).toEqual({ outcome: 'done' });
    const writes = rig.api.calls().filter((call) => call.route === 'customers/save');
    expect(writes).toHaveLength(1);
    expect(JSON.stringify(writes[0]!.body)).toContain('"imageId":88');
  });

  it('keeps a clean edit when the upload it waited for is refused, though its editor dismissed the refusal', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const layout = latest()!;
    let refuse!: (error: unknown) => void;

    await manualChangeDetection(async () => {
      const run = layout.record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>((_, reject) => (refuse = reject)));
      // As the image's editor does with a refusal: it shows the reason, and the field keeps its value.
      void run.catch(() => layout.record.uploads.dismiss('imageId'));
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettle();
      refuse(new TmApiError({ kind: 'validation', status: 415, code: 'blob-rejected', problem: { code: 'blob-rejected', status: 415, instance: 'trace-1', title: 'Refused' } }));
      expect(await invoked).toEqual({ outcome: 'cancelled' });
    });
    expect(layout.details.mode()).toBe('edit');
    expect(layout.record.uploads.failed().size).toBe(0);
    expect(rig.api.calls().some((call) => call.route === 'customers/save')).toBe(false);

    // The refusal was shown; the next Save of the clean edit goes back to view mode.
    expect(await TestBed.inject(TmPageActions).invoke('details.save', {}, 'user')).toEqual({ outcome: 'done' });
    expect(layout.details.mode()).toBe('view');
  });

  it('writes nothing in create mode when an upload fails', async () => {
    await start();
    await open('/17/customers/new');
    await tmSettleUntil(() => latest() !== undefined, 'the layout renders');
    const layout = latest()!;
    layout.details.update((model) => ({ ...model, name1: 'New one' }));
    let fail!: (error: unknown) => void;

    await manualChangeDetection(async () => {
      void layout.record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>((_, reject) => (fail = reject))).catch(() => undefined);
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettle();
      fail(new TmApiError({ kind: 'offline', status: 0 }));
      expect(await invoked).toEqual({ outcome: 'cancelled' });
    });
    expect(rig.api.calls().some((call) => call.route === 'customers/save')).toBe(false);
    expect(layout.details.mode()).toBe('create');
    expect(TestBed.inject(Router).url).toBe('/17/customers/new');
  });

  it('aborts an upload started while the write runs, so nothing it returns reaches the saved record', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const layout = latest()!;
    const record = layout.record;
    layout.details.update((model) => ({ ...model, name1: 'Renamed' }));
    let answer!: (result: TmJsonObject) => void;
    rig.api.respond('customers/save', () => new Promise<TmJsonObject>((resolve) => (answer = resolve as never)));
    let finish!: (blob: TmBlobDescriptor) => void;
    let wrote = false;
    const blob = { id: 88, kind: 'customer-image', fileName: 'logo.png', contentType: 'image/png', size: '512' } as unknown as TmBlobDescriptor;

    await manualChangeDetection(async () => {
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'customers/save'), 'the save writes');
      // A pick while the write runs: as the image's editor does, its result would become the field's value.
      const settled = record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>((resolve) => (finish = resolve))).then(
        () => (wrote = true),
        (error: unknown) => error,
      );
      answer(saved(5, 'Renamed'));
      expect(await invoked).toEqual({ outcome: 'done' });
      expect(record.uploads.running().size).toBe(0);
      finish(blob);
      expect(await settled).toMatchObject({ name: 'AbortError' });
    });
    expect(wrote).toBe(false);
    expect(layout.details.mode()).toBe('view');
    expect(record.model()).toBe(record.entity());
    expect(record.uploads.staged('imageId')).toBeUndefined();
  });

  it('refuses a cancel() while Save waits for an upload in create mode, and Save then writes once', async () => {
    await start();
    await open('/17/customers/new');
    await tmSettleUntil(() => latest() !== undefined, 'the layout renders');
    const layout = latest()!;
    layout.details.update((model) => ({ ...model, code: 'C-006', name1: 'New one', customerType: 'Retail', creditLimit: '0' }));
    rig.api.respond('customers/save', () => saved(6, 'New one'));
    let finish!: (blob: TmBlobDescriptor) => void;
    const blob = { id: 88, kind: 'customer-image', fileName: 'logo.png', contentType: 'image/png', size: '512' } as unknown as TmBlobDescriptor;

    await manualChangeDetection(async () => {
      void layout.record.uploads
        .start('imageId', () => new Promise<TmBlobDescriptor>((resolve) => (finish = resolve)))
        .then((staged) => layout.details.update((model) => ({ ...model, imageId: staged.id })));
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettle();

      // A hatch's cancel() while Save waits changes nothing: the page stays, and the upload runs on.
      expect(await layout.details.cancel()).toBe(false);
      expect(layout.details.mode()).toBe('create');
      expect(TestBed.inject(Router).url).toBe('/17/customers/new');
      expect([...layout.record.uploads.running()]).toEqual(['imageId']);

      finish(blob);
      expect(await invoked).toEqual({ outcome: 'done' });
    });
    const writes = rig.api.calls().filter((call) => call.route === 'customers/save');
    expect(writes).toHaveLength(1);
    expect(JSON.stringify(writes[0]!.body)).toContain('"imageId":88');
  });

  it('aborts an upload in flight when Cancel leaves a new record, writing nothing', async () => {
    await start();
    const page = await open('/17/customers/new');
    await tmSettleUntil(() => latest() !== undefined, 'the layout renders');
    const record = latest()!.record;
    let aborted = false;

    await manualChangeDetection(async () => {
      void record.uploads
        .start('imageId', (signal) => {
          signal.addEventListener('abort', () => (aborted = true));
          return new Promise<TmBlobDescriptor>(() => undefined);
        })
        .catch(() => undefined);
      await page.click('cancel');
      await answerDiscard('Discard changes');
      await tmSettle();
    });
    expect(aborted).toBe(true);
    expect(record.uploads.running().size).toBe(0);
    expect(TestBed.inject(Location).path()).toBe('/17');
    expect(rig.api.calls().some((call) => call.route === 'customers/save')).toBe(false);
  });

  it('counts a picked file that still uploads as work the document loading again would lose, though no field has changed', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const { record } = latest()!;
    await tmSettle();
    const safety = (): string => ɵtmReloadSafety(TestBed.inject(Injector));
    expect(safety()).toBe('safe');

    void record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>(() => undefined)).catch(() => undefined);
    await tmSettle();
    expect(safety()).toBe('unsafe');

    record.uploads.cancel('imageId');
    await tmSettle();
    expect(safety()).toBe('safe');
  });

  it('asks before Cancel or a navigation discards a picked file that still uploads, though no field has changed, and keeps no draft of it', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const layout = latest()!;
    const { record } = layout;
    let aborted = false;

    await manualChangeDetection(async () => {
      void record.uploads
        .start('imageId', (signal) => {
          signal.addEventListener('abort', () => (aborted = true));
          return new Promise<TmBlobDescriptor>(() => undefined);
        })
        .catch(() => undefined);
      await tmSettle();
      expect(layout.details.dirty()).toBe(true);
      expect(await page.getBadges()).toEqual(['Active', 'Unsaved changes']);

      // --- Cancel, kept: the upload goes on ---
      await page.click('cancel');
      await answerDiscard('Keep editing');
      expect([layout.details.mode(), aborted, record.uploads.running().size]).toEqual(['edit', false, 1]);

      // --- A navigation away asks too ---
      const leaving = TestBed.inject(Router).navigateByUrl('/17');
      await answerDiscard('Stay');
      expect([await leaving, aborted]).toEqual([false, false]);
      // Nothing a draft holds has changed.
      expect(TestBed.inject(TmDrafts).load(TestBed.inject(TmDrafts).key(17, 'acme.Customer', 5))).toBeUndefined();

      // --- Cancel, confirmed: the pick goes, and the page is clean ---
      await page.click('cancel');
      await answerDiscard('Discard changes');
      await tmSettle();
    });
    expect([layout.details.mode(), aborted, layout.details.dirty()]).toEqual(['view', true, false]);
  });

  it('asks before Cancel discards a picked file whose upload failed and waits to be tried again', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    const layout = latest()!;
    await layout.record.uploads.start('imageId', () => Promise.reject(new TmApiError({ kind: 'server', status: 500 }))).catch(() => undefined);
    await manualChangeDetection(async () => {
      await tmSettle();
      await page.click('cancel');
      await answerDiscard('Discard changes');
      await tmSettle();
    });
    expect([layout.details.mode(), layout.record.uploads.failed().size]).toEqual(['view', 0]);
  });

  it('aborts an upload in flight once the Discard question is answered, restoring the server copy', async () => {
    await start();
    const page = await openCustomer(5);
    const root = TestbedHarnessEnvironment.documentRootLoader(router.fixture);
    await page.click('edit');
    const layout = latest()!;
    const record = layout.record;
    layout.details.update((model) => ({ ...model, name1: 'Renamed' }));
    let aborted = false;

    await manualChangeDetection(async () => {
      void record.uploads
        .start('imageId', (signal) => {
          signal.addEventListener('abort', () => (aborted = true));
          return new Promise<TmBlobDescriptor>(() => undefined);
        })
        .catch(() => undefined);
      await page.click('cancel');
      await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the Discard question opens');
      const confirm = await root.getHarness(TmConfirmHarness);
      // The question is open: nothing is discarded yet.
      expect(aborted).toBe(false);
      await confirm.choose('Discard changes');
      await tmSettle();
    });
    expect(aborted).toBe(true);
    expect(record.uploads.running().size).toBe(0);
    expect(layout.details.mode()).toBe('view');
    expect(record.model()).toBe(record.entity());
    expect(layout.details.model()['name1']).toBe('Customer 5');
  });

  it('refuses to leave while the write runs, keeping the page, and shows the saved record once it lands', async () => {
    await start();
    const page = await openCustomer(5);
    await page.click('edit');
    latest()!.details.update((model) => ({ ...model, name1: 'Renamed' }));
    let answer!: (result: TmJsonObject) => void;
    rig.api.respond('customers/save', () => new Promise<TmJsonObject>((resolve) => (answer = resolve as never)));

    await manualChangeDetection(async () => {
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'customers/save'), 'the save writes');
      expect(await TestBed.inject(Router).navigateByUrl('/17')).toBe(false);
      expect(TestBed.inject(Router).url).toBe('/17/customers/5');
      answer(saved(5, 'Renamed'));
      expect(await invoked).toEqual({ outcome: 'done' });
    });
    expect(latest()!.details.mode()).toBe('view');
    expect(TestBed.inject(Router).url).toBe('/17/customers/5');
  });

  it('refuses a Back while the write runs, keeping the history where it was, and goes Back once it lands', async () => {
    await start();
    await TestBed.inject(Router).navigateByUrl('/17');
    const page = await openCustomer(5);
    await page.click('edit');
    latest()!.details.update((model) => ({ ...model, name1: 'Renamed' }));
    let answer!: (result: TmJsonObject) => void;
    rig.api.respond('customers/save', () => new Promise<TmJsonObject>((resolve) => (answer = resolve as never)));
    // The test's location keeps its entries and its position in them.
    const location = TestBed.inject(Location) as unknown as Location & { readonly _history: readonly unknown[]; readonly _historyIndex: number };
    const history = (): readonly number[] => [location._historyIndex, location._history.length];
    // The router hears the history's steps, as a browser's Back.
    TestBed.inject(Router).setUpLocationChangeListener();

    await manualChangeDetection(async () => {
      const invoked = TestBed.inject(TmPageActions).invoke('details.save', {}, 'user');
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'customers/save'), 'the save writes');
      const before = history();

      // --- Back while the write runs: refused, the URL, the position and the entries as they were ---
      location.back();
      await tmSettleUntil(() => location.path() === '/17/customers/5', 'the refused Back puts the URL back');
      await tmSettle();
      expect(history()).toEqual(before);

      answer(saved(5, 'Renamed'));
      expect(await invoked).toEqual({ outcome: 'done' });
    });

    // --- Once it lands, Back reaches the entry before the record's ---
    location.back();
    await tmSettleUntil(() => location.path() === '/17', 'Back leaves the record');
  });

  describe('the users who created and last modified the record', () => {
    /** A read of users under a filter, as every member holds. */
    const SOME_USERS = { resource: 'core.User', action: 'Read', hasFilter: true, hasDirectGrant: true } as const;

    /** The user who created the record. */
    const BILAL = { id: 7, name1: 'Bilal', name2: null };

    /** The user who last modified the record. */
    const FARAH = { id: 17, name1: 'Farah', name2: null };

    /**
     * Opens customer 5, created by user 7 and last modified by user 17.
     *
     * @param users - The rows of users the record's read brings.
     * @param more - The grants beyond those on customers; none by default.
     */
    async function openAudited(users: readonly TmJsonObject[], ...more: readonly (typeof SOME_USERS)[]): Promise<void> {
      tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestAuditPageLayout));
      await start(['Read', 'Save'], {}, [], more);
      rig.api.respond('users/query', { rows: { columns: [{ name: 'Id', type: 'Numeric', nullable: false, path: ['Id'], groupingKey: false }], rows: [] } });
      const read = customer(5);
      const [entity] = read['entities'] as TmJsonObject[];
      rig.api.respond('customers/get', () => ({ ...read, entities: [{ ...entity, createdById: 7, modifiedById: 17 }], related: { 'core.User': users } }));
      await open('/17/customers/5');
      await tmSettleUntil(() => shown().length === 2 && shown().every(([name]) => name !== ''), 'both users show');
    }

    /** Each user's text and link. */
    function shown(): [string, string | null][] {
      return [...document.querySelectorAll('tm-details-card tm-value')].map((value) => [
        value.querySelector('tm-display-name')?.textContent?.trim() ?? '',
        value.querySelector('a')?.getAttribute('href') ?? null,
      ]);
    }

    /** The filters of the reads of users so far. */
    function asked(): unknown[] {
      return rig.api.calls().filter((call) => call.route === 'users/query').map((call) => (call.body as { readonly filters: unknown }).filters);
    }

    it("show by name from the record's own read, without a link for a session that holds no read of users", async () => {
      await openAudited([BILAL, FARAH]);
      expect(shown()).toEqual([
        ['Bilal', null],
        ['Farah', null],
      ]);
      expect(asked()).toEqual([]);
    });

    it('link to their pages under any read of users, even one of the own row alone, and are asked for in no read of their own', async () => {
      await openAudited([BILAL, FARAH], SOME_USERS);
      expect(shown()).toEqual([
        ['Bilal', '/17/users/7'],
        ['Farah', '/17/users/17'],
      ]);
      expect(asked()).toEqual([]);
    });

    it("are asked for when the record's read does not name them", async () => {
      await openAudited([FARAH], SOME_USERS);
      expect(asked()).toEqual([['Id in (7)']]);
    });
  });
});
