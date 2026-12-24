// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import { tmPage } from '../declarations/tm-page';
import { tmEntity } from '../entity/tm-entity-declaration';
import { ɵtmWithStrings } from '../l10n/tm-with-strings';

// The core feature's attention pages (spec 0028 §10): the Notifications and
// Jobs search pages, the notification open route and the job details page,
// declared on the search and details frameworks (the Assignments page has a
// module of its own). The primary keeps what the launcher and the routes
// read: the Jobs entry and the job details layout. Their columns, tabs, row
// links, page actions and actions are the declarations' lazy parts, in
// tm-attention-entity-parts.ts, which load with the entity metadata. Every
// component they name lives in @tellma/core/attention-pages, which each
// layout member reaches through an inline import() (spec 0024 §2.1), cast
// so that the package build does not follow it: that entry point imports
// this one. The open route's title is one of Core's shared resources, which
// reach the client in the string packs beside the bundle.

/** What `@tellma/core/attention-pages` holds for these declarations. Internal. */
export interface TmAttentionPageBodies {
  /** The notification's severity, title and detail. */
  readonly ɵTmNotificationTextCell: Type<unknown>;
  /** The assignment's target: the entity's icon, its caption and its detail. */
  readonly ɵTmAssignmentTargetCell: Type<unknown>;
  /** The job's label. */
  readonly ɵTmJobLabelCell: Type<unknown>;
  /** The job's progress, error or Review link. */
  readonly ɵTmJobProgressCell: Type<unknown>;
  /** The job details layout. */
  readonly ɵTmJobDetails: Type<unknown>;
  /** The notification open route's page. */
  readonly ɵTmNotificationOpenPage: Type<unknown>;
}

/**
 * A loader of one of `@tellma/core/attention-pages`' parts, with the strings
 * its parts show. Internal: these declarations and their lazy parts use it.
 *
 * @param pick - Picks the part.
 * @returns The lazy component.
 */
export function tmAttentionPart(pick: (parts: TmAttentionPageBodies) => Type<unknown>): () => Promise<Type<unknown>> {
  return () => ɵtmWithStrings(() => (import('@tellma/core/attention-pages' as string) as Promise<TmAttentionPageBodies>).then(pick), 'attention', 'details');
}

/**
 * The Notifications page: the user's notifications, newest first, with the
 * Unread tab, rows that open through the open route, and the inbox verbs.
 */
export const tmNotifications = tmEntity('core.Notification', {
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmNotificationsPart),
});

/**
 * The notification open route: marks the notification read and replaces
 * its URL with the notification's target.
 */
export const tmNotificationOpen = tmPage('notifications/:id/open', {
  component: tmAttentionPart((m) => m.ɵTmNotificationOpenPage),
  titleKey: 'Core_Notification_Plural',
});

/**
 * The Jobs page under Administration, with the user's own jobs as a tab,
 * Stop that always confirms, Resume for a held job only, and the job
 * details layout, whose own button confirms a job's warnings.
 */
export const tmJobs = tmEntity('core.Job', {
  section: 'administration',
  order: 60,
  icon: 'loader',
  details: tmAttentionPart((m) => m.ɵTmJobDetails),
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmJobsPart),
});
