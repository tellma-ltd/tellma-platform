// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationInitStatus, signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideTellma, TmApiError, tmEnglish, TmEntities, TmPageActions, TmPageContexts, TmPermissions, TmPreferences, type TmJson, type TmReportResult } from '@tellma/core';
import { TmErrorPresenter } from '@tellma/core/errors';
import { TmFakeApi, TmFakeTelemetry, provideTellmaStateTesting, provideTellmaTesting, tmReportResultFixture, tmTestEntities, tmTestMetadata } from '@tellma/core-testing';

import { acmeFeature } from '../acme.feature';
import AcmeCreditReviewPage from './credit-review-page';

// Acme's credit-review page as spec 0026 §2 has a distribution write one:
// its own page context, which carries the threshold and the last run's
// count; Run review, one primary action with a shortcut, which the toolbar
// button invokes through the dispatcher; the run, which calls the credit
// exposure report with the threshold and lists its rows, each opening its
// customer; its `acme.credit-exposure.run` event; and a failed run shown
// through the platform's error dialog for an action.

/** The page action that runs the review. */
const RUN = 'acme.credit-review.run';

/** The credit exposure report's action, which the page runs. */
const REPORT = 'acme-reports/credit-exposure';

/** Acme's English strings the page reads. */
const STRINGS = {
  Acme_CreditReview: 'Credit review',
  Acme_CreditReview_Threshold: 'Share of the credit limit',
  Acme_CreditReview_Run: 'Run review',
  Acme_CreditReview_Reviewed:
    '{count, plural, =0 {No customer is at {threshold, number}%.} one {# customer is at {threshold, number}%.} other {# customers are at {threshold, number}%.}}',
  Acme_CreditReview_Outstanding: 'Outstanding',
  Acme_CreditReview_Utilization: 'Utilization',
  Acme_Report_CreditExposure_Customer: 'Customer',
  Acme_Report_CreditExposure_CreditLimit: 'Credit limit',
  Acme_Report_CreditExposure_Headroom: 'Headroom',
  Acme_CreditReview_Failed: "Couldn't run the review.",
};

/**
 * The credit exposure report's answer, with the columns the server gives it.
 *
 * @param rows - Each customer's id, name, code, credit limit, open amount, headroom and over-limit flag.
 * @returns The answer.
 */
function exposure(rows: readonly (readonly TmJson[])[]): TmReportResult {
  const measure = { role: 'Measure', kind: 'Expression', type: 'Numeric', scale: 4 } as const;
  return tmReportResultFixture('Summary', {
    root: 'acme.SalesInvoiceLine',
    columns: [
      { kind: 'Navigation', type: 'Numeric', entity: 'acme.Customer', cells: 3, labelKey: 'Acme_Report_CreditExposure_Customer' },
      { ...measure, labelKey: 'Acme_Report_CreditExposure_CreditLimit' },
      { ...measure, labelKey: 'Acme_Report_CreditExposure_Open' },
      { ...measure, labelKey: 'Acme_Report_CreditExposure_Headroom' },
      { role: 'Measure', kind: 'Expression', type: 'Bool', labelKey: 'Acme_Report_CreditExposure_OverLimit' },
    ],
    rows,
  });
}

/** One customer over its limit, one exactly at it, and one just under it. */
const QUEUE = exposure([
  [31, 'Gulf Trading', 'C-031', '1000.0000', '1250.0000', '-250.0000', true],
  [32, 'Delta Foods', 'C-032', '2000.0000', '2000.0000', '0.0000', false],
  [33, 'Nile Pharmacy', 'C-033', '2000.0000', '1999.9900', '0.0100', false],
]);

/** Lets the app's timers, microtasks and renders run. */
async function settle(): Promise<void> {
  for (let pass = 0; pass < 5; pass++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await TestBed.inject(ApplicationInitStatus).donePromise;
  }
}

/**
 * Waits until a condition holds.
 *
 * @param condition - The condition.
 * @param what - What the wait is for, named in its failure.
 */
async function settleUntil(condition: () => boolean, what: string): Promise<void> {
  for (let pass = 0; pass < 200; pass++) {
    if (condition()) {
      return;
    }
    await settle();
  }
  throw new Error(`Timed out waiting for ${what}.`);
}

describe("Acme's credit-review page", () => {
  let fixture: ComponentFixture<AcmeCreditReviewPage>;
  let api: TmFakeApi;
  let threshold: WritableSignal<number>;
  let opens: WritableSignal<boolean>;

  beforeEach(async () => {
    // --- The user's threshold, as their preferences hold it ---
    threshold = signal(90);
    vi.spyOn(TmPreferences.prototype, 'get').mockReturnValue(threshold as never);
    vi.spyOn(TmPreferences.prototype, 'set').mockImplementation(() => undefined);

    // --- A user who may open the customers, until a test says otherwise ---
    opens = signal(true);
    vi.spyOn(TmPermissions.prototype, 'allows').mockImplementation(() => opens);

    // --- The platform's recorded model, with Acme's own feature, on the page in tenant 17 ---
    const { summaries, chunk } = tmTestEntities();
    TestBed.configureTestingModule({
      providers: [
        provideTellma({
          metadata: {
            core: () => Promise.resolve(tmTestMetadata({ entities: summaries })),
            entities: () => Promise.resolve(chunk),
            contracts: () => Promise.resolve({ fingerprints: {}, long: [], idempotent: [] }),
            strings: { en: () => Promise.resolve(STRINGS) },
          },
          languages: [tmEnglish()],
          features: [acmeFeature],
        }),
        provideTellmaTesting(),
        provideTellmaStateTesting(),
        // Any URL routes, so the test app can stand on the page.
        provideRouter([{ path: '**', children: [] }]),
        provideLocationMocks(),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    await TestBed.inject(Router).navigateByUrl('/17/credit-review');
    api = TestBed.inject(TmFakeApi);
    fixture = TestBed.createComponent(AcmeCreditReviewPage);
    await settle();
  });

  afterEach(() => vi.restoreAllMocks());

  /** The page's element. */
  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  /** Run review's button. */
  function runButton(): HTMLButtonElement {
    return [...host().querySelectorAll('button')].find((button) => button.textContent?.includes('Run review'))!;
  }

  it('publishes a context of its own, with the threshold, and Run review as its one primary action with a shortcut', () => {
    const context = TestBed.inject(TmPageContexts).current()!;

    expect(context.kind).toBe('custom');
    expect(context.routeTemplate).toBe('/:t/credit-review');
    expect(context.status()).toBe('ready');
    expect(context.state()).toEqual({ threshold: 90, reviewed: null });
    expect(context.actions().map(({ id, group, shortcut, labelKey }) => ({ id, group, shortcut, labelKey }))).toEqual([
      { id: RUN, group: 'primary', shortcut: 'Mod+Shift+A', labelKey: 'Acme_CreditReview_Run' },
    ]);
    expect(runButton().getAttribute('aria-keyshortcuts')).toMatch(/^(Control|Meta)\+Shift\+A$/);
  });

  /** The queue's rows, each its cells' text. */
  function queue(): string[][] {
    return [...host().querySelectorAll('[role="row"]')]
      .map((row) => [...row.querySelectorAll('[role="gridcell"], [role="rowheader"]')].map((cell) => cell.textContent?.trim() ?? ''))
      .filter((cells) => cells.length > 0);
  }

  it("runs the credit exposure report at the threshold, lists its customers in the report's order with the share of the limit in use, and records the run", async () => {
    api.respond(REPORT, QUEUE);

    runButton().click();
    await settleUntil(() => queue().length === 3, 'the queue shows');

    // --- The one read: the report's own action, dated today by the server ---
    expect(api.calls().map(({ route, body }) => ({ route, body })).filter(({ route }) => route.startsWith('acme'))).toEqual([
      { route: REPORT, body: { minimumUtilizationPercent: 90 } },
    ]);

    // --- One just under the limit never reads as at it ---
    expect([...host().querySelectorAll('[role="columnheader"]')].map((header) => header.textContent?.trim())).toEqual([
      'Customer',
      'Credit limit',
      'Outstanding',
      'Utilization',
      'Headroom',
    ]);
    expect(queue().map(([name, limit, outstanding, utilization]) => [name, limit, outstanding, utilization])).toEqual([
      ['C-031 - Gulf Trading', '1,000.0000', '1,250.0000', '125.0%'],
      ['C-032 - Delta Foods', '2,000.0000', '2,000.0000', '100.0%'],
      ['C-033 - Nile Pharmacy', '2,000.0000', '1,999.9900', '99.9%'],
    ]);
    expect(queue().map((cells) => cells[4])).toEqual(['-250.0000', '0.0000', '0.0100']);
    expect(host().querySelector('[role="status"]')?.textContent?.trim()).toBe('3 customers are at 90%.');

    // --- The run, recorded and published ---
    const telemetry = TestBed.inject(TmFakeTelemetry);
    expect(telemetry.recent().filter((item) => item.name === 'acme.credit-exposure.run').map((item) => item.props)).toEqual([{ kind: 'summary', rows: 3 }]);
    expect(TestBed.inject(TmPageContexts).current()!.state()).toEqual({ threshold: 90, reviewed: 3 });
  });

  it.each([
    // Exactly at the limit, or at a share of it, where the binary quotient falls just short.
    ['1048.6300', '1048.6300', '100.0%'],
    ['143.0000', '128.7000', '90.0%'],
    ['1.10', '0.9900', '90.0%'],
    // Just under a share, in amounts a binary number can't tell apart.
    ['99999999999999.9999', '99999999999999.9999', '100.0%'],
    ['99999999999999.9999', '99999999999999.9998', '99.9%'],
    // More was paid than invoiced: down is away from zero.
    ['1000.0000', '-250.0000', '-25.0%'],
    ['1000.0000', '-0.0001', '-0.1%'],
  ])('reads a customer with a limit of %s and %s outstanding as at %s of it', async (limit, outstanding, share) => {
    api.respond(REPORT, exposure([[31, 'Gulf Trading', 'C-031', limit, outstanding, '0.0000', false]]));
    runButton().click();
    await settleUntil(() => queue().length === 1, 'the queue shows');

    expect(queue()[0]![3]).toBe(share);
  });

  it('opens the customer of the row the user opens, and links each customer to its page', async () => {
    api.respond(REPORT, QUEUE);
    runButton().click();
    await settleUntil(() => queue().length === 3, 'the queue shows');

    const links = [...host().querySelectorAll('a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/17/customers/31', '/17/customers/32', '/17/customers/33']);
    links[1]!.click();
    await settleUntil(() => TestBed.inject(Router).url === '/17/customers/32', 'the customer opens');
  });

  it('names the customers without a link for a user who may not open them', async () => {
    opens.set(false);
    api.respond(REPORT, QUEUE);
    runButton().click();
    await settleUntil(() => queue().length === 3, 'the queue shows');

    expect(host().querySelectorAll('a')).toHaveLength(0);
    expect(queue()[0]![0]).toBe('C-031 - Gulf Trading');
  });

  it("lists the customers under the report's own name for them when the entities' metadata can't load", async () => {
    const entities = TestBed.inject(TmEntities);
    vi.spyOn(entities, 'load').mockRejectedValue(new Error('offline'));
    Object.defineProperty(entities, 'loaded', { value: signal(false) });
    api.respond(REPORT, QUEUE);
    runButton().click();
    await settleUntil(() => queue().length === 3, 'the queue shows');

    expect(queue().map((cells) => cells[0])).toEqual(['Gulf Trading', 'Delta Foods', 'Nile Pharmacy']);
  });

  it('keeps the threshold a run listed beside its customers when the user chooses another, until the next run', async () => {
    api.respond(REPORT, QUEUE);
    runButton().click();
    await settleUntil(() => queue().length === 3, 'the queue shows');

    threshold.set(100);
    await settle();
    expect(TestBed.inject(TmPageContexts).current()!.state()).toEqual({ threshold: 100, reviewed: 3 });
    expect(host().querySelector('[role="status"]')?.textContent?.trim()).toBe('3 customers are at 90%.');

    api.respond(REPORT, exposure([]));
    runButton().click();
    await settleUntil(() => queue().length === 0, 'the queue empties');
    expect(api.calls().filter((call) => call.route === REPORT).at(-1)?.body).toEqual({ minimumUtilizationPercent: 100 });
    expect(host().querySelector('[role="status"]')?.textContent?.trim()).toBe('No customer is at 100%.');
  });

  it('runs from the dispatcher as its shortcut does, busy while the read runs', async () => {
    let answer!: (value: unknown) => void;
    api.respond(REPORT, () => new Promise((resolve) => (answer = resolve)));
    const actions = TestBed.inject(TmPageActions);

    const result = actions.invoke(RUN, {}, 'shortcut');
    await settle();
    expect(actions.running().has(RUN)).toBe(true);
    expect(TestBed.inject(TmPageContexts).current()!.status()).toBe('loading');
    answer(exposure([[31, 'Gulf Trading', 'C-031', '1000.0000', '1250.0000', '-250.0000', true]]));

    await expect(result).resolves.toEqual({ outcome: 'done', data: { rows: 1 } });
    await settle();
    expect(host().querySelector('[role="status"]')?.textContent?.trim()).toBe('1 customer is at 90%.');
  });

  it('aborts a run the user leaves the page during, and shows no error dialog over the next page', async () => {
    const present = vi.spyOn(TmErrorPresenter.prototype, 'present').mockResolvedValue();
    let fail!: (error: unknown) => void;
    api.respond(REPORT, () => new Promise((_, reject) => (fail = reject)));

    const result = TestBed.inject(TmPageActions).invoke(RUN, {}, 'user');
    await settle();
    fixture.destroy();
    fail(new TmApiError({ kind: 'server', status: 500, code: 'server.internal' }));

    await expect(result).resolves.toEqual({ outcome: 'cancelled' });
    const read = api.calls().find((call) => call.route === REPORT)!;
    expect((read.options as { readonly signal: AbortSignal }).signal.aborted).toBe(true);
    expect(present).not.toHaveBeenCalled();
  });

  it("shows a failed run through the platform's error dialog for an action, and names it in the context", async () => {
    const present = vi.spyOn(TmErrorPresenter.prototype, 'present').mockResolvedValue();
    const error = new TmApiError({ kind: 'server', status: 500, code: 'server.internal', traceId: '0af7651916cd43dd8448eb211c80319c' });
    api.respond(REPORT, () => Promise.reject(error));

    const result = await TestBed.inject(TmPageActions).invoke(RUN, {}, 'user');

    expect(result).toEqual({ outcome: 'failed', error });
    expect(present).toHaveBeenCalledWith(error, { kind: 'action', entity: 'acme.Customer', mutation: false });
    const context = TestBed.inject(TmPageContexts).current()!;
    expect(context.status()).toBe('error');
    expect(context.errors()).toEqual([
      { source: 'request', code: 'server.internal', message: "Couldn't run the review.", traceId: '0af7651916cd43dd8448eb211c80319c' },
    ]);
  });
});
