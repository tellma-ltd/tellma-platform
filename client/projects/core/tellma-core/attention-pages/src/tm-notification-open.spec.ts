// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, type TmClientMetadata } from '@tellma/core';
import type { TmFakeApiCall } from '@tellma/core-testing';

import { TM_T17_DOCS } from '../../src/routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../src/session/tm-session.testing.util';
import {
  type TmAttentionRig,
  tmAttentionRig,
  tmSettleUntil,
  tmTestNotification,
  TM_TEST_NOTIFICATION_TYPES,
  tmVersion,
} from '../../src/attention/tm-attention.testing.util';
import { TM_NOTIFICATION_OPEN_ERRORS_LOAD } from './tm-notification-open-body';
import { TM_NOTIFICATION_OPEN_LOAD } from './tm-notification-open-page';

// The notification open route in a whole test app entered into tenant 17:
// the row from the stored inbox, else from the server; the read sent
// without waiting; the URL replaced with the target, a held-jobs notice's
// own jobs, a job notice's owning record, else its job, the page a type
// names, with the app's refusal where the user may not open it; no read where the
// inbox cannot be written; the not-found view for a row gone or hidden; and
// Try again after the body's module, or the error views', failed to load,
// which loads the document again.

/** The job notification types beside the rig's own. */
const TYPES: TmClientMetadata['notificationTypes'] = [
  ...TM_TEST_NOTIFICATION_TYPES,
  { key: 'core.job.held', category: 'jobs', mutable: false, severity: 'Warning', toast: true, inbox: true },
  { key: 'gl.center.review', category: 'centers', mutable: true, severity: 'Info', toast: true, inbox: true, targetPage: 'approvals' },
  { key: 'gl.center.list', category: 'centers', mutable: true, severity: 'Info', toast: true, inbox: true, targetPage: 'centers' },
  { key: 'core.job.pending-confirmation', category: 'jobs', mutable: false, severity: 'Warning', toast: true, inbox: true, targetResource: 'core.Job' },
];

/** A handler whose jobs a center owns, beside the rig's export handler. */
const HANDLERS = [
  { key: 'core.export', schedulable: false, commitsInSteps: false, labelKey: 'JobHandler_core_export', labelFallback: 'core.export' },
  { key: 'gl.center.post', schedulable: false, commitsInSteps: false, labelKey: 'JobHandler_gl_center_post', result: { entity: 'test.Center', via: 'Job' } },
];

/** A center, as its page reads it. */
const CENTER = { entities: [{ id: 23, code: 'C-23', name: 'Center 23', managerId: null }], related: {}, extras: { permissions: [] } };

/** A job, as its page reads it. */
const JOB = { entities: [{ id: 9, handlerKey: 'core.export', status: 'Failed' }], related: {}, extras: {} };

/** The routes the targets read, answered. */
function answerTargets(rig: TmAttentionRig): void {
  rig.api.respond('centers/get', CENTER);
  rig.api.respond('jobs/get', JOB);
  rig.api.respond('inbox/read', { count: 1, version: tmVersion(2) });
}

/** The calls to a route. */
function callsTo(rig: TmAttentionRig, route: string): readonly TmFakeApiCall[] {
  return rig.api.calls().filter((call) => call.route === route);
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

/**
 * Opens a notification through its route, and waits until the URL leaves it.
 *
 * @param rig - The rig.
 * @param id - The notification.
 */
async function open(rig: TmAttentionRig, id: number): Promise<void> {
  await rig.router.navigateByUrl(`/17/notifications/${String(id)}/open`);
  await tmSettleUntil(() => !rig.router.url.includes('/open') && rig.router.currentNavigation() === null, 'the open route replaces its URL');
}

describe('the notification open route', () => {
  it('marks a stored unread row read and replaces its own URL with the target', async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES });
    answerTargets(rig);
    await rig.put('inbox', {
      unseen: 0,
      unread: 1,
      latest: [tmTestNotification(3, { type: 'gl.center.flagged', targetResource: 'test.Center', targetId: 23 })],
      running: [],
      related: {},
      version: tmVersion(1),
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

    await open(rig, 3);

    expect(rig.router.url).toBe('/17/centers/23');
    expect(callsTo(rig, 'notifications/get')).toEqual([]);
    // The write goes once the attention calls' chunk has loaded, which may be after the URL moved on.
    await tmSettleUntil(() => callsTo(rig, 'inbox/read').length > 0, 'the read reaches the server');
    expect(callsTo(rig, 'inbox/read').map((call) => call.body)).toEqual([{ ids: [3] }]);
    expect(navigate).toHaveBeenCalledWith('/17/centers/23', { replaceUrl: true });
  });

  it('reads a row the inbox does not hold, and opens the Notifications page when it has no target', async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES });
    answerTargets(rig);
    rig.api.respond('notifications/get', { entities: [tmTestNotification(7, { type: 'gl.center.shared', readAt: '2026-11-23T09:00:00.000Z' })] });
    rig.api.respond('notifications/query', { rows: { columns: [], rows: [] }, count: 0 });

    await open(rig, 7);

    expect(callsTo(rig, 'notifications/get').map((call) => call.body)).toEqual([{ id: 7, include: [] }]);
    // Read already: no write.
    expect(callsTo(rig, 'inbox/read')).toEqual([]);
    expect(rig.router.url.split('?')[0]).toBe('/17/notifications');
  });

  it("opens the page its type names when it has no target of its own", async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES });
    answerTargets(rig);
    rig.api.respond('notifications/get', { entities: [tmTestNotification(7, { type: 'gl.center.list' })] });

    await open(rig, 7);

    expect(rig.router.url.split('?')[0]).toBe('/17/centers');
  });

  it("shows the app's own refusal, once, for a page its type names that the user may not open", async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES });
    answerTargets(rig);
    rig.api.respond('notifications/get', { entities: [tmTestNotification(7, { type: 'gl.center.review' })] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

    await open(rig, 7);
    await tmSettleUntil(() => document.querySelector('tm-route-error') !== null, 'the refusal shows');

    expect(rig.router.url).toBe('/17/approvals');
    expect(document.querySelector('tm-route-error')?.textContent).toContain("You don't have permission for this");
    // The open itself, then the page: nothing sends the user back or on.
    expect(navigate.mock.calls.map(([url]) => String(url))).toEqual(['/17/notifications/7/open', '/17/approvals']);
  });

  it("opens the user's own jobs for a held-jobs notice", async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES });
    answerTargets(rig);
    rig.api.respond('notifications/get', { entities: [tmTestNotification(8, { type: 'core.job.held', argumentsJson: '{"count":2}' })] });
    rig.api.respond('jobs/query', { rows: { columns: [], rows: [] }, count: 0 });

    await open(rig, 8);

    expect(rig.router.url).toBe('/17/jobs?tab=mine');
  });

  it("opens a failed job's owning record, else the job's own page", async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES, jobHandlers: HANDLERS });
    answerTargets(rig);
    rig.api.respond('centers/query', { rows: { columns: [{ name: 'Id', type: 'Numeric', nullable: false, groupingKey: false }], rows: [[23]] } });
    rig.api.respond('notifications/get', (call: TmFakeApiCall) => {
      const id = (call.body as { readonly id: number }).id;
      const handlerKey = id === 4 ? 'gl.center.post' : 'core.export';
      return {
        entities: [
          tmTestNotification(id, { type: 'core.job.failed', targetResource: 'core.Job', targetId: 9, argumentsJson: JSON.stringify({ handlerKey, errorCode: 'X' }) }),
        ],
      };
    });

    await open(rig, 4);
    expect(rig.router.url).toBe('/17/centers/23');
    expect(ownerLookups(rig)).toEqual([{ select: 'Id', filters: ['Job = 9'], take: 1, includeInactive: true }]);

    await open(rig, 5);
    expect(rig.router.url).toBe('/17/jobs/9');
  });

  it("opens a confirmation-waiting job's owning record, as a failed one's", async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES, jobHandlers: HANDLERS });
    answerTargets(rig);
    rig.api.respond('centers/query', { rows: { columns: [{ name: 'Id', type: 'Numeric', nullable: false, groupingKey: false }], rows: [[23]] } });
    rig.api.respond('notifications/get', {
      entities: [
        tmTestNotification(6, {
          type: 'core.job.pending-confirmation',
          targetResource: 'core.Job',
          targetId: 9,
          argumentsJson: JSON.stringify({ handlerKey: 'gl.center.post', count: 2 }),
        }),
      ],
    });

    await open(rig, 6);

    expect(rig.router.url).toBe('/17/centers/23');
    expect(ownerLookups(rig)).toEqual([{ select: 'Id', filters: ['Job = 9'], take: 1, includeInactive: true }]);
  });

  it('opens the target of an unread row without marking it read when the tenant is frozen', async () => {
    const rig = await tmAttentionRig({ tenant: { ...TM_T17_DOCS.tenant, state: 'Frozen' } }, { notificationTypes: TYPES });
    answerTargets(rig);
    await rig.put('inbox', {
      unseen: 0,
      unread: 1,
      latest: [tmTestNotification(3, { type: 'gl.center.flagged', targetResource: 'test.Center', targetId: 23 })],
      running: [],
      related: {},
      version: tmVersion(1),
    });

    await open(rig, 3);

    expect(rig.router.url).toBe('/17/centers/23');
    expect(callsTo(rig, 'inbox/read')).toEqual([]);
  });

  it('shows the not-found view, not an error, for a row the server forbids', async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES });
    rig.api.respond('notifications/get', () => {
      throw new TmApiError({ kind: 'forbidden', status: 403, code: 'forbidden' });
    });

    await rig.router.navigateByUrl('/17/notifications/12/open');
    await tmSettleUntil(() => document.querySelector('tm-notification-open-body tm-route-error') !== null, 'the not-found view shows');

    expect(rig.router.url).toBe('/17/notifications/12/open');
    expect(document.querySelector('tm-notification-open-body tm-error-state')).toBeNull();
  });

  it('shows the not-found view in place for a row gone or hidden', async () => {
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES });
    rig.api.respond('notifications/get', () => {
      throw new TmApiError({ kind: 'not-found', status: 404, code: 'not-found' });
    });

    await rig.router.navigateByUrl('/17/notifications/11/open');
    await tmSettleUntil(() => document.querySelector('tm-notification-open-body tm-route-error') !== null, 'the not-found view shows');

    expect(rig.router.url).toBe('/17/notifications/11/open');
    expect(callsTo(rig, 'inbox/read')).toEqual([]);
  });

  it("loads the document again on Try again after the body's module failed to load, importing nothing more in place", async () => {
    const page = new TmFakeSessionHost();
    const load = vi.fn(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    await tmAttentionRig({}, { notificationTypes: TYPES }, [
      { provide: TM_NOTIFICATION_OPEN_LOAD, useValue: load },
      tmFakeSessionHostProvider(page),
    ]);

    void TestBed.inject(Router).navigateByUrl('/17/notifications/12/open');
    await tmSettleUntil(() => document.querySelector('tm-notification-open-page tm-route-error button') !== null, 'the offline view shows');
    document.querySelector<HTMLButtonElement>('tm-notification-open-page tm-route-error button')!.click();
    await tmSettleUntil(() => page.reloads > 0, 'the document loads again');
    expect([page.reloads, load.mock.calls.length]).toEqual([1, 1]);
  });

  it("loads the document again on Try again after the error views' module failed to load, reading nothing more", async () => {
    const page = new TmFakeSessionHost();
    const rig = await tmAttentionRig({}, { notificationTypes: TYPES }, [
      { provide: TM_NOTIFICATION_OPEN_ERRORS_LOAD, useValue: () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')) },
      tmFakeSessionHostProvider(page),
    ]);
    rig.api.respond('notifications/get', () => {
      throw new TmApiError({ kind: 'server', status: 500 });
    });

    void rig.router.navigateByUrl('/17/notifications/13/open');
    await tmSettleUntil(() => document.querySelector('tm-notification-open-body tm-route-error button') !== null, 'the offline view shows');
    const reads = callsTo(rig, 'notifications/get').length;
    document.querySelector<HTMLButtonElement>('tm-notification-open-body tm-route-error button')!.click();
    await tmSettleUntil(() => page.reloads > 0, 'the document loads again');
    expect([page.reloads, callsTo(rig, 'notifications/get').length]).toEqual([1, reads]);
  });
});
