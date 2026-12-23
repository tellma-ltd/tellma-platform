// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  TM_NOW,
  TmApiError,
  tmCodedReport,
  tmFeature,
  tmInlineReport,
  tmPage,
  TmPreferences,
  tmPreferenceKey,
  type TmJsonObject,
  type TmReportArgs,
  type TmReportArgumentValue,
  type TmReportDocument,
  type TmReportParameter,
  type TmReportRef,
} from '@tellma/core';
import { TmPageState, tmPageStateKey } from '@tellma/core/memory';
import { tmReportResultFixture, type TmFakeApiCall } from '@tellma/core-testing';
import { TmBreakpoints } from '@tellma/core-ui';
import { TmModal } from '@tellma/core-ui/modal';
import { ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmReportHost } from './tm-report-host';

// The report host in page mode on a routed page: where its starting
// arguments come from (the URL, the page state, the remembered values),
// the URL it writes on a commit and from each run's echo, the remembered
// values it keeps, the page state it saves as the page leaves and restores
// on the way back, and the bar's fields, its waiting state and Fill in.

/** The page's path and its page-state key. */
const PATH = '/17/acme-report';
const KEY = tmPageStateKey(PATH);

/** A stored summary's parameters: a required date with a default, an optional flag and a customer. */
const STORED_PARAMETERS: readonly TmReportParameter[] = [
  { key: 'From', type: 'Date', required: true, default: 'startOfYear(today())' },
  { key: 'Posted', type: 'Bool' },
  { key: 'Customer', type: 'Numeric', entity: 'acme.Customer' },
];

/** The coded report's metadata entry: a required date and an optional, undefaulted year. */
const CODED = {
  key: 'acme-credit-exposure',
  feature: 'acme',
  route: 'acme-reports/credit-exposure',
  securable: ['acme.Customer', 'Read'],
  kind: 'Summary',
  titleKey: 'Acme_Report_CreditExposure',
  export: 'Platform',
  parameters: [
    { key: 'AsOf', type: 'Date', required: true },
    { key: 'Year', type: 'Numeric', display: 'integer', integer: true },
    { key: 'Region', type: 'String', hasDefault: true },
  ],
} as const;

/** An inline report with a required parameter. */
const INLINE = tmInlineReport('acme.balances', {
  root: 'acme.Customer',
  kind: 'List',
  document: { formatVersion: 2, parameters: [{ key: 'AsOf', type: 'Date', required: true }], list: { columns: [{ path: 'Name' }] } } as TmReportDocument,
});

/** The keys the reports under test declare, in lower case. */
const DECLARED = ['from', 'posted', 'customer', 'asof', 'year', 'region'];

/**
 * A server that answers each run with rows and an echo of what the run
 * sent: each declared value as supplied, `null` as an omission, and `From`
 * at its default when the run left it out.
 *
 * @param rows - The rows.
 * @returns The responder.
 */
function echoing(rows: readonly (readonly string[])[] = [['Acme']]): (call: TmFakeApiCall) => unknown {
  return (call) => {
    const sent = argsOf(call);
    // A key no parameter declares is ignored, as the server ignores it.
    const echo: TmReportArgumentValue[] = Object.entries(sent)
      .filter(([key]) => DECLARED.includes(key.toLowerCase()))
      .map(([key, value]) => (value === null ? { key, source: 'Omitted' } : { key, value, source: 'Supplied' }));
    if (!Object.keys(sent).some((key) => key.toLowerCase() === 'from')) {
      echo.push({ key: 'From', value: '2026-01-01', source: 'Default' });
    }
    return tmReportResultFixture('Summary', { id: 42, root: 'acme.Customer', columns: [{ path: 'Name', label1: 'Name' }], rows, arguments: echo });
  };
}

/** What the page under test shows: set before each navigation to it. */
const shown = {
  report: signal<TmReportRef>({ id: 42 }),
  declarations: signal<readonly TmReportParameter[] | undefined>(STORED_PARAMETERS),
  modifiedAt: signal<string | undefined>(undefined),
};

/** The report page under test: one host in page mode, remembering under its path. */
@Component({
  selector: 'tm-report-page-test',
  imports: [TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: ':host { display: flex; flex-direction: column; block-size: 600px; inline-size: 900px; }',
  template: `
    <tm-report-host
      mode="page"
      [report]="report()"
      [declarations]="declarations()"
      [modifiedAt]="modifiedAt()"
      [stateKey]="key"
    />
  `,
})
class TmReportPageTest {
  readonly report = shown.report;
  readonly declarations = shown.declarations;
  readonly modifiedAt = shown.modifiedAt;
  readonly key = KEY;
}

/** The test clock, in milliseconds. */
let now = Date.UTC(2026, 11, 9, 10, 0);

/** Whether the viewport reaches `sm`, where the bar shows its fields. */
const wide = signal(true);

/**
 * Starts the rig with the page, the coded report and a movable clock.
 *
 * @returns The rig.
 */
async function rig(): Promise<TmEntityRig> {
  return tmEntityRig({
    pages: [tmPage('acme-report', { component: () => Promise.resolve(TmReportPageTest), titleKey: 'Name' })],
    metadata: { codedReports: [CODED] },
    features: [tmFeature({ key: 'gl', reports: [tmCodedReport('acme-credit-exposure', {})] })],
    providers: [
      { provide: TM_NOW, useValue: () => now },
      { provide: TmBreakpoints, useValue: { current: computed(() => (wide() ? 'xl' : 'xs')), atLeast: () => wide.asReadonly() } },
    ],
  });
}

/**
 * Navigates to the page and lets its runs land.
 *
 * @param on - The rig.
 * @param url - The address, the page's path with a query.
 * @returns The page's host.
 */
async function open(on: TmEntityRig, url = PATH): Promise<TmReportHost> {
  await on.router.navigateByUrl(url);
  const host = (): TmReportHost | undefined => on.router.fixture.debugElement.query(By.directive(TmReportHost))?.componentInstance as TmReportHost | undefined;
  await tmSettleUntil(() => host() !== undefined, 'the page renders');
  await tmSettle();
  return host()!;
}

/**
 * The calls to a route.
 *
 * @param on - The rig.
 * @param route - The route.
 * @returns The calls, oldest first.
 */
function calls(on: TmEntityRig, route = 'reports/run'): readonly TmFakeApiCall[] {
  return on.api.calls().filter((call) => call.route === route);
}

/**
 * A call's arguments.
 *
 * @param call - The call.
 * @returns Its `arguments`, or its body for a coded report's route.
 */
function argsOf(call: TmFakeApiCall | undefined): TmJsonObject {
  const body = call?.body as TmJsonObject;
  return (body['arguments'] as TmJsonObject | undefined) ?? body;
}

/**
 * The events of one name recorded so far.
 *
 * @param on - The rig.
 * @param name - The event's name.
 * @returns Each event's properties.
 */
function events(on: TmEntityRig, name: string): Record<string, unknown>[] {
  return on.telemetry
    .recent()
    .filter((item) => item.kind === 'event' && item.name === name)
    .map((item) => ({ ...item.props }));
}

/**
 * The page's root element.
 *
 * @param on - The rig.
 * @returns It.
 */
function root(on: TmEntityRig): HTMLElement {
  return on.router.fixture.nativeElement as HTMLElement;
}

/**
 * An element of the page once it renders: the parameter bar and the band's
 * states load in chunks of their own, which settling the page does not
 * wait for.
 *
 * @param on - The rig.
 * @param selector - Its selector.
 * @returns It.
 */
async function rendered<T extends HTMLElement>(on: TmEntityRig, selector: string): Promise<T> {
  await tmSettleUntil(() => root(on).querySelector(selector) !== null, `"${selector}" renders`);
  return root(on).querySelector<T>(selector)!;
}

/** The current address. */
function address(): string {
  return TestBed.inject(Location).path(true);
}

/**
 * A report's remembered values.
 *
 * @param name - The report's id or key.
 * @returns The stored values.
 */
function remembered(name: string | number): { v: 1; args: TmReportArgs } {
  return TestBed.inject(TmPreferences).get(tmPreferenceKey<{ v: 1; args: TmReportArgs }>(`report.${name}.params`, 'write-behind', { v: 1, args: {} }))();
}

/**
 * A 422 that refuses a value as invalid.
 *
 * @param key - The parameter's key.
 * @returns The error.
 */
function argumentInvalid(key: string): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: { code: 'validation', instance: 't', status: 422, errors: [{ code: 'Report.ArgumentInvalid', path: `arguments.${key}`, arguments: { key, type: 'Bool' } }] },
  });
}

describe('TmReportHost in page mode', () => {
  beforeEach(() => {
    now = Date.UTC(2026, 11, 9, 10, 0);
    wide.set(true);
    shown.report.set({ id: 42 });
    shown.declarations.set(STORED_PARAMETERS);
    shown.modifiedAt.set(undefined);
  });

  afterEach(() => TestBed.resetTestingModule());

  describe('a stored report', () => {
    it("reads the record beside a run that sends the URL's text, p.Key= as null, and nothing without p.*", async () => {
      shown.declarations.set(undefined);
      const on = await rig();
      on.api.respond('reports/get', { entities: [{ id: 42, kind: 'Summary', definitionJson: JSON.stringify({ formatVersion: 2, parameters: STORED_PARAMETERS, summary: { columns: [] } }) }] });
      on.api.respond('reports/run', echoing());
      await open(on, `${PATH}?p.Posted=true&p.From=&p.Customer=1012`);
      expect(calls(on, 'reports/get').length).toBe(1);
      expect(calls(on).length).toBe(1);
      expect(argsOf(calls(on)[0])).toEqual({ Posted: 'true', From: null, Customer: '1012' });

      await on.router.navigateByUrl('/17');
      TestBed.inject(TmPageState).forget(KEY);
      await open(on, PATH);
      expect(argsOf(calls(on).at(-1))).toEqual({});
    });

    it('rewrites the URL from the echo in the declared spelling and order, dropping a key no parameter has and recording it', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      await open(on, `${PATH}?tab=all&p.other=1&p.posted=true#top`);
      expect(argsOf(calls(on)[0])).toEqual({ other: '1', Posted: 'true' });
      await tmSettleUntil(() => address() === `${PATH}?tab=all&p.Posted=true#top`, 'the URL follows the echo');
      expect(events(on, 'tm.report.arg-dropped')).toEqual([{ reason: 'unknown' }]);
      // The page's own write is no navigation to follow: nothing runs again.
      expect(calls(on).length).toBe(1);
    });

    it('applies the arguments of a link to the same page, which the router answers with the page it shows', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const host = await open(on, `${PATH}?p.Posted=true`);
      await tmSettleUntil(() => address() === `${PATH}?p.Posted=true`, 'the URL follows the echo');
      expect(calls(on).length).toBe(1);

      const same = await open(on, `${PATH}?p.Posted=false&p.Customer=7`);
      expect(same).toBe(host);
      expect(host.args()).toEqual({ Posted: 'false', Customer: '7' });
      expect(calls(on).length).toBe(2);
      expect(argsOf(calls(on)[1])).toEqual({ Posted: 'false', Customer: '7' });
      // A followed link's arguments are its own: the remembered values stay as they were.
      expect(remembered(42)).toEqual({ v: 1, args: {} });
    });

    it("keeps the arguments and the remembered values on the report's own link, and writes them back to the address", async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const host = await open(on);
      host.setArgs({ Customer: 7 });
      await tmSettle();
      expect(address()).toBe(`${PATH}?p.Customer=7`);
      const runs = calls(on).length;

      // --- The menu's link to this report: no p.* ---
      expect(await open(on, PATH)).toBe(host);
      expect(host.args()).toEqual({ Customer: 7 });
      expect(remembered(42)).toEqual({ v: 1, args: { Customer: 7 } });
      expect(calls(on).length).toBe(runs);
      await tmSettleUntil(() => address() === `${PATH}?p.Customer=7`, 'the address shows the arguments again');
    });

    it('keeps the restored arguments on a navigation to a fragment of the page', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const first = await open(on);
      first.setArgs({ Customer: 7 });
      await tmSettle();
      await on.router.navigateByUrl('/17');
      TestBed.inject(TmPreferences).reset(tmPreferenceKey('report.42.params', 'write-behind', { v: 1, args: {} }));

      // --- Back with no p.*: the page state, whose arguments the address shows ---
      const host = await open(on, PATH);
      const runs = calls(on).length;
      expect(host.args()).toEqual({ Customer: 7 });
      await tmSettleUntil(() => address() === `${PATH}?p.Customer=7`, 'the address shows the restored arguments');

      expect(await open(on, `${PATH}#totals`)).toBe(host);
      expect(host.args()).toEqual({ Customer: 7 });
      expect(calls(on).length).toBe(runs);
      expect(host.result()).toBeDefined();
    });

    it("marks a field whose text a 422 Report.ArgumentInvalid refused, and waits", async () => {
      const on = await rig();
      on.api.respond('reports/run', () => Promise.reject(argumentInvalid('Posted')));
      const host = await open(on, `${PATH}?p.Posted=maybe`);
      expect(host.status()).toBe('waiting');
      expect(host.ɵinvalid()).toEqual(['posted']);
      const field = await rendered(on, 'tm-report-parameter-field[data-key="Posted"]');
      await tmSettleUntil(() => field.textContent!.includes('This value is not valid.'), "the field's error");
      expect(root(on).querySelector('tm-report-parameter-field[data-key="From"]')!.textContent).not.toContain('This value is not valid.');
    });

    it("checks the address's keys against the opening run's echo only, not a later run's", async () => {
      shown.declarations.set(undefined);
      const on = await rig();
      on.api.respond('reports/get', { entities: [{ id: 42, kind: 'Summary', definitionJson: JSON.stringify({ formatVersion: 2, parameters: STORED_PARAMETERS, summary: { columns: [] } }) }] });
      on.api.respond('reports/run', () => Promise.reject(argumentInvalid('Posted')));
      const host = await open(on, `${PATH}?p.Posted=maybe`);
      expect(host.status()).toBe('waiting');

      // --- Reset runs with no Posted; its echo leaves it out, which is no unknown key ---
      on.api.respond('reports/run', echoing());
      host.ɵreset();
      await tmSettle();
      expect(host.status()).toBe('ready');
      expect(events(on, 'tm.report.arg-dropped')).toEqual([]);
    });
  });

  describe('commits', () => {
    it('writes the URL and the remembered values of the parameters with no default, and resets them on Reset', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const host = await open(on);
      host.setArgs({ From: '2026-03-01', Posted: true, Customer: 1012 });
      await tmSettle();
      expect(address()).toBe(`${PATH}?p.From=2026-03-01&p.Posted=true&p.Customer=1012`);
      const values = tmPreferenceKey<{ v: 1; args: TmReportArgs }>('report.42.params', 'write-behind', { v: 1, args: {} });
      expect(TestBed.inject(TmPreferences).get(values)()).toEqual({ v: 1, args: { Posted: true, Customer: 1012 } });

      host.setArgs({ posted: null });
      await tmSettle();
      expect(host.args()).toEqual({ From: '2026-03-01', Customer: 1012, posted: null });
      expect(address()).toBe(`${PATH}?p.From=2026-03-01&p.Customer=1012`);

      (await rendered(on, '.tm-report-parameter-bar__reset')).click();
      await tmSettle();
      expect(host.args()).toEqual({});
      expect(address()).toBe(PATH);
      expect(TestBed.inject(TmPreferences).get(values)()).toEqual({ v: 1, args: {} });
      expect((root(on).querySelector('.tm-report-parameter-bar__reset') as HTMLButtonElement).disabled).toBe(true);
    });
  });

  describe('keys', () => {
    it("runs the same arguments again on Mod+Enter in a field, after the field commits what it holds", async () => {
      shown.declarations.set([{ key: 'Region', type: 'String' }]);
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const host = await open(on);
      const input = root(on).querySelector<HTMLInputElement>('tm-report-parameter-field[data-key="Region"] input')!;
      const runs = calls(on).length;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
      await tmSettle();
      expect(calls(on).length).toBe(runs + 1);
      expect(host.generation()).toBe(1);

      input.value = 'East';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
      await tmSettle();
      expect(calls(on).length).toBe(runs + 2);
      expect(argsOf(calls(on).at(-1))).toEqual({ Region: 'East' });
    });
  });

  describe('below sm', () => {
    it('shows a Parameters button and a summary, whose drawer holds each field until Apply commits them at once', async () => {
      wide.set(false);
      shown.declarations.set([
        { key: 'Region', type: 'String' },
        { key: 'Year', type: 'Numeric', display: 'integer', format: { grouping: false } },
      ]);
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const host = await open(on, `${PATH}?p.Region=West`);
      expect((await rendered(on, '.tm-report-parameter-bar__summary')).textContent!.trim()).toBe('Region: West');

      root(on).querySelector<HTMLButtonElement>('.tm-report-parameter-bar__compact button')!.click();
      const input = (key: string): HTMLInputElement | null => document.querySelector(`tm-report-parameter-drawer tm-report-parameter-field[data-key="${key}"] input`);
      await tmSettleUntil(() => input('Region') !== null && input('Year') !== null, 'the drawer opens with its fields');
      const runs = calls(on).length;
      // Text typed in a field and not yet left is nowhere else either.
      expect(ɵtmModalsUnsaved()).toEqual([false]);
      input('Region')!.value = 'Ea';
      input('Region')!.dispatchEvent(new Event('input'));
      expect(ɵtmModalsUnsaved()).toEqual([true]);
      for (const [key, text] of [['Region', 'East'], ['Year', '2026']] as const) {
        const field = input(key)!;
        field.value = text;
        field.dispatchEvent(new Event('input'));
        field.dispatchEvent(new Event('blur'));
      }
      await tmSettle();
      expect(calls(on).length).toBe(runs);
      // The held changes are nowhere but in the drawer.
      expect(ɵtmModalsUnsaved()).toEqual([true]);

      [...document.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent!.trim() === 'Apply')!.click();
      await tmSettle();
      expect(calls(on).length).toBe(runs + 1);
      expect(host.args()).toEqual({ Region: 'East', Year: 2026 });
      expect(root(on).querySelector('.tm-report-parameter-bar__summary')!.textContent!.trim()).toBe('Region: East · Year: 2026');
    });
  });

  describe('below sm, left', () => {
    it('opens no drawer over the page the user went to while its code loaded', async () => {
      wide.set(false);
      const on = await rig();
      on.api.respond('reports/run', echoing());
      await open(on);
      const drawer = vi.spyOn(TestBed.inject(TmModal), 'open');
      (await rendered(on, '.tm-report-parameter-bar__compact button')).click();
      on.router.fixture.destroy();
      await Promise.all([import('@tellma/core-ui/modal'), import('./tm-report-parameter-drawer')]);
      await tmSettle();
      expect(drawer).not.toHaveBeenCalled();
    });
  });

  describe('below sm, waiting', () => {
    it("opens the drawer on Fill in, its refused field marked and focused", async () => {
      wide.set(false);
      const on = await rig();
      on.api.respond('reports/run', () => Promise.reject(argumentInvalid('Posted')));
      await open(on, `${PATH}?p.Posted=maybe`);
      await tmSettleUntil(() => root(on).querySelector('tm-report-parameter-bar button') !== null, 'the bar loads');
      (await rendered(on, 'tm-empty-state[data-state="waiting"] button')).click();
      const field = (): Element | null => document.querySelector('tm-report-parameter-drawer tm-report-parameter-field[data-key="Posted"]');
      await tmSettleUntil(() => field()?.textContent?.includes('This value is not valid.') === true, "the drawer's field shows the error");
      await tmSettleUntil(() => field()!.contains(document.activeElement), 'the refused field takes the focus');
      expect(document.querySelector('tm-report-parameter-drawer tm-report-parameter-field[data-key="From"]')!.textContent).not.toContain('This value is not valid.');
    });
  });

  describe('precedence', () => {
    it('opens over the URL, else the page state, else the remembered values; the URL defines every argument', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const host = await open(on);
      host.setArgs({ Posted: true });
      await tmSettle();

      // --- Back with no p.*: the page state's arguments and result, with no run ---
      await on.router.navigateByUrl('/17');
      let runs = calls(on).length;
      const restored = await open(on, PATH);
      expect(calls(on).length).toBe(runs);
      expect(restored.args()).toEqual({ Posted: true });
      expect(restored.result()).toBeDefined();
      await tmSettleUntil(() => address() === `${PATH}?p.Posted=true`, 'the address shows the restored arguments');

      // --- A link with p.*: its arguments whole, over the page state ---
      await on.router.navigateByUrl('/17');
      runs = calls(on).length;
      const linked = await open(on, `${PATH}?p.Customer=7`);
      expect(linked.args()).toEqual({ Customer: '7' });
      expect(argsOf(calls(on).at(-1))).toEqual({ Customer: '7' });
      expect(calls(on).length).toBe(runs + 1);

      // --- Neither: the remembered values, which only a commit writes ---
      await on.router.navigateByUrl('/17');
      TestBed.inject(TmPageState).forget(KEY);
      const remembered = await open(on, PATH);
      expect(remembered.args()).toEqual({ Posted: true });
    });

    it("remembers a coded report's values under its key, never a defaulted parameter's, and reads them back typed", async () => {
      shown.report.set({ key: 'acme-credit-exposure' });
      shown.declarations.set(undefined);
      const on = await rig();
      on.api.respond('acme-reports/credit-exposure', echoing());
      const host = await open(on, `${PATH}?p.asof=2026-10-20&p.Year=2026&p.Region=East&p.Bad=1`);
      expect(host.args()).toEqual({ AsOf: '2026-10-20', Year: 2026, Region: 'East' });
      expect(argsOf(calls(on, 'acme-reports/credit-exposure')[0])).toEqual({ asOf: '2026-10-20', year: 2026, region: 'East' });
      expect(events(on, 'tm.report.arg-dropped')).toEqual([{ reason: 'unknown' }]);

      host.setArgs({ Year: 2025 });
      await tmSettle();
      const values = tmPreferenceKey<{ v: 1; args: TmReportArgs }>('report.acme-credit-exposure.params', 'write-behind', { v: 1, args: {} });
      expect(TestBed.inject(TmPreferences).get(values)()).toEqual({ v: 1, args: { AsOf: '2026-10-20', Year: 2025 } });

      await on.router.navigateByUrl('/17');
      TestBed.inject(TmPageState).forget(KEY);
      const back = await open(on, PATH);
      expect(back.args()).toEqual({ AsOf: '2026-10-20', Year: 2025 });
      expect(events(on, 'tm.report.arg-dropped')).toEqual([{ reason: 'unknown' }]);
    });

    it('drops text the typed codec refuses, recording why', async () => {
      shown.report.set({ key: 'acme-credit-exposure' });
      shown.declarations.set(undefined);
      const on = await rig();
      on.api.respond('acme-reports/credit-exposure', echoing());
      const host = await open(on, `${PATH}?p.AsOf=2026-10-20&p.Year=20.5`);
      expect(host.args()).toEqual({ AsOf: '2026-10-20' });
      expect(events(on, 'tm.report.arg-dropped')).toEqual([{ reason: 'invalid' }]);
    });
  });

  describe('waiting', () => {
    it('waits with no request for a coded report and an inline report whose required parameter is empty, and Fill in focuses its field', async () => {
      for (const report of [{ key: 'acme-credit-exposure' }, INLINE] as const) {
        shown.report.set(report);
        shown.declarations.set(undefined);
        const on = await rig();
        on.api.respond('acme-reports/credit-exposure', echoing());
        on.api.respond('reports/run', echoing());
        const host = await open(on);
        expect(host.status()).toBe('waiting');
        expect(on.api.calls().filter((call) => call.route === 'reports/run' || call.route === 'acme-reports/credit-exposure')).toEqual([]);
        const action = root(on).querySelector<HTMLButtonElement>('tm-empty-state[data-state="waiting"] button')!;
        expect(action.textContent!.trim()).toBe('Fill in');
        await tmSettleUntil(() => root(on).querySelector('tm-report-parameter-field[data-key="AsOf"] input, tm-report-parameter-field[data-key="AsOf"] [tabindex="0"]') !== null, 'the field loads');
        action.click();
        await tmSettle();
        expect(root(on).querySelector('tm-report-parameter-field[data-key="AsOf"]')!.contains(document.activeElement)).toBe(true);
        TestBed.resetTestingModule();
      }
    });

    it('waits, sending nothing, when a required field with a default is cleared', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const host = await open(on);
      const runs = calls(on).length;
      host.setArgs({ From: null });
      await tmSettle();
      expect(host.status()).toBe('waiting');
      expect(calls(on).length).toBe(runs);
    });
  });

  describe('page state', () => {
    it('restores the held result with its page, expansion, widths and display, and runs nothing while fresh', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing([['Acme'], ['Zeta']]));
      const host = await open(on);
      host.expansion.set({ rows: [3], columns: [] });
      host.ɵwidths.set({ rowHeader: 240, measures: [96] });
      host.asTable.set(true);
      host.ɵscroll.set({ top: 120, left: 0 });

      await on.router.navigateByUrl('/17');
      const runs = calls(on).length;
      now += 4 * 60_000;
      const back = await open(on);
      expect(calls(on).length).toBe(runs);
      expect(back.result()?.table?.rows.rows).toEqual([['Acme'], ['Zeta']]);
      expect(back.expansion()).toEqual({ rows: [3], columns: [] });
      expect(back.ɵwidths()).toEqual({ rowHeader: 240, measures: [96] });
      expect(back.asTable()).toBe(true);
      expect(back.ɵscroll()).toEqual({ top: 120, left: 0 });
      expect(events(on, 'tm.report.restored')).toEqual([{ stale: false }]);
    });

    it('runs a restored result as reloading after five minutes and when marked stale, timed as a restore', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      await open(on);

      // --- Older than five minutes ---
      await on.router.navigateByUrl('/17');
      now += 5 * 60_000 + 1;
      let runs = calls(on).length;
      const old = await open(on);
      expect(calls(on).length).toBe(runs + 1);
      expect(old.result()).toBeDefined();

      // --- Marked stale by a write ---
      await on.router.navigateByUrl('/17');
      TestBed.inject(TmPageState).markStale({ tenantId: 17 });
      runs = calls(on).length;
      await open(on);
      expect(calls(on).length).toBe(runs + 1);
      expect(events(on, 'tm.report.restored')).toEqual([{ stale: true }, { stale: true }]);
      const restores = on.telemetry.recent().filter((item) => item.kind === 'timing' && item.name === 'tm.report.run' && item.props['trigger'] === 'restore');
      expect(restores.length).toBe(2);
    });

    it('restores under an address with the same p.*, an omission the writer leaves out included, with no run', async () => {
      const on = await rig();
      on.api.respond('reports/run', echoing());
      const host = await open(on);
      host.setArgs({ Posted: null, Customer: 7 });
      await tmSettle();
      expect(address()).toBe(`${PATH}?p.Customer=7`);

      // --- Back over the address the commit wrote, with the parameters declared ---
      await on.router.navigateByUrl('/17');
      let runs = calls(on).length;
      const back = await open(on, `${PATH}?p.Customer=7`);
      expect(calls(on).length).toBe(runs);
      expect(back.args()).toEqual({ Posted: null, Customer: 7 });
      expect(back.result()).toBeDefined();

      // --- The same, with the parameters unknown until the record lands ---
      shown.declarations.set(undefined);
      on.api.respond('reports/get', { entities: [{ id: 42, kind: 'Summary', definitionJson: JSON.stringify({ formatVersion: 2, parameters: STORED_PARAMETERS, summary: { columns: [] } }) }] });
      await on.router.navigateByUrl('/17');
      runs = calls(on).length;
      const raw = await open(on, `${PATH}?p.Customer=7`);
      expect(calls(on).length).toBe(runs);
      expect(raw.result()).toBeDefined();
      expect(events(on, 'tm.report.restored')).toEqual([{ stale: false }, { stale: false }]);
    });

    describe('remembers only the arguments the held result answers', () => {
      /**
       * Opens the page, lands a result over no arguments, then commits
       * `Posted: false` whose run does not land, and leaves.
       *
       * @param after - What becomes of the commit's run.
       * @returns The rig.
       */
      async function commitAndLeave(after: 'pending' | 'failed' | 'cancelled'): Promise<TmEntityRig> {
        const on = await rig();
        on.api.respond('reports/run', echoing());
        const host = await open(on);
        on.api.respond('reports/run', () => (after === 'failed' ? Promise.reject(argumentInvalid('Posted')) : new Promise<never>(() => undefined)));
        host.setArgs({ Posted: false });
        await tmSettle();
        if (after === 'cancelled') {
          host.cancel();
          await tmSettle();
        }
        expect(address()).toBe(`${PATH}?p.Posted=false`);
        expect(host.result()).toBeDefined();
        await on.router.navigateByUrl('/17');
        on.api.respond('reports/run', echoing());
        return on;
      }

      for (const after of ['pending', 'failed', 'cancelled'] as const) {
        it(`with the commit's run ${after}: Back runs the committed arguments, and a return with no p.* shows the result's own`, async () => {
          const on = await commitAndLeave(after);

          // --- Back to the committed address: no remembered result answers it, so it runs ---
          let runs = calls(on).length;
          const back = await open(on, `${PATH}?p.Posted=false`);
          expect(calls(on).length).toBe(runs + 1);
          expect(argsOf(calls(on).at(-1))).toEqual({ Posted: 'false' });
          expect(back.args()).toEqual({ Posted: 'false' });
          expect(events(on, 'tm.report.restored')).toEqual([]);
          TestBed.resetTestingModule();

          // --- A return with no p.*: the held result under the arguments it answers ---
          const again = await commitAndLeave(after);
          runs = calls(again).length;
          const restored = await open(again, PATH);
          expect(calls(again).length).toBe(runs);
          expect(restored.args()).toEqual({});
          expect(restored.result()).toBeDefined();
          expect(address()).toBe(PATH);
        });
      }
    });

    it('discards a restored state whose modifiedAt changes once the record lands, running afresh from the first row', async () => {
      const on = await rig();
      const result = echoing()({ route: 'reports/run', body: { arguments: {} } } as unknown as TmFakeApiCall);
      TestBed.inject(TmPageState).remember(KEY, {
        report: 'id:42',
        args: {},
        result,
        page: { skip: 400, take: 200 },
        scroll: { top: 80, left: 0 },
        expansion: { rows: [3], columns: [] },
        widths: { rowHeader: 240, measures: [96] },
        asTable: true,
        modifiedAt: '2026-12-01T00:00:00Z',
        savedAt: now,
      });
      on.api.respond('reports/run', echoing());
      const host = await open(on);
      expect(calls(on).length).toBe(0);
      expect(host.asTable()).toBe(true);

      // --- The record lands with another modifiedAt ---
      shown.modifiedAt.set('2026-12-09T09:00:00Z');
      await tmSettle();
      expect(calls(on).length).toBe(1);
      expect(calls(on)[0]!.body).not.toHaveProperty('skip');
      expect(host.expansion()).toBeUndefined();
      expect(host.ɵwidths()).toBeUndefined();
      expect(host.ɵscroll()).toBeNull();
      expect(host.asTable()).toBe(false);
      expect(host.args()).toEqual({});
      const timings = on.telemetry.recent().filter((item) => item.kind === 'timing' && item.name === 'tm.report.run');
      expect(timings.at(-1)?.props['trigger']).toBe('open');
    });

    it("discards the state when the stored report's modifiedAt changed, and forgets it after a refusal", async () => {
      shown.modifiedAt.set('2026-12-01T00:00:00Z');
      const on = await rig();
      on.api.respond('reports/run', echoing());
      await open(on);
      await on.router.navigateByUrl('/17');

      shown.modifiedAt.set('2026-12-09T09:00:00Z');
      const runs = calls(on).length;
      await open(on);
      expect(calls(on).length).toBe(runs + 1);
      expect(events(on, 'tm.report.restored')).toEqual([]);

      on.api.respond('reports/run', () => Promise.reject(new TmApiError({ kind: 'forbidden', status: 403 })));
      const host = await open(on);
      host.run();
      await tmSettle();
      await on.router.navigateByUrl('/17');
      expect(TestBed.inject(TmPageState).recall(KEY)).toBeUndefined();
    });
  });
});
