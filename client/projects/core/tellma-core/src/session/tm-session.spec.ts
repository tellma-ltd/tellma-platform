// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import type { TmBootResult } from '../boot/tm-boot-types';
import { TmTelemetry } from '../observe/tm-telemetry';
import { tmSettleUntil } from '../routes/tm-app.testing.util';
import { TM_LOGIN_MARK_KEY, type TmLoginMark } from './tm-login-mark';
import { tmParseProfileCookie } from './tm-profile';
import { tmProfileCookies, tmProfileCookieValue } from './tm-profile.testing.util';
import { TmSession } from './tm-session';
import { TM_SESSION_END_KEY, tmReportSessionEnd, type TmSessionEnd, tmWriteSessionEnd } from './tm-session-end';
import { TmTabBus } from '../state/bus/tm-tab-bus';
import { TmRecordingTabBus } from '../state/bus/tm-tab-bus.testing.util';
import { TmSessionFlows } from './tm-session-flows';
import { TmSessionPaths } from './tm-session-paths';
import { TmFakeSessionHost, TmRecordingSessionFlows, TmRecordingTelemetry, tmSessionTestingProviders } from './tm-session.testing.util';

const NOW = 1_700_000_000_000;
const FARAH = '0b4f';
const SARA = '7c1e';

/** Configures the session over a faked browser and returns the pieces. */
function setUp(options: { cookies?: string; boot?: Partial<TmBootResult> | null } = {}): {
  host: TmFakeSessionHost;
  telemetry: TmRecordingTelemetry;
  session: () => TmSession;
} {
  const host = new TmFakeSessionHost();
  host.cookieJar = options.cookies ?? tmProfileCookies(FARAH, 'ar');
  TestBed.configureTestingModule({ providers: tmSessionTestingProviders(host, options.boot ?? null, NOW) });
  return {
    host,
    telemetry: TestBed.inject(TmTelemetry) as TmRecordingTelemetry,
    session: () => TestBed.inject(TmSession),
  };
}

/** Whether a promise is still pending after the microtasks run. */
async function pending(promise: Promise<unknown>): Promise<boolean> {
  const marker = Symbol('pending');
  const winner = await Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(marker), 0))]);
  return winner === marker;
}

describe('TmSession', () => {
  describe('the profile', () => {
    it('is read from the cookie at the first injection when no boot script ran', () => {
      const { session } = setUp();
      expect(session().profile()).toMatchObject({ v: 2, sub: FARAH, locale: 'ar' });
      expect(session().state()).toBe('active');
    });

    it('is null without a valid cookie', () => {
      expect(setUp({ cookies: 'tellma.profile=%%%' }).session().profile()).toBeNull();
    });

    it('starts as the user the boot script read, so a cookie that moved since reads as another user', () => {
      const farah = tmParseProfileCookie(tmProfileCookies(FARAH, 'ar'));
      const { session } = setUp({ cookies: tmProfileCookies(SARA), boot: { profile: farah, mark: null } });
      expect(session().profile()).toEqual(farah);
      expect(session().check()).toBe('changed');
    });

    it('starts with no user when the boot script read none, whatever the cookie says now', () => {
      const { session } = setUp({ boot: { profile: null, mark: null } });
      expect(session().profile()).toBeNull();
      expect(session().check()).toBe('changed');
    });
  });

  describe('check', () => {
    it('reads the cookie now: the same user, no session, or another user', () => {
      const { host, session } = setUp();
      expect(session().check()).toBe('same');
      host.cookieJar = '';
      expect(session().check()).toBe('missing');
      host.cookieJar = tmProfileCookies(SARA);
      expect(session().check()).toBe('changed');
    });

    it('takes the same user with new details as the same, and updates the profile', () => {
      const { host, session } = setUp();
      host.cookieJar = `tellma.profile=${tmProfileCookieValue({ v: 2, sub: FARAH, sh: 'new', name: 'Farah N.', email: '', locale: 'en' })}`;
      expect(session().check()).toBe('same');
      expect(session().profile()).toEqual({ v: 2, sub: FARAH, sh: 'new', name: 'Farah N.', email: '', locale: 'en' });
    });

    it('tracks nothing, so a computed can check while the details change', () => {
      const { host, session } = setUp();
      let runs = 0;
      const checked = computed(() => {
        runs++;
        return session().check();
      });
      expect(checked()).toBe('same');
      host.cookieJar = `tellma.profile=${tmProfileCookieValue({ v: 2, sub: FARAH, sh: 'newer', name: 'Farah', email: '', locale: null })}`;
      // A fresh computed reads the changed details and updates the profile without throwing.
      expect(computed(() => session().check())()).toBe('same');
      expect(session().profile()?.sh).toBe('newer');
      // The first computed never depended on the profile, so the update left it alone.
      expect(checked()).toBe('same');
      expect(runs).toBe(1);
    });

    it('takes a cookie that appears in a tab that started without one as another user', () => {
      const { host, session } = setUp({ cookies: '' });
      expect(session().check()).toBe('missing');
      host.cookieJar = tmProfileCookies(FARAH);
      expect(session().check()).toBe('changed');
    });
  });

  describe('signIn', () => {
    it('writes the sign-in mark and leaves for the sign-in page in the document language', async () => {
      const { host, session } = setUp();
      const leaving = session().signIn();
      expect(host.sessionStorage.json(TM_LOGIN_MARK_KEY)).toEqual({
        at: NOW,
        expired: false,
        returnUrl: '/17/centers?x=1',
        auto: false,
        sub: FARAH,
        hash: '#d=abc',
      } satisfies TmLoginMark);
      expect(host.assigned).toEqual(['/bff/login?returnUrl=%2F17%2Fcenters%3Fx%3D1&ui_locales=ar']);
      expect(await pending(leaving)).toBe(true);
    });

    it('marks a return to the root automatic, and keeps the fragment only for the current page', () => {
      const { host, session } = setUp();
      void session().signIn({ returnUrl: '/' });
      expect(host.sessionStorage.json(TM_LOGIN_MARK_KEY)).toMatchObject({ returnUrl: '/', auto: true, hash: '' });
      void session().signIn({ returnUrl: '/17/centers?x=1' });
      expect(host.sessionStorage.json(TM_LOGIN_MARK_KEY)).toMatchObject({ auto: false, hash: '#d=abc' });
    });

    it('records no user when the tab had no session', () => {
      const { host, session } = setUp({ cookies: '' });
      void session().signIn();
      expect(host.sessionStorage.json(TM_LOGIN_MARK_KEY)).toMatchObject({ sub: null });
    });

    it('returns a current path no browser reads as local to the root', () => {
      const { host, session } = setUp();
      host.location.pathname = '//evil.example/x';
      host.location.search = '';
      void session().signIn();
      expect(host.assigned).toEqual(['/bff/login?returnUrl=%2F&ui_locales=ar']);
    });

    it('adds the step-up parameters and reports the step-up', () => {
      const { host, session, telemetry } = setUp();
      void session().signIn({ stepUp: { acr: 'mfa', maxAge: 300 } });
      void session().signIn({ returnUrl: '/17', stepUp: { acr: 'urn:acme:hw key', maxAge: null } });
      expect(host.assigned).toEqual([
        '/bff/login?returnUrl=%2F17%2Fcenters%3Fx%3D1&ui_locales=ar&acr_values=mfa&max_age=300',
        '/bff/login?returnUrl=%2F17&ui_locales=ar&acr_values=urn%3Aacme%3Ahw%20key',
      ]);
      expect(telemetry.events.map((event) => event.name)).toEqual(['tm.session.step-up', 'tm.session.step-up']);
    });

    it('refuses a return URL that is not a local path, and a malformed challenge', () => {
      const { host, session } = setUp();
      expect(() => session().signIn({ returnUrl: 'https://evil.example/' })).toThrowError(/not a local path/);
      expect(() => session().signIn({ returnUrl: '//evil.example' })).toThrowError(/not a local path/);
      expect(() => session().signIn({ stepUp: { acr: '', maxAge: 0 } })).toThrowError(/step-up/);
      expect(() => session().signIn({ stepUp: { acr: 'mfa', maxAge: -1 } })).toThrowError(/step-up/);
      expect(() => session().signIn({ stepUp: { acr: 'mfa', maxAge: 1.5 } })).toThrowError(/step-up/);
      expect(host.assigned).toEqual([]);
      expect(host.sessionStorage.getItem(TM_LOGIN_MARK_KEY)).toBeNull();
    });
  });

  describe('after a sign-in', () => {
    const mark: TmLoginMark = { at: NOW - 3_000, expired: true, returnUrl: '/17', auto: false, sub: SARA, hash: '' };

    it('starts the session, reports the expiry, and drops the previous user drafts', () => {
      const host = new TmFakeSessionHost();
      host.cookieJar = tmProfileCookies(FARAH);
      host.sessionStorage.setItem(`tm.draft:${SARA}:17:centers:4`, '{}');
      host.sessionStorage.setItem(`tm.draft:${SARA}:17:centers:5`, '{}');
      host.sessionStorage.setItem(`tm.draft:${SARA}9:17:centers:4`, '{}');
      host.sessionStorage.setItem(`tm.draft:${FARAH}:17:centers:4`, '{}');
      TestBed.configureTestingModule({ providers: tmSessionTestingProviders(host, { mark }, NOW) });
      const started = vi.spyOn(TestBed.inject(TmSessionPaths), 'started');
      TestBed.inject(TmSession);
      expect(started).toHaveBeenCalledWith(FARAH);
      expect((TestBed.inject(TmTelemetry) as TmRecordingTelemetry).events).toEqual([
        { name: 'tm.session.expired', props: { source: 'boot' } },
      ]);
      const keys = Array.from({ length: host.sessionStorage.length }, (_, i) => host.sessionStorage.key(i));
      expect(keys.sort()).toEqual([`tm.draft:${FARAH}:17:centers:4`, `tm.draft:${SARA}9:17:centers:4`]);
    });

    it('keeps the drafts of the same user, and reports nothing for a plain sign-in', () => {
      const host = new TmFakeSessionHost();
      host.cookieJar = tmProfileCookies(FARAH);
      host.sessionStorage.setItem(`tm.draft:${FARAH}:17:centers:4`, '{}');
      const own = { ...mark, expired: false, sub: FARAH };
      TestBed.configureTestingModule({ providers: tmSessionTestingProviders(host, { mark: own }, NOW) });
      TestBed.inject(TmSession);
      expect((TestBed.inject(TmTelemetry) as TmRecordingTelemetry).events).toEqual([]);
      expect(host.sessionStorage.length).toBe(1);
    });

    it("reports, under the new session, how the tab's previous session ended, once, as the telemetry starts", () => {
      const ends: readonly [TmSessionEnd, { name: string; props?: object }][] = [
        [{ event: 'expired', source: 'cookie' }, { name: 'tm.session.expired', props: { source: 'cookie' } }],
        [{ event: 'expired', source: '401' }, { name: 'tm.session.expired', props: { source: '401' } }],
        [{ event: 'signed-out', origin: 'other-tab' }, { name: 'tm.session.signed-out', props: { origin: 'other-tab' } }],
        [{ event: 'signed-out', origin: 'elsewhere' }, { name: 'tm.session.signed-out', props: { origin: 'elsewhere' } }],
        [{ event: 'changed-user' }, { name: 'tm.session.changed-user' }],
      ];
      for (const [end, event] of ends) {
        const host = new TmFakeSessionHost();
        host.cookieJar = tmProfileCookies(FARAH);
        tmWriteSessionEnd(host.sessionStorage, end);
        TestBed.configureTestingModule({ providers: tmSessionTestingProviders(host, { mark: null }, NOW) });
        tmReportSessionEnd(TestBed.inject(Injector));
        expect((TestBed.inject(TmTelemetry) as TmRecordingTelemetry).events).toEqual([{ props: undefined, ...event }]);
        expect(host.sessionStorage.getItem(TM_SESSION_END_KEY)).toBeNull();
        TestBed.resetTestingModule();
      }
    });

    it('keeps the session end when the session it would go under has ended too, before the telemetry started', () => {
      const host = new TmFakeSessionHost();
      host.cookieJar = tmProfileCookies(FARAH);
      TestBed.configureTestingModule({ providers: tmSessionTestingProviders(host, { mark: null }, NOW) });
      const paths = TestBed.inject(TmSessionPaths);
      for (const state of ['expired', 'signing-out'] as const) {
        paths.state.set(state);
        tmWriteSessionEnd(host.sessionStorage, { event: 'expired', source: '401' });
        tmReportSessionEnd(TestBed.inject(Injector));
        expect((TestBed.inject(TmTelemetry) as TmRecordingTelemetry).events).toEqual([]);
        expect(host.sessionStorage.getItem(TM_SESSION_END_KEY)).not.toBeNull();
      }
    });

    it('keeps the session end while no session runs, and drops a malformed one', () => {
      const host = new TmFakeSessionHost();
      host.cookieJar = '';
      tmWriteSessionEnd(host.sessionStorage, { event: 'signed-out', origin: 'other-tab' });
      TestBed.configureTestingModule({ providers: tmSessionTestingProviders(host, null, NOW) });
      tmReportSessionEnd(TestBed.inject(Injector));
      expect((TestBed.inject(TmTelemetry) as TmRecordingTelemetry).events).toEqual([]);
      expect(host.sessionStorage.getItem(TM_SESSION_END_KEY)).not.toBeNull();
      TestBed.resetTestingModule();

      host.cookieJar = tmProfileCookies(FARAH);
      host.sessionStorage.setItem(TM_SESSION_END_KEY, '{"event":"expired","source":"Farah"}');
      TestBed.configureTestingModule({ providers: tmSessionTestingProviders(host, null, NOW) });
      tmReportSessionEnd(TestBed.inject(Injector));
      expect((TestBed.inject(TmTelemetry) as TmRecordingTelemetry).events).toEqual([]);
      expect(host.sessionStorage.getItem(TM_SESSION_END_KEY)).toBeNull();
    });

    it('does nothing without a mark', () => {
      const host = new TmFakeSessionHost();
      host.cookieJar = tmProfileCookies(FARAH);
      TestBed.configureTestingModule({ providers: tmSessionTestingProviders(host, { mark: null }, NOW) });
      const started = vi.spyOn(TestBed.inject(TmSessionPaths), 'started');
      TestBed.inject(TmSession);
      expect(started).not.toHaveBeenCalled();
    });
  });
});

describe('TmSessionPaths', () => {
  // The flows are a chunk of their own, so each spec waits on what the paths
  // hand them, which lands only once the chunk has loaded.

  /** Configures the paths over a faked browser, with the flows recorded, or failing to load. */
  function setUpPaths(failing = false): {
    host: TmFakeSessionHost;
    telemetry: TmRecordingTelemetry;
    bus: TmRecordingTabBus;
    flows: TmRecordingSessionFlows;
    paths: TmSessionPaths;
  } {
    const host = new TmFakeSessionHost();
    host.cookieJar = tmProfileCookies(FARAH, 'ar');
    TestBed.configureTestingModule({
      providers: [
        ...tmSessionTestingProviders(host, null, NOW),
        TmRecordingTabBus,
        { provide: TmTabBus, useExisting: TmRecordingTabBus },
        failing
          ? {
              provide: TmSessionFlows,
              useFactory: () => {
                throw new Error('The chunk did not load.');
              },
            }
          : [],
      ],
    });
    return {
      host,
      telemetry: TestBed.inject(TmTelemetry) as TmRecordingTelemetry,
      bus: TestBed.inject(TmRecordingTabBus),
      flows: TestBed.inject(TmRecordingSessionFlows),
      paths: TestBed.inject(TmSessionPaths),
    };
  }

  it('expires the session at once and once, recording what found the expiry, unsent, before the flows run', async () => {
    const { paths, telemetry, flows } = setUpPaths();
    let stateAtEvent: string | undefined;
    const event = telemetry.event.bind(telemetry);
    vi.spyOn(telemetry, 'event').mockImplementation((name, props) => {
      stateAtEvent = TestBed.inject(TmSession).state();
      event(name, props);
    });
    paths.expired('401');
    paths.expired('cookie');
    expect(TestBed.inject(TmSession).state()).toBe('expired');
    expect(telemetry.events).toEqual([{ name: 'tm.session.expired', props: { source: '401' } }]);
    // Recorded once the session ended, so the telemetry holds it rather than
    // sending it under the session that ended; nothing flushes it.
    expect(stateAtEvent).toBe('expired');
    expect(telemetry.flushes).toEqual([]);
    await tmSettleUntil(() => flows.calls.length > 0, 'the flows ran a path');
    expect(flows.calls).toEqual(['expired "401"']);
  });

  it('runs nothing for a 401 to a request sent under a session the cookie no longer names', async () => {
    const { paths, telemetry, flows } = setUpPaths();
    paths.expired('401', 'sh-of-an-older-session');
    await Promise.resolve();
    expect(paths.state()).toBe('active');
    expect([flows.calls, telemetry.events]).toEqual([[], []]);
    paths.expired('401', `sh-${FARAH}`);
    expect(paths.state()).toBe('expired');
  });

  it("hands the other tabs' session messages and drafts queries to the flows, and nothing else", async () => {
    const { paths, bus, flows } = setUpPaths();
    paths.ɵstart();
    bus.receive({ type: 'prefs.changed', keys: ['nav.pinnedBarVisible'] } as never);
    bus.receive({ type: 'drafts.query', replyTo: 'q1' });
    bus.receive({ type: 'session.signed-out', sub: FARAH });
    await tmSettleUntil(() => flows.calls.length >= 2, 'the flows received two messages');
    expect(flows.calls).toEqual([
      'received {"type":"drafts.query","replyTo":"q1"}',
      `received {"type":"session.signed-out","sub":"${FARAH}"}`,
    ]);
  });

  it('hands a started session, a changed user, a sign-out and a session ended elsewhere to the flows', async () => {
    const { paths, flows } = setUpPaths();
    paths.started(FARAH);
    paths.changedUser();
    paths.ɵsignedOutElsewhere();
    await TestBed.inject(TmSession).signOut();
    await tmSettleUntil(() => flows.calls.length >= 4, 'the flows ran four paths');
    expect(flows.calls).toEqual([`started "${FARAH}"`, 'changedUser', 'signedOutElsewhere', 'signOut']);
  });

  it("falls back to the boot script's own paths when the flows cannot load, and reports it", async () => {
    const { paths, host, telemetry } = setUpPaths(true);
    const reported = vi.spyOn(telemetry, 'error');
    paths.expired('401');
    await tmSettleUntil(() => host.reloads > 0, 'the fallback reloaded the page');
    expect(host.reloads).toBe(1);
    expect(host.cookieWrites).toEqual(['tellma.profile=; Max-Age=0; Path=/; Secure']);
    expect(reported).toHaveBeenCalledWith(expect.any(Error), { where: 'tm-session' });
    paths.changedUser();
    await tmSettleUntil(() => host.replaced.length > 0, 'the fallback restarted the app');
    expect(host.replaced).toEqual(['/']);
    await expect(paths.ɵsignOut()).rejects.toThrow('The chunk did not load.');
  });

  it("keeps a new session's cookie in the fallback of an ended one, and reloads under it", async () => {
    for (const end of [
      (paths: TmSessionPaths): void => paths.expired('401'),
      (paths: TmSessionPaths): void => paths.ɵsignedOutElsewhere(`sh-${FARAH}`),
    ]) {
      const { paths, host } = setUpPaths(true);
      end(paths);
      // The sign-in's answer lands while the chunk loads.
      host.cookieJar = tmProfileCookies(FARAH, 'en', 'sh-of-the-new-session');
      await tmSettleUntil(() => host.reloads > 0, 'the fallback reloaded the page');
      expect(host.cookieWrites).toEqual([]);
      TestBed.resetTestingModule();
    }
  });
});
