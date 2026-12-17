// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterNextRender, inject, Injector, provideEnvironmentInitializer } from '@angular/core';
import { TmIconRegistry } from '@tellma/core-ui/icon';

import { TM_ADMIN_ENTITIES, tmAccessPage } from '../admin/tm-admin-entities';
import { tmAssignments } from '../attention/tm-assignments-page-declaration';
import { tmJobs, tmNotificationOpen, tmNotifications } from '../attention/tm-attention-page-declarations';
import { TM_CORE_WIDGETS } from '../dashboards/tm-core-widgets';
import { tmDashboards } from '../dashboards/tm-dashboards-declaration';
import { TM_CORE_ENTRIES, TM_CORE_SECTIONS } from '../nav/tm-core-nav';
import { tmReports, tmReportStudioPage } from '../reports/tm-reports-declaration';
import { tmSupportRequests } from '../support/tm-support-requests-declaration';
import { tmFeature, type TmFeature } from './tm-feature';

// The platform's implicit `core` feature (spec 0024 §2.3). It merges before
// every feature a distribution lists, and holds the stock pages and sections
// of the platform's page frameworks: each framework adds its declarations to
// it as the framework lands. The launcher's core sections and entries are
// spec 0027 §3.2's; the widget types are spec 0035 §4.2's; the attention
// pages (the Notifications, Jobs and Assignments search pages, the job details
// page and the notification open route) are spec 0028 §10's; the stock entities and
// the access page are spec 0032 §3's; the Support requests pages are spec 0026
// §12.5's; the stored reports and the studio's edit page are spec 0034 §2.3's,
// and the stored dashboards are spec 0035 §12.1's.

/** The key of the platform's implicit feature. */
export const TM_CORE_FEATURE_KEY = 'core';

/** The platform's implicit feature, merged before every feature an app lists. */
export const TM_CORE_FEATURE: TmFeature = tmFeature({
  key: 'core',
  sections: TM_CORE_SECTIONS,
  entries: TM_CORE_ENTRIES,
  entities: [...TM_ADMIN_ENTITIES, tmNotifications, tmJobs, tmAssignments, tmSupportRequests, tmReports, tmDashboards],
  pages: [tmAccessPage, tmNotificationOpen, tmReportStudioPage],
  widgets: TM_CORE_WIDGETS,
  providers: [
    // The stock actions' icons load at idle after the first render: no first frame draws them, and a cold
    // start's own fetches go first.
    provideEnvironmentInitializer(() => {
      const registry = inject(TmIconRegistry);
      const load = (): void =>
        void import('../admin/tm-admin-icons').then(
          ({ tmRegisterAdminIcons }) => tmRegisterAdminIcons(registry),
          // A failed load leaves the buttons without their glyphs; the next start tries again.
          () => undefined,
        );
      afterNextRender(() => (typeof requestIdleCallback === 'function' ? requestIdleCallback(load) : setTimeout(load)), { injector: inject(Injector) });
    }),
  ],
});
