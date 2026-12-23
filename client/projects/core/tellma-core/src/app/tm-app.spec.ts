// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { DestroyRef, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationError, provideRouter, Router } from '@angular/router';
import { provideTellmaTesting, TmFakeTelemetry } from '@tellma/core-testing';
import { ɵtmModalOpened } from '@tellma/core-ui/overlay';
import { TmToasts } from '@tellma/core-ui/toast';

import { TM_API_UPDATES, type TmApiUpdateCheck } from '../api/tm-api-seams';
import { TM_RECOVERY_KEY, TM_RECOVERY_WINDOW_MS, tmReadRecoveryMark } from '../boot/tm-script-recovery';
import type { TmPageContext } from '../context/tm-page-context';
import { TmPageContexts } from '../context/tm-page-contexts';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmRouteHost } from '../routes/tm-route-host';
import { tmAppRig } from '../routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../session/tm-session.testing.util';
import { TmNavigationFailure } from './tm-app';
import { TmChunkRecovery } from './tm-chunk-recovery';

// A navigation that failed: a chunk that did not load asks the worker for an
// update and shows its view; when the worker found no newer version, the
// document reloads once per tab within a window (the recovery reload, a
// workaround for a Chromium bug), first navigation or later; a failure
// inside the window, or with no worker or server to ask, shows offline. Try again loads the failed address as a new document, since
// Chromium today keeps a module that failed to load as failed until its
// document goes, and only while the page below and the open dialogs hold
// nothing it would lose.

/**
 * What a chunk that did not load throws.
 *
 * @returns The error.
 */
function chunkError(): TypeError {
  return new TypeError('Failed to fetch dynamically imported module: /chunk-A.js');
}

/** A navigation that failed with an error. */
function failure(error: unknown): NavigationError {
  return new NavigationError(1, '/17/centers', error);
}

/**
 * Starts the failure handler with the worker's answer faked, over the real recovery.
 *
 * @param update - What the worker's update check answers.
 * @param page - The faked page, whose session storage may hold a recovery's mark.
 * @returns The handler and the faked page.
 */
function setUp(
  update: TmApiUpdateCheck,
  page = new TmFakeSessionHost(),
): { readonly failures: TmNavigationFailure; readonly page: TmFakeSessionHost } {
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideTellmaTesting(),
      // A route the route host shows, whose page reports a recovery reload itself, and any other.
      provideRouter([{ path: 'hosted', component: TmRouteHost }]),
      provideLocationMocks(),
      { provide: TmChunkRecovery, useClass: TmChunkRecovery },
      { provide: TM_API_UPDATES, useValue: { check: () => Promise.resolve(update) } },
      { provide: TM_SESSION_HOST, useValue: page },
    ],
  });
  return { failures: TestBed.inject(TmNavigationFailure), page };
}

/**
 * A page whose tab reloaded for a lost script a moment ago.
 *
 * @param ago - How long ago, in milliseconds.
 */
function recovered(ago: number): TmFakeSessionHost {
  const page = new TmFakeSessionHost();
  page.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ at: Date.now() - ago, kind: 'route' }));
  return page;
}

describe('TmNavigationFailure', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it.each<TmApiUpdateCheck>(['ready', 'failed'])('shows client-outdated, with no reload, when the worker answers %s', async (update) => {
    const { failures, page } = setUp(update);
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(failures.view()).toBe('client-outdated'));
    expect(page.reloads).toBe(0);
  });

  it('reloads once a document whose navigation lost a chunk when the worker found no newer version', async () => {
    const { failures, page } = setUp('none');
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(page.reloads).toBe(1));
    expect(failures.view()).toBeNull();
    expect(tmReadRecoveryMark(page.sessionStorage)?.kind).toBe('route');
  });

  it.each<TmApiUpdateCheck>(['disabled', 'unreachable'])('shows offline, with no reload, when the worker answers %s: no worker, or no server in reach', async (update) => {
    const { failures, page } = setUp(update);
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(failures.view()).toBe('offline'));
    expect(page.reloads).toBe(0);
    expect(tmReadRecoveryMark(page.sessionStorage)).toBeNull();
  });

  it('reloads once on a navigation after the first landed, too', async () => {
    const { failures, page } = setUp('none');
    await TestBed.inject(Router).navigateByUrl('/');
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(page.reloads).toBe(1));
  });

  it("shows offline, with no reload, for a failure inside the window of the tab's last reload", async () => {
    const { failures, page } = setUp('none', recovered(TM_RECOVERY_WINDOW_MS / 2));
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(failures.view()).toBe('offline'));
    expect(page.reloads).toBe(0);
  });

  it('reports the reload once its document lands on a route without a route host, by its first navigation; a route host reports it itself', async () => {
    const page = new TmFakeSessionHost();
    // The document before this one reloaded a moment before this one started.
    page.sessionStorage.setItem(TM_RECOVERY_KEY, JSON.stringify({ at: performance.timeOrigin - 100, kind: 'route' }));
    setUp('none', page);
    const reported = (): unknown[] =>
      TestBed.inject(TmFakeTelemetry)
        .recent()
        .filter((item) => item.name === 'tm.sw.recovery-reload')
        .map((item) => item.props);

    // A route host's page has yet to load its chunk when the navigation lands.
    await TestBed.inject(Router).navigateByUrl('/hosted');
    expect(reported()).toEqual([]);

    await TestBed.inject(Router).navigateByUrl('/');
    await TestBed.inject(Router).navigateByUrl('/');
    expect(reported()).toEqual([{ kind: 'route', loaded: true }]);
  });

  it('leaves any other error to the error handler', async () => {
    const { failures, page } = setUp('none');
    failures.ɵfailed(failure(new Error('A guard threw')));
    await Promise.resolve();
    expect(failures.view()).toBeNull();
    expect(page.reloads).toBe(0);
  });

  it('runs the failed navigation again as a new document at its address', async () => {
    const { failures, page } = setUp('none', recovered(0));
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(failures.view()).toBe('offline'));

    failures.retry();
    expect(page.assigned).toEqual(['/17/centers']);
    expect(page.reloads).toBe(0);
  });

  describe('keeps the view on Try again, saying why, rather than leave with work the new document would lose', () => {
    /** What ends what a test opened over the page. */
    const closing: (() => void)[] = [];

    afterEach(() => closing.splice(0).forEach((close) => close()));

    /** Fails a navigation of a whole app, whose words the refusal reads, and spies on the toasts. */
    async function failed(): Promise<{ readonly page: TmFakeSessionHost; readonly toasts: () => unknown[]; readonly retry: () => void }> {
      const page = recovered(0);
      await tmAppRig({
        providers: [
          { provide: TmChunkRecovery, useClass: TmChunkRecovery },
          { provide: TM_API_UPDATES, useValue: { check: () => Promise.resolve('none') } },
          tmFakeSessionHostProvider(page),
        ],
      });
      const failures = TestBed.inject(TmNavigationFailure);
      const show = vi.spyOn(TestBed.inject(TmToasts), 'show').mockReturnValue(undefined as never);
      failures.ɵfailed(failure(chunkError()));
      await vi.waitFor(() => expect(failures.view()).toBe('offline'));
      const retry = (): void => {
        failures.retry();
        expect(failures.view()).toBe('offline');
      };
      return { page, toasts: () => show.mock.calls.map(([toast]) => toast), retry };
    }

    it('with unsaved changes on the page below, until they are saved', async () => {
      const { page, toasts, retry } = await failed();
      const dirty = signal(true);
      const context = { kind: 'custom', routeTemplate: '/:t/credit-review', title: signal(''), status: signal('ready'), errors: signal([]), actions: signal([]) } as const;
      TestBed.inject(TmPageContexts).register({ ...context, state: () => ({ dirty: dirty() }) } as unknown as TmPageContext, TestBed.inject(DestroyRef));

      retry();
      expect(page.assigned).toEqual([]);
      expect(toasts()).toEqual([expect.objectContaining({ tone: 'warning', duration: 'sticky' })]);

      dirty.set(false);
      retry();
      expect(page.assigned).toEqual(['/17/centers']);
    });

    it('with an open dialog that does not say whether it holds input', async () => {
      const { page, toasts, retry } = await failed();
      closing.push(ɵtmModalOpened(document.createElement('div'), undefined));
      retry();
      expect(page.assigned).toEqual([]);
      expect(toasts()).toHaveLength(1);
    });

    it("while the browser is offline, where a new document would be the browser's own offline page", async () => {
      const { page, toasts, retry } = await failed();
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      retry();
      expect([page.assigned, toasts()]).toEqual([[], []]);
    });
  });
});
