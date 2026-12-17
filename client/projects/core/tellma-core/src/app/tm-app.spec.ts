// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationError, provideRouter, Router } from '@angular/router';

import { TM_API_UPDATES, type TmApiUpdateCheck } from '../api/tm-api-seams';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmFakeSessionHost } from '../session/tm-session.testing.util';
import { TmNavigationFailure } from './tm-app';

// A navigation that failed: a chunk that did not load asks the worker for an
// update and shows its view; with no newer version, a document whose first
// navigation failed, and that is no reload itself, reloads once. Try again
// loads the failed address as a new document, since Chromium today keeps a
// module that failed to load as failed until its document goes.

/**
 * What a chunk that did not load throws.
 *
 * @returns The error.
 */
function chunkError(): TypeError {
  return new TypeError('Failed to fetch dynamically imported module: /chunk-A.js');
}

/**
 * Fakes how the test's document was loaded.
 *
 * @param type - The navigation type its timing entry names.
 */
function loadedBy(type: NavigationTimingType): void {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as PerformanceNavigationTiming]);
}

/** A navigation that failed with an error. */
function failure(error: unknown): NavigationError {
  return new NavigationError(1, '/17/centers', error);
}

/**
 * Starts the failure handler with the worker's answer faked.
 *
 * @param update - What the worker's update check answers.
 * @returns The handler and the faked page.
 */
function setUp(update: TmApiUpdateCheck): { readonly failures: TmNavigationFailure; readonly page: TmFakeSessionHost } {
  const page = new TmFakeSessionHost();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      provideLocationMocks(),
      { provide: TM_API_UPDATES, useValue: { check: () => Promise.resolve(update) } },
      { provide: TM_SESSION_HOST, useValue: page },
    ],
  });
  return { failures: TestBed.inject(TmNavigationFailure), page };
}

describe('TmNavigationFailure', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it.each<[TmApiUpdateCheck, string]>([
    ['ready', 'client-outdated'],
    ['failed', 'client-outdated'],
    ['none', 'offline'],
    ['unreachable', 'offline'],
  ])('shows a reloaded document\'s chunk that did not load by the worker\'s answer: %s shows %s', async (update, view) => {
    const { failures, page } = setUp(update);
    loadedBy('reload');
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(failures.view()).toBe(view));
    expect(page.reloads).toBe(0);
  });

  it.each<TmApiUpdateCheck>(['none', 'unreachable', 'disabled'])(
    'reloads once a document whose first navigation lost a chunk with no newer version (%s)',
    async (update) => {
      const { failures, page } = setUp(update);
      loadedBy('navigate');
      failures.ɵfailed(failure(chunkError()));
      await vi.waitFor(() => expect(page.reloads).toBe(1));
      expect(failures.view()).toBeNull();
    },
  );

  it('shows a newer version\'s failure with no reload of its own', async () => {
    const { failures, page } = setUp('ready');
    loadedBy('navigate');
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(failures.view()).toBe('client-outdated'));
    expect(page.reloads).toBe(0);
  });

  it('shows the failure of a navigation after the first landed, with no reload', async () => {
    const { failures, page } = setUp('none');
    loadedBy('navigate');
    await TestBed.inject(Router).navigateByUrl('/');
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(failures.view()).toBe('offline'));
    expect(page.reloads).toBe(0);
  });

  it('leaves any other error to the error handler', async () => {
    const { failures } = setUp('none');
    failures.ɵfailed(failure(new Error('A guard threw')));
    await Promise.resolve();
    expect(failures.view()).toBeNull();
  });

  it('runs the failed navigation again as a new document at its address', async () => {
    const { failures, page } = setUp('none');
    loadedBy('reload');
    failures.ɵfailed(failure(chunkError()));
    await vi.waitFor(() => expect(failures.view()).toBe('offline'));

    failures.retry();
    expect(page.assigned).toEqual(['/17/centers']);
    expect(page.reloads).toBe(0);
  });
});
