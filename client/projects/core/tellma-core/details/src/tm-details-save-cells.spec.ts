// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Router } from '@angular/router';
import type { TmBlobDescriptor, TmEntitiesChunk, TmJson, TmJsonObject, TmQueryRowSet } from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import { TmChildGridHarness, TmDetailsPageHarness, type TmDetailsSummaryHarness, type TmFakeApiCall, tmTestEntities } from '@tellma/core-testing';
import { TmConfirmHarness, type TmGridHarness } from '@tellma/core-ui-testing';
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
        <ng-template tmDetailsTabContent>
          @if (shown()) {
            <tm-child-grid collection="Contacts" [columns]="['Name', 'Amount', 'Center']" />
          }
        </ng-template>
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

  /** Whether the layout shows the contacts' grid. */
  readonly shown = signal(true);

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
    await open(declaration);
    await (await page()).click('edit');
    return editing();
  }

  /**
   * Opens customer 5, in the mode its draft leaves it in.
   *
   * @param declaration - More of the customer's declaration.
   * @param draft - A draft the tab's session storage kept, by its key.
   */
  async function open(declaration: TmEntityRigOptions['customer'] = {}, draft?: readonly [string, TmJson]): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      chunk: chunk(),
      customer: declaration,
      labels: { en: { Acme_CustomerContact_Plural: 'Contacts', Test_Contact_Amount: 'Amount', Test_Contact_Center: 'Center' } },
    });
    rig.api.respond('customers/get', customer);
    rig.api.respond('customers/save', customer);
    rig.api.respond('centers/query', noCenter);
    if (draft !== undefined) {
      TestBed.inject(TmDrafts).save(...draft);
    }
    await rig.router.navigateByUrl('/17/customers/5');
    await tmSettleUntil(() => TmTestCellsLayout.latest?.details.status() === 'ready', 'the customer lands');
  }

  /**
   * Waits for the contacts' grid to edit.
   *
   * @returns The grid.
   */
  async function editing(): Promise<TmGridHarness> {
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

  /** Cancels the edit, discarding its changes. */
  async function cancel(): Promise<void> {
    const cancelling = details().cancel();
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question opens');
    await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Discard changes');
    await cancelling;
    await tmSettle();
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
    // Nothing in the working copy changed; the rejected text alone is what the user still has to fix.
    expect([details().dirty(), contacts()[1]!['centerId']]).toEqual([true, null]);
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

  it("refuses on a cell that settled while the form was checked, since the source's own check was skipped for it", async () => {
    const grid = await editContacts();
    const validate = vi.fn(() => undefined);
    Object.assign(TmTestCellsLayout.latest!.record.source, { validate });
    await type(grid, 0, 1, 'abc');
    const cells = collection().held;
    // The text settles right after the first look at the cells, while the checks are under way.
    Object.assign(collection(), { held: () => (queueMicrotask(() => collection().reset!()), cells()) });
    expect([await details().save(), written(), validate.mock.calls.length]).toEqual([false, [], 0]);
    expect(await (await (await summary()).getItems())[0]!.isFixed()).toBe(true);
    // --- The next Save runs the check, and writes ---
    Object.assign(collection(), { held: cells });
    await details().save();
    expect([written().length, validate.mock.calls.length]).toEqual([1, 1]);
  });

  // --- Cancel ---

  for (const [row, over] of [[0, 'a filled cell'], [1, 'an empty cell']] as const) {
    it(`Cancel drops the text rejected over ${over}: the next edit shows the value, and its Save has nothing to refuse`, async () => {
      const grid = await editContacts();
      const before = await grid.getCellText(row, 1);
      await type(grid, row, 1, 'abc');
      await cancel();
      expect([details().mode(), details().dirty(), collection().held()]).toEqual(['view', false, []]);
      await (await page()).click('edit');
      await editing();
      expect(await grid.getCellText(row, 1)).toBe(before);
      expect(await details().save()).toBe(true);
      expect([details().mode(), written()]).toEqual(['view', []]);
    });
  }

  it('Cancel withdraws a lookup in flight: its answer writes nothing into the restored record', async () => {
    const grid = await editContacts();
    const answer = holdLookups();
    await type(grid, 0, 2, 'Nowhere');
    await cancel();
    answer();
    await tmSettle();
    expect([contacts()[0]!['centerId'], collection().invalid(), collection().pending()]).toEqual([4, 0, 0]);
  });

  // --- Unsaved work ---

  it('counts text a grid still holds as unsaved work, over an empty cell too: the badge shows and leaving asks', async () => {
    const grid = await editContacts();
    expect(details().dirty()).toBe(false);
    await type(grid, 1, 1, 'abc');
    expect([contacts()[1]!['amount'], details().dirty()]).toEqual([null, true]);
    expect(await (await page()).getBadges()).toContain('Unsaved changes');
    // A navigation held by the question keeps the app unstable, which a harness would wait on.
    const leaving = TestBed.inject(Router).navigateByUrl('/17/customers/6');
    await tmSettleUntil(() => document.querySelector('tm-modal-shell') !== null, 'the leave question opens');
    [...document.querySelectorAll<HTMLButtonElement>('tm-modal-shell button')].find((button) => button.textContent?.trim() === 'Stay')!.click();
    expect([await leaving, await grid.getCellText(1, 1)]).toEqual([false, 'abc']);

    // --- Nothing is left to lose once the text goes ---
    await grid.clickCell(1, 1);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    await tmSettle();
    expect(collection().held()).toEqual([]);
  });

  // --- Drafts and grids that go away ---

  /**
   * Reloads the tab over the draft customer 5's edit left.
   *
   * @returns The grid, in the edit the draft resumed.
   */
  async function reload(): Promise<TmGridHarness> {
    const key = TmTestCellsLayout.latest!.record.source.draftKey()!;
    await tmSettleUntil(() => TestBed.inject(TmDrafts).load(key) !== undefined, 'the draft is written');
    await tmSettle();
    const draft = TestBed.inject(TmDrafts).load(key)!;
    TestBed.resetTestingModule();
    TmTestCellsLayout.latest = null;
    await open({}, [key, draft]);
    await tmSettleUntil(() => document.querySelector('tm-details-notice') !== null, 'the notice shows');
    return editing();
  }

  it('a restored draft gives a cell whose text was rejected its base value back, says so, and Save sends that value', async () => {
    await type(await editContacts(), 0, 1, 'abc');
    const grid = await reload();
    expect(await (await page()).getNotice()).toBe("Your unsaved changes were restored. 1 change couldn't be carried over.");
    expect([contacts()[0]!['amount'], await grid.getCellText(0, 1)]).toEqual(['12.50', '12.50']);
    await type(grid, 1, 1, '7');
    await details().save();
    expect((written()[0]!['contacts'] as TmJsonObject[]).map((contact) => contact['amount'])).toEqual(['12.50', '7']);
  });

  it('a restored draft gives a cell still being looked up its base value back', async () => {
    const before = await editContacts();
    holdLookups();
    await type(before, 0, 2, 'Nowhere');
    await reload();
    expect(contacts()[0]!['centerId']).toBe(4);
    expect(await (await page()).getNotice()).toContain("1 change couldn't be carried over.");
  });

  it('a draft says so for a new row too, whose cell has no earlier value', async () => {
    const before = await editContacts();
    details().update((record) => ({ ...record, contacts: [...(record['contacts'] as TmJsonObject[]), { id: 'new-1', name: 'Sara', email: null, amount: null, centerId: null }] }));
    await tmSettle();
    await type(before, 2, 1, 'abc');
    await reload();
    expect(contacts().map((contact) => contact['amount'])).toEqual(['12.50', null, null]);
    expect(await (await page()).getNotice()).toContain("1 change couldn't be carried over.");
  });

  it('a record that held only rejected text keeps no draft once the text is gone', async () => {
    const grid = await editContacts();
    const key = TmTestCellsLayout.latest!.record.source.draftKey()!;
    await type(grid, 1, 1, 'abc');
    await tmSettleUntil(() => TestBed.inject(TmDrafts).load(key) !== undefined, 'the draft is written');
    collection().reset!();
    await tmSettle();
    expect([details().dirty(), TestBed.inject(TmDrafts).load(key)]).toEqual([false, undefined]);
  });

  it('counts held text and a picked file that still uploads apart: the record stays dirty until both are gone, and only the text keeps a draft', async () => {
    const grid = await editContacts();
    const { record } = TmTestCellsLayout.latest!;
    const key = record.source.draftKey()!;
    const draft = (): TmJson | undefined => TestBed.inject(TmDrafts).load(key);
    await type(grid, 1, 1, 'abc');
    await tmSettleUntil(() => draft() !== undefined, 'the draft is written');
    void record.uploads.start('imageId', () => new Promise<TmBlobDescriptor>(() => undefined)).catch(() => undefined);
    // The text goes while the file still uploads: its draft goes too, though the record is still dirty.
    collection().reset!();
    await tmSettle();
    expect([details().dirty(), draft()]).toEqual([true, undefined]);
    record.uploads.cancel('imageId');
    expect(details().dirty()).toBe(false);
  });

  it('a grid the layout removes and shows again leaves the base value in the cell whose text went with it', async () => {
    const grid = await editContacts();
    await type(grid, 0, 1, 'abc');
    TmTestCellsLayout.latest!.shown.set(false);
    await tmSettle();
    expect(contacts()[0]!['amount']).toBe('12.50');
    expect(await (await page()).getNotice()).toBe("1 change couldn't be carried over.");
    TmTestCellsLayout.latest!.shown.set(true);
    expect(await (await editing()).getCellText(0, 1)).toBe('12.50');
    await details().save();
    // The amount is the stored one, so nothing the user did not enter is written.
    expect(written().flatMap((record) => (record['contacts'] as TmJsonObject[]).map((contact) => contact['amount']))).toEqual(['12.50', null]);
  });

  it('a grid that goes away with text rejected over an empty cell leaves the record unchanged: clean, no draft, and nothing to save', async () => {
    const grid = await editContacts();
    const key = TmTestCellsLayout.latest!.record.source.draftKey()!;
    await type(grid, 1, 1, 'abc');
    await tmSettleUntil(() => TestBed.inject(TmDrafts).load(key) !== undefined, 'the draft is written');
    TmTestCellsLayout.latest!.shown.set(false);
    await tmSettle();
    expect(await (await page()).getNotice()).toBe("1 change couldn't be carried over.");
    expect([details().dirty(), TestBed.inject(TmDrafts).load(key)]).toEqual([false, undefined]);
    await details().save();
    expect([details().mode(), written()]).toEqual(['view', []]);
  });

  it('commits the text of an open editor before it checks, by the shortcut', async () => {
    const grid = await editContacts();
    await grid.openEditor(0, 1, 'type', '99');
    await saveByKey();
    await tmSettleUntil(() => written().length === 1, 'the record is written');
    expect((written()[0]!['contacts'] as TmJsonObject[])[0]!['amount']).toBe('99');
  });
});
