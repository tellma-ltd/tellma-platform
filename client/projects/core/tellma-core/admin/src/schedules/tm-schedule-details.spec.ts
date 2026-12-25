// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type TmJobHandlerMetadata, type TmJson, type TmJsonObject, tmJsonTextSchema, TmUrls } from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { TmDetailsPageHarness, type TmFakeDetails, TmFieldHarness, tmFakeDetails } from '@tellma/core-testing';
import { TM_NOW } from '@tellma/core-ui';
import { TmSelectHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { ɵTmJobHandlerCell } from './tm-job-handler';
import { TmScheduleDetails } from './tm-schedule-details';
import { ɵtmScheduleState } from './tm-schedule-status';

// The schedule page's layout over a fake details record: a built-in
// schedule's locks, a user's schedule's write-once job, the job as its
// handler's label, the handlers a new schedule offers or the sentence that
// none can be scheduled, the cron expression's hint, the JSON check on the
// arguments, and the paused notices. Then the whole page routed into tenant
// 17 over the fake API, whose frame shows the title row and the aside: a
// built-in schedule's badge, its status from the `state` extra, its
// actions, its Delete disabled with the server's reason, and Run now's
// toast and re-read. Then the Job column's cell, and the `state` extra's
// reading.

/** 08:00 UTC on 9 Dec 2026. */
const NOW = Date.parse('2026-12-09T08:00:00.000Z');

/** The signed-in user of the rig. */
const ME = 1;

/** The job handlers: two the app schedules, one labelled by a server key and one by its fallback, and the platform's own. */
const HANDLERS: readonly TmJobHandlerMetadata[] = [
  { key: 'acme.digest', schedulable: true, commitsInSteps: false, labelKey: 'JobHandler_acme_digest' },
  { key: 'acme.cleanup', schedulable: true, commitsInSteps: false, labelKey: 'JobHandler_acme_cleanup', labelFallback: 'Clean up' },
  { key: 'core.notification-delivery', schedulable: false, commitsInSteps: false, labelKey: 'Job_NotificationDelivery' },
];

/** The server's strings the page reads. */
const LABELS: Readonly<Record<string, string>> = {
  JobHandler_acme_digest: 'Send the digest',
  Core_Schedule_Action_RunNow: 'Run now',
  Core_Schedule_Action_TakeOver: 'Take over',
  Schedules_BuiltInImmutable: 'This schedule is built in: only its names, cron expression and time zone can change, and it cannot be deleted or taken over.',
};

/** The users the reads' related rows carry. */
const USERS: readonly TmJsonObject[] = [{ id: 7, name1: 'Huda', name2: null, name3: null }];

/**
 * A schedule, as `schedules/get` returns it.
 *
 * @param patch - What differs from the built-in daily digest.
 * @returns The schedule.
 */
function schedule(patch: TmJsonObject = {}): TmJsonObject {
  return {
    id: 2,
    code: 'digest',
    name1: 'Daily digest',
    name2: null,
    name3: null,
    handlerKey: 'acme.digest',
    argumentsJson: null,
    cronExpression: '0 6 * * 1-5',
    timeZoneId: null,
    missedPolicy: 'Coalesce',
    overlapPolicy: 'Skip',
    catchUpWindowMinutes: 60,
    runAsUserId: null,
    pausedReason: null,
    isActive: true,
    createdAt: '2026-11-01T08:00:00.0000000+00:00',
    createdById: ME,
    modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
    modifiedById: ME,
    ...patch,
  };
}

/**
 * The `state` extra, as the server's query returns it.
 *
 * @param row - The schedule's row, by column.
 * @returns The extra.
 */
function state(row: Readonly<Record<string, TmJson>>): TmJson {
  const columns = ['ScheduleId', 'NextDueAt', 'LastFiredAt', 'LastScheduledFor', 'LastSkippedAt', 'LastJobId'];
  return { columns: columns.map((name) => ({ name })), rows: [columns.map((name) => row[name] ?? null)] };
}

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-schedule-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestScheduleHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/** What a layout spec drives. */
interface TmTestRendered {
  /** The fake details context. */
  readonly details: TmFakeDetails<TmJsonObject>;
  /** The host's fixture. */
  readonly fixture: ComponentFixture<TmTestScheduleHost>;
  /** The host's harness loader. */
  readonly loader: HarnessLoader;
}

/**
 * The host's element.
 *
 * @param rendered - The rendering.
 * @returns The element.
 */
function element(rendered: TmTestRendered): HTMLElement {
  return rendered.fixture.nativeElement as HTMLElement;
}

/**
 * The text of the element a selector finds in the layout, trimmed.
 *
 * @param rendered - The rendering.
 * @param selector - The selector.
 * @returns The text, or `null` without the element.
 */
function textOf(rendered: TmTestRendered, selector: string): string | null {
  return element(rendered).querySelector(selector)?.textContent?.trim().replace(/\s+/g, ' ') ?? null;
}

describe('tm-schedule-details', () => {
  /**
   * Starts the app as the system user and renders the layout over a schedule.
   *
   * @param row - The schedule, or `null` for a new one.
   * @param handlers - The handlers the metadata holds.
   * @returns What the spec drives.
   */
  async function render(row: TmJsonObject | null, handlers: readonly TmJobHandlerMetadata[] = HANDLERS): Promise<TmTestRendered> {
    await tmEntityRig({ access: { isSystem: true }, labels: { en: LABELS }, metadata: { jobHandlers: handlers }, providers: [{ provide: TM_NOW, useValue: () => NOW }] });
    // The rules the Schedules declaration's check loads.
    const rules = await tmJsonTextSchema<TmJsonObject>('argumentsJson')();
    const details = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>({
        entity: 'core.Schedule',
        rules,
        ...(row === null
          ? { mode: 'create' }
          : { record: { entity: row, related: { 'core.User': USERS }, extras: { permissions: [] } } }),
      }),
    );
    const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
    const fixture = TestBed.createComponent(TmTestScheduleHost);
    fixture.componentRef.setInput('layout', TmScheduleDetails);
    fixture.componentRef.setInput('injector', injector);
    await tmSettleUntil(() => (fixture.nativeElement as HTMLElement).querySelector('tm-json-field') !== null, 'the layout renders');
    await tmSettle();
    return { details, fixture, loader: TestbedHarnessEnvironment.loader(fixture) };
  }

  /**
   * Switches to edit mode and waits for the fields' controls.
   *
   * @param rendered - The rendering.
   */
  async function edit(rendered: TmTestRendered): Promise<void> {
    rendered.details.edit();
    await tmSettleUntil(() => element(rendered).querySelector('input.tm-schedule-details__cron') !== null, 'the edit controls render');
    await tmSettle();
  }

  /**
   * A field's harness.
   *
   * @param rendered - The rendering.
   * @param path - The field's path.
   * @returns The harness.
   */
  function field(rendered: TmTestRendered, path: string): Promise<TmFieldHarness> {
    return rendered.loader.getHarness(TmFieldHarness.with({ path }));
  }

  /**
   * The paths of the schedule card's fields that show the lock, in order.
   *
   * @param rendered - The rendering.
   * @returns The paths.
   */
  async function locked(rendered: TmTestRendered): Promise<string[]> {
    const fields = await (await rendered.loader.getChildLoader('tm-details-card')).getAllHarnesses(TmFieldHarness);
    const paths: string[] = [];
    for (const each of fields) {
      if (await each.isLocked()) {
        paths.push(await each.getPath());
      }
    }
    return paths;
  }

  it('locks all of a built-in schedule but its names, cron expression and time zone, and the user it runs as on any', async () => {
    const rendered = await render(schedule());

    await edit(rendered);

    expect(await locked(rendered)).toEqual(['Code', 'HandlerKey', 'MissedPolicy', 'OverlapPolicy', 'CatchUpWindowMinutes', 'RunAsUserId', 'ArgumentsJson']);
  });

  it("locks a user's schedule's job once stored, and the user it runs as, which Take over sets", async () => {
    const rendered = await render(schedule({ id: 1000, code: null }));

    await edit(rendered);

    expect(await locked(rendered)).toEqual(['HandlerKey', 'RunAsUserId']);
  });

  it("shows the job as its handler's label beside its key, the key alone for a handler the app no longer has", async () => {
    const rendered = await render(schedule());
    const parts = (): (string | null)[] =>
      [...element(rendered).querySelectorAll('.tm-job-handler-field__view > span')].map((part) => `${part.textContent?.trim()}${part.getAttribute('dir') === 'ltr' ? ' (ltr)' : ''}`);
    expect(parts()).toEqual(['Send the digest', 'acme.digest (ltr)']);

    rendered.details.land({ entity: schedule({ handlerKey: 'acme.gone' }), related: {}, extras: {} });
    await tmSettle();
    expect(parts()).toEqual(['acme.gone (ltr)']);
  });

  it('offers a new schedule the handlers the app schedules, by their labels', async () => {
    const rendered = await render(null);

    const select = await rendered.loader.getHarness(TmSelectHarness);
    await select.open();
    const options = await select.getOptions();
    expect(await Promise.all(options.map((option) => option.getText()))).toEqual(['Send the digest', 'Clean up']);
    await select.selectOption('Clean up');
    await tmSettle();
    expect(rendered.details.model()['handlerKey']).toBe('acme.cleanup');
  });

  it('says so in place of the control when the app schedules no handler', async () => {
    const rendered = await render(null, [HANDLERS[2]!]);

    expect(element(rendered).querySelector('tm-job-handler-field tm-select')).toBeNull();
    expect(textOf(rendered, '[data-tm-no-handlers]')).toBe('No job can be scheduled yet.');
  });

  it('shows the cron expression left to right with its hint', async () => {
    const rendered = await render(schedule({ id: 1000 }));
    await edit(rendered);

    const cron = await field(rendered, 'CronExpression');
    expect(await cron.getHint()).toBe('Five fields: minute, hour, day of month, month, day of week. Example: 0 6 * * 1-5 runs at 06:00 on weekdays.');
    const input = element(rendered).querySelector<HTMLInputElement>('input.tm-schedule-details__cron')!;
    expect(input.dir).toBe('ltr');
    expect(input.value).toBe('0 6 * * 1-5');
  });

  it("refuses arguments that aren't JSON, in the active language's words", async () => {
    const rendered = await render(schedule({ id: 1000 }));
    await edit(rendered);

    const text = element(rendered).querySelector<HTMLTextAreaElement>('tm-json-field textarea')!;
    text.value = '{ "days": 3';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    const args = await field(rendered, 'ArgumentsJson');
    await args.blur();
    await tmSettle();

    expect(await args.getErrors()).toEqual(["This isn't valid JSON."]);
    text.value = '{ "days": 3 }';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    await tmSettle();
    expect(await args.getErrors()).toEqual([]);
  });

  it('explains why a schedule is paused, naming the inactive user it runs as', async () => {
    const rendered = await render(schedule({ id: 1000, pausedReason: 'OwnerInactive', runAsUserId: 7, isActive: false }));
    expect(textOf(rendered, '[data-tm-schedule-paused]')).toContain('Paused because its owner, Huda, is inactive. Take it over, then activate it.');

    rendered.details.land({ entity: schedule({ id: 1000, pausedReason: 'Exhausted', isActive: false }), related: {}, extras: {} });
    await tmSettle();
    expect(textOf(rendered, '[data-tm-schedule-paused]')).toContain('Paused because its expression never occurs again. Edit the expression, then activate it.');

    rendered.details.land({ entity: schedule({ id: 1000 }), related: {}, extras: {} });
    await tmSettle();
    expect(element(rendered).querySelector('[data-tm-schedule-paused]')).toBeNull();
  });
});

describe("the schedule page", () => {
  let rig: TmEntityRig;
  let viewport: [number, number];

  beforeEach(async () => {
    // From lg, Run now is on the toolbar.
    viewport = [window.innerWidth, window.innerHeight];
    await browser.viewport(1280, 900);
    rig = await tmEntityRig({ access: { isSystem: true }, labels: { en: LABELS }, metadata: { jobHandlers: HANDLERS }, providers: [{ provide: TM_NOW, useValue: () => NOW }] });
  });

  afterEach(async () => {
    await browser.viewport(...viewport);
  });

  /**
   * Opens a schedule and waits for it and its actions to land.
   *
   * @param row - The schedule.
   * @param extras - The read's extras.
   * @returns The page's harness.
   */
  async function open(row: TmJsonObject, extras: TmJsonObject): Promise<TmDetailsPageHarness> {
    rig.api.respond('schedules/get', { entities: [row], related: { 'core.User': USERS }, extras });
    await rig.router.navigateByUrl(`/17/schedules/${String(row['id'])}`);
    await tmSettleUntil(() => document.querySelector('tm-schedule-status dl') !== null && document.querySelector('tm-details-actions') !== null, 'the schedule lands');
    await tmSettle();
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
  }

  /**
   * Opens built-in schedule 2, whose delete and take-over the server refuses.
   *
   * @param state - The `state` extra.
   * @returns The page's harness.
   */
  function openBuiltIn(state: TmJson = { columns: [], rows: [] }): Promise<TmDetailsPageHarness> {
    const refused = { delete: 'Schedules.BuiltInImmutable', 'action:take-over': 'Schedules.BuiltInImmutable' };
    return open(schedule({ runAsUserId: 7 }), { state, permissions: [{ id: 2, refused }] });
  }

  /**
   * The text of the element a selector finds on the page, its spaces collapsed.
   *
   * @param selector - The selector.
   * @returns The text, or `null` without the element.
   */
  function pageText(selector: string): string | null {
    return document.querySelector(selector)?.textContent?.trim().replace(/\s+/g, ' ') ?? null;
  }

  it("badges a built-in schedule in the title row, and no user's", async () => {
    await openBuiltIn();
    expect(pageText('[data-tm-schedule-built-in]')).toBe('Built-in');

    await open(schedule({ id: 1000 }), { permissions: [] });
    expect(document.querySelector('[data-tm-schedule-built-in]')).toBeNull();
  });

  it("offers Run now alone of a built-in schedule's actions, and disables Delete with the server's reason", async () => {
    const page = await openBuiltIn();

    expect(await page.getActionButton('core.schedule.run-now')).not.toBeNull();
    const menu = await page.openActions();
    const labels = await menu.getItemLabels();
    expect(labels).toContain('Delete');
    expect(labels).not.toContain('Take over');
    expect(labels).not.toContain('Deactivate');
    expect(await menu.getDisabledReason('Delete')).toBe(LABELS['Schedules_BuiltInImmutable']);
  });

  it('toasts the job Run now starts and reads the schedule again', async () => {
    const page = await openBuiltIn();
    const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted');
    rig.api.respond('schedules/run-now', { jobId: 31 });

    await (await page.getActionButton('core.schedule.run-now'))!.click();
    await tmSettleUntil(() => started.mock.calls.length === 1, 'the job toasts');
    await tmSettleUntil(() => rig.api.calls().filter((call) => call.route === 'schedules/get').length === 2, 'the schedule is read again');

    expect(started).toHaveBeenCalledWith(31);
    expect(rig.api.calls().find((call) => call.route === 'schedules/run-now')!.body).toEqual({ id: 2 });
  });

  it("shows the schedule's status from the state extra in the aside, its last job opening the job's page", async () => {
    await openBuiltIn(
      state({ ScheduleId: 2, NextDueAt: '2026-12-10T06:00:00.000Z', LastFiredAt: '2026-12-09T06:00:02.000Z', LastScheduledFor: '2026-12-09T06:00:00.000Z', LastJobId: 31 }),
    );

    const aside = document.querySelector('tm-schedule-status')!;
    expect([...aside.querySelectorAll('dt')].map((term) => term.textContent?.trim())).toEqual(['Next run', 'Last run', 'Last occurrence', 'Last skipped', 'Last job']);
    expect(aside.querySelector('[data-tm-schedule-next] tm-relative-time')).not.toBeNull();
    const job = aside.querySelector<HTMLAnchorElement>('[data-tm-schedule-job] a')!;
    expect(job.textContent?.trim()).toBe('Job 31');
    expect(job.getAttribute('href')).toBe(TestBed.inject(TmUrls).details('core.Job', 31));
  });

  it('says a schedule with no next run is not scheduled, and links no job before its first', async () => {
    await openBuiltIn(state({ ScheduleId: 2 }));

    expect(pageText('[data-tm-schedule-next]')).toBe('Not scheduled');
    expect(document.querySelector('[data-tm-schedule-job] a')).toBeNull();
  });
});

describe('tm-job-handler-cell', () => {
  it("renders the handler's label, else its fallback, else the key", async () => {
    await tmEntityRig({ labels: { en: LABELS }, metadata: { jobHandlers: HANDLERS } });
    const fixture = TestBed.createComponent(ɵTmJobHandlerCell);
    fixture.componentRef.setInput('row', {});

    const texts: string[] = [];
    for (const key of ['acme.digest', 'acme.cleanup', 'acme.gone']) {
      fixture.componentRef.setInput('value', key);
      await tmSettle();
      texts.push((fixture.nativeElement as HTMLElement).textContent?.trim() ?? '');
    }

    expect(texts).toEqual(['Send the digest', 'Clean up', 'acme.gone']);
  });
});

describe('ɵtmScheduleState', () => {
  it("reads the schedule's row by its id, whatever the columns' case, else the only row", () => {
    const extra = {
      columns: [{ name: 'scheduleId' }, { name: 'NEXTDUEAT' }, { name: 'LastFiredAt' }, { name: 'LastScheduledFor' }, { name: 'LastSkippedAt' }, { name: 'LastJobId' }],
      rows: [
        [1, '2026-12-10T06:00:00Z', null, null, null, null],
        [2, null, '2026-12-09T06:00:02Z', '2026-12-09T06:00:00Z', '2026-12-08T06:00:00Z', 31],
      ],
    };

    expect(ɵtmScheduleState(extra, 2)).toEqual({
      nextDueAt: null,
      lastFiredAt: '2026-12-09T06:00:02Z',
      lastScheduledFor: '2026-12-09T06:00:00Z',
      lastSkippedAt: '2026-12-08T06:00:00Z',
      lastJobId: 31,
    });
    expect(ɵtmScheduleState({ ...extra, rows: [extra.rows[0]!] }, 9)?.nextDueAt).toBe('2026-12-10T06:00:00Z');
    expect(ɵtmScheduleState(extra, 9)).toBeNull();
  });

  it('reads nothing from no extra or one that is no row set', () => {
    expect(ɵtmScheduleState(undefined, 2)).toBeNull();
    expect(ɵtmScheduleState(null, 2)).toBeNull();
    expect(ɵtmScheduleState([], 2)).toBeNull();
    expect(ɵtmScheduleState({ columns: 'x' }, 2)).toBeNull();
  });
});
