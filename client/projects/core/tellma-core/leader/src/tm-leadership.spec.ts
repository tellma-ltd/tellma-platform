// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestBed } from '@angular/core/testing';
import { TM_ATTENTION_DOCUMENTS, type TmBusMessage, type TmClientEvent, ɵTmSessionPaths, type ɵTmSyncDoc } from '@tellma/core';
import { tmFakeAssignmentsSummary, tmFakeInboxSummary, type TmFakeApiCall, type TmFakeHubConnection } from '@tellma/core-testing';

import { TmFakeApiHost } from '../../src/api/tm-api.testing.util';
import { tmDevModeProvider } from '../../src/app/tm-dev-mode.testing.util';
import {
  TM_JOBS_DOC,
  TM_LEADER_T17,
  TM_LEADER_T18,
  TM_TASKS_DOC,
  tmAdvance,
  tmLeaderRig,
  tmPause,
  tmUntil,
  type TmLeaderRig,
  type TmLeaderTab,
} from './tm-leader.testing.util';

// The leader's work: the reads and the sync it runs on election, the hub
// connection it follows the realtime flag with, the events it relays and acts
// on, the leader documents' coalesced reads, and the polls of degraded mode.
// One tab leads; a second one, where a test needs it, follows.

describe('TmLeadership', () => {
  let rig: TmLeaderRig;

  beforeEach(async () => {
    rig = await tmLeaderRig(() => new TmFakeApiHost());
    rig.api.respond('acme/jobs/summary', { running: false });
    rig.api.respond('acme/tasks/summary', { open: 0 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** The API's reads of a route so far. */
  const reads = (route: string): TmFakeApiCall[] => rig.api.calls().filter((call) => call.route === route);

  /** The triggers of a tab's refreshes so far. */
  const triggers = (tab: TmLeaderTab): string[] => tab.refresher.triggers();

  /** What a tab posted of one type. */
  const posted = <T extends TmBusMessage['type']>(tab: TmLeaderTab, type: T): Extract<TmBusMessage, { type: T }>[] =>
    tab.bus.posted.filter((message): message is Extract<TmBusMessage, { type: T }> => message.type === type);

  /** Opens a tab and waits until it leads. */
  const leader = async (options?: Parameters<TmLeaderRig['tab']>[0]): Promise<TmLeaderTab> => {
    const tab = rig.tab(options);
    await tmUntil(() => tab.leader.isLeader());
    return tab;
  };

  /** Opens a leader of a tenant with realtime on, and waits for its connection. */
  const connecting = async (): Promise<{ readonly tab: TmLeaderTab; readonly hub: TmFakeHubConnection }> => {
    await rig.realtime(true);
    const tab = await leader();
    await tmUntil(() => tab.hubs.length === 1 && tab.hubs[0]!.starts === 1);
    return { tab, hub: tab.hubs[0]! };
  };

  /** A promise and its resolver, for an answer the test lands later. */
  const deferred = <T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void } => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => (resolve = done));
    return { promise, resolve };
  };

  // --- Election ---

  describe('on election', () => {
    it('revalidates the tenant and reads every leader document in the background, stamped with the time it was sent', async () => {
      const sentAt = Date.now();
      const tab = await leader({ noHub: true });
      await tmUntil(() => rig.store.doc(TM_LEADER_T17, 'acme.tasks')() !== undefined);
      // Dated at the page's start, so a sync the page sent before the election, still in flight, answers it.
      expect(tab.refresher.refreshes).toEqual([{ tenantId: 17, docs: ['tenant'], trigger: 'leader', since: performance.timeOrigin }]);
      expect(reads('acme/jobs/summary').map((call) => call.options)).toEqual([expect.objectContaining({ background: true, tenantId: 17 })]);
      expect(rig.store.doc(TM_LEADER_T17, 'acme.jobs')()).toEqual({ tag: null, savedAt: sentAt, data: { running: false } });
      expect(posted(tab, 'hub.status')).toEqual([{ type: 'hub.status', tenantId: 17, status: 'connecting', since: sentAt, leaderVisible: true, answers: null }]);
    });

    it.each([
      ['window', 'pagehide', 'pageshow'],
      ['document', 'freeze', 'resume'],
    ] as const)('revalidates the tenant on a return after %s %s, dated at the return', async (target, away, back) => {
      const tab = await leader({ noHub: true });
      expect(triggers(tab)).toEqual(['leader']);
      tab.fire(target, away);
      await tmUntil(() => !tab.leader.isLeader());
      await tmAdvance(10_000);
      const returned = Date.now();
      tab.fire(target, back);
      await tmUntil(() => tab.leader.isLeader());
      expect(triggers(tab)).toEqual(['leader', 'leader']);
      // Only a sync sent since the return answers it, so the page's last one does not.
      expect(tab.refresher.refreshes[1]?.since).toBe(returned);
    });

    it('stamps a read that lands late with its send time, so a later copy stored meanwhile wins', async () => {
      const answer = deferred<unknown>();
      rig.api.respond('acme/jobs/summary', () => answer.promise);
      const sentAt = Date.now();
      await leader({ noHub: true });
      await tmAdvance(3_000);
      // Another tab stored a copy it read after this one was sent.
      await rig.store.put(TM_LEADER_T17, 'acme.jobs', { tag: null, savedAt: sentAt + 1_000, data: { running: true } });
      answer.resolve({ running: false });
      await tmPause();
      expect(rig.store.doc(TM_LEADER_T17, 'acme.jobs')()).toEqual({ tag: null, savedAt: sentAt + 1_000, data: { running: true } });
    });

    it('reports its visibility to the other tabs', async () => {
      const tab = await leader({ noHub: true });
      tab.hide();
      expect(posted(tab, 'hub.status').at(-1)).toEqual(expect.objectContaining({ leaderVisible: false }));
      expect(tab.leader.hubStatus().leaderVisible).toBe(false);
    });
  });

  // --- The connection ---

  describe('connection', () => {
    it('connects when the tenant has realtime, and reports the states the connection enters', async () => {
      const { tab, hub } = await connecting();
      expect(hub.tenantId).toBe(17);
      hub.sink.state('connected');
      expect(tab.leader.hubStatus().state).toBe('connected');
      expect(posted(tab, 'hub.status').at(-1)).toEqual(expect.objectContaining({ status: 'connected' }));
    });

    it('waits for the tenant facts before it connects', async () => {
      const tab = await leader();
      await tmPause();
      expect(tab.hubs).toEqual([]);
      await rig.realtime(true);
      await tmUntil(() => tab.hubs.length === 1);
    });

    it('stops the connection when realtime goes off, and connects again when it comes back on', async () => {
      const { tab, hub } = await connecting();
      await rig.realtime(false);
      await tmUntil(() => tab.leader.hubStatus().state === 'disabled');
      expect(hub.stops).toBe(1);
      await rig.realtime(true);
      await tmUntil(() => tab.hubs.length === 2 && tab.hubs[1]!.starts === 1);
      expect(tab.leader.hubStatus().state).toBe('connecting');
      // The stopped connection's late reports are ignored.
      hub.sink.state('connected');
      expect(tab.leader.hubStatus().state).toBe('connecting');
    });

    it('catches up after every connect: revalidates the tenant and reads every leader document', async () => {
      const { tab, hub } = await connecting();
      const before = reads('acme/jobs/summary').length;
      hub.sink.state('connected');
      hub.sink.connected();
      await tmPause();
      expect(triggers(tab)).toEqual(['leader', 'leader']);
      expect(reads('acme/jobs/summary').length).toBe(before + 1);
      expect(reads('acme/tasks/summary').length).toBe(before + 1);
    });

    it('starts the connection again after a refusal once a sync lands, and not when none does', async () => {
      const { tab, hub } = await connecting();
      tab.refresher.onRefresh = (trigger) => {
        if (trigger !== 'terminal') {
          return Promise.resolve();
        }
        const sync: ɵTmSyncDoc = { at: Date.now(), entities: null, entityTags: {} };
        return rig.store.put(TM_LEADER_T17, 'sync', { tag: null, savedAt: Date.now(), data: sync });
      };
      hub.sink.refused(401);
      await tmUntil(() => hub.starts === 2);
      expect(triggers(tab).at(-1)).toBe('terminal');

      // A sync that fails stores nothing, and the connection stays stopped,
      await tmAdvance(1_000);
      tab.refresher.onRefresh = () => Promise.resolve();
      hub.sink.refused(403);
      await tmPause();
      expect(hub.starts).toBe(2);
      // until a later sync lands, such as a poll's.
      await tmAdvance(1_000);
      await rig.store.put(TM_LEADER_T17, 'sync', { tag: null, savedAt: Date.now(), data: { at: Date.now(), entities: null, entityTags: {} } });
      await tmUntil(() => hub.starts === 3);
    });

    it('does not start the connection again for a sync sent before the refusal', async () => {
      const { tab, hub } = await connecting();
      const before = Date.now();
      await tmAdvance(1_000);
      hub.sink.refused(404);
      await rig.store.put(TM_LEADER_T17, 'sync', { tag: null, savedAt: Date.now(), data: { at: before, entities: null, entityTags: {} } });
      await tmPause();
      expect(hub.starts).toBe(1);
      expect(triggers(tab).at(-1)).toBe('terminal');
    });

    it("waits for a sync after the latest terminal signal, not an earlier one's", async () => {
      const { hub } = await connecting();
      const stamp = (at: number): Promise<void> =>
        rig.store.put(TM_LEADER_T17, 'sync', { tag: null, savedAt: Date.now(), data: { at, entities: null, entityTags: {} } });
      const first = Date.now();
      hub.sink.refused(401);
      await tmPause();
      await tmAdvance(1_000);
      hub.sink.refused(403);
      await tmPause();
      await stamp(first + 500);
      await tmPause();
      expect(hub.starts).toBe(1);
      await stamp(Date.now());
      await tmUntil(() => hub.starts === 2);
    });

    it('does not start the connection again once realtime goes off', async () => {
      const { hub } = await connecting();
      hub.sink.refused(404);
      await rig.realtime(false);
      await rig.store.put(TM_LEADER_T17, 'sync', { tag: null, savedAt: Date.now(), data: { at: Date.now(), entities: null, entityTags: {} } });
      await tmPause();
      expect(hub.starts).toBe(1);
      expect(hub.stops).toBe(1);
    });

    it("stops the connection when the server ends the user's access, and lets a sync decide", async () => {
      const { tab, hub } = await connecting();
      hub.sink.ended('access-revoked');
      await tmPause();
      expect(hub.stops).toBe(1);
      expect(triggers(tab).at(-1)).toBe('terminal');
      // The sync that lands starts it again, once its stop has settled.
      await rig.store.put(TM_LEADER_T17, 'sync', { tag: null, savedAt: Date.now(), data: { at: Date.now(), entities: null, entityTags: {} } });
      await tmUntil(() => hub.starts === 2);
    });

    it('starts the connection again only once its stop has settled, though the sync landed first', async () => {
      const { hub } = await connecting();
      let settle!: () => void;
      hub.stopResult = new Promise<void>((resolve) => (settle = resolve));
      hub.sink.ended('access-revoked');
      await tmPause();
      expect(hub.stops).toBe(1);
      await rig.store.put(TM_LEADER_T17, 'sync', { tag: null, savedAt: Date.now(), data: { at: Date.now(), entities: null, entityTags: {} } });
      await tmPause();
      expect(hub.starts).toBe(1);
      settle();
      await tmUntil(() => hub.starts === 2);
    });

    it('does not take a sync stamped ahead of the clock for one after the signal', async () => {
      const { hub } = await connecting();
      const stamp = (at: number): Promise<void> =>
        rig.store.put(TM_LEADER_T17, 'sync', { tag: null, savedAt: Date.now(), data: { at, entities: null, entityTags: {} } });
      hub.sink.refused(401);
      // A stamp left by a clock since set back.
      await stamp(Date.now() + 3_600_000);
      await tmPause();
      expect(hub.starts).toBe(1);
      await tmAdvance(1_000);
      await stamp(Date.now());
      await tmUntil(() => hub.starts === 2);
    });

    it('signs every tab out when the server ends the session elsewhere', async () => {
      const { tab, hub } = await connecting();
      const paths = TestBed.inject(ɵTmSessionPaths);
      const signedOut = vi.spyOn(paths, 'ɵsignedOutElsewhere').mockImplementation(() => undefined);
      hub.sink.ended('session-terminated', 'sh-ended');
      await tmPause();
      expect(signedOut).toHaveBeenCalledOnce();
      expect(signedOut).toHaveBeenCalledWith('sh-ended');
      expect(triggers(tab).at(-1)).not.toBe('terminal');
    });

    it('connects again, signing no tab out, once the cookie of the session that replaced its own is here', async () => {
      const { tab, hub } = await connecting();
      const paths = TestBed.inject(ɵTmSessionPaths);
      const signedOut = vi.spyOn(paths, 'ɵsignedOutElsewhere').mockImplementation(() => undefined);
      const cookie = deferred<void>();
      const renewed = vi.spyOn(paths, 'ɵrenewed').mockReturnValue(cookie.promise);
      hub.sink.ended('session-replaced', 'sh-old');
      await tmPause();
      expect(renewed).toHaveBeenCalledExactlyOnceWith('sh-old');
      expect([hub.starts, hub.stops]).toEqual([1, 1]);
      cookie.resolve();
      await tmUntil(() => hub.starts === 2);
      expect(signedOut).not.toHaveBeenCalled();
      // The new session decides nothing about the tenant, so no sync is asked for.
      expect(triggers(tab)).not.toContain('terminal');
    });

    it.each<[string, (tab: TmLeaderTab) => Promise<void> | void]>([
      ['realtime went off', () => rig.realtime(false)],
      ['the tab stopped leading', (tab) => tab.refresher.partition.set(null)],
    ])('does not connect again under a new session when meanwhile %s', async (_case, meanwhile) => {
      const { tab, hub } = await connecting();
      const cookie = deferred<void>();
      vi.spyOn(TestBed.inject(ɵTmSessionPaths), 'ɵrenewed').mockReturnValue(cookie.promise);
      hub.sink.ended('session-replaced', 'sh-old');
      await meanwhile(tab);
      await tmPause();
      cookie.resolve();
      await tmPause();
      expect(hub.starts).toBe(1);
    });

    it('stops the connection when the tab stops leading', async () => {
      const { tab, hub } = await connecting();
      await rig.realtime(true, TM_LEADER_T18);
      tab.refresher.partition.set(TM_LEADER_T18);
      await tmUntil(() => hub.stops === 1);
      // The tenant it enters next gets a connection of its own.
      await tmUntil(() => tab.hubs.length === 2);
      expect(tab.hubs[1]!.tenantId).toBe(18);
    });
  });

  describe('a realtime connection that fails to load', () => {
    /** Opens a leader with realtime on whose connection fails to load while `lost` holds, and counts its loads. */
    const losing = async (): Promise<{ readonly tab: TmLeaderTab; readonly loads: () => number; find(): void }> => {
      let loads = 0;
      let lost = true;
      await rig.realtime(true);
      const tab = await leader({ loseHub: () => (loads++, lost) });
      await tmUntil(() => tab.telemetry.errors().length === 1);
      return { tab, loads: () => loads, find: () => (lost = false) };
    };

    it('loads it again after a wait that grows, reports each failure, and connects once it loads', async () => {
      const { tab, loads, find } = await losing();
      // The jitter's lower bound, as the rig's random is 0: 1.6 s, then 3.2 s.
      await tmAdvance(1_600);
      expect(loads()).toBe(2);
      expect(tab.telemetry.errors().length).toBe(2);
      find();
      await tmAdvance(3_199);
      expect(tab.hubs).toEqual([]);
      await tmAdvance(1);
      expect(loads()).toBe(3);
      expect(tab.hubs[0]?.starts).toBe(1);
      tab.hubs[0]!.sink.state('connected');
      expect(tab.leader.hubStatus().state).toBe('connected');
      // Loaded, it is never loaded again.
      await tmAdvance(600_000);
      expect(loads()).toBe(3);
    });

    it('counts as a hub that is down: the status stays connecting since the start, and the polls begin after a minute', async () => {
      const { tab, find } = await losing();
      const { since } = tab.leader.hubStatus();
      await tmAdvance(59_000);
      expect(triggers(tab)).toEqual(['leader']);
      await tmAdvance(1_000);
      expect(tab.leader.hubStatus()).toEqual(expect.objectContaining({ state: 'connecting', since }));
      expect(tab.events('tm.realtime.polling')).toEqual([{ cause: 'hub-down' }]);
      expect(triggers(tab)).toEqual(['leader', 'poll']);
      await tmAdvance(60_000);
      expect(triggers(tab)).toEqual(['leader', 'poll', 'poll']);

      // The recovered connection ends the polls.
      find();
      await tmUntil(() => tab.hubs.length === 1, { step: 10_000 });
      tab.hubs[0]!.sink.state('connected');
      const polls = triggers(tab).length;
      await tmAdvance(180_000);
      expect(triggers(tab).length).toBe(polls);
    });

    it('loads it at once when the server becomes reachable, and when a follower probes', async () => {
      const { tab, loads, find } = await losing();
      rig.api.setOnline(false);
      TestBed.tick();
      rig.api.setOnline(true);
      await tmUntil(() => loads() === 2);
      await tmUntil(() => tab.telemetry.errors().length === 2);
      find();
      const follower = rig.tab();
      await tmUntil(() => tab.hubs.length === 1);
      expect(loads()).toBe(3);
      expect(follower.hubs).toEqual([]);
    });

    it('stops loading it when realtime goes off or the tab stops leading, and loads it once more when realtime comes back', async () => {
      const { tab, loads } = await losing();
      await rig.realtime(false);
      await tmUntil(() => tab.leader.hubStatus().state === 'disabled');
      await tmAdvance(600_000);
      expect(loads()).toBe(1);

      await rig.realtime(true);
      await tmUntil(() => loads() === 2);
      await tmUntil(() => tab.telemetry.errors().length === 2);
      // One loop runs, not one per time realtime came on.
      await tmAdvance(1_600);
      expect(loads()).toBe(3);

      tab.close();
      await tmAdvance(600_000);
      expect(loads()).toBe(3);
    });

    it("does not load it again for a change to the tenant's facts", async () => {
      const { loads } = await losing();
      await rig.realtime(true);
      await tmPause();
      expect(loads()).toBe(1);
    });
  });

  // --- Events ---

  describe('events', () => {
    it('relays every event of its tenant, and delivers the ones its build knows', async () => {
      const { tab, hub } = await connecting();
      const heard: TmClientEvent[] = [];
      tab.leader.events('x.unknown').subscribe((event) => heard.push(event));
      tab.leader.events('acme.tasks.changed').subscribe((event) => heard.push(event));
      hub.sink.event({ name: 'x.unknown', tenantId: 17, payload: null });
      hub.sink.event({ name: 'acme.tasks.changed', tenantId: 17, payload: null });
      hub.sink.event({ name: 'acme.tasks.changed', tenantId: 18, payload: null });
      expect(posted(tab, 'hub.event').map((message) => message.event.name)).toEqual(['x.unknown', 'acme.tasks.changed']);
      expect(heard).toEqual([{ name: 'acme.tasks.changed', tenantId: 17, payload: null }]);
    });

    it('hands a cache change to the refresher, and drops one whose payload is malformed', async () => {
      const { tab, hub } = await connecting();
      hub.sink.event({ name: 'cache.changed', tenantId: 17, payload: { tag: 'settings', value: '1.43' } });
      hub.sink.event({ name: 'cache.changed', tenantId: 17, payload: { value: 4 } });
      expect(tab.refresher.cacheChanges).toEqual([{ tenantId: 17, event: { tag: 'settings', value: '1.43' } }]);
    });

    it('coalesces a leader document events over 250 ms into one read, with one more queued behind a read in flight', async () => {
      const { hub } = await connecting();
      const before = reads('acme/jobs/summary').length;
      const answer = deferred<unknown>();
      rig.api.respond('acme/jobs/summary', () => answer.promise);

      hub.sink.event({ name: 'acme.jobs.changed', tenantId: 17, payload: null });
      await tmAdvance(100);
      hub.sink.event({ name: 'job.changed', tenantId: 17, payload: null });
      await tmAdvance(149);
      expect(reads('acme/jobs/summary').length).toBe(before);
      await tmAdvance(1);
      expect(reads('acme/jobs/summary').length).toBe(before + 1);
      expect(reads('acme/tasks/summary').length).toBe(before);

      // While that read is in flight, any number of events queue one more.
      for (let i = 0; i < 5; i++) {
        hub.sink.event({ name: 'acme.jobs.changed', tenantId: 17, payload: null });
        await tmAdvance(300);
      }
      expect(reads('acme/jobs/summary').length).toBe(before + 1);
      rig.api.respond('acme/jobs/summary', { running: false });
      answer.resolve({ running: false });
      await tmUntil(() => reads('acme/jobs/summary').length === before + 2);
      await tmPause();
      expect(reads('acme/jobs/summary').length).toBe(before + 2);
    });
  });

  // --- Degraded mode ---

  describe('polling', () => {
    it('polls every minute while realtime is off and the leader is visible', async () => {
      await rig.realtime(false);
      const tab = await leader();
      await tmUntil(() => tab.leader.hubStatus().state === 'disabled');
      expect(tab.events('tm.realtime.polling')).toEqual([{ cause: 'disabled' }]);
      await tmAdvance(59_000);
      expect(triggers(tab)).toEqual(['leader']);
      await tmAdvance(1_000);
      expect(triggers(tab)).toEqual(['leader', 'poll']);
      expect(reads('acme/jobs/summary').length).toBe(2);
      expect(reads('acme/tasks/summary').length).toBe(2);
      await tmAdvance(60_000);
      expect(triggers(tab)).toEqual(['leader', 'poll', 'poll']);

      // Hidden, it stops; shown again, it polls what is due.
      tab.hide();
      await tmAdvance(180_000);
      expect(triggers(tab)).toEqual(['leader', 'poll', 'poll']);
      tab.show();
      expect(triggers(tab)).toEqual(['leader', 'poll', 'poll', 'poll']);
      expect(tab.events('tm.realtime.polling')).toEqual([{ cause: 'disabled' }]);
    });

    it('polls for a visible follower while the leader is hidden, at most once a minute', async () => {
      await rig.realtime(false);
      const a = await leader({ hidden: true });
      const b = rig.tab();
      await tmUntil(() => b.leader.hubStatus().state === 'disabled');
      // The follower's first probe came within the leader's first minute: no poll yet.
      expect(triggers(a)).toEqual(['leader']);
      await tmAdvance(60_000);
      await tmPause();
      expect(triggers(a)).toEqual(['leader', 'poll']);
      // A probe on showing the follower again, within the minute, polls nothing.
      b.hide();
      b.show();
      await tmPause();
      expect(triggers(a)).toEqual(['leader', 'poll']);
    });

    it('polls once the hub has not connected for a minute, and stops once it connects', async () => {
      const { tab, hub } = await connecting();
      await tmAdvance(59_999);
      expect(tab.events('tm.realtime.polling')).toEqual([]);
      await tmAdvance(1);
      expect(tab.events('tm.realtime.polling')).toEqual([{ cause: 'hub-down' }]);
      expect(triggers(tab)).toEqual(['leader', 'poll']);

      hub.sink.state('connected');
      await tmAdvance(180_000);
      expect(triggers(tab)).toEqual(['leader', 'poll']);

      // A drop starts the minute again.
      hub.sink.state('reconnecting');
      await tmAdvance(59_000);
      expect(triggers(tab)).toEqual(['leader', 'poll']);
      await tmAdvance(1_000);
      expect(triggers(tab)).toEqual(['leader', 'poll', 'poll']);
      expect(tab.events('tm.realtime.polling')).toEqual([{ cause: 'hub-down' }, { cause: 'hub-down' }]);
    });

    it('polls with no realtime entry point once its minute is up', async () => {
      await rig.realtime(true);
      const tab = await leader({ noHub: true });
      await tmAdvance(60_000);
      expect(tab.events('tm.realtime.polling')).toEqual([{ cause: 'hub-down' }]);
      expect(tab.leader.hubStatus().state).toBe('connecting');
    });

    it('re-reads a leader document whose stored copy starts to ask for it while connected', async () => {
      const { hub } = await connecting();
      await tmUntil(() => rig.store.doc(TM_LEADER_T17, 'acme.jobs')() !== undefined);
      hub.sink.state('connected');
      await tmAdvance(30_000);
      // A panel stores a copy that asks for polling: the leader re-reads it a minute after its last read.
      await rig.store.put(TM_LEADER_T17, 'acme.jobs', { tag: null, savedAt: Date.now(), data: { running: true } });
      await tmAdvance(29_000);
      expect(reads('acme/jobs/summary').length).toBe(1);
      await tmAdvance(1_000);
      await tmPause();
      expect(reads('acme/jobs/summary').length).toBe(2);
    });

    it('re-reads a leader document whose own read starts to ask for it while connected', async () => {
      const { hub } = await connecting();
      await tmUntil(() => rig.store.doc(TM_LEADER_T17, 'acme.jobs')() !== undefined);
      hub.sink.state('connected');
      // A job starts: its event's read stores a copy that asks, and its later events are lost.
      rig.api.respond('acme/jobs/summary', { running: true });
      hub.sink.event({ name: 'job.changed', tenantId: 17, payload: null });
      await tmAdvance(250);
      await tmUntil(() => rig.store.doc<{ running: boolean }>(TM_LEADER_T17, 'acme.jobs')()?.data.running === true);
      expect(reads('acme/jobs/summary').length).toBe(2);
      await tmAdvance(60_000);
      await tmPause();
      expect(reads('acme/jobs/summary').length).toBe(3);
    });

    it('re-reads a leader document every minute while its stored copy asks for it, even while connected', async () => {
      rig.api.respond('acme/jobs/summary', { running: true });
      const { tab, hub } = await connecting();
      await tmUntil(() => rig.store.doc(TM_LEADER_T17, 'acme.jobs')() !== undefined);
      hub.sink.state('connected');
      rig.api.respond('acme/jobs/summary', { running: false });
      await tmAdvance(60_000);
      await tmPause();
      expect(reads('acme/jobs/summary').length).toBe(2);
      expect(reads('acme/tasks/summary').length).toBe(1);
      // The copy no longer asks for it.
      await tmAdvance(180_000);
      expect(reads('acme/jobs/summary').length).toBe(2);
      expect(triggers(tab)).toEqual(['leader']);
      expect(tab.events('tm.realtime.polling')).toEqual([]);
    });
  });
});

describe('TmLeadership over other registrations', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Fakes the timers, as the rig expects after its set-up. */
  const fakeTimers = (): void => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
  };

  it('reads each name once on election, by its first registration, in production', async () => {
    const twice = { ...TM_JOBS_DOC, route: 'acme/jobs/other' };
    const rig = await tmLeaderRig(() => new TmFakeApiHost(), [TM_JOBS_DOC, TM_TASKS_DOC, twice], [tmDevModeProvider(false)]);
    rig.api.respond('acme/jobs/summary', { running: false });
    rig.api.respond('acme/tasks/summary', { open: 0 });
    rig.api.respond('acme/jobs/other', { running: false });
    fakeTimers();

    const tab = rig.tab({ noHub: true });
    await tmUntil(() => tab.leader.isLeader());
    await tmUntil(() => rig.store.doc(TM_LEADER_T17, 'acme.tasks')() !== undefined);
    await tmPause();
    const routes = rig.api.calls().map((call) => call.route);
    expect(routes.filter((route) => route === 'acme/jobs/summary')).toHaveLength(1);
    expect(routes).not.toContain('acme/jobs/other');
  });

  it("reads the platform's inbox and assignments on election, once each, and stores each copy", async () => {
    const rig = await tmLeaderRig(() => new TmFakeApiHost(), TM_ATTENTION_DOCUMENTS);
    const summary = tmFakeAssignmentsSummary({ open: 2 });
    rig.api.respond('inbox/summary', tmFakeInboxSummary());
    rig.api.respond('assignments/summary', summary);
    fakeTimers();

    const tab = rig.tab({ noHub: true });
    await tmUntil(() => tab.leader.isLeader());
    await tmUntil(() => rig.store.doc(TM_LEADER_T17, 'inbox')() !== undefined && rig.store.doc(TM_LEADER_T17, 'assignments')() !== undefined);
    await tmPause();
    const routes = rig.api.calls().map((call) => call.route);
    expect(routes.filter((route) => route === 'inbox/summary')).toHaveLength(1);
    expect(routes.filter((route) => route === 'assignments/summary')).toHaveLength(1);
    expect(rig.store.doc(TM_LEADER_T17, 'assignments')()?.data).toEqual(summary);
  });
});
