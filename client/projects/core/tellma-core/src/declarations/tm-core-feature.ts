// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, provideEnvironmentInitializer } from '@angular/core';
import { TmIconRegistry } from '@tellma/core-ui/icon';

import { TM_ADMIN_ENTITIES, tmAccessPage } from '../admin/tm-admin-entities';
import { TM_CORE_WIDGETS } from '../dashboards/tm-core-widgets';
import { TM_CORE_ENTRIES, TM_CORE_SECTIONS } from '../nav/tm-core-nav';
import { tmFeature, type TmFeature } from './tm-feature';

// The platform's implicit `core` feature (spec 0024 §2.3). It merges before
// every feature a distribution lists, and holds the stock pages and sections
// of the platform's page frameworks: each framework adds its declarations to
// it as the framework lands. The launcher's core sections and entries are
// spec 0027 §3.2's; the widget types are spec 0035 §4.2's; the stock
// entities and the access page are spec 0032 §3's.

/** The key of the platform's implicit feature. */
export const TM_CORE_FEATURE_KEY = 'core';

/** The platform's implicit feature, merged before every feature an app lists. */
export const TM_CORE_FEATURE: TmFeature = tmFeature({
  key: 'core',
  sections: TM_CORE_SECTIONS,
  entries: TM_CORE_ENTRIES,
  entities: TM_ADMIN_ENTITIES,
  pages: [tmAccessPage],
  widgets: TM_CORE_WIDGETS,
  providers: [
    // The stock actions' icons load once the app has started: no first frame draws them.
    provideEnvironmentInitializer(() => {
      const registry = inject(TmIconRegistry);
      void import('../admin/tm-admin-icons').then(
        ({ tmRegisterAdminIcons }) => tmRegisterAdminIcons(registry),
        // A failed load leaves the buttons without their glyphs; the next start tries again.
        () => undefined,
      );
    }),
  ],
});
