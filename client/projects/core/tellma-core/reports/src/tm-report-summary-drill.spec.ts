// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT, Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmPageContexts, TmUrls, type TmJsonObject, type TmReportDrill, type TmReportResult } from '@tellma/core';
import { tmReportResultFixture, type TmFakeApiCall } from '@tellma/core-testing';
import { tmIsApplePlatform } from '@tellma/core-ui/keys';
import type { MockInstance } from 'vitest';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import type { TmReportDrillEvent, TmReportHostMode } from './tm-report-context';
import { TmReportHost } from './tm-report-host';

// A summary row's drill-through, end to end: the row's members and its
// measures' conditions become the list's filter, the host navigates with the
// source page and the chips in the history entry's state or opens a new
// tab, a listener or an assistant's answer keeps it from navigating, a
// filter past the list's limit is refused in the notice strip, and under
// leavesOnly the totals row opens nothing. The source page's title is never
// empty, and the `#d=` payload reaches the list's read intact through the
// router.

/** The platform's Mod key, for a click that opens a new tab. */
const MOD: PointerEventInit = tmIsApplePlatform() ? { metaKey: true } : { ctrlKey: true };

/** A host showing a held summary, recording its drills. */
@Component({
  selector: 'tm-report-summary-drill-test',
  imports: [TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: ':host { display: flex; flex-direction: column; block-size: 600px; inline-size: 900px; }',
  template: `
    <tm-report-host
      [report]="{ id: 42 }"
      [declarations]="[]"
      [held]="result()"
      [mode]="mode()"
      [drillable]="drillable()"
      (drill)="drilled.push($event); prevent() && $event.preventDefault()"
    />
  `,
})
class TmReportSummaryDrillTest {
  /** The result. */
  readonly result = input.required<TmReportResult>();

  /** The host's mode. */
  readonly mode = input<TmReportHostMode>('card');

  /** Whether the host drills. */
  readonly drillable = input(true);

  /** Whether the listener keeps the host from navigating. */
  readonly prevent = input(false);

  /** The drills the host emitted. */
  readonly drilled: TmReportDrillEvent[] = [];
}

/** What a test reads of a rendered summary. */
interface TmRendered {
  /** The page's root element. */
  readonly root: HTMLElement;
  /** The test host. */
  readonly test: TmReportSummaryDrillTest;
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The router's navigations, mocked. */
  readonly navigate: MockInstance<Router['navigateByUrl']>;
  /** The window's opens, mocked. */
  readonly open: MockInstance<Window['open']>;
  /** Takes the page down, as leaving it does. */
  readonly leave: () => void;
}

/**
 * A summary of customers by currency, with one measure whose condition
 * applies, and an argument the run had.
 *
 * @param drill - Drill facts over the default.
 * @returns The result.
 */
function byCurrency(drill: Partial<TmReportDrill> = {}): TmReportResult {
  return tmReportResultFixture('Summary', {
    root: 'acme.Customer',
    title: 'Exposure',
    columns: [
      { kind: 'Navigation', path: 'Currency', entity: 'acme.Currency', label1: 'Currency' },
      { role: 'Measure', type: 'Numeric', label1: 'Amount' },
    ],
    rows: [
      [3, 'USD', '10'],
      [null, null, '4'],
    ],
    totals: [null, null, '14'],
    arguments: [
      { key: 'Region', value: 'East‮', source: 'Supplied' },
      { key: 'Tier', source: 'Omitted' },
    ],
    drill: { segment: 'customers', terms: [null, 'CreditLimit > 0'], columns: ['Code', 'Name'], leavesOnly: false, ...drill },
  });
}

/**
 * Renders a summary in the rig, with the window's opens mocked, and the
 * router's navigations too unless they are to happen.
 *
 * @param result - The result.
 * @param inputs - The test host's other inputs.
 * @param navigates - Whether the router's navigations happen, watched rather than mocked.
 * @returns What the test reads.
 */
async function render(
  result: TmReportResult,
  inputs: { mode?: TmReportHostMode; drillable?: boolean; prevent?: boolean } = {},
  navigates = false,
): Promise<TmRendered> {
  const rig = await tmEntityRig({ access: { isSystem: true } });
  const fixture = TestBed.createComponent(TmReportSummaryDrillTest);
  fixture.componentRef.setInput('result', result);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  const router = TestBed.inject(Router);
  const navigate = navigates ? vi.spyOn(router, 'navigateByUrl') : vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  const open = vi.spyOn(TestBed.inject(DOCUMENT).defaultView!, 'open').mockReturnValue(null);
  await tmSettle();
  return { root: fixture.nativeElement as HTMLElement, test: fixture.componentInstance, rig, navigate, open, leave: () => fixture.destroy() };
}

/**
 * Dispatches a pointer event on an element.
 *
 * @param target - The element.
 * @param type - The event's type.
 * @param init - More of the event's members.
 */
function pointer(target: Element, type: string, init: PointerEventInit = {}): void {
  const rect = target.getBoundingClientRect();
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, isPrimary: true, pointerType: 'mouse', clientX: rect.left + 8, clientY: rect.top + 8, ...init }),
  );
}

/**
 * Presses and releases the mouse on a row's first cell, which activates the
 * row, and waits for the drill's code.
 *
 * @param rendered - The rendered summary.
 * @param row - The row's position.
 * @param init - More of the events' members, such as Mod.
 */
async function activate(rendered: TmRendered, row: number, init: PointerEventInit = {}): Promise<void> {
  const cell = rendered.root.querySelector<HTMLElement>(`[data-tm-cell][data-row="${row}"][data-col="0"]`)!;
  pointer(cell, 'pointerdown', init);
  pointer(cell, 'pointerup', init);
  // The drill's code loads on the first drill, if it has not already.
  await import('./tm-report-drill');
  await tmSettle();
}

/**
 * The drill events the telemetry recorded.
 *
 * @param rig - The rig.
 * @returns Their props.
 */
function drills(rig: TmEntityRig): unknown[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.name === 'tm.report.drill')
    .map((item) => item.props);
}

describe('a summary row drill-through', () => {
  afterEach(() => TestBed.resetTestingModule());

  it("opens the list of the row's rows, with the source page and the chips in the entry's state", async () => {
    const rendered = await render(byCurrency());
    await activate(rendered, 0);

    const url = TestBed.inject(TmUrls).list('customers', { filter: 'CurrencyId = 3 and (CreditLimit > 0)', cols: ['Code', 'Name'] });
    const chips = [
      { label: 'Currency', value: 'USD' },
      { label: 'Measure', value: 'Amount' },
      // The argument's own bidi control is gone; the omitted one has no chip.
      { label: 'Region', value: 'East' },
    ];
    // A card's source page is the page it sits on, by its context's title.
    const fromUrl = TestBed.inject(Router).url;
    expect(rendered.navigate.mock.calls).toEqual([[url, { state: { tmDrill: { from: 42, fromUrl, fromTitle: 'Home', chips } } }]]);
    expect(rendered.test.drilled.map((event) => ({ url: event.url, filter: event.filter, columns: event.columns, chips: event.chips, newTab: event.newTab }))).toEqual([
      { url, filter: 'CurrencyId = 3 and (CreditLimit > 0)', columns: ['Code', 'Name'], chips, newTab: false },
    ]);
    expect(drills(rendered.rig)).toEqual([{ from: 'summary', newTab: false, outcome: 'ok' }]);
  });

  it('opens "(None)" as a null key in a new tab with Mod, and the totals row with the measure alone', async () => {
    const rendered = await render(byCurrency());
    const urls = TestBed.inject(TmUrls);
    await activate(rendered, 1, MOD);
    await activate(rendered, 2);
    expect(rendered.open.mock.calls).toEqual([[urls.list('customers', { filter: 'CurrencyId = null and (CreditLimit > 0)', cols: ['Code', 'Name'] }), '_blank', 'noopener']]);
    expect(rendered.navigate.mock.calls.map(([url]) => url)).toEqual([urls.list('customers', { filter: '(CreditLimit > 0)', cols: ['Code', 'Name'] })]);
    expect(rendered.test.drilled[0]?.chips[0]).toEqual({ label: 'Currency', value: '(None)' });
    expect(drills(rendered.rig)).toEqual([
      { from: 'summary', newTab: true, outcome: 'ok' },
      { from: 'summary', newTab: false, outcome: 'ok' },
    ]);
  });

  it('only emits when a listener prevents it, or in an assistant\'s answer', async () => {
    const prevented = await render(byCurrency(), { prevent: true });
    await activate(prevented, 0);
    expect(prevented.test.drilled.map((event) => event.defaultPrevented)).toEqual([true]);
    expect(prevented.navigate).not.toHaveBeenCalled();
    TestBed.resetTestingModule();

    const assistant = await render(byCurrency(), { mode: 'assistant' });
    await activate(assistant, 0, MOD);
    expect(assistant.test.drilled.length).toBe(1);
    expect(assistant.navigate).not.toHaveBeenCalled();
    expect(assistant.open).not.toHaveBeenCalled();
  });

  it("opens nothing once the user left while the drill's code loaded", async () => {
    const rendered = await render(byCurrency());
    const cell = rendered.root.querySelector<HTMLElement>('[data-tm-cell][data-row="0"][data-col="0"]')!;
    pointer(cell, 'pointerdown');
    pointer(cell, 'pointerup');
    rendered.leave();
    await import('./tm-report-drill');
    await tmSettle();
    expect(rendered.navigate).not.toHaveBeenCalled();
    expect(drills(rendered.rig)).toEqual([]);
  });

  it("refuses a filter past the list's limit in the notice strip, and opens nothing", async () => {
    // The customers' list takes a filter of up to 8,192 characters.
    const rendered = await render(byCurrency({ filter: `Code <> '${'x'.repeat(8192)}'` }));
    await activate(rendered, 0);
    await tmSettleUntil(() => rendered.root.querySelector('.tm-report-host__notice') !== null, 'the notice shows');
    expect(rendered.root.querySelector('.tm-report-host__notice-text')?.textContent).toBe('This selection is too detailed to open as a list. Narrow the report first.');
    expect(rendered.navigate).not.toHaveBeenCalled();
    expect(rendered.test.drilled).toEqual([]);
    expect(drills(rendered.rig)).toEqual([{ from: 'summary', newTab: false, outcome: 'too-long' }]);
  });

  it('opens nothing from the totals row under leavesOnly, nor from any row of a host that does not drill', async () => {
    const leaves = await render(byCurrency({ leavesOnly: true }));
    await activate(leaves, 2);
    expect(leaves.navigate).not.toHaveBeenCalled();
    await activate(leaves, 0);
    expect(leaves.navigate).toHaveBeenCalledTimes(1);
    TestBed.resetTestingModule();

    const off = await render(byCurrency(), { drillable: false });
    await activate(off, 0);
    expect(off.navigate).not.toHaveBeenCalled();
    expect(off.test.drilled).toEqual([]);
  });

  it("names the source page by the result's title, then the document's, when the page's own title is empty", async () => {
    const rendered = await render(byCurrency());
    vi.spyOn(TestBed.inject(TmPageContexts), 'current').mockReturnValue({ title: () => '' } as never);
    await activate(rendered, 0);
    expect(rendered.navigate.mock.calls[0]?.[1]).toEqual({ state: { tmDrill: expect.objectContaining({ fromTitle: 'Exposure' }) } });
    TestBed.resetTestingModule();

    const untitled = await render({ ...byCurrency(), title: undefined });
    vi.spyOn(TestBed.inject(TmPageContexts), 'current').mockReturnValue(null);
    TestBed.inject(DOCUMENT).title = 'Acme';
    await activate(untitled, 0);
    expect(untitled.navigate.mock.calls[0]?.[1]).toEqual({ state: { tmDrill: expect.objectContaining({ fromTitle: 'Acme' }) } });
  });

  it("opens the list, through the router, on the very filter the drill wrote, with the source page in the entry's state", async () => {
    const value = "O'Brien #1 & 50% ü/?=";
    const result = tmReportResultFixture('Summary', {
      root: 'acme.Customer',
      title: 'By code',
      columns: [
        { path: 'Code', label1: 'Code' },
        { role: 'Measure', type: 'Numeric', label1: 'Amount' },
      ],
      rows: [[value, '10']],
      drill: { segment: 'customers', terms: [null, 'CreditLimit > 0'], columns: [], leavesOnly: false },
    });
    // The list's code loads up front, so the wait below spends no cold fetch of it.
    await import('@tellma/core/search' as string);
    const rendered = await render(result, {}, true);
    rendered.rig.api.respond('customers/query', (call: TmFakeApiCall) => {
      const terms = String((call.body as TmJsonObject)['select']).split(',');
      return { rows: { columns: terms.map((name) => ({ name, type: 'String', nullable: true, groupingKey: false, path: name.split('.') })), rows: [] }, count: 0 } as unknown as TmJsonObject;
    });
    await activate(rendered, 0);
    const filter = "Code = 'O''Brien #1 & 50% ü/?=' and (CreditLimit > 0)";
    await tmSettleUntil(() => rendered.rig.api.calls().some((call) => call.route === 'customers/query'), 'the list reads');
    expect(rendered.rig.api.calls().find((call) => call.route === 'customers/query')?.body).toEqual(expect.objectContaining({ filters: [filter] }));
    expect(TestBed.inject(Router).url).toBe(TestBed.inject(TmUrls).list('customers', { filter }));
    expect((TestBed.inject(Location).getState() as { readonly tmDrill?: { readonly fromTitle?: string } }).tmDrill?.fromTitle).toBe('Home');
  });
});
