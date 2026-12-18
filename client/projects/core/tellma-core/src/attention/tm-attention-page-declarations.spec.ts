// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestBed } from '@angular/core/testing';
import { TmFakeApi, tmTestMetadata } from '@tellma/core-testing';

import { TmApi } from '../api/tm-api';
import { TM_CORE_FEATURE } from '../declarations/tm-core-feature';
import { ɵtmMergeAppDeclarations } from '../declarations/tm-merge';
import type { TmEntityDeclaration, TmSearchPageActionDeclaration } from '../entity/tm-entity-declaration';
import { tmAssignments } from './tm-assignments-page-declaration';
import { tmAssignmentsPart, tmJobsPart, tmNotificationsPart } from './tm-attention-entity-parts';
import { tmJobs, tmNotificationOpen, tmNotifications } from './tm-attention-page-declarations';

// The core feature's attention pages as the merge sees them: Jobs under
// Administration, Notifications search-only with its open route and the inbox
// verbs' writes, the job actions' rules, and Assignments; all but the
// launcher places and the layouts in the declarations' lazy parts.

/** An entity's declared member. */
function member(entity: object, name: string): unknown {
  return (entity as Readonly<Record<string, unknown>>)[name];
}

describe("the core feature's attention pages", () => {
  it('merge with the platform metadata with no problem, each lazy part loading into its whole declaration', async () => {
    const result = ɵtmMergeAppDeclarations([], tmTestMetadata());
    const whole = (name: string): Promise<TmEntityDeclaration> => (result.declarations.entities.get(name)!['lazy'] as () => Promise<TmEntityDeclaration>)();

    expect(result.problems).toEqual([]);
    expect(await whole('core.Notification')).toEqual({ ...tmNotificationsPart });
    expect(await whole('core.Job')).toEqual({ ...tmJobs, ...tmJobsPart, lazy: undefined });
    expect(await whole('core.Assignment')).toEqual({ ...tmAssignmentsPart });
    expect(result.declarations.pages.map((page) => page.path)).toContain('notifications/:id/open');
  });

  it('place Jobs under Administration and leave Notifications search-only, with no entry for the open route', () => {
    expect([member(tmJobs, 'section'), member(tmJobs, 'order'), member(tmJobs, 'icon')]).toEqual(['administration', 60, 'loader']);
    expect(member(tmNotifications, 'section')).toBeUndefined();
    expect(tmNotificationOpen.section).toBeUndefined();
    expect(TM_CORE_FEATURE.pages).toContain(tmNotificationOpen);
  });

  it("give the Notifications page its Unread tab, its inbox verbs and its rows' open route", () => {
    expect(member(tmNotificationsPart, 'tabs')).toEqual([
      { key: 'all', labelKey: 'Core_Notification_Tab_All' },
      { key: 'unread', labelKey: 'Core_Notification_Tab_Unread', queryex: 'ReadAt is null' },
    ]);
    const actions = member(tmNotificationsPart, 'pageActions') as readonly Readonly<Record<string, unknown>>[];
    expect(actions.map((action) => [action['id'], action['icon'] ?? null, action['selection'] ?? false, action['destructive'] ?? false])).toEqual([
      ['attention.notifications.read-all', 'check-check', false, false],
      ['attention.notifications.clear-read', null, false, true],
      ['attention.notifications.read', 'check', true, false],
      ['attention.notifications.clear', null, true, true],
    ]);
    expect(member(tmNotificationsPart, 'rowLink')).toBeTypeOf('function');
  });

  it("show the Notifications page's rendered text in a column that neither sorts nor filters", () => {
    const columns = member(tmNotificationsPart, 'columns') as readonly (string | Readonly<Record<string, unknown>>)[];
    const type = columns.find((column) => typeof column === 'object' && column['path'] === 'Type') as Readonly<Record<string, unknown>>;
    expect(type['display']).toBeTypeOf('function');
    expect(type['queryable']).toBe(false);
  });

  it("send each inbox verb's write, with the selected rows' ids and the confirmed warnings when it acts on them, then refresh the page", async () => {
    TestBed.configureTestingModule({ providers: [TmFakeApi, { provide: TmApi, useExisting: TmFakeApi }] });
    const api = TestBed.inject(TmFakeApi);
    for (const route of ['inbox/read-all', 'inbox/clear-read', 'inbox/read', 'inbox/clear']) {
      api.respond(route, {});
    }
    const actions = member(tmNotificationsPart, 'pageActions') as readonly TmSearchPageActionDeclaration[];
    const refresh = vi.fn();
    const search = { refresh } as unknown as Parameters<TmSearchPageActionDeclaration['run']>[0];

    // Each run in the search host's injection context, as the host runs it.
    for (const action of actions) {
      await TestBed.runInInjectionContext(() => action.run(search, action.selection === true ? [3, 5] : [], action.selection === true ? ['Core_Inbox_Warning'] : []));
    }

    expect(api.calls().map((call) => [call.route, call.body, (call.options as { readonly confirmations?: readonly string[] }).confirmations])).toEqual([
      ['inbox/read-all', {}, []],
      ['inbox/clear-read', {}, []],
      ['inbox/read', { ids: [3, 5] }, ['Core_Inbox_Warning']],
      ['inbox/clear', { ids: [3, 5] }, ['Core_Inbox_Warning']],
    ]);
    expect(refresh).toHaveBeenCalledTimes(4);
  });

  it('let Stop always confirm, Resume show for a held job alone, and the layout own Confirm', () => {
    const actions = member(tmJobsPart, 'actions') as readonly Readonly<Record<string, unknown>>[];
    const byName = new Map(actions.map((action) => [String(action['name']), action]));
    const resume = byName.get('resume')?.['visible'] as (job: object) => boolean;
    const confirm = byName.get('confirm')?.['visible'] as (job: object) => boolean;

    expect(byName.get('cancel')?.['confirm']).toEqual({ titleKey: 'Core_Job_Stop_Title', messageKey: 'Core_Job_Stop_Message' });
    expect(resume({ status: 'Held' })).toBe(true);
    expect(resume({ status: 'Failed' })).toBe(false);
    expect(confirm({ status: 'PendingConfirmation' })).toBe(false);
    expect(member(tmJobs, 'details')).toBeTypeOf('function');
  });

  it('declare the inbox and the jobs volatile, so a return to either page reads it again', () => {
    expect(member(tmNotificationsPart, 'volatile')).toBe(true);
    expect(member(tmJobsPart, 'volatile')).toBe(true);
  });

  it('join the Assignments page to the core feature with its tabs, leaving the tray actions out of pages', () => {
    expect(TM_CORE_FEATURE.entities).toContain(tmAssignments);
    expect(member(tmAssignmentsPart, 'actions')).toEqual([{ name: 'summary' }, { name: 'seen' }]);
    expect(member(tmAssignmentsPart, 'tabs')).toEqual([
      { key: 'to-me', labelKey: 'Core_Assignment_Tab_ToMe', queryex: "AssigneeId = me() and State = 'Open'" },
      { key: 'by-me', labelKey: 'Core_Assignment_Tab_ByMe', queryex: "AssignedById = me() and AssigneeId != me() and State = 'Open'" },
      { key: 'all', labelKey: 'Core_Assignment_Tab_All' },
    ]);
  });
});
