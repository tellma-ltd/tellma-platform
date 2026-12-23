// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { Component, DestroyRef, effect, ElementRef, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { FieldTree } from '@angular/forms/signals';
import { manualChangeDetection } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Router } from '@angular/router';
import type { RouterTestingHarness } from '@angular/router/testing';
import { TmApiError, type TmJson, type TmJsonObject, TmPermissions } from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import { TmPageState, type TmPageStateKey, tmPageStateKey } from '@tellma/core/memory';
import { TmChildGridHarness, TmDetailsPageHarness, type TmFakeApiCall, tmTestEntities } from '@tellma/core-testing';
import { TmCardHarness, TmConfirmHarness, TmTabGroupHarness } from '@tellma/core-ui-testing';
import { tmEmitCss, tmTokensDefault } from '@tellma/core-ui-tokens';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmLoadTestPage, tmSettle, tmSettleUntil, TmTestPage } from '../../src/routes/tm-app.testing.util';
import { injectTmDetails, type TmDetailsContext } from './tm-details-context';
import { ɵtmDetailsResumeLoader } from './tm-details-controller';
import { TmDetailsKit } from './tm-details-kit';
import { TM_DETAILS_RECORD, type TmDetailsChildTarget, type TmDetailsRecordState } from './tm-details-record';

// The routed details host's returns over the recorded customer model, in a
// kit layout whose contacts sit on a tab not yet visited, above a tall
// spacer so the band scrolls: a draft resumed after a reload (an edit over
// its fresh read, a create with no request, a write the reload cut short or
// whose answer never came, a failed write's answer clearing its mark, a
// step-up failure, another contract, a changed record), a remembered
// record's return with no request and its scroll, a stale one read again
// under the bar, a write to an entity it embeds marking it stale, a
// refreshed copy remembered over an older one, a clone
// copied from a remembered record, a stale mark that outlives a leave, a
// refusal that forgets the record, a re-key that remembers the one before,
// a resumed clone's draft, the tabs, cards and scrollers as left, the
// child-row link (found, missing, not shown, to the record on screen, a
// page hatch's, a grid that never registers), and the step-up notice.

/** A kit layout: Code and Name in a card, a tab, then the contacts' tab, which is not visited, and a tall spacer. */
@Component({
  selector: 'tm-test-restore-layout',
  imports: [TmDetailsKit],
  template: `
    <tm-details-card>
      <tm-field path="Code" />
      <tm-field path="Name" />
    </tm-details-card>
    <tm-details-tabs>
      <tm-details-tab id="general" labelKey="Name">
        <ng-template tmDetailsTabContent><p>General</p></ng-template>
      </tm-details-tab>
      <tm-details-tab id="contacts" collection="Contacts">
        <ng-template tmDetailsTabContent><tm-child-grid collection="Contacts" [columns]="['Name', 'Email']" /></ng-template>
      </tm-details-tab>
    </tm-details-tabs>
    <div class="tm-test-restore__spacer"></div>
    <span class="tm-test-restore__target">{{ details.childTarget()?.id }}</span>
  `,
})
class TmTestRestoreLayout {
  /** The latest instance. */
  static latest: TmTestRestoreLayout | null = null;

  /** The record. */
  readonly details: TmDetailsContext<TmJsonObject> = injectTmDetails<TmJsonObject>();

  /** The record's state behind it. */
  readonly record: TmDetailsRecordState<TmJsonObject> = inject(TM_DETAILS_RECORD) as TmDetailsRecordState<TmJsonObject>;

  /** Keeps itself for the test. */
  constructor() {
    TmTestRestoreLayout.latest = this;
  }
}

/** A layout with no contacts. */
@Component({
  selector: 'tm-test-plain-layout',
  imports: [TmDetailsKit],
  template: `<tm-details-card><tm-field path="Name" /></tm-details-card>`,
})
class TmTestPlainLayout {
  /** The record. */
  readonly details: TmDetailsContext<TmJsonObject> = injectTmDetails<TmJsonObject>();
}

/** A layout of collapsible and scrollable cards, tabs and an aside, whose view state a return restores. */
@Component({
  selector: 'tm-test-view-layout',
  imports: [TmDetailsKit],
  template: `
    <tm-details-card id="main" titleKey="Name" collapsible>
      <tm-field path="Name" />
    </tm-details-card>
    <tm-details-tabs>
      <tm-details-tab id="general" labelKey="Name">
        <ng-template tmDetailsTabContent><p>General</p></ng-template>
      </tm-details-tab>
      <tm-details-tab id="contacts" collection="Contacts">
        <ng-template tmDetailsTabContent><p>The contacts</p></ng-template>
      </tm-details-tab>
    </tm-details-tabs>
    <tm-details-card id="notes" [scrollable]="120"><div class="tm-test-restore__tall"></div></tm-details-card>
    <tm-details-aside><div class="tm-test-restore__tall"></div></tm-details-aside>
  `,
})
class TmTestViewLayout {
  /** The latest instance. */
  static latest: TmTestViewLayout | null = null;

  /** The record. */
  readonly details: TmDetailsContext<TmJsonObject> = injectTmDetails<TmJsonObject>();

  /** Keeps itself for the test. */
  constructor() {
    TmTestViewLayout.latest = this;
  }
}

/** A page hatch that shows a link's row itself, keeping every target it rendered with. */
@Component({
  selector: 'tm-test-hatch-page',
  template: `<p class="tm-test-hatch">{{ details.entity()?.['name1'] }}</p>`,
})
class TmTestHatchPage {
  /** The targets the hatch rendered with, in order. */
  static seen: (TmDetailsChildTarget | null)[] = [];

  /** The record. */
  readonly details: TmDetailsContext<TmJsonObject> = injectTmDetails<TmJsonObject>();

  /** Keeps each target it renders with. */
  constructor() {
    effect(() => TmTestHatchPage.seen.push(this.details.childTarget()));
  }
}

/** A layout whose contacts' grid never registers, as one whose chunk cannot load. */
@Component({
  selector: 'tm-test-dead-grid-layout',
  template: `<div class="tm-test-dead-grid"></div>`,
})
class TmTestDeadGridLayout {
  /** The record. */
  readonly details: TmDetailsContext<TmJsonObject> = injectTmDetails<TmJsonObject>();

  /** Registers the contacts' place as a grid's. */
  constructor() {
    inject(TM_DETAILS_RECORD).registerPlace(
      { name: () => 'Contacts', scope: null, element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, grid: true },
      inject(DestroyRef),
    );
  }
}

/** The stamp the server sent with customer 5. */
const STAMP = '2026-11-20T08:00:00.0000000+00:00';

/**
 * A customer as `customers/get` and `customers/save` return it.
 *
 * @param id - The customer's id.
 * @param name - Its name.
 * @returns The result.
 */
function customer(id: number, name = `Customer ${id}`): TmJsonObject {
  return {
    entities: [
      {
        id,
        code: `C-00${id}`,
        name1: name,
        customerType: 'Retail',
        creditLimit: '0',
        isActive: true,
        modifiedAt: STAMP,
        contacts: [{ id: 100 + id, customerId: id, name: 'Huda' }],
      },
    ],
    related: {},
    extras: { permissions: [] },
  };
}

/** The grant of a customer permission. */
function grant(action: string): { readonly resource: string; readonly action: string; readonly hasFilter: boolean; readonly hasDirectGrant: boolean } {
  return { resource: 'acme.Customer', action, hasFilter: false, hasDirectGrant: true };
}

/**
 * The unit page loads no token stylesheet and no app stylesheet; the grid
 * needs the tokens, and the band, which scrolls inside the frame, needs the
 * height the app's full-height layout gives the shell's main region.
 */
let sheet: HTMLStyleElement;

beforeAll(() => {
  sheet = document.createElement('style');
  sheet.textContent = [
    tmEmitCss(tmTokensDefault),
    '.tm-shell-frame__main { block-size: 760px !important; } .tm-details { block-size: 100% !important; }',
    '.tm-test-restore__spacer { block-size: 2400px; }',
    '.tm-test-restore__tall { block-size: 600px; }',
    // The aside scrolls on its own from lg; the unit page is narrower, so it scrolls here at any width.
    '.tm-details__aside { overflow: auto !important; max-block-size: 160px !important; }',
  ].join('\n');
  document.head.appendChild(sheet);
});

afterAll(() => sheet.remove());

describe('the details restore', () => {
  let rig: TmEntityRig;
  let router: RouterTestingHarness;
  /** The name the server's copy of customer 5 has now. */
  let serverName: string;

  /**
   * Starts the app with Read and Save on customers.
   *
   * @param declaration - The customer declaration's overrides, such as a page hatch.
   * @param options - The rig's other options, such as the user's language.
   */
  async function start(declaration?: TmEntityRigOptions['customer'], options: TmEntityRigOptions = {}): Promise<void> {
    rig = await tmEntityRig({ ...options, access: { securables: [grant('Read'), grant('Save')] }, ...(declaration && { customer: declaration }) });
    rig.api.respond('customers/get', (call: TmFakeApiCall) => {
      const id = (call.body as { readonly id: number }).id;
      return customer(id, id === 5 ? serverName : undefined);
    });
    router = rig.router;
  }

  /**
   * Reloads the tab: a new app over the tab's session storage, which keeps the draft.
   *
   * @param key - The draft's key.
   * @param draft - The draft the tab's session storage kept.
   * @param before - What the new app's server does differently, before the draft is in place.
   */
  async function reload(key: string, draft: TmJson | undefined, before: () => void = () => undefined): Promise<void> {
    TestBed.resetTestingModule();
    TmTestRestoreLayout.latest = null;
    await start();
    before();
    if (draft !== undefined) {
      TestBed.inject(TmDrafts).save(key, draft);
    }
  }

  /** The reads so far. */
  function reads(): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === 'customers/get');
  }

  /** The writes so far. */
  function writes(): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === 'customers/save');
  }

  /** The layout. */
  function layout(): TmTestRestoreLayout {
    return TmTestRestoreLayout.latest!;
  }

  /** The record's form, by json name. */
  function form(): Readonly<Record<string, FieldTree<unknown>>> {
    return layout().details.form as unknown as Readonly<Record<string, FieldTree<unknown>>>;
  }

  /** The page's harness. */
  function page(): Promise<TmDetailsPageHarness> {
    return TestbedHarnessEnvironment.loader(router.fixture).getHarness(TmDetailsPageHarness);
  }

  /** The record's draft key. */
  function draftKey(): string {
    return layout().record.source.draftKey()!;
  }

  /** The draft the record's key holds. */
  function stored(): Readonly<Record<string, unknown>> | undefined {
    return TestBed.inject(TmDrafts).load(draftKey()) as Readonly<Record<string, unknown>> | undefined;
  }

  /** The band, which scrolls the record. */
  function band(): HTMLElement {
    return document.querySelector<HTMLElement>('.tm-details__band')!;
  }

  /** What the page's polite status region says. */
  function live(): string {
    return document.querySelector('.tm-details__live')?.textContent?.trim() ?? '';
  }

  /**
   * The telemetry items of a name, by their properties.
   *
   * @param name - The item's name.
   * @returns Their properties, a timing's duration left out.
   */
  function telemetry(name: string): Readonly<Record<string, unknown>>[] {
    return rig.telemetry
      .recent()
      .filter((item) => item.name === name)
      .map(({ props }) => Object.fromEntries(Object.entries(props).filter(([key]) => key !== 'ms')));
  }

  /**
   * Opens a page and waits for its record to be ready.
   *
   * @param url - The page's URL.
   */
  async function open(url: string): Promise<void> {
    await router.navigateByUrl(url);
    await tmSettleUntil(() => TmTestRestoreLayout.latest?.details.status() === 'ready', 'the record lands');
  }

  /**
   * Opens customer 5 in edit mode, renamed, and waits for its draft.
   *
   * @returns The draft's key.
   */
  async function editCustomer(): Promise<string> {
    await open('/17/customers/5');
    await (await page()).click('edit');
    await tmSettleUntil(() => document.querySelector('[data-tm-field="Name"] tm-form-field') !== null, 'the controls load');
    form()['name1']!().value.set('Renamed');
    await tmSettleUntil(() => (stored()?.['model'] as TmJsonObject | undefined)?.['name1'] === 'Renamed', 'the draft is written');
    return draftKey();
  }

  /**
   * Opens customer 5 after a reload and waits for its draft to resume.
   *
   * @returns The page's harness.
   */
  async function resume(): Promise<TmDetailsPageHarness> {
    await router.navigateByUrl('/17/customers/5');
    await tmSettleUntil(() => TmTestRestoreLayout.latest?.details.mode() === 'edit', 'the draft resumes');
    await tmSettleUntil(() => document.querySelector('tm-details-notice') !== null, 'the notice shows');
    return page();
  }

  /**
   * Steps through the history to a page, as the browser's Back does.
   *
   * @param url - The page's URL.
   */
  async function back(url: string): Promise<void> {
    TestBed.inject(Location).back();
    await tmSettleUntil(() => TestBed.inject(Location).path() === url && TmTestRestoreLayout.latest?.details.status() === 'ready', 'the page returns');
  }

  /** Whether the refusal {@link refuseNextRead} set up has answered. */
  let refused = false;

  /**
   * Answers the next read of customer 5 with a refusal, and later reads as before.
   */
  function refuseNextRead(): void {
    rig.api.respond('customers/get', (call: TmFakeApiCall) => {
      const id = (call.body as { readonly id: number }).id;
      if (id === 5 && !refused) {
        refused = true;
        throw new TmApiError({ kind: 'not-found', status: 404, code: 'not-found' });
      }
      return customer(id, id === 5 ? serverName : undefined);
    });
  }

  /** The reads of customer 5 so far. */
  function readsOf5(): number {
    return reads().filter((call) => (call.body as { readonly id: number }).id === 5).length;
  }

  beforeEach(() => {
    serverName = 'Customer 5';
    refused = false;
    TmTestRestoreLayout.latest = null;
    TmTestViewLayout.latest = null;
    TmTestHatchPage.seen = [];
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestRestoreLayout));
    // A row's flash outlasts the test: a slow machine would find a flash of the usual length already over.
    document.documentElement.style.setProperty('--grid-flash-duration', '60s');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.style.removeProperty('--grid-flash-duration');
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPage));
  });

  // --- Drafts ---

  it('keeps an edit in a draft under the write contract, and resumes it after a reload over the fresh read', async () => {
    await start();
    rig.api.setFingerprint('customers/save', 'contract-1');
    const key = await editCustomer();
    const draft = stored();
    expect(draft).toMatchObject({ v: 1, mode: 'edit', contract: 'contract-1', baseModifiedAt: STAMP, tabs: {} });
    expect(draft).not.toHaveProperty('savingAt');

    await reload(key, draft as TmJson, () => rig.api.setFingerprint('customers/save', 'contract-1'));
    const harness = await resume();

    expect([layout().details.model()['name1'], layout().details.entity()?.['name1'], reads().length]).toEqual(['Renamed', 'Customer 5', 1]);
    expect(await harness.getNotice()).toBe('Your unsaved changes were restored.');
    expect(telemetry('tm.details.draft-restored')).toEqual([{ mode: 'edit', stale: false, saving: false, reconciled: false }]);

    // --- Dismiss: the notice goes, and the edit stays ---
    await harness.dismissNotice();
    expect([await harness.getNotice(), await harness.getMode()]).toEqual([null, 'edit']);
  });

  it('resumes a new record from its draft after a reload, sending no request', async () => {
    await start();
    await router.navigateByUrl('/17/customers/new');
    await tmSettleUntil(() => document.querySelector('[data-tm-field="Name"] tm-form-field') !== null, 'the controls load');
    form()['name1']!().value.set('Draft customer');
    await tmSettleUntil(() => stored()?.['mode'] === 'create', 'the draft is written');
    const key = draftKey();
    const draft = stored();

    await reload(key, draft as TmJson);
    await router.navigateByUrl('/17/customers/new');
    await tmSettleUntil(() => TmTestRestoreLayout.latest?.details.model()['name1'] === 'Draft customer', 'the draft resumes');

    expect([layout().details.mode(), rig.api.calls().filter((call) => call.route.startsWith('customers/'))]).toEqual(['create', []]);
    expect(await (await page()).getNotice()).toBe('Your unsaved changes were restored.');
  });

  describe('while the code that opens a draft cannot load', () => {
    /** The notice. */
    const KEPT = "Your unsaved changes couldn't be loaded. They are kept: reload the page to try again.";
    const load = ɵtmDetailsResumeLoader.load;

    afterEach(() => (ɵtmDetailsResumeLoader.load = load));

    /** The stored draft as the tab's session storage holds it. */
    function onDisk(): TmJson {
      return JSON.parse(JSON.stringify(stored())) as TmJson;
    }

    /** Fails that code's load. */
    function fail(): void {
      ɵtmDetailsResumeLoader.load = () => Promise.reject(new Error('The file did not arrive.'));
    }

    it('opens a new record empty and says so; typing, then Cancel, leave the draft as it was', async () => {
      await start();
      await router.navigateByUrl('/17/customers/new');
      await tmSettleUntil(() => document.querySelector('[data-tm-field="Name"] tm-form-field') !== null, 'the controls load');
      form()['name1']!().value.set('Draft customer');
      await tmSettleUntil(() => stored()?.['mode'] === 'create', 'the draft is written');
      const key = draftKey();
      const draft = onDisk();

      await reload(key, draft);
      fail();
      await router.navigateByUrl('/17/customers/new');
      await tmSettleUntil(() => document.querySelector('tm-details-notice') !== null, 'the notice shows');
      await tmSettleUntil(() => layout().record.ɵdraft !== null, "the draft's writer starts");
      expect([await (await page()).getNotice(), layout().details.model()['name1']]).toEqual([KEPT, null]);

      form()['name1']!().value.set('Another customer');
      await tmSettle();
      TestBed.inject(TmDrafts).ɵflush();
      expect([layout().details.dirty(), stored()]).toEqual([true, draft]);

      // --- Nor does clearing the text, which would end this record's own draft ---
      form()['name1']!().reset();
      layout().details.update(() => layout().record.base() as TmJsonObject);
      await tmSettle();
      expect([layout().details.dirty(), TestBed.inject(TmDrafts).load(key)]).toEqual([false, draft]);

      const cancelling = layout().details.cancel();
      await tmSettle();
      await cancelling;
      expect(TestBed.inject(TmDrafts).load(key)).toEqual(draft);
    });

    it('opens the server copy and says so; an edit, its save and its mark leave the draft as it was', async () => {
      await start();
      const key = await editCustomer();
      const draft = onDisk();

      await reload(key, draft);
      fail();
      await open('/17/customers/5');
      await tmSettleUntil(() => document.querySelector('tm-details-notice') !== null, 'the notice shows');
      expect([await (await page()).getNotice(), layout().details.mode(), layout().details.model()['name1']]).toEqual([KEPT, 'view', 'Customer 5']);

      await (await page()).click('edit');
      await tmSettleUntil(() => document.querySelector('[data-tm-field="Name"] tm-form-field') !== null, 'the controls load');
      await tmSettleUntil(() => layout().record.ɵdraft !== null, "the draft's writer starts");
      form()['name1']!().value.set('Edited');
      await tmSettle();
      TestBed.inject(TmDrafts).ɵflush();
      expect([layout().details.dirty(), TestBed.inject(TmDrafts).load(key)]).toEqual([true, draft]);
      // The notice stays while they edit, since what they type is kept nowhere either.
      expect(await (await page()).getNotice()).toBe(KEPT);

      rig.api.respond('customers/save', () => customer(5, 'Edited'));
      await layout().details.save();
      await tmSettle();
      expect([writes().length, layout().details.mode(), TestBed.inject(TmDrafts).load(key)]).toEqual([1, 'view', draft]);
    });

    it('asks for that code beside the read, so the draft is at hand as it lands', async () => {
      await start();
      const key = await editCustomer();
      const draft = stored();
      await reload(key, draft as TmJson);
      const asked = vi.fn(load);
      ɵtmDetailsResumeLoader.load = asked;
      let answer: () => void = () => undefined;
      rig.api.respond('customers/get', () => new Promise((resolve) => (answer = () => resolve(customer(5)))));
      const opening = router.navigateByUrl('/17/customers/5');
      await vi.waitFor(() => expect(reads().length).toBe(1));
      expect(asked).toHaveBeenCalledTimes(1);
      answer();
      await opening;
      await resume();
    });
  });

  it.each([
    ['no answer came', new TmApiError({ kind: 'offline', code: 'outcome-unknown' })],
    ['the server could not tell', new TmApiError({ kind: 'unavailable', status: 503, code: 'commit-unknown' })],
    ['the session ended meanwhile, which discards the answer', new TmApiError({ kind: 'unauthenticated' })],
    ['the session changed meanwhile, which discards the answer', new TmApiError({ kind: 'cancelled' })],
  ])('marks the draft while a write is in flight, keeps the mark when %s, and says after a reload that the last save may have finished', async (_name, unknown) => {
    await start();
    const key = await editCustomer();
    let answer: (error: TmApiError) => void = () => undefined;
    rig.api.respond('customers/save', () => new Promise((_resolve, reject) => (answer = reject)));
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);

    const harness = await page();
    await manualChangeDetection(() => harness.click('save'));
    await tmSettleUntil(() => writes().length === 1, 'the write leaves');
    // The mark is on disk before the write leaves: a reload now finds it.
    const draft = TestBed.inject(TmDrafts).load(key) as Readonly<Record<string, unknown>>;
    expect(typeof draft['savingAt']).toBe('number');
    // The write may have gone through, so the mark stays for a reload to find.
    answer(unknown);
    await tmSettleUntil(() => layout().details.busy() === false, 'the save ends');
    await tmSettle();
    const unanswered = stored();
    expect(typeof unanswered?.['savingAt']).toBe('number');

    await reload(key, unanswered as TmJson);
    const resumed = await resume();

    expect(await resumed.getNotice()).toBe('Your last save may have finished. Check the record before saving again.');
    expect(telemetry('tm.details.draft-restored')).toEqual([{ mode: 'edit', stale: false, saving: true, reconciled: false }]);
  });

  it.each([
    ['a busy database', new TmApiError({ kind: 'unavailable', status: 503, code: 'dependency-unavailable' })],
    ["the server's own refusal of the session", new TmApiError({ kind: 'unauthenticated', status: 401 })],
    ['a write that never left', new TmApiError({ kind: 'offline', code: 'not-sent' })],
  ])("clears the draft's mark once a failed write proves nothing committed: %s", async (_name, proof) => {
    await start();
    await editCustomer();
    let answer: (error: TmApiError) => void = () => undefined;
    rig.api.respond('customers/save', () => new Promise((_resolve, reject) => (answer = reject)));
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);

    const harness = await page();
    await manualChangeDetection(() => harness.click('save'));
    await tmSettleUntil(() => writes().length === 1, 'the write leaves');
    expect(typeof stored()?.['savingAt']).toBe('number');
    answer(proof);
    await tmSettleUntil(() => stored()?.['savingAt'] === undefined, 'the answer clears the mark');
  });

  it('returns from a step-up failure to the edit, its draft unmarked, which a reload resumes', async () => {
    await start();
    const key = await editCustomer();
    rig.api.respond('customers/save', () => {
      throw new TmApiError({ kind: 'step-up', status: 401, code: 'step-up-required' });
    });
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);

    await (await page()).click('save');
    await tmSettleUntil(() => present.mock.calls.length === 1, 'the presenter shows the failure');
    await tmSettle();
    const draft = stored();
    expect(draft).toMatchObject({ mode: 'edit', model: { name1: 'Renamed' } });
    expect(draft).not.toHaveProperty('savingAt');

    await reload(key, draft as TmJson);
    const harness = await resume();

    expect([layout().details.model()['name1'], await harness.getNotice()]).toEqual(['Renamed', 'Your unsaved changes were restored.']);
  });

  it("reconciles a draft of another write contract, saying the app was updated and what didn't carry over", async () => {
    await start();
    rig.api.setFingerprint('customers/save', 'contract-1');
    const key = await editCustomer();
    const draft = stored() as TmJsonObject;
    // A member the running build no longer has.
    const older = { ...draft, model: { ...(draft['model'] as TmJsonObject), retiredMember: 'kept' } };

    await reload(key, older, () => rig.api.setFingerprint('customers/save', 'contract-2'));
    const harness = await resume();

    expect(layout().details.model()['name1']).toBe('Renamed');
    expect(layout().details.model()).not.toHaveProperty('retiredMember');
    expect(await harness.getNotice()).toBe(
      "Acme was updated while you were editing. Your changes were restored; check them before saving. 1 change couldn't be carried over.",
    );
    expect(telemetry('tm.details.draft-restored')).toEqual([{ mode: 'edit', stale: false, saving: false, reconciled: true }]);
  });

  it("moves the draft's stamp with a new base of the edit, so a reload restores with no conflict", async () => {
    const moved = '2026-11-20T09:00:00.0000000+00:00';
    await start();
    const key = await editCustomer();
    // A write of the record's own, such as an action on one row, returned it with a later stamp; nothing is typed after it.
    layout().record.ɵrebase({ ...(layout().details.entity() as TmJsonObject), modifiedAt: moved });
    await tmSettleUntil(() => stored()?.['baseModifiedAt'] === moved, "the draft takes the new base's stamp");
    const draft = stored();
    expect((draft?.['model'] as TmJsonObject)['name1']).toBe('Renamed');

    await reload(key, draft as TmJson, () =>
      rig.api.respond('customers/get', () => {
        const read = customer(5);
        return { ...read, entities: [{ ...(read['entities'] as TmJsonObject[])[0]!, modifiedAt: moved }] };
      }),
    );
    const harness = await resume();

    expect(await harness.getNotice()).toBe('Your unsaved changes were restored.');
    expect([layout().details.model()['name1'], layout().record.base()?.['modifiedAt']]).toEqual(['Renamed', moved]);
  });

  it("keeps the draft's stamp over a record the server changed since, saying Save will ask", async () => {
    await start();
    const key = await editCustomer();
    const older = { ...stored(), baseModifiedAt: '2026-11-19T08:00:00.0000000+00:00' };

    await reload(key, older as TmJson);
    const harness = await resume();

    expect(await harness.getNotice()).toBe('This record changed since you started editing. Saving will ask how to resolve it.');
    expect(layout().record.base()?.['modifiedAt']).toBe('2026-11-19T08:00:00.0000000+00:00');
    expect(telemetry('tm.details.draft-restored')).toEqual([{ mode: 'edit', stale: true, saving: false, reconciled: false }]);
  });

  // --- Snapshots ---

  it('returns to a remembered record with no request, scrolled where it was left', async () => {
    await start();
    await open('/17/customers/5');
    TestBed.inject(Router).setUpLocationChangeListener();
    await tmSettle();
    band().scrollTop = 600;
    band().dispatchEvent(new Event('scroll'));
    await router.navigateByUrl('/17');
    await tmSettle();

    await back('/17/customers/5');
    await tmSettleUntil(() => band().scrollTop === 600, 'the scroll returns');

    expect(reads()).toHaveLength(1);
    expect(layout().details.entity()?.['name1']).toBe('Customer 5');
    expect(telemetry('tm.details.load')).toEqual([
      { source: 'network', outcome: 'ok' },
      { source: 'state', outcome: 'ok' },
    ]);
  });

  it('renders a stale remembered record at once and reads it again under the bar', async () => {
    await start();
    await open('/17/customers/5');
    TestBed.inject(Router).setUpLocationChangeListener();
    await router.navigateByUrl('/17');
    await tmSettle();
    TestBed.inject(TmPageState).markStale({ tenantId: 17, entity: 'acme.Customer' });
    let release: () => void = () => undefined;
    rig.api.respond('customers/get', () => new Promise((resolve) => (release = () => resolve(customer(5, 'Customer 5 (renamed)')))));
    TmTestRestoreLayout.latest = null;

    TestBed.inject(Location).back();
    await tmSettleUntil(
      () => TmTestRestoreLayout.latest?.details.entity()?.['name1'] === 'Customer 5' && reads().length === 2,
      'the remembered record shows while its read runs',
    );
    // The held read keeps the page unstable, so the harness must not wait for it.
    expect(await manualChangeDetection(async () => (await page()).isProgressShown())).toBe(true);

    release();
    await tmSettleUntil(() => layout().details.entity()?.['name1'] === 'Customer 5 (renamed)', 'the read refreshes it');
    expect(telemetry('tm.details.load').at(-1)).toEqual({ source: 'stale', outcome: 'ok' });
  });

  it("reads a volatile entity's remembered record again on return, showing the remembered copy meanwhile", async () => {
    await start({ volatile: true });
    await open('/17/customers/5');
    TestBed.inject(Router).setUpLocationChangeListener();
    await router.navigateByUrl('/17');
    await tmSettle();
    expect(TestBed.inject(TmPageState).isStale(tmPageStateKey('/17/customers/5'))).toBe(true);
    let release: () => void = () => undefined;
    rig.api.respond('customers/get', () => new Promise((resolve) => (release = () => resolve(customer(5, 'Customer 5 (moved)')))));
    TmTestRestoreLayout.latest = null;

    TestBed.inject(Location).back();
    await tmSettleUntil(
      () => TmTestRestoreLayout.latest?.details.entity()?.['name1'] === 'Customer 5' && reads().length === 2,
      'the remembered record shows while its read runs',
    );

    release();
    await tmSettleUntil(() => layout().details.entity()?.['name1'] === 'Customer 5 (moved)', 'the read refreshes it');
    expect(telemetry('tm.details.load').at(-1)).toEqual({ source: 'stale', outcome: 'ok' });
  });

  it('marks a remembered record stale for a write to an entity among its related rows or its declaration embeds, and for none other', async () => {
    await start({ embeds: ['test.Center'] });
    rig.api.respond('customers/get', (call: TmFakeApiCall) => ({
      ...customer((call.body as { readonly id: number }).id),
      related: { 'acme.Currency': [{ id: 'USD', name: 'US dollar' }] },
    }));
    const pageState = TestBed.inject(TmPageState);
    const leave = async (id: number): Promise<TmPageStateKey> => {
      await open(`/17/customers/${id}`);
      await router.navigateByUrl('/17');
      await tmSettle();
      const key = tmPageStateKey(`/17/customers/${id}`);
      expect(pageState.recall(key)).toBeDefined();
      return key;
    };

    // --- An entity the declaration names ---
    const five = await leave(5);
    pageState.markStale({ tenantId: 17, entity: 'acme.Unrelated' });
    expect(pageState.isStale(five)).toBe(false);
    pageState.markStale({ tenantId: 17, entity: 'test.Center' });
    expect(pageState.isStale(five)).toBe(true);

    // --- An entity among the related rows ---
    const six = await leave(6);
    pageState.markStale({ tenantId: 17, entity: 'acme.Currency' });
    expect(pageState.isStale(six)).toBe(true);
  });

  it("remembers a refresh's copy over an older snapshot: a Back after leaving shows the refreshed record", async () => {
    await start();
    const pageState = TestBed.inject(TmPageState);
    const [entity] = customer(5, 'Saved name')['entities'] as TmJsonObject[];
    // A create's save remembered its copy as it landed.
    pageState.remember(tmPageStateKey('/17/customers/5'), { entity, related: {}, extras: {}, tabs: {}, cards: {}, scroll: { body: 0, aside: 0, panels: {} } });
    await open('/17/customers/5');
    TestBed.inject(Router).setUpLocationChangeListener();
    expect([reads().length, layout().details.entity()?.['name1']]).toEqual([0, 'Saved name']);

    serverName = 'Renamed elsewhere';
    await (await page()).click('refresh');
    await tmSettleUntil(() => layout().details.entity()?.['name1'] === 'Renamed elsewhere', 'the refresh lands');
    await router.navigateByUrl('/17');
    await tmSettle();

    await back('/17/customers/5');

    expect([reads().length, layout().details.entity()?.['name1']]).toEqual([1, 'Renamed elsewhere']);
  });

  it('copies a clone from the snapshot of the record it leaves, with no read', async () => {
    await start();
    await open('/17/customers/5');
    TmTestRestoreLayout.latest = null;

    await router.navigateByUrl('/17/customers/new?clone=5');
    await tmSettleUntil(() => TmTestRestoreLayout.latest?.details.model()['name1'] === 'Customer 5', 'the copy starts');

    expect([reads().length, layout().details.mode(), layout().details.id(), layout().details.model()['code']]).toEqual([1, 'create', null, 'C-005']);
  });

  it('keeps a stale mark when the page is left before its read lands, so the next return reads again', async () => {
    await start();
    await open('/17/customers/5');
    TestBed.inject(Router).setUpLocationChangeListener();
    await router.navigateByUrl('/17');
    await tmSettle();
    TestBed.inject(TmPageState).markStale({ tenantId: 17, entity: 'acme.Customer' });
    // The stale return's read never answers: the page is left before it lands.
    rig.api.respond('customers/get', () => new Promise(() => undefined));
    TmTestRestoreLayout.latest = null;
    TestBed.inject(Location).back();
    await tmSettleUntil(
      () => TmTestRestoreLayout.latest?.details.entity()?.['name1'] === 'Customer 5' && reads().length === 2,
      'the remembered record shows while its read runs',
    );
    await router.navigateByUrl('/17');
    await tmSettle();
    rig.api.respond('customers/get', () => customer(5));

    await back('/17/customers/5');

    await tmSettleUntil(() => reads().length === 3, 'the record is read again');
    expect(layout().details.entity()?.['name1']).toBe('Customer 5');
  });

  it('remembers a record stepped away from in place, and not one a refresh refused', async () => {
    await start();
    await open('/17/customers/5');
    TestBed.inject(Router).setUpLocationChangeListener();
    await open('/17/customers/6');

    // --- The step back shows customer 5 as it was left, with no request ---
    await back('/17/customers/5');
    expect([readsOf5(), layout().details.entity()?.['name1']]).toEqual([1, 'Customer 5']);

    // --- A refresh the server refuses forgets it: the next return reads it again ---
    refuseNextRead();
    await (await page()).click('refresh');
    await tmSettleUntil(() => readsOf5() === 2 && refused, 'the refresh is refused');
    await tmSettle();
    await router.navigateByUrl('/17/customers/6');
    await tmSettleUntil(() => layout().details.entity()?.['id'] === 6, 'customer 6 shows');

    await back('/17/customers/5');
    expect(readsOf5()).toBe(3);
  });

  it('does not remember a record a refresh refused under an edit as the page leaves it', async () => {
    await start();
    await open('/17/customers/5');
    TestBed.inject(Router).setUpLocationChangeListener();
    await (await page()).click('edit');
    refuseNextRead();
    layout().details.refresh();
    await tmSettleUntil(() => readsOf5() === 2 && refused, 'the refresh is refused');
    await tmSettle();
    // The edit keeps the record on screen.
    expect([layout().details.mode(), layout().details.status()]).toEqual(['edit', 'ready']);

    await router.navigateByUrl('/17');
    await tmSettle();
    await back('/17/customers/5');

    expect(readsOf5()).toBe(3);
  });

  it('returns to the tab, the cards and the scrollers as they were left, with no request', async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestViewLayout));
    await start();
    await router.navigateByUrl('/17/customers/5');
    await tmSettleUntil(() => TmTestViewLayout.latest?.details.status() === 'ready', 'the record lands');
    TestBed.inject(Router).setUpLocationChangeListener();
    const loader = TestbedHarnessEnvironment.loader(router.fixture);
    // The second tab shows the contacts.
    const contacts = (await (await loader.getHarness(TmTabGroupHarness)).getTabs())[1]!;
    const label = await contacts.getLabel();
    await contacts.select();
    const [main] = await loader.getAllHarnesses(TmCardHarness);
    await main!.toggle();
    await tmSettle();
    const notes = document.querySelector<HTMLElement>('.tm-details-card__body--scrolls')!;
    const aside = document.querySelector<HTMLElement>('.tm-details__aside')!;
    notes.scrollTop = 80;
    notes.dispatchEvent(new Event('scroll'));
    aside.scrollTop = 90;
    aside.dispatchEvent(new Event('scroll'));
    TmTestViewLayout.latest = null;
    await router.navigateByUrl('/17');
    await tmSettle();

    TestBed.inject(Location).back();
    await tmSettleUntil(() => TmTestViewLayout.latest?.details.status() === 'ready', 'the page returns');
    await tmSettleUntil(
      () =>
        document.querySelector<HTMLElement>('.tm-details-card__body--scrolls')?.scrollTop === 80 &&
        document.querySelector<HTMLElement>('.tm-details__aside')?.scrollTop === 90,
      'the scrollers return',
    );

    expect(reads()).toHaveLength(1);
    expect(await (await (await loader.getHarness(TmTabGroupHarness)).getSelectedTab())?.getLabel()).toBe(label);
    expect(await (await loader.getAllHarnesses(TmCardHarness))[0]!.isExpanded()).toBe(false);
  });

  it("resumes a clone's draft of the same source with no request, and drops one of another source to copy afresh", async () => {
    await start();
    await router.navigateByUrl('/17/customers/new?clone=5');
    await tmSettleUntil(() => TmTestRestoreLayout.latest?.details.model()['name1'] === 'Customer 5', 'the copy starts');
    form()['name1']!().value.set('Copied');
    await tmSettleUntil(() => stored()?.['clonedFrom'] === 5, 'the draft is written');
    const key = draftKey();
    const draft = stored() as TmJsonObject;

    // --- The same source: the draft resumes, and nothing is read, not even the source ---
    await reload(key, draft);
    await router.navigateByUrl('/17/customers/new?clone=5');
    await tmSettleUntil(() => TmTestRestoreLayout.latest?.details.model()['name1'] === 'Copied', 'the draft resumes');
    expect([layout().details.mode(), reads()]).toEqual(['create', []]);

    // --- Another source: the draft is dropped, and the source is read and copied ---
    await reload(key, { ...draft, clonedFrom: 6 });
    await router.navigateByUrl('/17/customers/new?clone=5');
    await tmSettleUntil(() => TmTestRestoreLayout.latest?.details.model()['name1'] === 'Customer 5', 'the copy starts');
    expect([reads().length, stored()]).toEqual([1, undefined]);
  });

  it("drops a restored mark of a write in flight on Cancel, so the next edit's draft is unmarked", async () => {
    await start();
    const key = await editCustomer();
    const draft = { ...stored(), savingAt: Date.parse('2026-11-20T09:00:00Z') };
    await reload(key, draft as TmJson);
    const harness = await resume();
    expect(await harness.getNotice()).toBe('Your last save may have finished. Check the record before saving again.');

    await harness.click('cancel');
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question opens');
    await (await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmConfirmHarness)).choose('Discard changes');
    await tmSettleUntil(() => layout().details.mode() === 'view', 'the edit ends');
    await harness.click('edit');
    await tmSettleUntil(() => document.querySelector('[data-tm-field="Name"] tm-form-field') !== null, 'the controls load');
    form()['name1']!().value.set('Renamed again');
    await tmSettleUntil(() => (stored()?.['model'] as TmJsonObject | undefined)?.['name1'] === 'Renamed again', 'the draft is written');

    expect(stored()).not.toHaveProperty('savingAt');
  });

  // --- The child-row link ---

  it("opens the tab of a link's child row, flashes the row, names it and takes the link out of the URL", async () => {
    await start();
    await open('/17/customers/5?child=Contacts:105');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/customers/5', 'the link leaves the URL');

    const child = await TestbedHarnessEnvironment.loader(router.fixture).getHarness(TmChildGridHarness);
    expect(await (await child.getGrid()).isRowFlashing(0)).toBe(true);
    expect(live()).toBe('Showing line 105');
    expect(telemetry('tm.details.child-link')).toEqual([{ outcome: 'found' }]);
    expect(await (await page()).getNotice()).toBeNull();
  });

  it("names a link's nameless child row by its line in the user's digits, in a language whose digits are not Latin", async () => {
    // The contact's display name is its id, which Arabic writes in Arabic-Indic digits.
    await start(undefined, { language: 'ar', tmStrings: { ar: { detailsRestore: { showingLine: 'عرض السطر {id}', showing: 'عرض {name}' } } } });
    await open('/17/customers/5?child=Contacts:105');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/customers/5', 'the link leaves the URL');

    expect(live()).toBe('عرض السطر ١٠٥');
  });

  it("names a link's child row by its display name when it has a name of its own", async () => {
    // The contacts' display name reads their Name here, so the row is named by it, not by its line.
    const { summaries } = tmTestEntities();
    const named = summaries.map((summary) => (summary.name === 'acme.CustomerContact' ? { ...summary, displayName: { source: 'Name', multilingual: false } } : summary));
    await start(undefined, { metadata: { entities: named } });
    await open('/17/customers/5?child=Contacts:105');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/customers/5', 'the link leaves the URL');

    expect(live()).toBe('Showing Huda');
  });

  it("says when a link's row no longer exists", async () => {
    await start();
    await open('/17/customers/5?child=contacts:999');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/customers/5', 'the link leaves the URL');

    expect(await (await page()).getNotice()).toBe('That line no longer exists.');
    expect(telemetry('tm.details.child-link')).toEqual([{ outcome: 'row-missing' }]);
  });

  it("says when the page doesn't show a link's collection", async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPlainLayout));
    await start();
    await router.navigateByUrl('/17/customers/5?child=Contacts:105');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/customers/5', 'the link leaves the URL');

    const label = rig.entities.get('acme.Customer').child('Contacts')!.label();
    expect(await (await page()).getNotice()).toBe(`This page doesn't show ${label}.`);
    expect(telemetry('tm.details.child-link')).toEqual([{ outcome: 'no-target' }]);
  });

  it('shows the row a link names on the record already on screen, and takes the link out of the URL', async () => {
    await start();
    await open('/17/customers/5');

    await router.navigateByUrl('/17/customers/5?child=Contacts:105');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/customers/5', 'the link leaves the URL');

    const child = await TestbedHarnessEnvironment.loader(router.fixture).getHarness(TmChildGridHarness);
    expect(await (await child.getGrid()).isRowFlashing(0)).toBe(true);
    expect([live(), reads().length, telemetry('tm.details.child-link')]).toEqual(['Showing line 105', 1, [{ outcome: 'found' }]]);
  });

  it("leaves a link's row to a page hatch, which renders with the target before the host clears it", async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestHatchPage));
    await start({ details: { page: tmLoadTestPage } });
    await router.navigateByUrl('/17/customers/5?child=Contacts:105');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/customers/5', 'the link leaves the URL');
    await tmSettle();

    expect(TmTestHatchPage.seen).toContainEqual({ collection: 'Contacts', id: 105 });
    expect(TmTestHatchPage.seen.at(-1)).toBeNull();
    expect([await (await page()).getNotice(), telemetry('tm.details.child-link')]).toEqual([null, []]);
  });

  it("finishes a link whose collection's grid never becomes ready, taking it out of the URL", async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestDeadGridLayout));
    await start();
    await router.navigateByUrl('/17/customers/5?child=Contacts:105');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/customers/5', 'the link leaves the URL');

    expect([await (await page()).getNotice(), telemetry('tm.details.child-link')]).toEqual([null, []]);
  });

  // --- The step-up notice ---

  it('says in edit mode that saving asks the user to confirm it is them, until dismissed', async () => {
    await start();
    vi.spyOn(TestBed.inject(TmPermissions), 'sensitive').mockReturnValue(true);
    await open('/17/customers/5');
    const harness = await page();
    expect(await harness.getNotice()).toBeNull();

    await harness.click('edit');
    await tmSettleUntil(() => document.querySelector('tm-details-notice') !== null, 'the notice shows');
    expect(await harness.getNotice()).toBe("Saving asks you to confirm it's you.");

    await harness.dismissNotice();
    expect(await harness.getNotice()).toBeNull();
  });
});
