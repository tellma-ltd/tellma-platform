// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { reflectComponentType, type Type } from '@angular/core';

import type { TmLazyComponent } from '../declarations/tm-declaration-types';
import { TM_CORE_FEATURE } from '../declarations/tm-core-feature';
import type { TmEntityActionDeclaration, TmEntityDeclaration } from '../entity/tm-entity-declaration';
import type { TmNavContext } from '../nav/tm-nav-declarations';
import { tmSupportRequests } from './tm-support-requests-declaration';
import { tmSupportRequestsPart } from './tm-support-requests-part';

// The Support requests declaration as data: its place in the core feature
// and the launcher, its columns, the stack's own order, submit left out of
// the pages on purpose, which its lazy part holds, the entry shown only
// while the distribution accepts support requests, and the details layout
// loaded from the support entry point.

/**
 * The navigation context of a distribution that does or does not accept support requests.
 *
 * @param enabled - Whether support is enabled.
 * @returns The context.
 */
function nav(enabled: boolean): TmNavContext {
  return { distribution: { support: { enabled } } } as unknown as TmNavContext;
}

describe('the Support requests declaration', () => {
  it('is one of the core feature’s entities, under Administration last, with its life buoy', () => {
    expect(TM_CORE_FEATURE.entities).toContain(tmSupportRequests);
    expect(tmSupportRequests.name).toBe('core.SupportRequest');
    expect(tmSupportRequests['section']).toBe('administration');
    expect(tmSupportRequests['order']).toBe(100);
    expect(tmSupportRequests['icon']).toBe('life-buoy');
  });

  it('lists the number, the time, the sender, the message, the page and the screenshot, newest first by the stack’s own order', () => {
    expect(tmSupportRequestsPart['columns']).toEqual(['Id', 'CreatedAt', 'CreatedBy', 'Message', 'RouteTemplate', 'Screenshot']);
    expect(tmSupportRequestsPart['orderBy']).toBeUndefined();
  });

  it('lists submit, the support dialog’s own call, with nothing to offer it by, so every page leaves it out on purpose', () => {
    const actions = tmSupportRequestsPart['actions'] as readonly TmEntityActionDeclaration<string>[];

    expect(actions).toEqual([{ name: 'submit' }]);
  });

  it('keeps its columns and actions in its lazy part, which the core feature loads in one chunk', async () => {
    expect(await (tmSupportRequests['lazy'] as () => Promise<TmEntityDeclaration>)()).toBe(tmSupportRequestsPart);
    expect(tmSupportRequests['columns']).toBeUndefined();
  });

  it('shows its entry only while the distribution accepts support requests', () => {
    const visibleWhen = tmSupportRequests['visibleWhen'] as (context: TmNavContext) => boolean;

    expect(visibleWhen(nav(true))).toBe(true);
    expect(visibleWhen(nav(false))).toBe(false);
  });

  it('loads the details layout from the support entry point', async () => {
    const loaded = await (tmSupportRequests['details'] as TmLazyComponent)();
    const type: Type<unknown> = typeof loaded === 'function' ? loaded : loaded.default;

    expect(reflectComponentType(type)?.selector).toBe('tm-support-request-details');
  });
});
