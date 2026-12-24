// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TmApiError, TmEntities, type TmJsonObject, type TmLaunchDocs, TmLeader, ɵTmChunkRecovery } from '@tellma/core';
import { type TmFakeDetails, tmFakeDetails } from '@tellma/core-testing';
import type { MockInstance } from 'vitest';

import { TM_T17_DOCS } from '../../src/routes/tm-app.testing.util';
import { type TmAttentionRig, tmAttentionRig, tmSettle, tmSettleUntil } from '../../src/attention/tm-attention.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../src/session/tm-session.testing.util';
import { TM_JOB_DETAILS_LOAD, TmJobDetails } from './tm-job-details';

// The job details layout in a whole test app entered into tenant 17, over a
// fake details context: the progress block by status, the owning record's
// link, following the job (job.changed, the poll at 5 s or 30 s, at most
// one read in flight and one queued), the polite announcements, the
// confirmation block with Confirm for the initiator alone, and Try again
// after the body's module failed to load, which loads the document again.

/** The signed-in user of the rig's launch documents. */
const ME = 42;

/** A handler whose jobs a center owns, beside the rig's export handler. */
const HANDLERS = [
  { key: 'core.export', schedulable: false, commitsInSteps: false, labelKey: 'JobHandler_core_export', labelFallback: 'core.export' },
  { key: 'gl.center.post', schedulable: false, commitsInSteps: false, labelKey: 'JobHandler_gl_center_post', result: { entity: 'test.Center', via: 'Job' } },
];

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-job-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestJobHost {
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
  readonly fixture: ComponentFixture<TmTestJobHost>;
  /** The live announcer's `announce`, spied. */
  readonly announce: ReturnType<typeof vi.spyOn>;
}

/**
 * A job row.
 *
 * @param members - Its members over a running export the user requested.
 * @returns The row.
 */
function job(members: Readonly<Record<string, unknown>> = {}): TmJsonObject {
  return {
    id: 4,
    handlerKey: 'core.export',
    status: 'Running',
    progressPercent: 40,
    attempts: 1,
    requestedById: ME,
    startedAt: '2026-11-23T08:00:00.000Z',
    createdAt: '2026-11-23T07:59:00.000Z',
    argumentsJson: '{"entity":"test.Center"}',
    ...members,
  } as TmJsonObject;
}

/**
 * Enters tenant 17 and renders the layout over a job.
 *
 * @param row - The job.
 * @param docs - Tenant 17's launch documents, over the defaults.
 * @param answer - Answers the API before the layout renders.
 * @returns What the test drives.
 */
async function setUp(row: TmJsonObject, docs: Partial<TmLaunchDocs> = {}, answer: (rig: TmAttentionRig) => void = () => undefined): Promise<Setup> {
  const rig = await tmAttentionRig(docs, { jobHandlers: HANDLERS });
  answer(rig);
  await TestBed.inject(TmEntities).load();
  const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce').mockResolvedValue();
  const details = TestBed.runInInjectionContext(() =>
    tmFakeDetails<TmJsonObject>({ entity: 'core.Job', record: { entity: row, related: {}, extras: {} } }),
  );
  const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
  const fixture = TestBed.createComponent(TmTestJobHost);
  fixture.componentRef.setInput('layout', TmJobDetails);
  fixture.componentRef.setInput('injector', injector);
  // The body's chunk loads after the shell renders.
  await tmSettleUntil(() => element(fixture).querySelector('tm-job-details-body') !== null, "the layout's body renders");
  return { rig, details, fixture, announce };
}

/**
 * The bodies of the queries that look up the record owning a job: those
 * filtered by a job, apart from the list the rig's own centers page reads.
 *
 * @param rig - The rig.
 * @returns The lookups' bodies, in call order.
 */
function ownerLookups(rig: TmAttentionRig): readonly unknown[] {
  return rig.api
    .calls()
    .filter((call) => call.route.endsWith('/query') && ((call.body as { readonly filters?: readonly string[] }).filters ?? []).some((term) => term.startsWith('Job = ')))
    .map((call) => call.body);
}

/** The host's element. */
function element(fixture: ComponentFixture<unknown>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

/** The refreshes the layout asked of the record. */
function refreshes(details: TmFakeDetails<TmJsonObject>): number {
  return details.calls().filter((call) => call === 'refresh').length;
}

/** Delivers `job.changed` for a job, as the leader's hub does. */
function changed(jobId: number): void {
  TestBed.inject(TmLeader).ɵdeliver({ name: 'job.changed', tenantId: 17, payload: { jobId } });
}

/** Reports the hub's state, as the election does. */
function hub(state: 'connected' | 'reconnecting'): void {
  TestBed.inject(TmLeader).ɵhubStatus.set({ state, since: Date.now(), leaderVisible: true });
}

describe('tm-job-details', () => {
  /** The document's visibility, visible unless a test hides it. */
  let visibility: MockInstance<() => DocumentVisibilityState>;

  beforeEach(() => {
    visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands the body's lost module to the recovery reload, then loads the document again on Try again, importing nothing more in place", async () => {
    const page = new TmFakeSessionHost();
    const load = vi.fn(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    // A recovery that declines, recording what it was asked.
    const reload = vi.fn(() => false);
    await tmAttentionRig({}, { jobHandlers: HANDLERS }, [
      { provide: TM_JOB_DETAILS_LOAD, useValue: load },
      tmFakeSessionHostProvider(page),
      { provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } },
    ]);
    await TestBed.inject(TmEntities).load();
    const details = TestBed.runInInjectionContext(() => tmFakeDetails<TmJsonObject>({ entity: 'core.Job', record: { entity: job(), related: {}, extras: {} } }));
    const fixture = TestBed.createComponent(TmTestJobHost);
    fixture.componentRef.setInput('layout', TmJobDetails);
    fixture.componentRef.setInput('injector', Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) }));
    await tmSettleUntil(() => element(fixture).querySelector('tm-route-error button') !== null, 'the offline view shows');
    expect(reload).toHaveBeenCalledExactlyOnceWith(expect.any(TypeError), 'lazy');

    element(fixture).querySelector<HTMLButtonElement>('tm-route-error button')!.click();
    await tmSettle();
    expect([page.reloads, load.mock.calls.length]).toEqual([1, 1]);
  });

  it("asks for no reload when the page went before its body's module was lost, and still reports it", async () => {
    const lost = new TypeError('Failed to fetch dynamically imported module');
    let fail!: (error: unknown) => void;
    const load = vi.fn(() => new Promise<never>((_resolve, reject) => (fail = reject)));
    const reload = vi.fn(() => false);
    const rig = await tmAttentionRig({}, { jobHandlers: HANDLERS }, [
      { provide: TM_JOB_DETAILS_LOAD, useValue: load },
      { provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } },
    ]);
    await TestBed.inject(TmEntities).load();
    const details = TestBed.runInInjectionContext(() => tmFakeDetails<TmJsonObject>({ entity: 'core.Job', record: { entity: job(), related: {}, extras: {} } }));
    const fixture = TestBed.createComponent(TmTestJobHost);
    fixture.componentRef.setInput('layout', TmJobDetails);
    fixture.componentRef.setInput('injector', Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) }));
    await tmSettleUntil(() => load.mock.calls.length > 0, 'the body starts to load');
    fixture.destroy();
    fail(lost);
    await tmSettleUntil(() => rig.telemetry.errors().includes(lost), 'the failure is reported');
    await tmSettle();
    expect(reload).not.toHaveBeenCalled();
  });

  it('shows the status, the bar and the percent while running, and "Waiting to start" with no bar before', async () => {
    const { details, fixture } = await setUp(job());

    expect(element(fixture).querySelector('.tm-job-details__percent')?.textContent).toBe('40%');
    expect(element(fixture).querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('40');

    details.land({ entity: job({ status: 'Pending', progressPercent: null, startedAt: null }), related: {}, extras: {} });
    await tmSettle();
    expect(element(fixture).querySelector('tm-progress-bar')).toBeNull();
    expect(element(fixture).querySelector('.tm-job-details__message')?.textContent).toBe('Waiting to start');
  });

  it('runs a quiet refresh on job.changed naming the job while it runs, and stops once it ends', async () => {
    const { details } = await setUp(job());
    hub('connected');

    changed(4);
    changed(5);
    await tmSettle();
    expect(refreshes(details)).toBe(1);
    // Quiet: the record stays on screen while it is read again; background work, which renews no session.
    expect(details.refreshes()).toEqual([{ quiet: true, background: true }]);

    details.land({ entity: job({ status: 'Succeeded', progressPercent: 100 }), related: {}, extras: {} });
    await tmSettle();
    changed(4);
    await tmSettle();
    expect(refreshes(details)).toBe(1);
  });

  it('keeps at most one read in flight and one queued', async () => {
    const { details } = await setUp(job());
    details.status.set('loading');

    changed(4);
    changed(4);
    changed(4);
    await tmSettle();
    expect(refreshes(details)).toBe(0);

    details.status.set('ready');
    await tmSettle();
    expect(refreshes(details)).toBe(1);
    expect(details.refreshes()).toEqual([{ quiet: true, background: true }]);
  });

  it('polls every 5 s a job someone else requested, whatever the hub', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { details } = await setUp(job({ requestedById: 7 }));
    hub('connected');
    await tmSettle();

    vi.advanceTimersByTime(5000);
    expect(refreshes(details)).toBe(1);
    expect(details.refreshes()).toEqual([{ quiet: true, background: true }]);
  });

  it("polls the user's own job every 5 s while the hub is down, and every 30 s once it connects", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { details } = await setUp(job());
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
  });

  it('skips the poll while the document is hidden, and reads once when it becomes visible again', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { details } = await setUp(job({ requestedById: 7 }));
    await tmSettle();

    visibility.mockReturnValue('hidden');
    vi.advanceTimersByTime(5000);
    expect(refreshes(details)).toBe(0);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refreshes(details)).toBe(1);
  });

  it("waits for the 30 s poll, not the document's return, while the user's own job is followed by its event", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { details } = await setUp(job());
    hub('connected');
    await tmSettle();

    document.dispatchEvent(new Event('visibilitychange'));
    expect(refreshes(details)).toBe(0);
  });

  it('announces a status change politely, and not a percent change', async () => {
    const { details, announce } = await setUp(job());

    details.land({ entity: job({ progressPercent: 60 }), related: {}, extras: {} });
    await tmSettle();
    expect(announce).not.toHaveBeenCalled();

    details.land({ entity: job({ status: 'Succeeded', progressPercent: 100 }), related: {}, extras: {} });
    await tmSettle();
    expect(announce).toHaveBeenCalledWith('Job finished.', 'polite');
  });

  it('announces a failure with its message, a stop and a wait for confirmation, each in its own words', async () => {
    const { details, announce } = await setUp(job());

    // A code no resource names renders as the code itself, the server's own message.
    details.land({ entity: job({ status: 'Failed', errorCode: 'Jobs.Unknown.Failure' }), related: {}, extras: {} });
    await tmSettle();
    details.land({ entity: job({ status: 'Cancelled' }), related: {}, extras: {} });
    await tmSettle();
    details.land({ entity: job({ status: 'PendingConfirmation', pendingConfirmationsJson: '{"count":0,"items":[]}' }), related: {}, extras: {} });
    await tmSettle();

    expect(announce.mock.calls).toEqual([
      ['Job failed: Jobs.Unknown.Failure', 'polite'],
      ['Job stopped.', 'polite'],
      ['Job waiting for confirmation.', 'polite'],
    ]);
  });

  it('links to the record that owns the job once it ended', async () => {
    const { rig, fixture } = await setUp(job({ handlerKey: 'gl.center.post', status: 'Succeeded', progressPercent: 100 }), {}, (answered) =>
      answered.api.respond('centers/query', { rows: { columns: [{ name: 'Id', type: 'Numeric', nullable: false, groupingKey: false }], rows: [[23]] } }),
    );
    await tmSettleUntil(() => element(fixture).querySelector('.tm-job-details__owner a') !== null, "the owner's link shows");

    const link = element(fixture).querySelector<HTMLAnchorElement>('.tm-job-details__owner a')!;
    expect(link.getAttribute('href')).toBe('/17/centers/23');
    expect(link.textContent).toMatch(/^Open /);
    expect(ownerLookups(rig)).toEqual([{ select: 'Id', filters: ['Job = 4'], take: 1, includeInactive: true }]);
  });

  it('links to the record that owns the job while it waits for confirmation, beside the confirmation block', async () => {
    const waiting = job({
      handlerKey: 'gl.center.post',
      status: 'PendingConfirmation',
      pendingConfirmationsJson: JSON.stringify({ count: 1, items: [{ key: 'Import.Duplicates', ids: [1], arguments: null }] }),
    });
    const { fixture } = await setUp(waiting, {}, (answered) =>
      answered.api.respond('centers/query', { rows: { columns: [{ name: 'Id', type: 'Numeric', nullable: false, groupingKey: false }], rows: [[23]] } }),
    );
    await tmSettleUntil(() => element(fixture).querySelector('.tm-job-details__owner a') !== null, "the owner's link shows");

    expect(element(fixture).querySelector('.tm-job-details__owner a')?.getAttribute('href')).toBe('/17/centers/23');
    expect(element(fixture).querySelector('.tm-job-details__confirmation')).not.toBeNull();
  });

  it("shows a failed job's error, with no owner link for a handler with no result", async () => {
    const { fixture } = await setUp(job({ status: 'Failed', errorCode: 'Jobs.Unknown.Failure', progressPercent: 30 }));

    expect(element(fixture).querySelector('.tm-job-details__owner a')).toBeNull();
    expect(element(fixture).querySelector('.tm-job-details__message')?.textContent).toBe('Jobs.Unknown.Failure');
  });

  describe('a job waiting for confirmation', () => {
    /**
     * A job waiting on four warnings, three of them listed under two keys, as
     * the server stores them: items whose arguments hold objects and arrays.
     */
    const waiting = (members: Readonly<Record<string, unknown>> = {}): TmJsonObject =>
      job({
        status: 'PendingConfirmation',
        pendingConfirmationsJson: JSON.stringify({
          count: 4,
          items: [
            { key: 'Import.Duplicates', ids: [1], arguments: { count: 2, rows: [3, 4] } },
            { key: 'Import.Overwrites', ids: [2], arguments: null },
            { key: 'Import.Duplicates', ids: [5], arguments: { count: 1, rows: [6] } },
          ],
        }),
        ...members,
      });

    it("lists its initiator's warnings, then how many more, and confirms their distinct keys", async () => {
      const { rig, details, fixture } = await setUp(waiting());
      rig.api.respond('jobs/confirm', { count: 1 });

      // A key no resource names renders as the key itself, the server's own message.
      const listed = [...element(fixture).querySelectorAll('.tm-job-details__warnings li')].map((item) => item.textContent?.trim());
      expect(listed).toEqual(['Import.Duplicates', 'Import.Overwrites', 'Import.Duplicates']);
      expect(element(fixture).querySelector('.tm-job-details__more')?.textContent).toBe('and 1 more');
      element(fixture).querySelector<HTMLButtonElement>('.tm-job-details__confirmation button')!.click();
      await tmSettleUntil(() => refreshes(details) === 1, 'the job is read again');

      expect(rig.api.calls().filter((call) => call.route === 'jobs/confirm').map((call) => call.body)).toEqual([
        { ids: [4], arguments: { keys: ['Import.Duplicates', 'Import.Overwrites'] } },
      ]);
      // The user's own verb re-reads as the user's, not as background work.
      expect(details.refreshes()).toEqual([{ quiet: true, background: false }]);
    });

    it('shows anyone else the badge and the message alone', async () => {
      const { fixture } = await setUp(waiting({ requestedById: 7 }));

      expect(element(fixture).querySelector('.tm-job-details__confirmation')).toBeNull();
      expect(element(fixture).querySelector('tm-badge')).not.toBeNull();
    });

    it('disables Confirm with its reason on a read-only tenant', async () => {
      const { fixture } = await setUp(waiting(), { tenant: { ...TM_T17_DOCS.tenant, state: 'ReadOnly' } });

      const confirm = element(fixture).querySelector<HTMLButtonElement>('.tm-job-details__confirmation button')!;
      expect(confirm.getAttribute('aria-disabled')).toBe('true');
    });

    it('reads the job again and says why when its warnings moved on', async () => {
      const { rig, details, fixture } = await setUp(waiting());
      rig.api.respond('jobs/confirm', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: {
            code: 'validation',
            instance: '',
            status: 422,
            errors: [{ code: 'Jobs.NotPendingConfirmation', message: 'The job no longer waits for confirmation.' }],
          },
        });
      });

      element(fixture).querySelector<HTMLButtonElement>('.tm-job-details__confirmation button')!.click();
      await tmSettleUntil(() => element(fixture).querySelector('.tm-job-details__stale') !== null, 'the message shows');

      expect(element(fixture).querySelector('.tm-job-details__stale')?.getAttribute('role')).toBe('alert');
      expect(refreshes(details)).toBe(1);
    });
  });
});
