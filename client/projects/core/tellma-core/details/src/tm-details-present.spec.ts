// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmApiError } from '@tellma/core';
import type { TmErrorPresenter } from '@tellma/core/errors';
import type { MockInstance } from 'vitest';

import { tmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmPresentError } from './tm-details-present';

// An error the details page met reaches the presenter whoever is left to
// read it, and an app torn down while the presenter loads breaks nothing.

describe('tmPresentError', () => {
  const error = new TmApiError({ kind: 'unavailable', status: 503, code: 'unavailable' });

  /** The presenter's shows, which the tests only record. */
  let present: MockInstance<TmErrorPresenter['present']>;

  beforeEach(async () => {
    await tmEntityRig();
    const errors = await import('@tellma/core/errors');
    present = vi.spyOn(errors.TmErrorPresenter.prototype, 'present').mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows the error with its context through the presenter', async () => {
    await tmPresentError(TestBed.inject(EnvironmentInjector), error, { kind: 'action', entity: 'acme.Customer' });
    expect(present.mock.calls).toEqual([[error, { kind: 'action', entity: 'acme.Customer' }]]);
  });

  it('shows nothing, and does not fail, when the app was torn down while the presenter loaded', async () => {
    const app = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const shown = tmPresentError(app, error, { kind: 'save' });
    app.destroy();
    await shown;
    expect(present).not.toHaveBeenCalled();
  });
});
