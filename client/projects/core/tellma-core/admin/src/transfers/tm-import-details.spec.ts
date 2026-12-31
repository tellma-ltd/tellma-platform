// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { HarnessPredicate } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TmApiError, TmEntities, type TmJsonObject, type TmLaunchDocs, TmLeader } from '@tellma/core';
import { TmDetailsPageHarness, type TmFakeDetails, tmFakeDetails, TmImportResultHarness } from '@tellma/core-testing';
import { TmButtonHarness, TmConfirmHarness } from '@tellma/core-ui-testing';
import type { MockInstance } from 'vitest';

import { type TmAttentionRig, tmAttentionRig, tmSettle, tmSettleUntil } from '../../../src/attention/tm-attention.testing.util';
import { TM_T17_DOCS } from '../../../src/routes/tm-app.testing.util';
import { TmImportDetails, ɵtmImportWarnings } from './tm-import-details';

// The import page's layout in a whole test app entered into tenant 17, over
// a fake details context whose related rows carry the import's job: the
// Result card while the job runs, with its percent; following the job
// (job.changed, the poll at 5 s or 30 s, at most one read in flight and one
// queued, the stop once it no longer runs) with quiet re-reads only, and
// the polite announcements; a stopped import's warning and saved rows; a
// job that ended with no result; and an import paused on warnings, which
// its initiator confirms or stops and anyone else only reads about.

/** The signed-in user of the rig's launch documents. */
const ME = 42;

/** Someone else, who started the imports a test says they did. */
const SARA = 7;

/** The users the reads' related rows carry. */
const USERS: readonly TmJsonObject[] = [
  { id: ME, name1: 'Ahmad Akra', name2: null, name3: null },
  { id: SARA, name1: 'Sara Haddad', name2: null, name3: null },
];

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-import-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestImportHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/** What a test drives. */
interface Setup {
  /** The test app entered into tenant 17, with its fake API. */
  readonly rig: TmAttentionRig;
  /** The fake details context the layout renders in, which records its refreshes. */
  readonly details: TmFakeDetails<TmJsonObject>;
  /** The host that renders the layout. */
  readonly fixture: ComponentFixture<TmTestImportHost>;
  /** The live announcer's `announce`, spied. */
  readonly announce: ReturnType<typeof vi.spyOn>;
}

/**
 * An import row.
 *
 * @param members - Its members over a background import of centers the user started, its job running.
 * @returns The row.
 */
function anImport(members: Readonly<Record<string, unknown>> = {}): TmJsonObject {
  return {
    id: 9,
    jobId: 4,
    resource: 'test.Center',
    mode: 'Insert',
    requestJson: '{"mode":"Insert","keyProperty":null}',
    fileId: 51,
    resultJson: null,
    rowCount: 25_000,
    errorCount: null,
    expiresAt: '2026-12-16T08:00:00.000Z',
    createdAt: '2026-12-09T08:00:00.000Z',
    createdById: ME,
    ...members,
  } as TmJsonObject;
}

/**
 * The import's job, as a read's related rows carry it.
 *
 * @param members - Its members over a running job at 40%.
 * @returns The row.
 */
function job(members: Readonly<Record<string, unknown>> = {}): TmJsonObject {
  return {
    id: 4,
    handlerKey: 'core.import',
    status: 'Running',
    progressPercent: 40,
    labelKey: 'JobHandler_core_import',
    labelArgumentsJson: null,
    completedAt: null,
    ...members,
  } as TmJsonObject;
}

/**
 * A read of the import: the row, with its job and users as related rows.
 *
 * @param row - The import.
 * @param jobRow - Its job.
 * @returns The record.
 */
function read(row: TmJsonObject, jobRow: TmJsonObject = job()): { entity: TmJsonObject; related: Record<string, readonly TmJsonObject[]>; extras: TmJsonObject } {
  return { entity: row, related: { 'core.Job': [jobRow], 'core.User': USERS }, extras: {} };
}

/**
 * Enters tenant 17 and renders the layout over an import.
 *
 * @param row - The import.
 * @param jobRow - Its job.
 * @param docs - Tenant 17's launch documents, over the defaults.
 * @param answer - Answers the API before the layout renders.
 * @returns What the test drives.
 */
async function setUp(
  row: TmJsonObject,
  jobRow: TmJsonObject = job(),
  docs: Partial<TmLaunchDocs> = {},
  answer: (rig: TmAttentionRig) => void = () => undefined,
): Promise<Setup> {
  const rig = await tmAttentionRig(docs);
  answer(rig);
  await TestBed.inject(TmEntities).load();
  const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();
  const details = TestBed.runInInjectionContext(() => tmFakeDetails<TmJsonObject>({ entity: 'core.Import', record: read(row, jobRow) }));
  const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
  const fixture = TestBed.createComponent(TmTestImportHost);
  fixture.componentRef.setInput('layout', TmImportDetails);
  fixture.componentRef.setInput('injector', injector);
  await tmSettleUntil(() => element(fixture).querySelector('tm-import-details') !== null, 'the layout renders');
  await tmSettle();
  return { rig, details, fixture, announce };
}

/** The host's element. */
function element(fixture: ComponentFixture<unknown>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

/** The text of the first element a selector matches, trimmed; `null` when none does. */
function textOf(fixture: ComponentFixture<unknown>, selector: string): string | null {
  return element(fixture).querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
}

/** The refreshes the layout asked of the record. */
function refreshes(details: TmFakeDetails<TmJsonObject>): number {
  return details.calls().filter((call) => call === 'refresh').length;
}

/** The calls to a route, in order. */
function callsTo(rig: TmAttentionRig, route: string): readonly unknown[] {
  return rig.api
    .calls()
    .filter((call) => call.route === route)
    .map((call) => call.body);
}

/** Delivers `job.changed` for a job, as the leader's hub does. */
function changed(jobId: number): void {
  TestBed.inject(TmLeader).ɵdeliver({ name: 'job.changed', tenantId: 17, payload: { jobId } });
}

/** Reports the hub's state, as the election does. */
function hub(state: 'connected' | 'reconnecting'): void {
  TestBed.inject(TmLeader).ɵhubStatus.set({ state, since: Date.now(), leaderVisible: true });
}

/** The import result's harness on the page. */
async function resultOf(fixture: ComponentFixture<unknown>): Promise<TmImportResultHarness> {
  return TestbedHarnessEnvironment.loader(fixture).getHarness(TmImportResultHarness);
}

/**
 * One of the paused import's buttons.
 *
 * @param fixture - The host.
 * @param name - `confirm` or `stop`.
 * @returns Its harness.
 */
async function buttonOf(fixture: ComponentFixture<unknown>, name: 'confirm' | 'stop'): Promise<TmButtonHarness> {
  return TestbedHarnessEnvironment.loader(fixture).getHarness(new HarnessPredicate(TmButtonHarness, { selector: `[data-tm-import-${name}]` }));
}

/**
 * Spies on the error presenter, which loads with the first failure it presents.
 *
 * @returns The spy on its `present`.
 */
async function presenter(): Promise<ReturnType<typeof vi.spyOn>> {
  const { TmErrorPresenter } = await import('@tellma/core/errors');
  return vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
}

/** A refusal of the server's, with one error of a code. */
function refusal(code: string, message: string): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: { code: 'validation', instance: '', status: 422, errors: [{ code, message }] },
  });
}

describe('tm-import-details', () => {
  /** The document's visibility, visible unless a test hides it. */
  let visibility: MockInstance<() => DocumentVisibilityState>;

  beforeEach(() => {
    visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the bar and the job's percent in the Result card while it runs, and the counts once it succeeds", async () => {
    const { details, fixture } = await setUp(anImport());
    const result = await resultOf(fixture);

    expect(await result.getRunning()).toBe('Importing… 40%');
    expect(element(fixture).querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('40');

    details.land(read(anImport({ resultJson: '{"inserted":25000,"updated":0}' }), job({ status: 'Succeeded', progressPercent: 100 })));
    await tmSettle();
    expect(await result.getRunning()).toBeNull();
    expect(await result.getCounts()).toBe('25,000 added, 0 updated');
  });

  it('follows its job to completion with quiet re-reads only, on job.changed naming it, and stops once it ends', async () => {
    const { details } = await setUp(anImport());
    hub('connected');

    changed(4);
    changed(5);
    await tmSettle();
    expect(refreshes(details)).toBe(1);

    details.land(read(anImport({ resultJson: '{"inserted":25000,"updated":0}' }), job({ status: 'Succeeded', progressPercent: 100 })));
    await tmSettle();
    changed(4);
    await tmSettle();
    expect(refreshes(details)).toBe(1);
    expect(details.refreshes()).toEqual([{ quiet: true, background: true }]);
  });

  it('keeps at most one read in flight and one queued', async () => {
    const { details } = await setUp(anImport());
    details.status.set('loading');

    changed(4);
    changed(4);
    changed(4);
    await tmSettle();
    expect(refreshes(details)).toBe(0);

    details.status.set('ready');
    await tmSettle();
    expect(refreshes(details)).toBe(1);
  });

  it('polls every 5 s an import someone else started, whatever the hub', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { details } = await setUp(anImport({ createdById: SARA }));
    hub('connected');
    await tmSettle();

    vi.advanceTimersByTime(5000);
    expect(refreshes(details)).toBe(1);
    expect(details.refreshes()).toEqual([{ quiet: true, background: true }]);
  });

  it("polls the user's own import every 5 s while the hub is down, every 30 s once it connects, and not once it is held", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { details } = await setUp(anImport());
    hub('reconnecting');
    await tmSettle();
    vi.advanceTimersByTime(5000);
    expect(refreshes(details)).toBe(1);

    hub('connected');
    await tmSettle();
    vi.advanceTimersByTime(29_000);
    expect(refreshes(details)).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(refreshes(details)).toBe(2);

    details.land(read(anImport(), job({ status: 'Held', progressPercent: null })));
    hub('reconnecting');
    await tmSettle();
    vi.advanceTimersByTime(60_000);
    expect(refreshes(details)).toBe(2);
  });

  it('skips the poll while the document is hidden, and reads once when it becomes visible again', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { details } = await setUp(anImport({ createdById: SARA }));
    await tmSettle();

    visibility.mockReturnValue('hidden');
    vi.advanceTimersByTime(5000);
    expect(refreshes(details)).toBe(0);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refreshes(details)).toBe(1);
  });

  it('announces each status change politely in its own words, and not a percent change', async () => {
    const { details, announce } = await setUp(anImport());

    details.land(read(anImport(), job({ progressPercent: 60 })));
    await tmSettle();
    expect(announce).not.toHaveBeenCalled();

    details.land(read(anImport(), job({ status: 'PendingConfirmation', progressPercent: 60 })));
    await tmSettle();
    details.land(read(anImport(), job({ status: 'Running', progressPercent: 70 })));
    await tmSettle();
    details.land(
      read(
        anImport({ resultJson: JSON.stringify({ errors: [{ code: 'Excel.Import.Required', sheet: 'Centers', row: 3 }], totalErrors: 3 }) }),
        job({ status: 'Failed', progressPercent: 70 }),
      ),
    );
    await tmSettle();
    details.land(read(anImport(), job({ status: 'Cancelled', progressPercent: null })));
    await tmSettle();
    details.land(read(anImport(), job({ status: 'Failed', progressPercent: null })));
    await tmSettle();
    details.land(read(anImport({ resultJson: '{"inserted":1,"updated":0}' }), job({ status: 'Succeeded', progressPercent: 100 })));
    await tmSettle();

    expect(announce.mock.calls).toEqual([
      ['Import waiting for confirmation.', 'polite'],
      ['Import failed: 3 errors', 'polite'],
      ['Import stopped.', 'polite'],
      ['Import failed.', 'polite'],
      ['Import finished.', 'polite'],
    ]);
  });

  it('warns that a stopped import kept the rows its result lists, and lists them', async () => {
    const stopped = anImport({ resultJson: JSON.stringify({ inserted: 10_000, updated: 0, stopped: true, committedRowRanges: [{ from: 2, to: 10_001 }] }) });
    const { fixture } = await setUp(stopped, job({ status: 'Cancelled', progressPercent: 40, completedAt: '2026-12-09T08:05:00.000Z' }));

    expect(textOf(fixture, '[data-tm-import-stopped]')).toContain(
      "This import was stopped. The rows listed as saved stay saved, and the rest of the file wasn't imported.",
    );
    expect(await (await resultOf(fixture)).getCommitted()).toEqual(['Rows 2–10001 were saved before the import stopped.']);
    expect(element(fixture).querySelector('[data-tm-import-ended]')).toBeNull();
  });

  it('says a job cancelled before its claim imported nothing, in place of the result, and links to the job', async () => {
    const { fixture } = await setUp(anImport(), job({ status: 'Cancelled', progressPercent: null }));

    expect(textOf(fixture, '[data-tm-import-ended] p')).toBe('This import was stopped before any rows were imported.');
    expect(element(fixture).querySelector('[data-tm-import-ended] a')?.getAttribute('href')).toBe('/17/jobs/4');
    expect(element(fixture).querySelector('tm-import-result-view')).toBeNull();
    expect(element(fixture).querySelector('[data-tm-import-stopped]')).toBeNull();
  });

  it('says a job that failed with no result, such as one out of attempts, kept the rows saved before, and links to the job', async () => {
    const { fixture } = await setUp(anImport(), job({ status: 'Failed', progressPercent: 30 }));

    expect(element(fixture).querySelector('tm-alert[data-tm-import-ended]')?.classList.contains('tm-alert--error')).toBe(true);
    expect(textOf(fixture, '[data-tm-import-ended] p')).toBe('This import ended with an error. Rows saved before the error stay saved.');
    expect(element(fixture).querySelector('[data-tm-import-ended] a')?.textContent).toBe('View job');
    expect(element(fixture).querySelector('tm-import-result-view')).toBeNull();
  });

  it("lists a failed import's stored errors in the Result card", async () => {
    const failed = anImport({
      resultJson: JSON.stringify({ errors: [{ code: 'Excel.Import.Required', sheet: 'Centers', row: 3 }], totalErrors: 1, committedRowRanges: [] }),
    });
    const { fixture } = await setUp(failed, job({ status: 'Failed', progressPercent: 10 }));

    expect(await (await resultOf(fixture)).getErrors()).toBe('1 error');
    expect(element(fixture).querySelector('[data-tm-import-ended]')).toBeNull();
  });

  describe('an import paused on warnings', () => {
    /** Four warnings, three listed under two keys, at their sheets and rows, as the server stores them. */
    const PENDING = JSON.stringify({
      count: 4,
      items: [
        { key: 'Import.Duplicates', ids: [1], arguments: { sheet: 'Centers', row: 12, count: 2 } },
        { key: 'Import.Overwrites', ids: [2], arguments: { sheet: 'Centers', row: 30 } },
        { key: 'Import.Duplicates', ids: [5], arguments: { sheet: 'Centers', row: 41, count: 1 } },
      ],
    });

    /** The job, paused. */
    const paused = (): TmJsonObject => job({ status: 'PendingConfirmation', progressPercent: 50 });

    /**
     * Answers `jobs/get` with the paused job's warnings.
     *
     * @param rig - The rig.
     * @param json - The job's stored warnings.
     */
    function answerWarnings(rig: TmAttentionRig, json: string = PENDING): void {
      rig.api.respond('jobs/get', { ids: [4], entities: [{ id: 4, status: 'PendingConfirmation', pendingConfirmationsJson: json }] });
    }

    it("lists its initiator's warnings at their sheets and rows, then how many more, read through the job", async () => {
      const { rig, fixture } = await setUp(anImport(), paused(), {}, (answered) => answerWarnings(answered));
      await tmSettleUntil(() => element(fixture).querySelector('tm-import-result-view') !== null, 'the warnings show');

      expect(textOf(fixture, '[data-tm-import-pending] p')).toBe('This import is paused until its warnings are confirmed.');
      const result = await resultOf(fixture);
      expect((await result.getLines()).map((line) => [line.sheet, line.row, line.message])).toEqual([
        ['Centers', '12', 'Import.Duplicates'],
        ['Centers', '30', 'Import.Overwrites'],
        ['Centers', '41', 'Import.Duplicates'],
      ]);
      expect(await result.getMore()).toBe('and 1 more');
      expect(callsTo(rig, 'jobs/get')).toEqual([{ id: 4, include: [] }]);
    });

    it('confirms their distinct keys, then re-reads the import quietly and follows its job again', async () => {
      const { rig, details, fixture } = await setUp(anImport(), paused(), {}, (answered) => {
        answerWarnings(answered);
        answered.api.respond('jobs/confirm', { count: 1 });
      });
      await tmSettleUntil(() => element(fixture).querySelector('tm-import-result-view') !== null, 'the warnings show');

      element(fixture).querySelector<HTMLButtonElement>('[data-tm-import-confirm]')!.click();
      await tmSettleUntil(() => refreshes(details) === 1, 'the import is read again');

      expect(callsTo(rig, 'jobs/confirm')).toEqual([{ ids: [4], arguments: { keys: ['Import.Duplicates', 'Import.Overwrites'] } }]);
      expect(details.refreshes()).toEqual([{ quiet: true, background: false }]);
    });

    it('re-reads and says why when its warnings moved on before the confirmation landed', async () => {
      const { rig, details, fixture } = await setUp(anImport(), paused(), {}, (answered) => {
        answerWarnings(answered);
        answered.api.respond('jobs/confirm', () => {
          throw refusal('Jobs.NotPendingConfirmation', 'The job no longer waits for confirmation.');
        });
      });
      await tmSettleUntil(() => element(fixture).querySelector('tm-import-result-view') !== null, 'the warnings show');

      element(fixture).querySelector<HTMLButtonElement>('[data-tm-import-confirm]')!.click();
      await tmSettleUntil(() => element(fixture).querySelector('[data-tm-import-stale]') !== null, 'the message shows');

      expect(element(fixture).querySelector('[data-tm-import-stale]')?.getAttribute('role')).toBe('alert');
      expect(refreshes(details)).toBe(1);

      // The re-read lands still paused: the warnings are read again with it.
      details.land(read(anImport(), paused()));
      await tmSettleUntil(() => callsTo(rig, 'jobs/get').length === 2, 'the warnings are read again');
    });

    it('disables Confirm with its reason on a read-only tenant', async () => {
      const { fixture } = await setUp(anImport(), paused(), { tenant: { ...TM_T17_DOCS.tenant, state: 'ReadOnly' } }, (answered) => answerWarnings(answered));
      await tmSettleUntil(() => element(fixture).querySelector('tm-import-result-view') !== null, 'the warnings show');

      expect(await (await buttonOf(fixture, 'confirm')).getDisabledReason()).toBe('Acme is read-only.');
    });

    it('disables Confirm and Stop offline, saying so', async () => {
      const { rig, fixture } = await setUp(anImport(), paused(), {}, (answered) => answerWarnings(answered));
      await tmSettleUntil(() => element(fixture).querySelector('tm-import-result-view') !== null, 'the warnings show');

      rig.api.setOnline(false);
      await tmSettle();
      expect(await (await buttonOf(fixture, 'confirm')).getDisabledReason()).toBe("You're offline");
      expect(await (await buttonOf(fixture, 'stop')).getDisabledReason()).toBe("You're offline");
    });

    it('offers Try again when the warnings cannot be read, with Confirm disabled for that reason, and lists them once read', async () => {
      let fail = true;
      const { fixture } = await setUp(anImport(), paused(), {}, (answered) =>
        answered.api.respond('jobs/get', () => {
          if (fail) {
            throw new TmApiError({ kind: 'server', status: 500, code: 'server-error' });
          }
          return { ids: [4], entities: [{ id: 4, status: 'PendingConfirmation', pendingConfirmationsJson: PENDING }] };
        }),
      );
      await tmSettleUntil(() => element(fixture).querySelector('[data-tm-import-warnings-failed]') !== null, 'the failure shows');

      expect(textOf(fixture, '[data-tm-import-warnings-failed]')).toContain("Couldn't load the warnings.");
      expect(await (await buttonOf(fixture, 'confirm')).getDisabledReason()).toBe("Couldn't load the warnings.");

      fail = false;
      element(fixture).querySelector<HTMLButtonElement>('[data-tm-import-warnings-failed] button')!.click();
      await tmSettleUntil(() => element(fixture).querySelector('tm-import-result-view') !== null, 'the warnings show');
      expect(await (await resultOf(fixture)).getMore()).toBe('and 1 more');
      expect(await (await buttonOf(fixture, 'confirm')).getDisabledReason()).toBeNull();
    });

    it('re-reads the import when its job moved on before its warnings were read, and offers no Confirm meanwhile', async () => {
      const { rig, details, fixture } = await setUp(anImport(), paused(), {}, (answered) =>
        answered.api.respond('jobs/get', { ids: [4], entities: [{ id: 4, status: 'Running', pendingConfirmationsJson: null }] }),
      );
      await tmSettleUntil(() => refreshes(details) === 1, 'the import is read again');

      expect(details.refreshes()).toEqual([{ quiet: true, background: false }]);
      expect(await (await buttonOf(fixture, 'confirm')).isPending()).toBe(true);
      expect(element(fixture).querySelector('tm-import-result-view')).toBeNull();
      expect(callsTo(rig, 'jobs/confirm')).toEqual([]);

      // The re-read lands with the job running: the notice goes, and the Result card shows the bar.
      details.land(read(anImport(), job({ status: 'Running', progressPercent: 60 })));
      await tmSettle();
      expect(element(fixture).querySelector('[data-tm-import-pending]')).toBeNull();
      expect(await (await resultOf(fixture)).getRunning()).toBe('Importing… 60%');
    });

    it('says a waiting job with no warnings to show leaves nothing to confirm', async () => {
      const { fixture } = await setUp(anImport(), paused(), {}, (answered) =>
        answered.api.respond('jobs/get', { ids: [4], entities: [{ id: 4, status: 'PendingConfirmation', pendingConfirmationsJson: null }] }),
      );
      await tmSettleUntil(() => element(fixture).querySelector('[data-tm-import-warnings-failed]') !== null, 'the failure shows');

      expect(await (await buttonOf(fixture, 'confirm')).getDisabledReason()).toBe("Couldn't load the warnings.");
    });

    it("presents a Confirm or a Stop the server refuses for another reason as the action's failure", async () => {
      const refused = refusal('Jobs.Forbidden', 'You cannot change this job.');
      const { rig, fixture } = await setUp(anImport(), paused(), {}, (answered) => {
        answerWarnings(answered);
        answered.api.respond('jobs/confirm', () => {
          throw refused;
        });
        answered.api.respond('jobs/cancel', () => {
          throw refused;
        });
      });
      await tmSettleUntil(() => element(fixture).querySelector('tm-import-result-view') !== null, 'the warnings show');
      const present = await presenter();

      element(fixture).querySelector<HTMLButtonElement>('[data-tm-import-confirm]')!.click();
      await tmSettleUntil(() => present.mock.calls.length === 1, 'the Confirm failure is presented');
      expect(present).toHaveBeenLastCalledWith(refused, { kind: 'action', entity: 'core.Job' });
      expect(element(fixture).querySelector('[data-tm-import-stale]')).toBeNull();

      element(fixture).querySelector<HTMLButtonElement>('[data-tm-import-stop]')!.click();
      await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question shows');
      await (await TestbedHarnessEnvironment.documentRootLoader(fixture).getHarness(TmConfirmHarness)).choose('Stop import');
      await tmSettleUntil(() => present.mock.calls.length === 2, 'the Stop failure is presented');
      expect(present).toHaveBeenLastCalledWith(refused, { kind: 'action', entity: 'core.Job' });
      expect(callsTo(rig, 'jobs/cancel')).toEqual([{ ids: [4] }]);
    });

    it('stops the import after asking first, then re-reads it', async () => {
      const { rig, details, fixture } = await setUp(anImport(), paused(), {}, (answered) => {
        answerWarnings(answered);
        answered.api.respond('jobs/cancel', { count: 1 });
      });
      await tmSettleUntil(() => element(fixture).querySelector('tm-import-result-view') !== null, 'the warnings show');
      const loader = TestbedHarnessEnvironment.documentRootLoader(fixture);

      element(fixture).querySelector<HTMLButtonElement>('[data-tm-import-stop]')!.click();
      await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question shows');
      let confirm = await loader.getHarness(TmConfirmHarness);
      expect(await confirm.getTitle()).toBe('Stop this import?');
      expect(await confirm.getMessage()).toBe("Rows already saved stay saved. The rest of the file won't be imported.");
      expect(await confirm.getChoiceLabels()).toEqual(['Keep running', 'Stop import']);
      await confirm.choose('Keep running');
      await tmSettle();
      expect(callsTo(rig, 'jobs/cancel')).toEqual([]);

      element(fixture).querySelector<HTMLButtonElement>('[data-tm-import-stop]')!.click();
      await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question shows again');
      confirm = await loader.getHarness(TmConfirmHarness);
      await confirm.choose('Stop import');
      await tmSettleUntil(() => refreshes(details) === 1, 'the import is read again');

      expect(callsTo(rig, 'jobs/cancel')).toEqual([{ ids: [4] }]);
    });

    it('shows anyone else, such as an administrator, the state and whom it waits for alone', async () => {
      const { rig, fixture } = await setUp(anImport({ createdById: SARA }), paused());

      expect(textOf(fixture, '[data-tm-import-waiting]')).toBe('Waiting for Sara Haddad.');
      expect(element(fixture).querySelector('[data-tm-import-confirm]')).toBeNull();
      expect(element(fixture).querySelector('[data-tm-import-stop]')).toBeNull();
      expect(element(fixture).querySelector('tm-import-result-view')).toBeNull();
      expect(callsTo(rig, 'jobs/get')).toEqual([]);
    });
  });
});

describe("the import page's delete", () => {
  it('presents the refusal of an import whose job may still run as the delete\'s failure, and stays on the import', async () => {
    const rig = await tmAttentionRig({ me: { ...TM_T17_DOCS.me, access: { ...TM_T17_DOCS.me.access, isSystem: true } } });
    rig.api.respond('imports/get', { ids: [9], entities: [anImport()], related: { 'core.Job': [job()], 'core.User': USERS }, extras: {} });
    const refused = refusal('Imports.JobActive', 'This import is still running. Stop it first.');
    rig.api.respond('imports/delete', () => {
      throw refused;
    });
    await rig.router.navigateByUrl('/17/imports/9');
    await tmSettleUntil(() => document.querySelector('tm-import-details') !== null && document.querySelector('tm-details-actions') !== null, 'the import lands');
    const present = await presenter();
    const loader = TestbedHarnessEnvironment.documentRootLoader(rig.fixture);

    await (await (await loader.getHarness(TmDetailsPageHarness)).openActions()).clickItem('Delete');
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
    await (await loader.getHarness(TmConfirmHarness)).choose('Delete');
    await tmSettleUntil(() => present.mock.calls.length === 1, 'the refusal is presented');

    expect(present).toHaveBeenCalledWith(refused, { kind: 'action', entity: 'core.Import', mutation: true });
    expect(rig.router.url).toBe('/17/imports/9');
  });
});

describe('ɵtmImportWarnings', () => {
  it('maps the stored warnings to confirmable errors at their sheets and rows, and their distinct keys', () => {
    const warnings = ɵtmImportWarnings(
      JSON.stringify({
        count: 3,
        items: [
          { key: 'Import.Duplicates', ids: [1], arguments: { sheet: 'Centers', row: 12, rows: [3, 4] } },
          { key: 'Import.Overwrites', ids: [2], arguments: null },
        ],
      }),
    );

    expect(warnings).toEqual({
      result: {
        errors: [
          { code: 'Import.Duplicates', sheet: 'Centers', row: 12, arguments: { sheet: 'Centers', row: 12, rows: '[3,4]' } },
          { code: 'Import.Overwrites', sheet: null, row: null, arguments: null },
        ],
        totalErrors: 3,
      },
      keys: ['Import.Duplicates', 'Import.Overwrites'],
    });
  });

  it('reads nothing from no warnings or text that is not JSON', () => {
    expect(ɵtmImportWarnings(null)).toBeNull();
    expect(ɵtmImportWarnings('{')).toBeNull();
  });
});
