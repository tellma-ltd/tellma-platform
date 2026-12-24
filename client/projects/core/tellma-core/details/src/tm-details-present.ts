// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { EnvironmentInjector } from '@angular/core';
import type { TmErrorPresenter } from '@tellma/core/errors';

// The one way the details page's code shows an error it met: through the
// error presenter, whose chunk loads with the first error.

/**
 * Shows an error through the error presenter, loaded on first use. A user
 * who left the page while it loaded still sees the error; an app torn down
 * by then shows nothing, since its injector gives no presenter. Internal.
 *
 * @param injector - The app's injector, which outlives the page.
 * @param error - The error, an API error.
 * @param context - Where it happened, and what Try again runs.
 * @returns A promise that settles when the dialog closes, or at once when nothing shows.
 */
export async function tmPresentError(injector: EnvironmentInjector, error: unknown, context: Parameters<TmErrorPresenter['present']>[1]): Promise<void> {
  const { TmErrorPresenter } = await import('@tellma/core/errors');
  if (!injector.destroyed) {
    await injector.get(TmErrorPresenter).present(error as Parameters<TmErrorPresenter['present']>[0], context);
  }
}
