// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, DestroyRef, inject, signal } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import type { TmBlobDescriptor, TmEntitiesChunk, TmJsonObject, TmQueryRowSet } from '@tellma/core';
import { TmChildGridHarness, TmDetailsPageHarness, type TmDetailsSummaryHarness, type TmFakeApiCall, tmTestEntities } from '@tellma/core-testing';
import type { TmGridHarness } from '@tellma/core-ui-testing';
import { tmEmitCss, tmTokensDefault } from '@tellma/core-ui-tokens';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmLoadTestPage, tmSettle, tmSettleUntil, TmTestPage } from '../../src/routes/tm-app.testing.util';
import { injectTmDetails, type TmDetailsCollectionRef, type TmDetailsContext } from './tm-details-context';
import { TmDetailsKit } from './tm-details-kit';
import { TM_DETAILS_RECORD, type TmDetailsRecordState } from './tm-details-record';

// Save over a child grid whose cell holds no value to save: text the grid
// rejected, such as a bad number or an unknown entity, or a pick still being
// looked up. The model holds the cell's cleared value meanwhile, which passes
// the form's own checks, so without its own check a save would write it.

/** A customer's contacts, whose grid sits on a tab of its own beside another. */
@Component({
  selector: 'tm-test-cells-layout',
  imports: [TmDetailsKit],
  template: `
    <tm-details-card><tm-field path="Code" /></tm-details-card>
    <tm-details-tabs>
      <tm-details-tab id="contacts" collection="Contacts">
        <ng-template tmDetailsTabContent><tm-child-grid collection="Contacts" [columns]="['Name', 'Amount', 'Center']" /></ng-template>
      </tm-details-tab>
      <tm-details-tab id="general" labelKey="Name">
        <ng-template tmDetailsTabContent><tm-field path="Rank" /></ng-template>
      </tm-details-tab>
    </tm-details-tabs>
  `,
})
class TmTestCellsLayout {
  /** The latest instance. */
  static latest: TmTestCellsLayout | null = null;

  /** The record. */
  readonly details: TmDetailsContext<TmJsonObject> = injectTmDetails<TmJsonObject>();

  /** The record's state behind it, whose uploads the test drives. */
  readonly record: TmDetailsRecordState<TmJsonObject> = inject(TM_DETAILS_RECORD) as TmDetailsRecordState<TmJsonObject>;

  /** Keeps itself for the test. */
  constructor() {
    TmTestCellsLayout.latest = this;
  }
}

/** The recorded entities, a contact also holding an amount and a center, neither required. */
function chunk(): TmEntitiesChunk {
  const recorded = structuredClone(tmTestEntities().chunk) as unknown as { entities: Record<string, unknown>[] };
  const contact = recorded.entities.find((entity) => entity['name'] === 'acme.CustomerContact')!;
  const member = (name: string, type: string, extra: TmJsonObject): TmJsonObject => ({
    name,
    json: name[0]!.toLowerCase() + name.slice(1),
    type,
    queryable: true,
    nullable: true,
    labelKey: `Test_Contact_${name.replace(/Id$/, '')}`,
    excel: true,
    ownership: 'editable',
    ...extra,
  });
  (contact['properties'] as TmJsonObject[]).push(member('Amount', 'decimal', { precision: 19, scale: 2 }), member('CenterId', 'integer', { foreignKeyOf: 'Center' }));
  (contact['navigations'] as TmJsonObject[]).push({
    name: 'Center',
    json: 'center',
    foreignKey: 'CenterId',
    target: 'test.Center',
    kind: 'reference',
    nullable: true,
    labelKey: 'Test_Contact_Center',
  });
  return recorded as unknown as TmEntitiesChunk;
}

/** Customer 5 as its read and its save return it, with two contacts. */
function customer(): TmJsonObject {
  return {
    entities: [
      {
        id: 5,
        code: 'C-005',
        name1: 'Customer 5',
        customerType: 'Retail',
        creditLimit: '0',
        isActive: true,
        modifiedAt: '2026-11-20T08:00:00.0000000+00:00',
        contacts: [
          { id: 105, customerId: 5, name: 'Huda', email: null, amount: '12.50', centerId: 4 },
          { id: 106, customerId: 5, name: 'Omar', email: null, amount: null, centerId: null },
        ],
      },
    ],
    related: { 'test.Center': [{ id: 4, code: 'C-4', name1: 'Sales', isActive: true }] },
    extras: { permissions: [] },
  };
}

/**
 * A lookup's answer that finds no center.
 *
 * @param call - The lookup.
 * @returns The answer.
 */
function noCenter(call: TmFakeApiCall): { rows: TmQueryRowSet } {
  const select = String((call.body as { select: string }).select).split(',');
  return { rows: { columns: select.map((term) => ({ name: term, type: 'String', nullable: true, path: term.split('.'), groupingKey: false })), rows: [] } };
}

/** The unit page loads no token stylesheet and no app stylesheet; the grid's deferred load needs its frame's height. */
let tokenSheet: HTMLStyleElement;

beforeAll(() => {
  tokenSheet = document.createElement('style');
  tokenSheet.textContent = [tmEmitCss(tmTokensDefault), '.tm-shell-frame__main { block-size: 760px !important; } .tm-details { block-size: 100% !important; }'].join('\n');
  document.head.appendChild(tokenSheet);
});

afterAll(() => tokenSheet.remove());

describe("the details save flow over a child grid's cells", () => {
  let rig: TmEntityRig;

  /**
   * Opens customer 5 in edit mode, its contacts' grid ready to edit.
   *
   * @param declaration - More of the customer's declaration.
   * @returns The grid.
   */
  async function editContacts(declaration: TmEntityRigOptions['customer'] = {}): Promise<TmGridHarness> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      chunk: chunk(),
      customer: declaration,
      labels: { en: { Acme_CustomerContact_Plural: 'Contacts', Test_Contact_Amount: 'Amount', Test_Contact_Center: 'Center' } },
    });
    rig.api.respond('customers/get', customer);
    rig.api.respond('customers/save', customer);
    rig.api.respond('centers/query', noCenter);
    await rig.router.navigateByUrl('/17/customers/5');
    await tmSettleUntil(() => TmTestCellsLayout.latest?.details.status() === 'ready', 'the customer lands');
    await (await page()).click('edit');
    await tmSettleUntil(() => document.querySelector('tm-child-grid .tm-grid__row--placeholder') !== null, 'the grid edits');
    await tmSettle();
    return (await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmChildGridHarness)).getGrid();
  }

  /** The page's harness. */
  function page(): Promise<TmDetailsPageHarness> {
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
  }

  /** The record's context. */
  function details(): TmDetailsContext<TmJsonObject> {
    return TmTestCellsLayout.latest!.details;
  }

  /** The contacts' registration. */
  function collection(): TmDetailsCollectionRef {
    return TmTestCellsLayout.latest!.record.collections().get('Contacts')!;
  }

  /** The working copy's contacts. */
  function contacts(): readonly TmJsonObject[] {
    return details().model()['contacts'] as readonly TmJsonObject[];
  }

  /** The records the writes sent. */
  function written(): TmJsonObject[] {
    return rig.api
      .calls()
      .filter((call) => call.route === 'customers/save')
      .map((call: TmFakeApiCall) => (call.body as { readonly entities: readonly TmJsonObject[] }).entities[0]!);
  }

  /** The error summary, once a refused Save has opened it. */
  async function summary(): Promise<TmDetailsSummaryHarness> {
    await tmSettleUntil(() => document.querySelector('tm-details-summary') !== null, 'the summary opens');
    return (await (await page()).getErrorSummary())!;
  }

  /**
   * Types into a cell and commits.
   *
   * @param grid - The grid.
   * @param row - The cell's row.
   * @param col - The cell's column.
   * @param text - The text.
   */
  async function type(grid: TmGridHarness, row: number, col: number, text: string): Promise<void> {
    await grid.openEditor(row, col, 'type', text);
    await grid.commitEditor('enter');
    await tmSettle();
  }

  /** Presses Mod+S where focus is, and settles. */
  async function saveByKey(): Promise<void> {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }));
    await tmSettle();
  }

  beforeEach(() => {
    TmTestCellsLayout.latest = null;
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestCellsLayout));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPage));
    document.querySelectorAll('.cdk-overlay-container').forEach((container) => container.replaceChildren());
  });

  /**
   * Selects a tab and settles.
   *
   * @param index - The tab's index.
   */
  async function openTab(index: number): Promise<void> {
    document.querySelectorAll<HTMLElement>('[role=tab]')[index]!.click();
    await tmSettle();
  }

  /**
   * Holds every lookup of a center open.
   *
   * @returns What answers them, each finding none.
   */
  function holdLookups(): () => void {
    const held: (() => void)[] = [];
    rig.api.respond('centers/query', (call: TmFakeApiCall) => new Promise((resolve) => held.push(() => resolve(noCenter(call)))));
    return () => {
      rig.api.respond('centers/query', noCenter);
      held.forEach((resolve) => resolve());
    };
  }

  /** The summary's items. */
  async function items(): Promise<string[]> {
    return (await summary()).getItemTexts();
  }

  for (const via of ['the button', 'the shortcut'] as const) {
    it(`never saves a bad number as its cleared value, by ${via}, until it is corrected`, async () => {
      const grid = await editContacts();
      await type(grid, 0, 1, 'abc');
      expect(contacts()[0]!['amount']).toBeNull();
      const save = via === 'the button' ? async (): Promise<void> => (await page()).click('save') : saveByKey;
      await save();
      expect(await items()).toEqual(['Contacts · row 1 · Amount: ‘abc’ is not a valid Amount.']);
      expect([written(), details().mode(), await grid.getCellText(0, 1)]).toEqual([[], 'edit', 'abc']);
      expect(collection().invalid()).toBe(1);
      expect(rig.telemetry.recent().filter((item) => item.name === 'tm.details.save').at(-1)?.props).toMatchObject({ outcome: 'client-invalid', errors: '1-3' });

      // --- The item turns Fixed once the cell holds a number, and the next Save writes it ---
      const [item] = await (await summary()).getItems();
      expect(await item!.isFixed()).toBe(false);
      await type(grid, 0, 1, '15');
      expect(await (await (await summary()).getItems())[0]!.isFixed()).toBe(true);
      await save();
      await tmSettleUntil(() => written().length === 1, 'the corrected record is written');
      expect((written()[0]!['contacts'] as TmJsonObject[])[0]!['amount']).toBe('15');
    });
  }

  it('never saves an unknown entity as none', async () => {
    const grid = await editContacts();
    await type(grid, 0, 2, 'Nowhere');
    expect(contacts()[0]!['centerId']).toBeNull();
    await tmSettleUntil(() => collection().invalid() === 1, 'the lookup finds nothing');
    await (await page()).click('save');
    expect(await items()).toEqual(['Contacts · row 1 · Center: No Center named ‘Nowhere’']);
    expect(written()).toEqual([]);
  });

  it('refuses while a cell is still being looked up, and names it', async () => {
    const grid = await editContacts();
    const answer = holdLookups();
    await type(grid, 1, 2, 'Sales');
    await (await page()).click('save');
    expect(await items()).toEqual(['Contacts · row 2 · Center: Not ready to save yet.']);
    expect([written(), collection().pending()]).toEqual([[], 1]);
    answer();
  });

  it("lists the cell of a grid on a hidden tab, and goes to it: its tab opens and the cell takes focus", async () => {
    const grid = await editContacts();
    await type(grid, 0, 1, 'abc');
    await openTab(1);
    expect(document.querySelector('tm-child-grid')!.checkVisibility()).toBe(false);
    await saveByKey();
    const [item] = await (await summary()).getItems();
    expect(written()).toEqual([]);
    await item!.activate();
    await tmSettleUntil(() => document.activeElement?.closest('tm-child-grid') != null, 'the cell takes focus');
    expect(document.querySelector('tm-child-grid')!.checkVisibility()).toBe(true);
    expect(await grid.getActiveCell()).toEqual({ row: 0, col: 1 });
  });

  it('keeps rejected text typed over an empty cell, which leaves the record unchanged', async () => {
    const grid = await editContacts();
    await type(grid, 1, 1, 'abc');
    await details().save();
    expect(await items()).toEqual(['Contacts · row 2 · Amount: ‘abc’ is not a valid Amount.']);
    expect([details().mode(), await grid.getCellText(1, 1)]).toEqual(['edit', 'abc']);
  });

  it('checks the cells again once the uploads it waited for have finished, a clean record included', async () => {
    const grid = await editContacts();
    const answer = holdLookups();
    await type(grid, 1, 2, 'Nowhere');
    let staged!: (blob: TmBlobDescriptor) => void;
    void TmTestCellsLayout.latest!.record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>((resolve) => (staged = resolve))).catch(() => undefined);
    const saving = details().save();
    // The page is inert during the wait, but a lookup begun before it still answers.
    answer();
    await tmSettleUntil(() => collection().invalid() === 1, 'the lookup finds nothing');
    TmTestCellsLayout.latest!.record.uploads.cancel('imageId');
    staged({ id: 900 } as unknown as TmBlobDescriptor);
    expect(await saving).toBe(false);
    expect(details().dirty()).toBe(false);
    expect(await items()).toEqual(['Contacts · row 2 · Center: No Center named ‘Nowhere’']);
    expect(written()).toEqual([]);
  });

  it('checks the cells again once beforeSave has answered', async () => {
    let shape!: () => void;
    const beforeSave = vi.fn((entity: unknown) => new Promise<never>((resolve) => (shape = () => resolve(entity as never))));
    const grid = await editContacts({ beforeSave } as TmEntityRigOptions['customer']);
    await type(grid, 0, 1, '15');
    const saving = details().save();
    await tmSettleUntil(() => beforeSave.mock.calls.length === 1, 'the hook runs');
    await type(grid, 0, 1, 'abc');
    shape();
    expect(await saving).toBe(false);
    expect(await items()).toEqual(['Contacts · row 1 · Amount: ‘abc’ is not a valid Amount.']);
    expect(written()).toEqual([]);
  });

  it("lists a cell once, by the grid's reason, beside the form's other problems", async () => {
    const grid = await editContacts();
    await type(grid, 0, 1, 'abc');
    details().update((record) => ({ ...record, code: null }));
    await (await page()).click('save');
    expect(await items()).toEqual(['Contacts · row 1 · Amount: ‘abc’ is not a valid Amount.', expect.stringMatching(/^Code: /)]);
  });

  it('commits the text of an open editor before it checks, by the shortcut', async () => {
    const grid = await editContacts();
    await grid.openEditor(0, 1, 'type', '99');
    await saveByKey();
    await tmSettleUntil(() => written().length === 1, 'the record is written');
    expect((written()[0]!['contacts'] as TmJsonObject[])[0]!['amount']).toBe('99');
  });

  it('refuses for a collection that counts held cells without naming them, listing it whole', async () => {
    await editContacts();
    const pending = signal(1);
    details().registerCollection('Contacts', { ...collection(), pending, held: undefined }, rig.router.fixture.debugElement.injector.get(DestroyRef));
    await details().save();
    expect(await items()).toEqual(['Contacts: Not ready to save yet.']);
    pending.set(0);
    expect(await details().save()).toBe(true);
  });
});
