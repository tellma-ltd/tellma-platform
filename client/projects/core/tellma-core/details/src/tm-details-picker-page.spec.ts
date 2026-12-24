// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { Component, computed, type ElementRef, getDebugNode, type ModelSignal, signal, type Type, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type HarnessLoader, HarnessPredicate } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Location } from '@angular/common';
import { TmApiError, TmEntities, type TmId, type TmJsonObject, TmLocalization, TmPageContexts, ɵTmChunkRecovery } from '@tellma/core';
import { TmEntityFieldHarness, type TmFakeApiCall, TmPageContextHarness, tmTestEntities } from '@tellma/core-testing';
import { TmConfirmHarness, type TmEntityPickerHarness, TmModalHarness } from '@tellma/core-ui-testing';

import { tmEmitCss, tmTokensDefault } from '@tellma/core-ui-tokens';
import { ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmLoadTestPage, tmSettle, tmSettleUntil, TmTestPage } from '../../src/routes/tm-app.testing.util';
import { injectTmDetails } from './tm-details-context';
import { ɵtmDetailsDialogsLoader } from './tm-details-dialogs';
import { TmDetailsKit } from './tm-details-kit';

// The entity picker's Create and Edit page over a customer's routed page,
// whose layout holds a customer field of its own: Create… with the typed
// text, saved into the field, and into the Arabic slot for an Arabic user;
// Edit… in edit mode at once; a record gone; dismissing and cancelling with
// changes, also while the question's code cannot load; each page's child grids under its own ids, a nested page's by its
// depth, and the modal's band sized; and the page contexts each page
// publishes, with the routed page's form, the assistant's proposals and
// their glyph. The entity field and the error presenter are entry points
// this one reaches only through import(), so the suite loads them so too.

/** A customer layout: a name input it registers, the code and the read-only credit limit in the kit, the contacts' grid, and a customer field of its own. */
@Component({
  selector: 'tm-test-picker-layout',
  imports: [NgComponentOutlet, TmDetailsKit],
  template: `
    <label>
      Name
      <input #name class="tm-test-picker__name" [readOnly]="details.mode() === 'view'" [value]="details.model()['name1'] ?? ''" (input)="write($event)" />
    </label>
    <tm-details-card><tm-field path="Code" /><tm-field path="CreditLimit" readonly /></tm-details-card>
    <tm-details-card><tm-child-grid collection="Contacts" [columns]="['Name']" /></tm-details-card>
    <div class="tm-test-picker__parent">
      <ng-container *ngComponentOutlet="field; inputs: { entity: 'acme.Customer', 'aria-label': 'Parent', value: chosen() }" />
    </div>
  `,
})
class TmTestPickerLayout {
  /** Every instance, in creation order. */
  static readonly instances: TmTestPickerLayout[] = [];

  /** The entity field's component, which the suite loads first. */
  static field: Type<unknown>;

  /** The entity field's component. */
  protected readonly field = TmTestPickerLayout.field;

  /** The record. */
  readonly details = injectTmDetails<TmJsonObject>();

  /** The value the customer field is given. */
  readonly chosen = signal<TmId | null>(null);

  /** The customer field. */
  private readonly outlet = viewChild.required(NgComponentOutlet);

  /** The name input. */
  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('name');

  /** Registers the name field. */
  constructor() {
    TmTestPickerLayout.instances.push(this);
    this.details.registerField('Name1', {
      labelKey: 'Name',
      label: signal('Name'),
      editable: computed(() => this.details.mode() !== 'view'),
      focus: () => this.input().nativeElement.focus(),
    });
  }

  /** The customer field's value, as it holds it. */
  parent(): TmId | null {
    return (this.outlet().componentInstance as { readonly value: ModelSignal<TmId | null> }).value();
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

/** The stamp the server sends with every customer. */
const STAMP = '2026-11-20T08:00:00.0000000+00:00';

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
        centerId: null,
        isActive: true,
        modifiedAt: STAMP,
        contacts: [{ id: 100 + id, customerId: id, name: 'Huda' }],
      },
    ],
    related: {},
    extras: { permissions: [] },
  };
}

/**
 * The answer of `customers/save`: the entity sent, with its id, a new one's 900.
 *
 * @param call - The save's call.
 * @returns The result.
 */
function saved(call: TmFakeApiCall): TmJsonObject {
  const [entity] = (call.body as { readonly entities: readonly TmJsonObject[] }).entities;
  return { entities: [{ ...entity, id: entity!['id'] ?? 900, modifiedAt: STAMP, contacts: [] }], related: {}, extras: { permissions: [] } };
}

/**
 * The unit page loads no token stylesheet and no app stylesheet; the grid's
 * geometry, which its deferred load watches, needs the tokens, and the
 * routed page's band needs the height the app's full-height layout gives
 * the shell's main region and the frame in it. The modal's own frame takes
 * its height from the modal alone.
 */
let tokenSheet: HTMLStyleElement;

beforeAll(async () => {
  TmTestPickerLayout.field = (await import('@tellma/core/entity-editing')).TmEntityField;
  tokenSheet = document.createElement('style');
  tokenSheet.textContent = [
    tmEmitCss(tmTokensDefault),
    '.tm-shell-frame__main { block-size: 760px !important; } tm-details-host .tm-details { block-size: 100% !important; }',
  ].join('\n');
  document.head.appendChild(tokenSheet);
});

afterAll(() => tokenSheet.remove());

describe('the details picker page', () => {
  let rig: TmEntityRig;
  /** The customers deleted since the field showed them. */
  let gone: Set<number>;

  /** The routed page's layout. */
  function routed(): TmTestPickerLayout {
    return TmTestPickerLayout.instances[0]!;
  }

  /** The picker page's layout. */
  function picked(): TmTestPickerLayout | undefined {
    return TmTestPickerLayout.instances.length > 1 ? TmTestPickerLayout.instances.at(-1) : undefined;
  }

  /** A loader at the document's root, where the modal renders. */
  function root(): HarnessLoader {
    return TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture);
  }

  /** The routed page's own customer field's picker. */
  async function parentPicker(): Promise<TmEntityPickerHarness> {
    const field = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(
      new HarnessPredicate(TmEntityFieldHarness, { ancestor: '.tm-test-picker__parent' }),
    );
    return field.getPicker();
  }

  /**
   * Clicks the open dropdown's footer row with a caption, once the search
   * the typed text started has settled: a loading dropdown shows none.
   *
   * @param picker - The picker.
   * @param caption - The row's caption.
   */
  async function footerRow(picker: TmEntityPickerHarness, caption: string): Promise<void> {
    for (let attempt = 0; attempt < 50; attempt++) {
      for (const option of await picker.getOptions()) {
        if ((await option.isAction()) && (await option.getText()) === caption) {
          return option.click();
        }
      }
      await tmSettle();
    }
    throw new Error(`No footer row reads '${caption}'.`);
  }

  /**
   * Opens customer 5's page and waits for it to land.
   */
  async function openCustomer(): Promise<void> {
    await rig.router.navigateByUrl('/17/customers/5');
    await tmSettleUntil(() => TmTestPickerLayout.instances[0]?.details.status() === 'ready', 'customer 5 lands');
  }

  /**
   * Types into the routed page's customer field and chooses Create….
   *
   * @param typed - The text typed.
   */
  async function create(typed: string): Promise<void> {
    const picker = await parentPicker();
    await picker.typeQuery(typed);
    await tmSettle();
    await picker.open();
    await tmSettle();
    await footerRow(picker, 'New customer…');
    await tmSettleUntil(() => picked()?.details.status() === 'ready' && picked()?.details.mode() === 'create', 'the picker page opens');
  }

  /**
   * Chooses Edit… on the routed page's customer field, set to a customer.
   *
   * @param id - The customer's id.
   */
  async function edit(id: number): Promise<void> {
    rig.names.remember('acme.Customer', [{ id, code: `C-00${id}`, name1: `Customer ${id}` }]);
    routed().chosen.set(id);
    await tmSettle();
    const picker = await parentPicker();
    await picker.open();
    await tmSettle();
    await footerRow(picker, 'Edit…');
  }

  /**
   * Answers the leave question the picker's modal asks, in the modal above it.
   *
   * @param choice - The choice's label.
   */
  async function leave(choice: 'Discard changes' | 'Stay'): Promise<void> {
    await tmSettleUntil(() => document.querySelectorAll('tm-modal-shell').length === 2, 'the leave question opens');
    const question = [...document.querySelectorAll('tm-modal-shell')].at(-1)!;
    [...question.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === choice)!.click();
    await tmSettleUntil(() => document.querySelectorAll('tm-modal-shell').length < 2, 'the leave question closes');
  }

  /** Whether the picker's modal is open. */
  function modalOpen(): boolean {
    return document.querySelector('tm-details-picker-page') !== null;
  }

  /**
   * The grid id of each child grid on screen, in document order.
   *
   * @returns The ids.
   */
  function gridIds(): string[] {
    return [...document.querySelectorAll('tm-grid.tm-child-grid-view__grid')].map((element) =>
      (getDebugNode(element)!.componentInstance as { gridId(): string }).gridId(),
    );
  }

  /** The bodies the page saved. */
  function saves(): TmJsonObject[] {
    return rig.api
      .calls()
      .filter((call) => call.route === 'customers/save')
      .map((call) => call.body as TmJsonObject);
  }

  /** The viewport the suite widened from, restored after each test. */
  let widened: readonly [number, number];

  beforeEach(async () => {
    // Wide and tall, so the large modal and every grid show without scrolling.
    widened = [window.innerWidth, window.innerHeight];
    await browser.viewport(1280, 900);
    TmTestPickerLayout.instances.length = 0;
    gone = new Set();
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPickerLayout));
    // Two content languages, so the customer's name has an Arabic slot.
    rig = await tmEntityRig({ access: { isSystem: true }, languages: 2 });
    rig.api.respond('customers/get', (call: TmFakeApiCall) => {
      const id = (call.body as { readonly id: number }).id;
      if (gone.has(id)) {
        throw new TmApiError({ kind: 'not-found', status: 404, code: 'not-found' });
      }
      return customer(id);
    });
    rig.api.respond('customers/query', { rows: { columns: [], rows: [] } });
    rig.api.respond('customers/save', saved);
  });

  afterEach(async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPage));
    await browser.viewport(...widened);
  });

  it('opens Create… on a large modal with the typed text in the name, saves, and gives the field the new id', async () => {
    await openCustomer();
    await create('Zed Trading');

    // A large modal whose body has no padding, so the page's grey band runs to its edges.
    expect(document.querySelector('.tm-modal-panel--lg.tm-modal-panel--flush tm-details-picker-page')).not.toBeNull();
    // The title reads as the page's crumb and title.
    expect(await (await root().getHarness(TmModalHarness)).getTitle()).toBe('Customers › New customer');
    // The page shows no header of its own, and the typed text is a default, not a change.
    expect(document.querySelector('tm-details-picker-page tm-page-header')).toBeNull();
    expect([picked()!.details.model()['name1'], picked()!.details.dirty()]).toEqual(['Zed Trading', false]);
    expect(document.querySelector<HTMLInputElement>('tm-details-picker-page .tm-test-picker__name')!.value).toBe('Zed Trading');

    picked()!.details.update((model) => ({ ...model, code: 'C-900', customerType: 'Retail', creditLimit: '0' }));
    await tmSettle();
    document.querySelector<HTMLButtonElement>('.tm-details-picker-page__save')!.click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');

    expect(saves()).toEqual([{ entities: [expect.objectContaining({ code: 'C-900', name1: 'Zed Trading' })] }].map((body) => expect.objectContaining(body)));
    expect(routed().parent()).toBe(900);
    // The routed page underneath stays as it was.
    expect([TestBed.inject(Location).path(), routed().details.mode()]).toEqual(['/17/customers/5', 'view']);
  });

  it('seeds the typed text into the display name’s slot for the content language', async () => {
    // An Arabic user, whose content language is the second, over customers whose display name is multilingual.
    vi.spyOn(TestBed.inject(TmLocalization), 'contentSlot').mockReturnValue(2);
    const entities = TestBed.inject(TmEntities);
    const summary = entities.summary.bind(entities);
    vi.spyOn(entities, 'summary').mockImplementation((name) => {
      const found = summary(name);
      return name === 'acme.Customer' && found !== undefined ? { ...found, displayName: { source: 'Name', multilingual: true } } : found;
    });
    await openCustomer();
    await create('Zed');

    expect([picked()!.details.model()['name2'], picked()!.details.model()['name1'] ?? null, picked()!.details.dirty()]).toEqual(['Zed', null, false]);
  });

  it('prefixes a nested picker page’s child grids with its depth', async () => {
    await openCustomer();
    await create('Zed');

    // --- The picker page's own customer field opens a second picker page above it ---
    const field = await root().getHarness(new HarnessPredicate(TmEntityFieldHarness, { ancestor: 'tm-details-picker-page .tm-test-picker__parent' }));
    const picker = await field.getPicker();
    await picker.typeQuery('Yara');
    await tmSettle();
    await picker.open();
    await tmSettle();
    await footerRow(picker, 'New customer…');
    await tmSettleUntil(() => TmTestPickerLayout.instances.length === 3 && picked()?.details.status() === 'ready', 'the nested picker page opens');
    await tmSettleUntil(() => gridIds().length === 3, 'every grid renders');

    expect(gridIds()).toEqual(['details:acme.Customer:Contacts', 'picker.details:acme.Customer:Contacts', 'picker.2.details:acme.Customer:Contacts']);
    expect(picked()!.details.model()['name1']).toBe('Yara');
  });

  it('never hands its lost layout module to the recovery reload, since the page beneath may hold unsaved changes', async () => {
    // The test providers' recovery declines; the spy records whether it was asked.
    const reload = vi.spyOn(TestBed.inject(ɵTmChunkRecovery), 'reload');
    await openCustomer();
    tmLoadTestPage.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    const picker = await parentPicker();
    await picker.typeQuery('Acme');
    await tmSettle();
    await picker.open();
    await tmSettle();
    await footerRow(picker, 'New customer…');
    await tmSettleUntil(() => document.querySelector('tm-details-picker-page tm-error-state') !== null, "the picker page's error state shows");
    await tmSettle();
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps Save off, and the typed text, until its layout has loaded', async () => {
    await openCustomer();
    let land!: () => void;
    tmLoadTestPage.mockImplementation(() => new Promise((resolve) => (land = () => resolve(TmTestPickerLayout))));
    const picker = await parentPicker();
    await picker.typeQuery('Zed');
    await tmSettle();
    await picker.open();
    await tmSettle();
    await footerRow(picker, 'New customer…');
    const save = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('.tm-details-picker-page__save');
    await tmSettleUntil(() => save() !== null, 'the picker page opens');
    await tmSettle();
    expect([picked(), save()!.disabled]).toEqual([undefined, true]);
    save()!.click();
    await tmSettle();
    expect(saves()).toEqual([]);

    land();
    await tmSettleUntil(() => picked() !== undefined && !save()!.disabled, 'the layout renders');
    picked()!.details.update((model) => ({ ...model, code: 'C-900', customerType: 'Retail', creditLimit: '0' }));
    await tmSettle();
    save()!.click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect(saves()).toEqual([expect.objectContaining({ entities: [expect.objectContaining({ name1: 'Zed' })] })]);
  });

  it('opens Edit… in edit mode at once, titled with the record’s name, and saves it into the field', async () => {
    await openCustomer();
    await edit(7);
    await tmSettleUntil(() => picked()?.details.mode() === 'edit' && picked()?.details.status() === 'ready', 'the record opens in edit mode');
    expect(await (await root().getHarness(TmModalHarness)).getTitle()).toBe(
      `Customers › ${rig.names.of('acme.Customer', (customer(7)['entities'] as TmJsonObject[])[0]!)()}`,
    );

    picked()!.details.update((model) => ({ ...model, name1: 'Renamed 7' }));
    await tmSettle();
    document.querySelector<HTMLButtonElement>('.tm-details-picker-page__save')!.click();
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');

    expect(saves()).toEqual([expect.objectContaining({ entities: [expect.objectContaining({ id: 7, name1: 'Renamed 7' })] })]);
    expect(routed().parent()).toBe(7);
  });

  it('closes with no pick when the record is gone, clearing the field', async () => {
    await openCustomer();
    gone.add(8);
    await edit(8);
    await tmSettleUntil(() => !modalOpen() && rig.api.calls().some((call) => call.route === 'customers/get' && (call.body as { readonly id: number }).id === 8), 'the modal closes');
    expect(routed().parent()).toBeNull();
  });

  it('asks before the close button dismisses changes, and Cancel closes once they are discarded, saving nothing', async () => {
    await openCustomer();
    await create('Zed');
    // The picker's typed text opens the new record's name, and is no change yet.
    expect(ɵtmModalsUnsaved()).toEqual([false]);
    picked()!.details.update((model) => ({ ...model, name1: 'Zed Trading' }));
    await tmSettle();
    expect(ɵtmModalsUnsaved()).toEqual([true]);

    await (await root().getHarness(TmModalHarness)).close();
    await leave('Stay');
    expect([modalOpen(), picked()!.details.model()['name1']]).toEqual([true, 'Zed Trading']);

    document.querySelector<HTMLButtonElement>('.tm-details-picker-page__cancel')!.click();
    await leave('Discard changes');
    await tmSettleUntil(() => !modalOpen(), 'the modal closes');
    expect([routed().parent(), saves()]).toEqual([null, []]);
  });

  it("keeps a changed page and says why when the question before the changes are lost cannot load, by Cancel and by the close button", async () => {
    const load = ɵtmDetailsDialogsLoader.load;
    onTestFinished(() => void (ɵtmDetailsDialogsLoader.load = load));
    await openCustomer();
    await create('Zed');
    picked()!.details.update((model) => ({ ...model, name1: 'Zed Trading' }));
    await tmSettle();
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
    ɵtmDetailsDialogsLoader.load = () => Promise.reject(new Error('The chunk failed to load.'));

    document.querySelector<HTMLButtonElement>('.tm-details-picker-page__cancel')!.click();
    await tmSettleUntil(() => present.mock.calls.length === 1, 'Cancel says why');
    await (await root().getHarness(TmModalHarness)).close();
    await tmSettleUntil(() => present.mock.calls.length === 2, 'the close button says why');
    expect(present.mock.calls.map(([error, context]) => [error.kind, context.kind])).toEqual([
      ['offline', 'action'],
      ['offline', 'action'],
    ]);
    expect([modalOpen(), picked()!.details.model()['name1']]).toEqual([true, 'Zed Trading']);
  });

  it('keeps each page’s child grid under its own id, and gives the modal’s band its height', async () => {
    await openCustomer();
    await create('Zed');
    await tmSettleUntil(() => gridIds().length === 2, 'both grids render');

    expect(gridIds()).toEqual(['details:acme.Customer:Contacts', 'picker.details:acme.Customer:Contacts']);
    const band = document.querySelector<HTMLElement>('tm-details-picker-page .tm-details__band')!;
    const style = getComputedStyle(band);
    const padding = parseFloat(style.paddingBlockStart) + parseFloat(style.paddingBlockEnd);
    // The band is a size container: without a definite height from the modal it would collapse to its padding.
    const box = band.getBoundingClientRect();
    expect(box.height).toBeGreaterThan(padding);
    // The layout's first field shows inside it.
    const name = document.querySelector('tm-details-picker-page .tm-test-picker__name')!.getBoundingClientRect();
    expect(name.height).toBeGreaterThan(0);
    expect([name.top >= box.top, name.bottom <= box.bottom]).toEqual([true, true]);
  });

  it('publishes an overlay details context above the routed page’s, with its own form', async () => {
    await openCustomer();
    const contexts = TestBed.inject(TmPageContextHarness);
    expect(contexts.current()).toMatchObject({
      kind: 'details',
      routeTemplate: '/:t/customers/:id',
      overlay: false,
      entity: 'acme.Customer',
      state: { id: 5, mode: 'view', dirty: false },
    });
    expect(contexts.current()?.form).toBeUndefined();

    await create('Zed');
    const overlay = contexts.overlays().find((context) => context.routeTemplate === 'picker:details');
    expect(overlay).toMatchObject({ kind: 'details', overlay: true, entity: 'acme.Customer', title: 'New customer', state: { id: null, mode: 'create', dirty: false } });
    expect(overlay?.form?.fields.map((field) => field.path)).toContain('Name1');
    expect(contexts.current()).toMatchObject({ routeTemplate: '/:t/customers/:id', state: { id: 5, mode: 'view' } });
  });

  it('publishes the form in edit mode, writes a proposal through the field’s node, and shows its glyph until the user edits it', async () => {
    await openCustomer();
    const current = (): ReturnType<TmPageContexts['current']> => TestBed.inject(TmPageContexts).current();
    expect(current()?.form?.propose('Code', 'C-777')).toBeUndefined();
    routed().details.edit();
    await tmSettleUntil(
      () => current()?.form !== undefined && document.querySelector('[data-tm-field="Code"] tm-form-field') !== null && gridIds().length === 1,
      'the form publishes, with the grid',
    );
    const form = current()!.form!;

    expect(form.fields()).toEqual(
      expect.arrayContaining([
        { path: 'Name1', labelKey: 'Name', label: 'Name', value: 'Customer 5', errors: [], editable: true },
        expect.objectContaining({ path: 'Code', value: 'C-005', editable: true }),
        expect.objectContaining({ path: 'CreditLimit', value: '0', editable: false }),
        expect.objectContaining({ path: 'Contacts[0].Name', value: 'Huda' }),
      ]),
    );

    // --- A proposal writes through the node, marks the path and shows the glyph; nothing is saved ---
    expect(form.propose('Code', 'C-777')).toBe(true);
    await tmSettle();
    expect([routed().details.model()['code'], [...form.assisted()], form.dirty()]).toEqual(['C-777', ['Code'], true]);
    expect(document.querySelector('[data-tm-field="Code"] .tm-field-editor__assisted')?.getAttribute('aria-label')).toBeTruthy();
    expect(saves()).toEqual([]);

    // --- Refused: an unknown path, a read-only node, a field the layout shows read-only and a member no field shows ---
    expect(form.propose('Nothing', 'x')).toBe(false);
    expect(form.propose('Id', 99)).toBe(false);
    expect(form.propose('CreditLimit', '5')).toBe(false);
    expect(form.propose('CenterId', 3)).toBe(false);
    expect([routed().details.model()['creditLimit'], routed().details.model()['centerId'], [...form.assisted()]]).toEqual(['0', null, ['Code']]);

    // --- The user's own edit drops the mark and the glyph ---
    routed().details.update((model) => ({ ...model, code: 'C-778' }));
    await tmSettle();
    expect([...form.assisted()]).toEqual([]);
    expect(document.querySelector('[data-tm-field="Code"] .tm-field-editor__assisted')).toBeNull();

    // --- View mode has no form, and refuses a proposal ---
    expect(form.propose('Code', 'C-779')).toBe(true);
    // The edit holds changes, so Cancel asks first.
    const cancelled = routed().details.cancel();
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question opens');
    await (await root().getHarness(TmConfirmHarness)).choose('Discard changes');
    expect(await cancelled).toBe(true);
    await tmSettle();
    expect(current()?.form).toBeUndefined();
    expect(form.propose('Code', 'C-780')).toBe(false);
  });

  it("lists a grid's multilingual column with its first slot's value, and writes a proposal to that slot", async () => {
    // The contacts' Name made a multilingual group, whose column the layout names by the group.
    const { chunk } = tmTestEntities();
    TestBed.resetTestingModule();
    rig = await tmEntityRig({
      access: { isSystem: true },
      languages: 2,
      chunk: {
        ...chunk,
        entities: chunk.entities.map((entity) =>
          entity.name !== 'acme.CustomerContact'
            ? entity
            : {
                ...entity,
                properties: entity.properties.flatMap((property) =>
                  property.name !== 'Name'
                    ? [property]
                    : ([1, 2] as const).map((slot) => ({ ...property, name: `Name${slot}`, json: `name${slot}`, multilingual: { group: 'Name', slot } })),
                ),
              },
        ),
      },
    });
    rig.api.respond('customers/get', () => {
      const result = customer(5);
      const [entity] = result['entities'] as TmJsonObject[];
      return { ...result, entities: [{ ...entity, contacts: [{ id: 105, customerId: 5, name1: 'Huda', name2: 'هدى' }] }] };
    });
    await openCustomer();
    routed().details.edit();
    const contact = (): unknown => TestBed.inject(TmPageContexts).current()?.form?.fields().find((field) => field.path === 'Contacts[0].Name');
    await tmSettleUntil(() => contact() !== undefined, 'the form publishes, with the grid');
    expect(contact()).toMatchObject({ value: 'Huda', editable: true });

    expect(TestBed.inject(TmPageContexts).current()!.form!.propose('Contacts[0].Name', 'Huda Saleh')).toBe(true);
    expect(routed().details.model()['contacts']).toEqual([expect.objectContaining({ name1: 'Huda Saleh', name2: 'هدى' })]);
  });

  it('reports how each Edit was asked for', async () => {
    await openCustomer();
    expect(await TestBed.inject(TmPageContextHarness).invoke('details.edit', {}, 'assistant')).toEqual({ outcome: 'done' });
    await tmSettleUntil(() => routed().details.mode() === 'edit', 'the edit starts');
    expect(
      rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.details.edit')
        .map((item) => item.props),
    ).toEqual([{ via: 'assistant' }]);
  });

  it('lists a failed save’s request error with its trace id', async () => {
    await openCustomer();
    routed().details.edit();
    routed().details.update((model) => ({ ...model, name1: 'Renamed' }));
    rig.api.respond('customers/save', () => {
      throw new TmApiError({ kind: 'server', status: 500, code: 'server-error', traceId: 'trace-9' });
    });
    // The presenter's dialog is not under test.
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const present = vi.spyOn(TmErrorPresenter.prototype, 'present').mockResolvedValue(undefined as never);
    onTestFinished(() => present.mockRestore());
    await routed().details.save();
    await tmSettleUntil(() => present.mock.calls.length > 0, 'the failure is presented');
    expect(TestBed.inject(TmPageContextHarness).current()?.errors).toEqual([expect.objectContaining({ source: 'request', code: 'server-error', traceId: 'trace-9' })]);
  });
});
