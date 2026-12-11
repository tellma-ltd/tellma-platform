// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type TmJsonObject, TmLocalization, tmEnglish } from '@tellma/core';
import { TmImportResultHarness } from '@tellma/core-testing';
import { TM_SEARCH_STRINGS_AR } from '@tellma/locale-ar/search-strings';

import { tmAppRig, type TmAppRigOptions, tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { ɵTM_IMPORT_RESULT_STRINGS_EN } from './tm-import-result-strings';
import { TmImportResultView } from './tm-import-result-view';

// The import result view over each shape it reads: a completed import's
// counts, child counts and warnings; a stopped import's saved rows; a
// refused import's problem body with its errors, the count past the listed
// ones and Copy errors' text; a failed background import's stored result,
// whose members are flat, and a refusal of the caller's access it stored,
// rendered from the server's packs in English and in Arabic; and the
// running bar. Then its Arabic against its English.

/** The server's message of a background import's denied save, as Core's English pack holds it. */
const FORBIDDEN_EN = '{refusal, select, noGrant {This import needs “{resourceLabel}: {actionLabel}”. Ask your administrator to grant it.} outsideFilter {Your “{resourceLabel}: {actionLabel}” permission covers only some of the records this import saves. Ask your administrator if you need them.} restrictedPath {This import can’t read {path} of {resourceLabel}. Ask your administrator if you need it.} other {You don’t have permission for this import. Ask your administrator for access.}}';

/** The same message as Core's Arabic pack holds it. */
const FORBIDDEN_AR = '{refusal, select, noGrant {يتطلب هذا الاستيراد صلاحية «{resourceLabel}: {actionLabel}». اطلب من المسؤول منحك إياها.} outsideFilter {صلاحيتك «{resourceLabel}: {actionLabel}» تشمل بعض السجلات التي يحفظها هذا الاستيراد فقط. اطلب من المسؤول ذلك إن كنت تحتاج إليها.} restrictedPath {لا يمكن لهذا الاستيراد قراءة {path} في {resourceLabel}. اطلب من المسؤول ذلك إن كنت تحتاج إليه.} other {ليست لديك صلاحية لهذا الاستيراد. اطلب من المسؤول منحك الوصول.}}';

/** A page showing the view over a result the spec sets. */
@Component({
  imports: [TmImportResultView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-import-result-view [result]="result()" [running]="running()" [percent]="percent()" />`,
})
class TmResultPage {
  /** The result shown. */
  readonly result = signal<TmJsonObject | null>(null);

  /** Whether the import runs. */
  readonly running = signal(false);

  /** How far the running import has come; `null` while unknown. */
  readonly percent = signal<number | null>(null);
}

/** What a spec drives. */
interface TmRig {
  /** The page. */
  readonly page: TmResultPage;
  /** The view's harness. */
  readonly view: TmImportResultHarness;
}

/**
 * Renders the view over a result.
 *
 * @param result - The result.
 * @param running - Whether the import runs.
 * @param options - The app's languages and strings; the rig's when omitted.
 * @returns What the spec drives.
 */
async function render(result: TmJsonObject | null, running = false, options: TmAppRigOptions = {}): Promise<TmRig> {
  await tmAppRig(options);
  const fixture = TestBed.createComponent(TmResultPage);
  fixture.componentInstance.result.set(result);
  fixture.componentInstance.running.set(running);
  await tmSettle();
  const view = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmImportResultHarness);
  return { page: fixture.componentInstance, view };
}

/**
 * An error or a warning as the wire writes it.
 *
 * @param row - Its Excel row.
 * @param message - Its message.
 * @returns The item.
 */
function item(row: number, message: string): TmJsonObject {
  return { code: 'Required', message, sheet: 'Customers', row, column: 'B', header: 'Name' };
}

describe('TmImportResultView', () => {
  it("shows a completed import's counts, its child rows' counts and its warnings", async () => {
    const { view } = await render({ inserted: 2, updated: 1, childrenInserted: 3, childrenUpdated: 0, childrenDeleted: 1, warnings: [item(4, 'Name was cut.')] });
    expect(await view.getCounts()).toBe('2 added, 1 updated');
    expect(await view.getChildren()).toBe('Child rows: 3 added, 0 updated, 1 deleted');
    expect(await view.hasWarnings()).toBe(true);
    expect(await view.getLines()).toEqual([{ sheet: 'Customers', row: '4', column: 'B (Name)', message: 'Name was cut.' }]);
    expect(await view.getErrors()).toBeNull();
    expect(await view.getCommitted()).toEqual([]);
    expect(await view.hasCopy()).toBe(false);
  });

  it('leaves out the child counts when no child row changed, and the saved rows of an import that ran to its end', async () => {
    const { view } = await render({ inserted: 0, updated: 5, warnings: [], committedRowRanges: [{ from: 2, to: 6 }] });
    expect(await view.getCounts()).toBe('0 added, 5 updated');
    expect(await view.getChildren()).toBeNull();
    expect(await view.hasWarnings()).toBe(false);
    expect(await view.getCommitted()).toEqual([]);
  });

  it('names the rows a stopped import saved', async () => {
    const { view } = await render({ inserted: 40, updated: 0, warnings: [], stopped: true, committedRowRanges: [{ from: 2, to: 21 }, { from: 23, to: 42 }] });
    expect(await view.getCommitted()).toEqual(['Rows 2–21 were saved before the import stopped.', 'Rows 23–42 were saved before the import stopped.']);
  });

  it("lists a refusal's errors, counts the ones past the listed, and copies the listed ones", async () => {
    const errors = Array.from({ length: 101 }, (_, index) => item(index + 2, `Row ${index + 2}\tis wrong`));
    const { view } = await render({ code: 'validation', errors, errorDetails: { totalErrors: 130, committedRowRanges: [{ from: 2, to: 9 }] } });
    expect(await view.getErrors()).toBe('130 errors');
    expect(await view.getLines()).toHaveLength(100);
    expect(await view.getMore()).toBe('and 30 more');
    expect(await view.getCommitted()).toEqual(['Rows 2–9 were saved before the import stopped.']);
    expect(await view.hasCopy()).toBe(true);
  });

  it("reads a failed background import's stored result, whose members are flat, and renders a bare code in the active language", async () => {
    const { view } = await render({ errors: [{ code: 'Excel.Import.Unknown', sheet: 'Customers', row: 2 }], totalErrors: 1, committedRowRanges: [] });
    expect(await view.getErrors()).toBe('1 error');
    expect(await view.getLines()).toEqual([{ sheet: 'Customers', row: '2', column: '', message: 'Excel.Import.Unknown' }]);
  });

  it("renders a stored refusal of the caller's access from the server's packs, with its labels, in English and in Arabic", async () => {
    const denied: TmJsonObject = {
      errors: [
        {
          code: 'Excel.Import.Forbidden',
          arguments: {
            resource: 'acme.Customer',
            action: 'Save',
            reason: 'outside-filter',
            path: null,
            refusal: 'outsideFilter',
            resourceLabel: 'Customers',
            actionLabel: 'Save',
          },
        },
      ],
      totalErrors: 1,
      committedRowRanges: [],
    };
    const { view } = await render(denied, false, {
      languages: [tmEnglish(), { code: 'ar', dir: 'rtl', strings: () => Promise.resolve({ tm: {}, tmUi: {} }) }],
      strings: { en: { Excel_Import_Forbidden: FORBIDDEN_EN }, ar: { Excel_Import_Forbidden: FORBIDDEN_AR } },
    });
    const message = async (): Promise<string> => (await view.getLines())[0]!.message;
    expect(await message()).toBe('Your “Customers: Save” permission covers only some of the records this import saves. Ask your administrator if you need them.');

    TestBed.inject(TmLocalization).setLanguage('ar');
    await tmSettleUntil(() => document.documentElement.dir === 'rtl', 'Arabic loads');
    await tmSettle();
    expect(await message()).toBe('صلاحيتك «Customers: Save» تشمل بعض السجلات التي يحفظها هذا الاستيراد فقط. اطلب من المسؤول ذلك إن كنت تحتاج إليها.');
  });

  it('shows the running bar while the import runs, and nothing else until its result', async () => {
    const { page, view } = await render(null, true);
    expect(await view.isRunning()).toBe(true);
    expect(await view.getCounts()).toBeNull();
    page.running.set(false);
    page.result.set({ inserted: 1, updated: 0, warnings: [] });
    await tmSettle();
    expect(await view.isRunning()).toBe(false);
    expect(await view.getCounts()).toBe('1 added, 0 updated');
  });

  it("fills the bar to the job's percent once it is known, and says it", async () => {
    const { page, view } = await render(null, true);
    expect(await view.getRunning()).toBe('Importing…');
    page.percent.set(40);
    await tmSettle();
    expect(await view.getRunning()).toBe('Importing… 40%');
    expect(document.querySelector('tm-import-result-view [role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('40');
  });

  it('keeps the live region saying "Importing…" while the percent moves, which only the bar and the eye follow', async () => {
    const { page, view } = await render(null, true);
    page.percent.set(40);
    await tmSettle();
    const announced = await view.getRunningAnnouncement();
    page.percent.set(60);
    await tmSettle();

    expect(announced).toBe('Importing…');
    expect(await view.getRunningAnnouncement()).toBe(announced);
    expect(await view.getRunning()).toBe('Importing… 60%');
    expect(document.querySelector('[data-tm-import-running] [aria-hidden="true"]')?.textContent?.trim()).toBe('60%');
  });
});

describe('the import result strings', () => {
  it('have an Arabic for every English key, and no other, each with the English arguments', () => {
    const arabic = TM_SEARCH_STRINGS_AR['importResult'] as Readonly<Record<string, string>>;
    expect(Object.keys(arabic).sort()).toEqual(Object.keys(ɵTM_IMPORT_RESULT_STRINGS_EN).sort());
    const argumentsOf = (message: string): string[] => [...new Set([...message.matchAll(/\{(\w+)/g)].map((match) => match[1]!))].sort();
    for (const [key, message] of Object.entries(ɵTM_IMPORT_RESULT_STRINGS_EN)) {
      expect([key, argumentsOf(arabic[key]!)]).toEqual([key, argumentsOf(message)]);
    }
  });
});
