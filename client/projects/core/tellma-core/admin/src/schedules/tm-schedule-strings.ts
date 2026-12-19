// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization, TmStringTree } from '@tellma/core';

// The English strings of the schedule page's layout (spec 0032 §9), under
// `tm.admin.schedules`. The layout's chunk registers them, so the admin
// entry point, which every admin page loads, carries none of them. A
// language's table that holds a key wins over them.

/** The schedule page's strings, under `tm.admin.schedules`. */
export const TM_SCHEDULE_STRINGS_EN = {
  // The title row's badge of a built-in schedule.
  builtIn: 'Built-in',
  // The warning over a paused schedule, by its paused reason; `{name}` is the name of the user it runs as.
  paused: {
    OwnerInactive: 'Paused because its owner, {name}, is inactive. Take it over, then activate it.',
    Exhausted: 'Paused because its expression never occurs again. Edit the expression, then activate it.',
    HandlerRetired: 'Paused because its job no longer exists in this version.',
  },
  // The cron expression's hint.
  cronHint: 'Five fields: minute, hour, day of month, month, day of week. Example: 0 6 * * 1-5 runs at 06:00 on weekdays.',
  // The Job field of a new schedule when the app offers no job that can be scheduled.
  noHandlers: 'No job can be scheduled yet.',
  // The status aside: its title, its terms, a schedule with no next run, and the last job's link, `{id}` its number.
  status: 'Status',
  nextRun: 'Next run',
  lastRun: 'Last run',
  lastOccurrence: 'Last occurrence',
  lastSkipped: 'Last skipped',
  lastJob: 'Last job',
  notScheduled: 'Not scheduled',
  job: 'Job {id}',
} as const satisfies TmStringTree;

/**
 * Registers the schedule page's English strings, once: the scope's dotted
 * name places them beside the other `tm.admin` keys, which a flat merge
 * leaves in place.
 *
 * @param l10n - The localization service.
 */
export function tmRegisterScheduleStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin.schedules', TM_SCHEDULE_STRINGS_EN);
}
