// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationInitStatus, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideTellma, TmApiError, tmEnglish, TmPageActions, TmPageContexts, TmPreferences } from '@tellma/core';
import { TmErrorPresenter } from '@tellma/core/errors';
import { TmFakeApi, TmFakeTelemetry, provideTellmaStateTesting, provideTellmaTesting, tmTestEntities, tmTestMetadata } from '@tellma/core-testing';

import { acmeFeature } from '../acme.feature';
import AcmeCreditReviewPage from './credit-review-page';

// Acme's credit-review page as spec 0026 §2 has a distribution write one:
// its own page context, which carries the threshold and the last run's
// count; Run review, one primary action with a shortcut, which the toolbar
// button invokes through the dispatcher; the run's read and its
// `acme.credit-exposure.run` event; and a failed run shown through the
// platform's error dialog for an action.

/** The page action that runs the review. */
const RUN = 'acme.credit-review.run';

/** Acme's English strings the page reads. */
const STRINGS = {
  Acme_CreditReview: 'Credit review',
  Acme_CreditReview_Threshold: 'Share of the credit limit',
  Acme_CreditReview_Run: 'Run review',
  Acme_CreditReview_Reviewed: '{count, plural, one {# customer has a credit limit.} other {# customers have a credit limit.}}',
  Acme_CreditReview_Failed: "Couldn't run the review.",
};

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

  beforeEach(async () => {
    // --- The user's threshold, as their preferences hold it ---
    vi.spyOn(TmPreferences.prototype, 'get').mockReturnValue(signal(90) as never);
    vi.spyOn(TmPreferences.prototype, 'set').mockImplementation(() => undefined);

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

  it('counts the customers with a credit limit on Run review, records the run, and shows and publishes the count', async () => {
    api.respond('customers/query', { result: [{ id: 1 }], count: 12 });

    runButton().click();
    await settleUntil(() => host().querySelector('[role="status"]')?.textContent?.trim() !== '', 'the count shows');

    expect(api.calls().find((call) => call.route === 'customers/query')?.body).toEqual({ select: 'Id', filters: ['CreditLimit > 0'], take: 1, includeCount: true });
    expect(host().querySelector('[role="status"]')?.textContent?.trim()).toBe('12 customers have a credit limit.');
    const telemetry = TestBed.inject(TmFakeTelemetry);
    expect(telemetry.recent().filter((item) => item.name === 'acme.credit-exposure.run').map((item) => item.props)).toEqual([{ kind: 'summary', rows: 12 }]);
    expect(TestBed.inject(TmPageContexts).current()!.state()).toEqual({ threshold: 90, reviewed: 12 });
  });

  it('runs from the dispatcher as its shortcut does, busy while the read runs', async () => {
    let answer!: (value: unknown) => void;
    api.respond('customers/query', () => new Promise((resolve) => (answer = resolve)));
    const actions = TestBed.inject(TmPageActions);

    const result = actions.invoke(RUN, {}, 'shortcut');
    await settle();
    expect(actions.running().has(RUN)).toBe(true);
    expect(TestBed.inject(TmPageContexts).current()!.status()).toBe('loading');
    answer({ result: [], count: 1 });

    await expect(result).resolves.toEqual({ outcome: 'done', data: { rows: 1 } });
    await settle();
    expect(host().querySelector('[role="status"]')?.textContent?.trim()).toBe('1 customer has a credit limit.');
  });

  it('aborts a run the user leaves the page during, and shows no error dialog over the next page', async () => {
    const present = vi.spyOn(TmErrorPresenter.prototype, 'present').mockResolvedValue();
    let fail!: (error: unknown) => void;
    api.respond('customers/query', () => new Promise((_, reject) => (fail = reject)));

    const result = TestBed.inject(TmPageActions).invoke(RUN, {}, 'user');
    await settle();
    fixture.destroy();
    fail(new TmApiError({ kind: 'server', status: 500, code: 'server.internal' }));

    await expect(result).resolves.toEqual({ outcome: 'cancelled' });
    const read = api.calls().find((call) => call.route === 'customers/query')!;
    expect((read.options as { readonly signal: AbortSignal }).signal.aborted).toBe(true);
    expect(present).not.toHaveBeenCalled();
  });

  it("shows a failed run through the platform's error dialog for an action, and names it in the context", async () => {
    const present = vi.spyOn(TmErrorPresenter.prototype, 'present').mockResolvedValue();
    const error = new TmApiError({ kind: 'server', status: 500, code: 'server.internal', traceId: '0af7651916cd43dd8448eb211c80319c' });
    api.respond('customers/query', () => Promise.reject(error));

    const result = await TestBed.inject(TmPageActions).invoke(RUN, {}, 'user');

    expect(result).toEqual({ outcome: 'failed', error });
    expect(present).toHaveBeenCalledWith(error, { kind: 'action', entity: 'acme.Customer' });
    const context = TestBed.inject(TmPageContexts).current()!;
    expect(context.status()).toBe('error');
    expect(context.errors()).toEqual([
      { source: 'request', code: 'server.internal', message: "Couldn't run the review.", traceId: '0af7651916cd43dd8448eb211c80319c' },
    ]);
  });
});
