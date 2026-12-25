// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { computed, createEnvironmentInjector, DestroyRef, EnvironmentInjector, inject, Injectable, type Provider, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmClientCache, type TmClientCacheArea, type TmClientCacheClearOptions } from '@tellma/core-ui';
import { TmBusyOverlay } from '@tellma/core-ui/busy-overlay';
import { TmConfirm, type TmConfirmYesNoOptions } from '@tellma/core-ui/confirm';
import { TmToasts } from '@tellma/core-ui/toast';
import { TmFakeClientCache, TmFakeSession } from '@tellma/core-testing';

import { TmApiError } from '../api/tm-api-error';
import { TM_NOW } from '../app/tm-now';
import { TM_BOOT_RESULT } from '../boot/tm-boot-result';
import type { TmBootResult } from '../boot/tm-boot-types';
import type { TmPageContext } from '../context/tm-page-context';
import { TmPageContexts } from '../context/tm-page-contexts';
import { TmLocalization } from '../l10n/tm-localization';
import { tmAppRig, tmNavigate, tmSettle, tmSettleUntil, tmWaitUntil, TM_T17, TM_TEST_SUB, type TmAppRig } from '../routes/tm-app.testing.util';
import type { TmBusMessage } from '../state/bus/tm-bus-messages';
import { TmTabBus } from '../state/bus/tm-tab-bus';
import { TmRecordingTabBus } from '../state/bus/tm-tab-bus.testing.util';
import { TM_DRAFT_KEY_PREFIX, TM_DRAFTS_STORAGE, tmDraftPrefix, tmStorageKeys } from '../state/memory/tm-draft-keys';
import { TM_STATE_PARTS } from '../state/tm-state-parts';
import { TM_PROFILE_COOKIE_DELETE, TmSessionPaths } from './tm-session-paths';
import { TM_SIGN_IN_ERROR_COOKIE, TM_SIGN_OUT_WAIT_MS, TM_SIGNING_OUT_LIFT_MS, TmSessionFlows } from './tm-session-flows';
import { tmProfileCookies } from './tm-profile.testing.util';
import { TM_SESSION_END_KEY } from './tm-session-end';
import { TM_SESSION_HOST, type TmSessionStorage } from './tm-session-host';
import { TmFakeSessionHost } from './tm-session.testing.util';

// The session's flows in a whole test app, signed in as the test user. The
// user's other tabs are scripted on the tab bus: each answers a drafts query
// with what the spec sets, and the spec plays their session messages. The
// clean-up sweeps the testing providers' client cache, whose stores are kept
// in memory, except that its session storage is the one the tab itself reads
// and writes, as in a browser: a sweep that takes too much there shows. One
// spec at the end runs it over the browser's own stores.

/** The test user's other tabs: what each answers a drafts query with. */
interface TmOtherTab {
  dirty: number;
  busy: boolean;
}

/** A tab bus whose other tabs answer drafts queries as the spec scripts them. */
@Injectable()
class TmScriptedTabBus extends TmRecordingTabBus {
  /** The other tabs. */
  readonly tabs: TmOtherTab[] = [];

  /** Records a post; the other tabs answer a drafts query a task later. */
  override post(message: TmBusMessage): void {
    super.post(message);
    if (message.type === 'drafts.query') {
      for (const tab of this.tabs) {
        const reply: TmBusMessage = { type: 'drafts.reply', replyTo: message.replyTo, dirty: tab.dirty, busy: tab.busy };
        setTimeout(() => this.receive(reply));
      }
    }
  }

  /** The session messages and drafts queries and replies posted, oldest first. */
  session(): TmBusMessage[] {
    return this.posted.filter((posted) => posted.type.startsWith('session.') || posted.type.startsWith('drafts.'));
  }

  /** The types of the session messages and drafts queries and replies posted, oldest first. */
  types(): string[] {
    return this.session().map((posted) => posted.type);
  }
}

/** The confirm, recorded, answering what the spec sets. */
class TmRecordingConfirm {
  /** What each confirm asked. */
  readonly asked: TmConfirmYesNoOptions[] = [];
  /** The user's answer. */
  answer = true;

  /** Records the question and answers. */
  confirm(options: TmConfirmYesNoOptions): Promise<boolean> {
    this.asked.push(options);
    return Promise.resolve(this.answer);
  }
}

/**
 * The client cache in memory, whose session storage is the tab's own: the
 * one that holds the drafts, the sign-in's mark and the kept session end.
 */
@Injectable()
class TmTabClientCache extends TmFakeClientCache {
  /** The tab's session storage. */
  readonly #storage = inject(TM_SESSION_HOST).sessionStorage;

  /** The names an area holds: for session storage, the tab's own keys. */
  override names(area: TmClientCacheArea): readonly string[] {
    return area === 'session-storage' ? tmStorageKeys(this.#storage, '') : super.names(area);
  }

  /** Sweeps the areas, and deletes from the tab's session storage what the sweep deleted, before the call returns. */
  override clearAll(options?: TmClientCacheClearOptions): Promise<void> {
    this.add('session-storage', ...tmStorageKeys(this.#storage, ''));
    const cleared = super.clearAll(options);
    this.sweeps().at(-1)?.deleted['session-storage'].forEach((key) => this.#storage?.removeItem(key));
    return cleared;
  }
}

/** The pieces a spec drives. */
interface TmFlowsRig extends TmAppRig {
  readonly host: TmFakeSessionHost;
  readonly bus: TmScriptedTabBus;
  readonly confirm: TmRecordingConfirm;
  readonly paths: TmSessionPaths;
  readonly flows: TmSessionFlows;
  readonly drafts: TmSessionStorage;
  readonly cache: TmFakeClientCache;
}

/** How a spec sets the test app up. */
interface TmFlowsOptions {
  /** The boot script's result, when the spec sets one. */
  readonly boot?: Partial<TmBootResult>;
  /** How long a refused tab waits for another tab's sign-in, in milliseconds; not at all when omitted. */
  readonly newSessionWaitMs?: number;
  /** More providers, after the rig's. */
  readonly providers?: readonly Provider[];
}

/** Starts the test app signed in as the test user, with the flows loaded. */
async function setUp(options: TmFlowsOptions = {}): Promise<TmFlowsRig> {
  const host = new TmFakeSessionHost();
  host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en');
  const confirm = new TmRecordingConfirm();
  const rig = await tmAppRig({
    providers: [
      { provide: TM_SESSION_HOST, useValue: host },
      // One session storage for the drafts, the session and the clean-up, as a tab has.
      { provide: TM_DRAFTS_STORAGE, useValue: host.sessionStorage },
      { provide: TmFakeClientCache, useClass: TmTabClientCache },
      TmScriptedTabBus,
      { provide: TmTabBus, useExisting: TmScriptedTabBus },
      { provide: TmConfirm, useValue: confirm },
      // Read through the global, so a spec's fake clock moves it.
      { provide: TM_NOW, useValue: () => Date.now() },
      ...(options.boot === undefined ? [] : [{ provide: TM_BOOT_RESULT, useValue: options.boot }]),
      ...(options.providers ?? []),
    ],
  });
  // The first render loads the flows' chunk, as the app's does.
  await tmNavigate('/17/centers');
  // The navigation's own time is no wait for the chunk: once the shell is
  // loaded, a route activates in the same task. So this waits for the flows
  // themselves, which register their strings as they start, before a spec
  // fakes the clock, which would not move a load still running.
  const l10n = TestBed.inject(TmLocalization);
  await tmSettleUntil(() => l10n.ɵhas('tm.session.signingOut'), 'the session flows loaded');
  const paths = TestBed.inject(TmSessionPaths);
  paths.ɵrenewalWaitMs = options.newSessionWaitMs ?? 0;
  return {
    ...rig,
    host,
    bus: TestBed.inject(TmScriptedTabBus),
    confirm,
    paths,
    flows: TestBed.inject(TmSessionFlows),
    drafts: TestBed.inject(TM_DRAFTS_STORAGE)!,
    cache: TestBed.inject(TmFakeClientCache),
  };
}

/** The names and properties of the session events recorded. */
function sessionEvents(rig: TmAppRig): { name: string; props: object }[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.name.startsWith('tm.session.'))
    .map((item) => ({ name: item.name, props: item.props }));
}

/** The session-ended sweeps the store ran: its own sweep of other sessions' data aside. */
function sessionSweeps(sweep: { readonly mock: { readonly calls: unknown[][] } }): unknown[][] {
  return sweep.mock.calls.filter((call) => call[0] === 'session-ended');
}

/** Stores a draft of the user's. */
function draft(rig: TmFlowsRig, tail: string, sub = TM_TEST_SUB): void {
  rig.drafts.setItem(`${tmDraftPrefix(sub)}${tail}`, '{"v":1}');
}

/** How many drafts session storage holds, of any user. */
function drafts(rig: TmFlowsRig): number {
  return tmStorageKeys(rig.drafts, TM_DRAFT_KEY_PREFIX).length;
}

/** The handle of the test user's session, as the cookie names it. */
const SH = `sh-${TM_TEST_SUB}`;

/** The handle of a session that a later sign-in started. */
const NEW_SH = 'sh-of-the-new-session';

/** The session end the tab kept for its next start to report, or `null`. */
function ended(rig: TmFlowsRig): unknown {
  const stored = rig.host.sessionStorage.getItem(TM_SESSION_END_KEY);
  return stored === null ? null : JSON.parse(stored);
}

/** A draft key of the test user's, as session storage holds it. */
const DRAFT_KEY = `${tmDraftPrefix(TM_TEST_SUB)}17:test.Center:5`;

/**
 * Gives the client cache a store of each kind the clean-up meets: the
 * images cache and the service worker's, the store's database and a
 * feature's, the boot record and a feature's key, and in session storage
 * the sign-in's key. A spec adds the drafts, which a sign-out asks about.
 */
function seedStores(rig: TmFlowsRig): void {
  rig.cache.add('cache-storage', 'tm-images-v1', 'ngsw:/:db:control');
  rig.cache.add('indexeddb', 'tm-app', 'tm-feature');
  rig.cache.add('local-storage', 'tm.boot', 'tm.feature');
  rig.host.sessionStorage.setItem('tm.login', '{}');
}

/** What the client cache's stores hold now, by area. */
function stores(rig: TmFlowsRig): Record<TmClientCacheArea, readonly string[]> {
  return {
    'cache-storage': rig.cache.names('cache-storage'),
    indexeddb: rig.cache.names('indexeddb'),
    'local-storage': rig.cache.names('local-storage'),
    'session-storage': rig.cache.names('session-storage'),
  };
}

/** What a sign-out's clean-up leaves of the seeded stores: the store's database, the boot record and the service worker's cache. */
const SIGNED_OUT_STORES: Record<TmClientCacheArea, readonly string[]> = {
  'cache-storage': ['ngsw:/:db:control'],
  indexeddb: ['tm-app'],
  'local-storage': ['tm.boot'],
  'session-storage': [],
};

/** Plays the page's end: closed for good, or kept in the back-forward cache. */
function hidePage(persisted: boolean): void {
  window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted }));
}

/** The open session-ended dialog, or `null`. */
function endedDialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="alertdialog"]');
}

describe('TmSessionFlows', () => {
  // A path goes through chunks loaded on demand (the flows, the dialogs), so
  // each spec waits on the state the path produces, by a named condition.

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('the expiry path', () => {
    it("takes the user's data off the tab, keeps the drafts and the last tenant, and tells the other tabs", async () => {
      const rig = await setUp();
      rig.store.boot.patch({ sub: TM_TEST_SUB, lastTenantId: 17 });
      draft(rig, '17:test.Center:5');
      seedStores(rig);
      const sweep = vi.spyOn(rig.store, 'sweep');
      rig.paths.expired('401');
      expect(rig.paths.state()).toBe('expired');
      await tmSettleUntil(() => rig.bus.types().includes('session.expired'), 'the other tabs were told of the expiry');
      expect(sessionSweeps(sweep)).toEqual([['session-ended']]);
      expect(rig.store.doc(TM_T17, 'settings')()).toBeUndefined();
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);
      expect(rig.bus.session().at(-1)).toEqual({ type: 'session.expired', sub: TM_TEST_SUB });
      expect(drafts(rig)).toBe(1);
      // The browser's stores lose all but the store's database, the boot record, the drafts and the kept end.
      expect(rig.cache.sweeps()).toHaveLength(1);
      expect(stores(rig)).toEqual({ ...SIGNED_OUT_STORES, 'session-storage': [DRAFT_KEY, TM_SESSION_END_KEY] });
      expect(rig.store.boot.read()).toMatchObject({ sub: TM_TEST_SUB, lastTenantId: 17 });
      expect(sessionEvents(rig)).toEqual([{ name: 'tm.session.expired', props: { source: '401' } }]);
      expect(ended(rig)).toEqual({ event: 'expired', source: '401' });
    });

    it('shows the session-ended alert dialog, focused on Sign in, which only Sign in leaves', async () => {
      const rig = await setUp();
      rig.paths.expired('cookie');
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      const dialog = endedDialog()!;
      expect(dialog.getAttribute('aria-label') ?? dialog.querySelector('h2')?.textContent).toContain('Your session ended');
      expect(document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
        'Sign in to continue. Your work is kept.',
      );
      const button = dialog.querySelector<HTMLButtonElement>('button')!;
      await tmSettleUntil(() => document.activeElement === button, 'Sign in has the focus');
      expect(button.textContent?.trim()).toBe('Sign in');
      // Escape does nothing, and there is no close button.
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(endedDialog()).not.toBeNull();
      expect(dialog.querySelectorAll('button')).toHaveLength(1);
      button.click();
      await tmSettleUntil(() => TestBed.inject(TmFakeSession).signIns().length > 0, 'a sign-in started');
      expect(TestBed.inject(TmFakeSession).signIns()).toEqual([{}]);
    });

    it('keeps the session-ended dialog open when the user goes Back', async () => {
      const rig = await setUp();
      await rig.router.navigateByUrl('/17/centers?page=2');
      await tmSettle();
      rig.paths.expired('cookie');
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      TestBed.inject(Location).back();
      await tmSettle();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const dialog = endedDialog();
      expect(dialog).not.toBeNull();
      expect(document.activeElement).toBe(dialog!.querySelector('button'));
    });

    it('lets the next launch sweep when the sweep runs past its time box, fails, or cannot reach the stored data', async () => {
      const sweeps = [
        () => new Promise<boolean>(() => undefined),
        () => Promise.reject(new DOMException('Aborted.', 'AbortError')),
        () => Promise.resolve(false),
      ];
      for (const sweep of sweeps) {
        const rig = await setUp();
        rig.store.boot.patch({ sub: TM_TEST_SUB, lastTenantId: 17 });
        vi.spyOn(rig.store, 'sweep').mockImplementation(sweep);
        rig.paths.expired('cookie');
        await tmSettleUntil(() => rig.host.cookieWrites.length > 0, 'the profile cookie was deleted');
        expect(rig.host.cookieWrites).toHaveLength(1);
        expect(rig.store.boot.read()).toMatchObject({ sub: null, lastTenantId: 17 });
        TestBed.resetTestingModule();
      }
    });

    it('shows the sign-in-failed page within a minute of a sign-in, whose Try again signs in after the clean-up', async () => {
      let retry: (() => void) | undefined;
      const showPage = vi.fn((_reason: string, again?: () => void) => void (retry = again));
      const mark = { at: Date.now() - 30_000, expired: false, returnUrl: '/17', auto: false, sub: null, hash: '' };
      const rig = await setUp({ boot: { mark, showPage, profile: null, cold: false, auto: null } });
      rig.paths.expired('401');
      await tmSettleUntil(() => showPage.mock.calls.length > 0, 'the boot page showed');
      expect(showPage).toHaveBeenCalledWith('sign-in-failed', expect.any(Function));
      expect(endedDialog()).toBeNull();
      retry?.();
      await tmSettleUntil(() => TestBed.inject(TmFakeSession).signIns().length > 0, 'a sign-in started');
      expect(TestBed.inject(TmFakeSession).signIns()).toEqual([{}]);
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);
    });

    it("shows another tab's expiry without cleaning up again", async () => {
      const rig = await setUp();
      draft(rig, '17:test.Center:5');
      const sweep = vi.spyOn(rig.store, 'sweep');
      rig.bus.receive({ type: 'session.expired', sub: TM_TEST_SUB });
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      expect(rig.paths.state()).toBe('expired');
      expect([sessionSweeps(sweep), rig.cache.sweeps(), rig.host.cookieWrites, drafts(rig)]).toEqual([[], [], [], 1]);
    });

    /**
     * Expires the session and holds the expiry's clean-up at the browser's
     * stores, just before it erases the tab's session storage or just after,
     * while the slower stores are still being swept. The store's own sweep
     * is no place to hold it: it has a time box, which a slow machine could
     * outlast.
     *
     * @param rig - The test app.
     * @param held - Whether to hold it before or after it erases the session storage.
     * @param source - What found the expiry.
     * @returns Lets the clean-up go on, and waits for the rest of the expiry path.
     */
    async function heldExpiry(
      rig: TmFlowsRig,
      held: 'before' | 'after',
      source: 'cookie' | '401' = '401',
    ): Promise<() => Promise<void>> {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const clearAll = rig.cache.clearAll.bind(rig.cache);
      const clear = vi.spyOn(rig.cache, 'clearAll').mockImplementationOnce(async (options) => {
        if (held === 'before') {
          await gate;
        }
        await clearAll(options);
        await gate;
      });
      rig.paths.expired(source);
      await tmSettleUntil(() => clear.mock.calls.length > 0, "the expiry's clean-up reached the browser's stores");
      return async () => {
        release();
        // The rest of the path follows in the same task.
        await new Promise((resolve) => setTimeout(resolve));
      };
    }

    it.each(['before', 'after'] as const)(
      'leaves the end of a sign-out another tab announced while the clean-up ran, %s it erased the session storage',
      async (held) => {
        const rig = await setUp();
        const finish = await heldExpiry(rig, held);
        rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH });
        await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
        await finish();
        expect(ended(rig)).toEqual({ event: 'signed-out', origin: 'other-tab' });
        expect(rig.host.replaced).toEqual(['/signed-out']);
        expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);
        expect(rig.bus.types()).toEqual([]);
      },
    );

    it.each(['before', 'after'] as const)(
      'leaves the end of a sign-out the server announced while the clean-up ran, %s it erased the session storage',
      async (held) => {
        const rig = await setUp();
        rig.store.boot.patch({ sub: TM_TEST_SUB, lastTenantId: 17 });
        draft(rig, '17:test.Center:5');
        const finish = await heldExpiry(rig, held);
        rig.paths.ɵsignedOutElsewhere();
        await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
        await finish();
        expect(ended(rig)).toEqual({ event: 'signed-out', origin: 'elsewhere' });
        expect(rig.host.replaced).toEqual(['/signed-out']);
        expect(rig.bus.session()).toEqual([{ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH }]);
        // What the sign-out took stays gone: the expiry only keeps, it brings nothing back.
        expect(drafts(rig)).toBe(0);
        expect(rig.store.boot.read()).toMatchObject({ sub: null, lastTenantId: null });
      },
    );

    it.each(['before', 'after'] as const)(
      "leaves the cookie and the end of another user's sign-in announced while the clean-up ran, %s it erased the session storage",
      async (held) => {
        const rig = await setUp();
        const finish = await heldExpiry(rig, held);
        rig.host.cookieJar = tmProfileCookies('new-user', 'en');
        rig.bus.receive({ type: 'session.started', sub: 'new-user' });
        await tmSettleUntil(() => rig.host.replaced.length > 0, 'the app restarted');
        await finish();
        expect(rig.host.cookieWrites).toEqual([]);
        expect(ended(rig)).toEqual({ event: 'changed-user' });
        expect(rig.host.replaced).toEqual(['/']);
        expect(rig.bus.types()).toEqual(['session.changed']);
      },
    );

    it.each([
      ['the same user', TM_TEST_SUB],
      ['another user', 'new-user'],
    ])('leaves the cookie of a new session of %s that no tab has announced yet, tells no tab of the expiry, and follows it', async (_who, sub) => {
      const rig = await setUp();
      const finish = await heldExpiry(rig, 'after');
      rig.host.cookieJar = tmProfileCookies(sub, 'en', NEW_SH);
      await finish();
      expect(rig.host.cookieWrites).toEqual([]);
      if (sub === TM_TEST_SUB) {
        expect(rig.bus.types()).toEqual([]);
        expect(ended(rig)).toEqual({ event: 'expired', source: '401' });
        expect([rig.host.reloads, rig.host.replaced]).toEqual([1, []]);
      } else {
        expect(rig.bus.session()).toEqual([{ type: 'session.changed', sub }]);
        expect(ended(rig)).toEqual({ event: 'changed-user' });
        expect([rig.host.reloads, rig.host.replaced]).toEqual([0, ['/']]);
      }
    });

    it('leaves the cookie of a new session that arrived where the expiry found none', async () => {
      const rig = await setUp();
      rig.host.cookieJar = 'theme=dark';
      const finish = await heldExpiry(rig, 'after', 'cookie');
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en');
      await finish();
      expect([rig.host.cookieWrites, rig.bus.types()]).toEqual([[], []]);
      expect(ended(rig)).toEqual({ event: 'expired', source: 'cookie' });
      expect(rig.host.reloads).toBe(1);
    });

    it('tells the other tabs of an expiry that found no cookie, when none arrived since', async () => {
      const rig = await setUp();
      rig.host.cookieJar = 'theme=dark';
      const finish = await heldExpiry(rig, 'after', 'cookie');
      await finish();
      expect(rig.bus.session()).toEqual([{ type: 'session.expired', sub: TM_TEST_SUB }]);
      expect(ended(rig)).toEqual({ event: 'expired', source: 'cookie' });
    });

    it('goes on under the session of a sign-in under way in another tab, whose cookie comes after the refusal', async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      draft(rig, '17:test.Center:5');
      seedStores(rig);
      const sweep = vi.spyOn(rig.store, 'sweep');
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      // Nothing is taken or told while the new cookie may still come.
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(rig.host.reloads).toBe(0);
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
      await tmSettleUntil(() => rig.host.reloads > 0, 'the tab reloaded');
      expect(rig.host.reloads).toBe(1);
      expect([sessionSweeps(sweep), rig.cache.sweeps(), rig.host.cookieWrites, rig.bus.types()]).toEqual([[], [], [], []]);
      expect(drafts(rig)).toBe(1);
      // The session was replaced, not lost: there is no expiry to report.
      expect(ended(rig)).toBeNull();
    });

    it("takes the changed-user path when the sign-in under way was another user's", async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      draft(rig, '17:test.Center:5');
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      rig.host.cookieJar = tmProfileCookies('new-user', 'en', NEW_SH);
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the app restarted');
      expect(rig.host.replaced).toEqual(['/']);
      expect([rig.host.cookieWrites, rig.host.reloads, drafts(rig)]).toEqual([[], 0, 0]);
      expect(rig.bus.session()).toEqual([{ type: 'session.changed', sub: 'new-user' }]);
    });

    it('expires for good once no new cookie came in time', async () => {
      const rig = await setUp({ newSessionWaitMs: 300 });
      const from = performance.now();
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => rig.bus.types().includes('session.expired'), 'the other tabs were told of the expiry');
      expect(performance.now() - from).toBeGreaterThanOrEqual(300);
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);
      expect(rig.host.reloads).toBe(0);
    });

    it('does not make the user who presses Sign in wait for another tab', async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      endedDialog()!.querySelector<HTMLButtonElement>('button')!.click();
      await tmSettleUntil(() => TestBed.inject(TmFakeSession).signIns().length > 0, 'a sign-in started');
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);
    });

    it("stays usable when the user declines the reload into the new session: Sign in goes on under it, and a later sign-out is followed", async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
      await tmSettleUntil(() => rig.host.reloads > 0, 'the tab asked to reload');
      // The faked page stays, as it does when the user answers the browser's question so.
      endedDialog()!.querySelector<HTMLButtonElement>('button')!.click();
      await tmSettleUntil(() => rig.host.reloads > 1, 'Sign in asked to reload again');
      expect([TestBed.inject(TmFakeSession).signIns(), rig.host.cookieWrites]).toEqual([[], []]);
      rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: NEW_SH });
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      expect(rig.host.replaced).toEqual(['/signed-out']);
    });

    it('leaves the clean-up to the next launch, by the cookie, when the page closes while it waits for a new one', async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      // A page the browser keeps comes back to its wait.
      hidePage(true);
      expect(rig.host.cookieWrites).toEqual([]);
      hidePage(false);
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);

      // This page did not really close, so its wait goes on: a new cookie ends it, or it would outlive the test's app.
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
      await tmSettleUntil(() => rig.host.reloads > 0, 'the wait ended');
    });

    it("leaves a new session's cookie alone when the page closes, during the wait and after it", async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      // The wait has not looked at the cookie again yet.
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
      hidePage(false);
      await tmSettleUntil(() => rig.host.reloads > 0, 'the tab reloaded');
      // The old session's cookie would be deleted only by a wait that still listened.
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en');
      hidePage(false);
      expect(rig.host.cookieWrites).toEqual([]);
    });

    it('stops waiting for a new cookie when a sign-out reaches the tab', async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      const sweep = vi.spyOn(rig.store, 'sweep');
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => endedDialog() !== null, 'the session-ended dialog opened');
      rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH });
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(sessionSweeps(sweep)).toEqual([]);
      expect(rig.bus.types()).toEqual([]);
      expect(ended(rig)).toEqual({ event: 'signed-out', origin: 'other-tab' });
    });

    it('takes a cookie that arrives before the path starts, as while its chunk loads, for the new session it is', async () => {
      const rig = await setUp();
      rig.host.cookieJar = 'theme=dark';
      rig.paths.expired('cookie');
      // The path itself starts in a later task.
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
      await tmSettleUntil(() => rig.host.reloads > 0, 'the tab reloaded');
      expect([rig.host.cookieWrites, rig.bus.types()]).toEqual([[], []]);
    });

    it('does nothing when the tab began to leave before the path started', async () => {
      const rig = await setUp();
      rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH });
      // The sign-out waits for the flows first, so it is handled first.
      rig.paths.expired('401', SH);
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(endedDialog()).toBeNull();
      expect(rig.bus.types()).toEqual([]);
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);
      expect(ended(rig)).toEqual({ event: 'signed-out', origin: 'other-tab' });
    });

    it('tells the other tabs of an expiry whose cookie went during the clean-up', async () => {
      const rig = await setUp();
      const finish = await heldExpiry(rig, 'after');
      rig.host.cookieJar = 'theme=dark';
      await finish();
      expect(rig.bus.session()).toEqual([{ type: 'session.expired', sub: TM_TEST_SUB }]);
      expect([rig.host.reloads, rig.host.replaced]).toEqual([0, []]);
    });

    it('reloads a tab that saw the session end once the user signs in again elsewhere', async () => {
      const rig = await setUp();
      rig.bus.receive({ type: 'session.started', sub: TM_TEST_SUB });
      await new Promise((resolve) => setTimeout(resolve));
      expect(rig.host.reloads).toBe(0);
      rig.bus.receive({ type: 'session.expired', sub: TM_TEST_SUB });
      await tmSettleUntil(() => rig.paths.state() === 'expired', 'the session expired');
      rig.bus.receive({ type: 'session.started', sub: TM_TEST_SUB });
      await tmSettleUntil(() => rig.host.reloads > 0, 'the tab reloaded');
      expect(rig.host.reloads).toBe(1);
    });
  });

  describe('a sign-in that came back without completing', () => {
    /** Starts the app as a tab that left to sign in again as the test user, or as no one. */
    async function returned(sub: string | null, error: string): Promise<TmFlowsRig> {
      const mark = { at: Date.now() - 5_000, expired: false, returnUrl: '/17/centers', auto: false, sub, hash: '' };
      const rig = await setUp({ boot: { mark, profile: null, cold: false, auto: null } });
      rig.host.cookieJar = `${tmProfileCookies(TM_TEST_SUB, 'en')}; ${TM_SIGN_IN_ERROR_COOKIE}=${error}`;
      return rig;
    }

    it('says that a step-up needs a stronger sign-in method the account does not have, once', async () => {
      const rig = await returned(TM_TEST_SUB, 'unmet_authentication_requirements');
      const toast = vi.spyOn(TestBed.inject(TmToasts), 'show');
      rig.flows.started(TM_TEST_SUB);
      expect(toast).toHaveBeenCalledWith({
        tone: 'error',
        title: "Couldn't confirm it's you",
        detail: "This needs a stronger way to sign in, such as a passkey, which your account doesn't have yet. Add one on your account page, then try again.",
        duration: 'sticky',
      });
      // The note is read once: the cookie goes with it.
      expect(rig.host.cookieWrites).toEqual([`${TM_SIGN_IN_ERROR_COOKIE}=; Max-Age=0; Path=/; Secure`]);
    });

    it('asks to try again after any other error of a step-up', async () => {
      const rig = await returned(TM_TEST_SUB, 'access_denied');
      const toast = vi.spyOn(TestBed.inject(TmToasts), 'show');
      rig.flows.started(TM_TEST_SUB);
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Couldn't confirm it's you", detail: 'Try again. If it keeps happening, contact your administrator.' }),
      );
    });

    it('drops the note of an earlier attempt after a first sign-in, saying nothing', async () => {
      const rig = await returned(null, 'login_required');
      const toast = vi.spyOn(TestBed.inject(TmToasts), 'show');
      rig.flows.started(TM_TEST_SUB);
      expect(toast).not.toHaveBeenCalled();
      expect(rig.host.cookieWrites).toEqual([`${TM_SIGN_IN_ERROR_COOKIE}=; Max-Age=0; Path=/; Secure`]);
    });
  });

  describe('the changed-user path', () => {
    it("drops the previous user's drafts, tells the other tabs of the new user, and restarts at the root, once", async () => {
      const rig = await setUp();
      draft(rig, '17:test.Center:5');
      draft(rig, '17:test.Center:6', 'someone-else');
      rig.host.cookieJar = tmProfileCookies('new-user', 'en');
      rig.flows.changedUser();
      rig.flows.changedUser();
      expect(rig.host.replaced).toEqual(['/']);
      expect(rig.bus.session()).toEqual([{ type: 'session.changed', sub: 'new-user' }]);
      expect(drafts(rig)).toBe(1);
      expect(sessionEvents(rig).map((event) => event.name)).toEqual(['tm.session.changed-user']);
      expect(ended(rig)).toEqual({ event: 'changed-user' });
    });

    it("follows another tab's announcement of another user, and ignores its own user's", async () => {
      const rig = await setUp();
      rig.bus.receive({ type: 'session.changed', sub: TM_TEST_SUB });
      await new Promise((resolve) => setTimeout(resolve));
      expect(rig.host.replaced).toEqual([]);
      rig.bus.receive({ type: 'session.started', sub: 'new-user' });
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the app restarted');
      expect(rig.host.replaced).toEqual(['/']);
    });
  });

  describe('drafts queries', () => {
    it('answers with the unsaved drafts in session storage before the drafts service exists, and whether a save runs', async () => {
      const rig = await setUp();
      draft(rig, '17:test.Center:5');
      draft(rig, '17:test.Center:6');
      draft(rig, '17:test.Center:7', 'someone-else');
      rig.api.respond('centers/save', () => new Promise(() => undefined));
      void rig.api.write('centers/save', {});
      rig.bus.receive({ type: 'drafts.query', replyTo: 'q1' });
      await tmSettleUntil(() => rig.bus.session().length > 0, 'the drafts query was answered');
      expect(rig.bus.session()).toEqual([{ type: 'drafts.reply', replyTo: 'q1', dirty: 2, busy: true }]);
    });

    it('answers with the drafts service once it exists', async () => {
      // The service's chunk loads before the app starts. Two seconds after the start the page under test counts as
      // visited, and the visit waits unsent among the preferences; a drafts query sends it first and answers busy, as
      // the sign-out needs, which is not what this test is about.
      const { TmDrafts } = await import('@tellma/core/drafts');
      const rig = await setUp();
      const service = TestBed.inject(TmDrafts);
      service.save(service.key(17, 'test.Center', 5), { name: 'Unsaved' });
      rig.bus.receive({ type: 'drafts.query', replyTo: 'q2' });
      await tmSettleUntil(() => rig.bus.session().length > 0, 'the drafts query was answered');
      expect(rig.bus.session()).toEqual([{ type: 'drafts.reply', replyTo: 'q2', dirty: service.dirtyCount(), busy: false }]);
      expect(service.dirtyCount()).toBeGreaterThan(0);
    });

    it('answers dirty for a page or an open dialog whose unsaved change no draft holds, such as a file still uploading', async () => {
      const { TmDrafts } = await import('@tellma/core/drafts');
      const rig = await setUp();
      TestBed.inject(TmDrafts);
      const dirty = signal(true);
      const lifetime = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
      const contexts = TestBed.inject(TmPageContexts);
      const answer = async (replyTo: string): Promise<unknown> => {
        rig.bus.receive({ type: 'drafts.query', replyTo });
        const reply = (): TmBusMessage | undefined => rig.bus.session().find((message) => message.type === 'drafts.reply' && message.replyTo === replyTo);
        await tmSettleUntil(() => reply() !== undefined, 'the drafts query was answered');
        return (reply() as { readonly dirty: number }).dirty;
      };
      expect(await answer('clean')).toBe(0);

      // --- An open dialog's record, then the same one saved ---
      const context: TmPageContext = {
        kind: 'details',
        routeTemplate: 'test/:id',
        overlay: true,
        title: signal('Center'),
        status: signal('ready'),
        state: computed(() => ({ dirty: dirty() })),
        errors: signal([]),
        actions: signal([]),
      };
      contexts.register(context, lifetime.get(DestroyRef));
      expect(await answer('dialog')).toBe(1);
      dirty.set(false);
      expect(await answer('saved')).toBe(0);

      // --- The page's own record ---
      dirty.set(true);
      contexts.register({ ...context, overlay: false }, lifetime.get(DestroyRef));
      expect(await answer('page')).toBe(1);
      lifetime.destroy();
      expect(await answer('gone')).toBe(0);
    });
  });

  describe('sign-out', () => {
    it('signs out with no question when nothing is at risk, every tab following', async () => {
      const rig = await setUp();
      rig.bus.tabs.push({ dirty: 0, busy: false });
      rig.store.boot.patch({ sub: TM_TEST_SUB, lastTenantId: 17 });
      rig.api.respond('/bff/logout', { redirectUrl: 'https://id.example/connect/endsession?id_token_hint=x' });
      seedStores(rig);
      const overlay = vi.spyOn(TestBed.inject(TmBusyOverlay), 'run');
      const sweep = vi.spyOn(rig.store, 'sweep');
      let settled = false;
      void rig.paths.ɵsignOut().finally(() => (settled = true));
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the sign-out');
      expect(rig.host.replaced).toEqual(['https://id.example/connect/endsession?id_token_hint=x']);
      expect(settled).toBe(false);
      expect(rig.confirm.asked).toEqual([]);
      // The overlay shows at once, labelled "Signing out…".
      expect(overlay.mock.calls[0]?.[1]).toMatchObject({ immediate: true });
      expect((overlay.mock.calls[0]?.[1]?.label as () => string)()).toBe('Signing out…');
      expect(rig.bus.types()).toEqual(['drafts.query', 'session.signing-out', 'session.signed-out']);
      expect(rig.paths.state()).toBe('signing-out');
      const logout = rig.api.calls().find((call) => call.route === '/bff/logout');
      expect(logout).toMatchObject({ kind: 'write', body: { scope: 'global' } });
      expect(sessionSweeps(sweep)).toEqual([['session-ended']]);
      expect(stores(rig)).toEqual(SIGNED_OUT_STORES);
      expect(rig.store.boot.read()).toMatchObject({ sub: null, lastTenantId: null });
      expect(sessionEvents(rig)).toEqual([{ name: 'tm.session.signed-out', props: { origin: 'self' } }]);
    });

    it('asks once about the unsaved changes of every tab, and stays signed in on Cancel', async () => {
      const rig = await setUp();
      draft(rig, '17:test.Center:5');
      rig.bus.tabs.push({ dirty: 3, busy: false }, { dirty: 0, busy: false }, { dirty: 1, busy: false });
      rig.confirm.answer = false;
      await rig.paths.ɵsignOut();
      expect(rig.confirm.asked).toEqual([
        {
          title: 'Sign out and discard unsaved changes?',
          message: 'You have unsaved changes in 3 tabs.',
          confirmLabel: 'Sign out',
          destructive: true,
        },
      ]);
      expect(rig.bus.types()).toEqual(['drafts.query']);
      expect(rig.paths.state()).toBe('active');
      expect(rig.api.calls().some((call) => call.route === '/bff/logout')).toBe(false);

      // Confirmed, the sign-out discards the drafts.
      rig.confirm.answer = true;
      rig.api.respond('/bff/logout', {});
      void rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      expect(rig.host.replaced).toEqual(['/signed-out']);
      expect(rig.confirm.asked).toHaveLength(2);
      expect(drafts(rig)).toBe(0);
    });

    it('waits for a running save and says so, then signs out with no question and says that', async () => {
      const rig = await setUp();
      const other = { dirty: 0, busy: true };
      rig.bus.tabs.push(other);
      rig.api.respond('/bff/logout', {});
      const overlay = vi.spyOn(TestBed.inject(TmBusyOverlay), 'run');
      void rig.paths.ɵsignOut();
      const label = (): string => (overlay.mock.calls[0]?.[1]?.label as () => string)();
      await tmSettleUntil(() => overlay.mock.calls.length > 0 && label() === 'Waiting for a save to finish…', 'the overlay says it waits for a save');
      other.busy = false;
      // The save has ended: while the server ends the session, the overlay names the sign-out again.
      await tmSettleUntil(() => rig.bus.types().includes('session.signing-out'), 'the sign-out goes on');
      expect(label()).toBe('Signing out…');
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      expect(rig.host.replaced).toEqual(['/signed-out']);
      expect(rig.confirm.asked).toEqual([]);
      expect(rig.bus.types().filter((type) => type === 'drafts.query').length).toBeGreaterThan(1);
    });

    it('asks after a minute of a save that never ends, and does not wait for it again', async () => {
      const rig = await setUp();
      rig.bus.tabs.push({ dirty: 0, busy: true });
      rig.api.respond('/bff/logout', {});
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      void rig.paths.ɵsignOut();
      await vi.advanceTimersByTimeAsync(TM_SIGN_OUT_WAIT_MS - 1_000);
      expect(rig.confirm.asked).toEqual([]);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(rig.confirm.asked).toEqual([
        expect.objectContaining({
          title: 'Sign out while a save is running?',
          message: "A save is still running. If you sign out now, you won't see whether it finished.",
        }),
      ]);
      const queries = rig.bus.types().filter((type) => type === 'drafts.query').length;
      // The confirmed sign-out leaves once its clean-up has settled. An
      // advance of any length bounds that only by a count of real tasks (one,
      // and one more per timer it fires), which a clean-up over the browser's
      // own stores would outlast. So the spec waits on the leave itself, with
      // the fake clock held where the confirm left it: a second wait for the
      // save would stop at its first query's window, and the tab would never
      // leave.
      await tmWaitUntil(() => rig.host.replaced.length > 0, () => vi.advanceTimersByTimeAsync(0), 'the tab left for the signed-out page');
      expect(rig.host.replaced).toEqual(['/signed-out']);
      expect(rig.bus.types().filter((type) => type === 'drafts.query').length).toBe(queries);
    });

    it('asks one question about both when unsaved changes remain and a save still runs after a minute', async () => {
      const rig = await setUp();
      rig.bus.tabs.push({ dirty: 2, busy: true });
      rig.confirm.answer = false;
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      const signOut = rig.paths.ɵsignOut();
      await vi.advanceTimersByTimeAsync(TM_SIGN_OUT_WAIT_MS + 1_000);
      await signOut;
      expect(rig.confirm.asked).toEqual([
        {
          title: 'Sign out and discard unsaved changes?',
          message: "You have unsaved changes in 1 tab. A save is still running. If you sign out now, you won't see whether it finished.",
          confirmLabel: 'Sign out',
          destructive: true,
        },
      ]);
      expect(rig.paths.state()).toBe('active');
    });

    it('restores the session and says so when the sign-out fails', async () => {
      const rig = await setUp();
      const failure = new TmApiError({ kind: 'offline', code: 'outcome-unknown' });
      rig.api.respond('/bff/logout', () => Promise.reject(failure));
      const toast = vi.spyOn(TestBed.inject(TmToasts), 'show');
      await expect(rig.paths.ɵsignOut()).rejects.toBe(failure);
      expect(rig.paths.state()).toBe('active');
      expect(toast).toHaveBeenCalledWith({
        tone: 'error',
        title: "Couldn't sign out. Check your connection and try again.",
        duration: 'sticky',
      });
      expect(rig.host.replaced).toEqual([]);
    });

    it.each([
      ['the server answers 401', new TmApiError({ kind: 'unauthenticated', status: 401, code: 'unauthenticated' })],
      ['the cookie was gone before the call left', new TmApiError({ kind: 'unauthenticated' })],
    ])('signs out to the signed-out page when the session had already ended: %s', async (_case, failure) => {
      const rig = await setUp();
      rig.store.boot.patch({ sub: TM_TEST_SUB, lastTenantId: 17 });
      rig.api.respond('/bff/logout', () => Promise.reject(failure));
      const toast = vi.spyOn(TestBed.inject(TmToasts), 'show');
      let settled = false;
      void rig.paths.ɵsignOut().finally(() => (settled = true));
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      // The sign-out the user asked for, not a toast blaming the connection.
      expect(rig.host.replaced).toEqual(['/signed-out']);
      expect(settled).toBe(false);
      expect(toast).not.toHaveBeenCalled();
      expect(rig.paths.state()).toBe('signing-out');
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);
      expect(rig.bus.types()).toEqual(['drafts.query', 'session.signing-out', 'session.signed-out']);
      expect(rig.store.boot.read()).toMatchObject({ sub: null, lastTenantId: null });
    });

    it("shows another tab's sign-out, and lifts it after 15 s without the signed-out message", async () => {
      const rig = await setUp();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const overlay = vi.spyOn(TestBed.inject(TmBusyOverlay), 'run');
      rig.bus.receive({ type: 'session.signing-out', sub: TM_TEST_SUB });
      await vi.advanceTimersByTimeAsync(0);
      expect(rig.paths.state()).toBe('signing-out');
      expect(overlay).toHaveBeenCalledOnce();
      const lifted = overlay.mock.results[0]?.value as Promise<unknown>;
      await vi.advanceTimersByTimeAsync(TM_SIGNING_OUT_LIFT_MS);
      await lifted;
      expect(rig.paths.state()).toBe('active');
    });

    it("follows another tab's sign-out to the signed-out page, clearing its own session storage", async () => {
      const rig = await setUp();
      draft(rig, '17:test.Center:5');
      seedStores(rig);
      const sweep = vi.spyOn(rig.store, 'sweep');
      rig.bus.receive({ type: 'session.signing-out', sub: TM_TEST_SUB });
      rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB });
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      expect(rig.host.replaced).toEqual(['/signed-out']);
      expect(drafts(rig)).toBe(0);
      expect(sessionSweeps(sweep)).toEqual([]);
      // The signing-out tab swept the shared stores; this tab sweeps its own session storage alone.
      expect(stores(rig)).toEqual({
        'cache-storage': ['tm-images-v1', 'ngsw:/:db:control'],
        indexeddb: ['tm-app', 'tm-feature'],
        'local-storage': ['tm.boot', 'tm.feature'],
        'session-storage': [TM_SESSION_END_KEY],
      });
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);
      expect(sessionEvents(rig)).toEqual([{ name: 'tm.session.signed-out', props: { origin: 'other-tab' } }]);
      expect(ended(rig)).toEqual({ event: 'signed-out', origin: 'other-tab' });
    });

    it('signs every tab out when the session ended elsewhere: this tab cleans up for all and tells them', async () => {
      const rig = await setUp();
      rig.store.boot.patch({ sub: TM_TEST_SUB, lastTenantId: 17 });
      draft(rig, '17:test.Center:5');
      seedStores(rig);
      const sweep = vi.spyOn(rig.store, 'sweep');
      rig.paths.ɵsignedOutElsewhere();
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      expect(rig.host.replaced).toEqual(['/signed-out']);
      expect(sessionSweeps(sweep)).toEqual([['session-ended']]);
      expect(stores(rig)).toEqual({ ...SIGNED_OUT_STORES, 'session-storage': [TM_SESSION_END_KEY] });
      expect(rig.store.boot.read()).toMatchObject({ sub: null, lastTenantId: null });
      expect(rig.bus.session()).toEqual([{ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH }]);
      expect(sessionEvents(rig)).toEqual([{ name: 'tm.session.signed-out', props: { origin: 'elsewhere' } }]);
      expect(ended(rig)).toEqual({ event: 'signed-out', origin: 'elsewhere' });
    });

    it('takes the echo of its own sign-out for neither the session ending elsewhere nor another tab signing out', async () => {
      const rig = await setUp();
      let answer: (value: unknown) => void = () => undefined;
      rig.api.respond('/bff/logout', () => new Promise((resolve) => (answer = resolve)));
      void rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === '/bff/logout'), 'the sign-out reached the server');
      // The server ends the session before it answers: the hub's push and a
      // leader tab's signed-out message arrive while the logout is in flight.
      rig.paths.ɵsignedOutElsewhere();
      rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH });
      await tmSettle();
      expect([rig.host.replaced, rig.host.cookieWrites]).toEqual([[], []]);
      answer({ redirectUrl: 'https://id.example/connect/endsession?id_token_hint=x' });
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the sign-out');
      expect(rig.host.replaced).toEqual(['https://id.example/connect/endsession?id_token_hint=x']);
      expect(sessionEvents(rig)).toEqual([{ name: 'tm.session.signed-out', props: { origin: 'self' } }]);
    });

    it("lets another tab's sign-out finish when the session's end reaches this tab first", async () => {
      const rig = await setUp();
      rig.bus.receive({ type: 'session.signing-out', sub: TM_TEST_SUB, sh: SH });
      await tmSettleUntil(() => rig.paths.state() === 'signing-out', "another tab's sign-out shows");
      rig.paths.ɵsignedOutElsewhere();
      await tmSettle();
      expect([rig.host.replaced, rig.bus.session()]).toEqual([[], []]);
      rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH });
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      expect(rig.host.replaced).toEqual(['/signed-out']);
      expect(ended(rig)).toEqual({ event: 'signed-out', origin: 'other-tab' });
    });

    it('ignores a late sign-out of a session the user has signed in again since, keeping the new cookie and the drafts', async () => {
      const rig = await setUp();
      draft(rig, '17:test.Center:5');
      const overlay = vi.spyOn(TestBed.inject(TmBusyOverlay), 'run');
      rig.bus.receive({ type: 'session.signing-out', sub: TM_TEST_SUB, sh: 'sh-of-the-ended-session' });
      rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: 'sh-of-the-ended-session' });
      await tmSettleUntil(() => rig.host.reloads > 0, 'the tab reloaded into the new session');
      expect(overlay).not.toHaveBeenCalled();
      expect(rig.paths.state()).toBe('active');
      expect([rig.host.cookieWrites, rig.host.replaced, drafts(rig)]).toEqual([[], [], 1]);
    });

    it('takes the changed-user path, without deleting the cookie, on a late sign-out when another user signed in since', async () => {
      const rig = await setUp();
      rig.host.cookieJar = tmProfileCookies('new-user', 'en');
      rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH });
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the app restarted');
      expect(rig.host.replaced).toEqual(['/']);
      expect(rig.host.cookieWrites).toEqual([]);
      expect(ended(rig)).toEqual({ event: 'changed-user' });
    });

    it('goes by the session the server says ended, not by the one the cookie names now', async () => {
      const rig = await setUp();
      draft(rig, '17:test.Center:5');
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
      rig.paths.ɵsignedOutElsewhere(SH);
      await tmSettleUntil(() => rig.host.reloads > 0, 'the tab reloaded');
      expect([rig.host.cookieWrites, rig.host.replaced, rig.bus.types(), drafts(rig)]).toEqual([[], [], [], 1]);
    });

    it.each([
      ['another tab', 'the same user', TM_TEST_SUB],
      ['another tab', 'another user', 'new-user'],
      ['the server', 'the same user', TM_TEST_SUB],
      ['the server', 'another user', 'new-user'],
    ])('keeps the cookie of a session that arrives during the clean-up of a sign-out %s announced, and follows %s', async (by, _who, sub) => {
      const rig = await setUp();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const cache = TestBed.inject(TmClientCache);
      const clearAll = cache.clearAll.bind(cache);
      const clear = vi.spyOn(cache, 'clearAll').mockImplementationOnce(async (options) => {
        await clearAll(options);
        await gate;
      });
      if (by === 'the server') {
        rig.paths.ɵsignedOutElsewhere(SH);
      } else {
        rig.bus.receive({ type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH });
      }
      await tmSettleUntil(() => clear.mock.calls.length > 0, "the clean-up reached the browser's stores");
      rig.host.cookieJar = tmProfileCookies(sub, 'en', NEW_SH);
      release();
      await tmSettleUntil(() => rig.host.reloads + rig.host.replaced.length > 0, 'the tab followed the new session');
      const same = sub === TM_TEST_SUB;
      expect([rig.host.reloads, rig.host.replaced]).toEqual(same ? [1, []] : [0, ['/']]);
      expect(rig.host.cookieWrites).toEqual([]);
      expect(rig.bus.types()).toEqual(same ? [] : ['session.changed']);
    });

    it('fails a sign-out whose session a sign-in in another tab replaced meanwhile, keeping the new cookie', async () => {
      const rig = await setUp();
      rig.api.respond('/bff/logout', () => {
        rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
        return Promise.reject(new TmApiError({ kind: 'unauthenticated', status: 401, code: 'unauthenticated' }));
      });
      const toast = vi.spyOn(TestBed.inject(TmToasts), 'show');
      await expect(rig.paths.ɵsignOut()).rejects.toThrow();
      expect(toast).toHaveBeenCalledOnce();
      expect(rig.paths.state()).toBe('active');
      expect([rig.host.cookieWrites, rig.host.replaced]).toEqual([[], []]);
    });

    it('fails a sign-out the server refuses while a sign-in in another tab is under way, whose cookie comes after the refusal', async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      seedStores(rig);
      rig.api.respond('/bff/logout', () => Promise.reject(new TmApiError({ kind: 'unauthenticated', status: 401, code: 'unauthenticated' })));
      const signedOut = rig.paths.ɵsignOut();
      const outcome = expect(signedOut).rejects.toThrow();
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === '/bff/logout'), 'the logout was sent');
      // Nothing is taken or told while the new cookie may still come.
      await new Promise((resolve) => setTimeout(resolve, 250));
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
      await outcome;
      expect(rig.paths.state()).toBe('active');
      expect([rig.cache.sweeps(), rig.host.cookieWrites, rig.host.replaced]).toEqual([[], [], []]);
      expect(rig.bus.types()).not.toContain('session.signed-out');
    });

    it('leaves the clean-up of a sign-out the server refused to the next launch when the page closes while it waits', async () => {
      const rig = await setUp({ newSessionWaitMs: 60_000 });
      rig.api.respond('/bff/logout', () => Promise.reject(new TmApiError({ kind: 'unauthenticated', status: 401, code: 'unauthenticated' })));
      const signedOut = rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === '/bff/logout'), 'the logout was sent');
      await new Promise((resolve) => setTimeout(resolve, 50));
      hidePage(false);
      expect(rig.host.cookieWrites).toEqual([TM_PROFILE_COOKIE_DELETE]);

      // This page did not really close, so its wait goes on: a new cookie ends it, or it would outlive the test's app.
      rig.host.cookieJar = tmProfileCookies(TM_TEST_SUB, 'en', NEW_SH);
      await expect(signedOut).rejects.toThrow();
    });

    it.each([0, 1])('gives way to an expiry found while it waits for a save, with %i tabs holding unsaved changes', async (dirty) => {
      const rig = await setUp();
      const other = { dirty, busy: true };
      rig.bus.tabs.push(other);
      rig.api.respond('/bff/logout', {});
      const signedOut = rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.bus.types().includes('drafts.query'), 'the other tabs were asked');
      rig.host.cookieJar = 'theme=dark';
      rig.paths.expired('cookie');
      other.busy = false;
      await signedOut;
      expect(rig.api.calls().some((call) => call.route === '/bff/logout')).toBe(false);
      expect(rig.confirm.asked).toEqual([]);
      expect(rig.paths.state()).toBe('expired');
      expect(endedDialog()).not.toBeNull();
      expect(rig.bus.types()).not.toContain('session.signing-out');
    });

    it('writes back no draft whose save was still waiting when the sign-out cleared it', async () => {
      const rig = await setUp();
      const { TmDrafts } = await import('@tellma/core/drafts');
      const service = TestBed.inject(TmDrafts);
      rig.api.respond('/bff/logout', () => {
        // The last keystroke before the clean-up: its save waits for the debounce.
        service.save(service.key(17, 'test.Center', 5), { name: 'Unsaved' });
        return Promise.resolve({});
      });
      void rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      // The page hides as it leaves, which writes whatever still waits.
      service.ɵflush();
      expect(drafts(rig)).toBe(0);
    });

    it('sends what every tab holds unsaved behind a timer before the session ends, and waits for it', async () => {
      const rig = await setUp();
      // The preference writes wait until the spec lets them land; the
      // page's own visit to Centers may add one of nav.recent meanwhile.
      const SAVED = { preferences: {}, preferencesTag: 'P2' };
      const saves: ((value: unknown) => void)[] = [];
      let held = true;
      rig.api.respond('users/me/preferences/set', () => (held ? new Promise((resolve) => saves.push(resolve)) : SAVED));
      rig.api.respond('/bff/logout', {});
      // A service's flush: its unsaved keys go out as a write of their own, once.
      let unsaved = true;
      TestBed.inject(TM_STATE_PARTS).preferencesFlush = () => unsaved && ((unsaved = false), void rig.api.write('users/me/preferences/set', { items: [] }));
      void rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'users/me/preferences/set'), 'the preferences went out');
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      expect(rig.api.calls().some((call) => call.route === '/bff/logout')).toBe(false);
      held = false;
      saves.forEach((save) => save(SAVED));
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left');
      const routes = rig.api.calls().map((call) => call.route);
      expect(routes.indexOf('users/me/preferences/set')).toBeLessThan(routes.indexOf('/bff/logout'));
      expect(rig.confirm.asked).toEqual([]);
    });

    it("sends its own unsaved preferences on another tab's drafts query, and answers that a save runs", async () => {
      const rig = await setUp();
      rig.api.respond('users/me/preferences/set', () => new Promise(() => undefined));
      TestBed.inject(TM_STATE_PARTS).preferencesFlush = () => void rig.api.write('users/me/preferences/set', { items: [] });
      rig.bus.receive({ type: 'drafts.query', replyTo: 'q3' });
      await tmSettleUntil(() => rig.bus.session().length > 0, 'the drafts query was answered');
      expect(rig.bus.session()).toEqual([{ type: 'drafts.reply', replyTo: 'q3', dirty: 0, busy: true }]);
    });

    it('carries the ended session on its messages', async () => {
      const rig = await setUp();
      rig.api.respond('/bff/logout', {});
      void rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left');
      expect(rig.bus.session().filter((message) => message.type.startsWith('session.'))).toEqual([
        { type: 'session.signing-out', sub: TM_TEST_SUB, sh: SH },
        { type: 'session.signed-out', sub: TM_TEST_SUB, sh: SH },
      ]);
    });

    it("sweeps the store, then the browser's stores with the drafts, then clears the boot record, and only then leaves", async () => {
      const rig = await setUp();
      rig.store.boot.patch({ sub: TM_TEST_SUB, lastTenantId: 17 });
      draft(rig, '17:test.Center:5');
      rig.api.respond('/bff/logout', {});
      const sweep = vi.spyOn(rig.store, 'sweep');
      let release = (): void => undefined;
      rig.cache.clearResult = new Promise<void>((resolve) => (release = resolve));
      void rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.cache.sweeps().length > 0, 'the clean-up swept the stores');
      // Held at the browser's stores: the store's own sweep ran first; the
      // draft is gone with the session storage, while the tab stays, the
      // other tabs are not told yet, and the boot record is still there.
      await tmSettle();
      expect(sessionSweeps(sweep)).toEqual([['session-ended']]);
      expect([rig.host.replaced, rig.bus.types().includes('session.signed-out'), rig.store.boot.read().sub, drafts(rig)]).toEqual([
        [],
        false,
        TM_TEST_SUB,
        0,
      ]);
      release();
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the signed-out page');
      expect(rig.host.replaced).toEqual(['/signed-out']);
      expect(rig.store.boot.read()).toMatchObject({ sub: null, lastTenantId: null });
      expect(drafts(rig)).toBe(0);
      expect(rig.bus.types().at(-1)).toBe('session.signed-out');
    });
  });

  describe('a session a sign-in replaced', () => {
    it("waits for the new session's cookie, of whichever user, and touches nothing", async () => {
      for (const sub of [TM_TEST_SUB, 'new-user']) {
        const rig = await setUp({ newSessionWaitMs: 60_000 });
        let settled = false;
        const renewed = rig.paths.ɵrenewed(SH).then(() => (settled = true));
        await new Promise((resolve) => setTimeout(resolve, 250));
        expect(settled).toBe(false);
        rig.host.cookieJar = tmProfileCookies(sub, 'en', NEW_SH);
        await renewed;
        expect(rig.paths.state()).toBe('active');
        expect([rig.host.cookieWrites, rig.host.reloads, rig.host.replaced, rig.bus.types()]).toEqual([[], 0, [], []]);
        TestBed.resetTestingModule();
      }
    });

    it('waits no longer than its time, and not at all for a session it cannot name', async () => {
      const rig = await setUp({ newSessionWaitMs: 300 });
      const from = performance.now();
      await rig.paths.ɵrenewed(undefined);
      expect(performance.now() - from).toBeLessThan(300);
      const again = performance.now();
      await rig.paths.ɵrenewed(SH);
      expect(performance.now() - again).toBeGreaterThanOrEqual(300);
    });

    it('waits longer than the server may take to answer the sign-in once it ended the old session', () => {
      // Two seconds for a realtime connection that stalls, and the answer's own way.
      expect(TestBed.inject(TmSessionPaths).ɵrenewalWaitMs).toBeGreaterThan(3_000);
    });
  });

  describe('re-checks', () => {
    it('runs the expiry path when the tab comes back from the back-forward cache without a session', async () => {
      const rig = await setUp();
      TestBed.inject(TmFakeSession).setCheck('missing');
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      expect(rig.paths.state()).toBe('expired');
      expect(sessionEvents(rig)).toEqual([{ name: 'tm.session.expired', props: { source: 'cookie' } }]);
    });

    it('leaves again at once, hidden, when the page comes back from the back-forward cache after it left', async () => {
      const rig = await setUp();
      rig.api.respond('/bff/logout', { redirectUrl: 'https://id.example/connect/endsession?id_token_hint=x' });
      void rig.paths.ɵsignOut();
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the tab left for the sign-out');
      const style = document.documentElement.style;
      expect(style.visibility).toBe('');
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      expect(style.visibility).toBe('hidden');
      style.removeProperty('visibility');
      expect(rig.host.replaced).toEqual(['https://id.example/connect/endsession?id_token_hint=x', '/signed-out']);

      // A tab that restarted for another user goes back to the root.
      TestBed.resetTestingModule();
      const other = await setUp();
      other.host.cookieJar = tmProfileCookies('new-user', 'en');
      other.flows.changedUser();
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      expect([style.visibility, other.host.replaced]).toEqual(['hidden', ['/', '/']]);
      style.removeProperty('visibility');
    });

    it('runs the changed-user path when the tab comes into view under another user', async () => {
      const rig = await setUp();
      TestBed.inject(TmFakeSession).setCheck('changed');
      document.dispatchEvent(new Event('visibilitychange'));
      await tmSettleUntil(() => rig.host.replaced.length > 0, 'the app restarted');
      expect(rig.host.replaced).toEqual(['/']);
      expect(rig.bus.session()).toEqual([{ type: 'session.changed', sub: TM_TEST_SUB }]);
    });

    it("re-checks the cookie when another tab's sign-out overlay lifts", async () => {
      const rig = await setUp();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      rig.bus.receive({ type: 'session.signing-out', sub: TM_TEST_SUB });
      await vi.advanceTimersByTimeAsync(0);
      // The other tab's sign-out went through, but its signed-out message never came.
      TestBed.inject(TmFakeSession).setCheck('missing');
      await vi.advanceTimersByTimeAsync(TM_SIGNING_OUT_LIFT_MS);
      expect(rig.paths.state()).toBe('expired');
      expect(sessionEvents(rig)).toEqual([{ name: 'tm.session.expired', props: { source: 'cookie' } }]);
    });
  });

  describe("over the browser's own stores", () => {
    // The one spec whose clean-up runs the real TmClientCache, over this
    // test page's CacheStorage, IndexedDB and web storage. Its stores carry
    // a "test-flows" marker; the sweep also takes any tm store an earlier
    // spec left, as a real session's end would. Its answers come in real
    // time, so the spec waits on the state the path produces.
    const NAME = 'tm-test-flows';
    const KEY = 'tm.test-flows';
    const DRAFT = `${tmDraftPrefix(TM_TEST_SUB)}test-flows`;

    /** Creates an empty IndexedDB database and closes the connection. */
    function createDatabase(name: string): Promise<void> {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      });
    }

    /** Deletes an IndexedDB database, settling however the delete ends. */
    function deleteDatabase(name: string): Promise<void> {
      return new Promise((resolve) => {
        const request = indexedDB.deleteDatabase(name);
        const settle = (): void => resolve();
        request.onsuccess = settle;
        request.onerror = settle;
        request.onblocked = settle;
      });
    }

    afterEach(async () => {
      await caches.delete(NAME);
      await deleteDatabase(NAME);
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(KEY);
      sessionStorage.removeItem(DRAFT);
      sessionStorage.removeItem(TM_SESSION_END_KEY);
    });

    it("takes the expired user's stores off the browser, keeping the drafts and the kept session end", async () => {
      const rig = await setUp({ providers: [{ provide: TmClientCache, useClass: TmClientCache }] });
      await caches.open(NAME);
      await createDatabase(NAME);
      localStorage.setItem(KEY, 'value');
      sessionStorage.setItem(KEY, 'value');
      sessionStorage.setItem(DRAFT, '{"v":1}');
      sessionStorage.setItem(TM_SESSION_END_KEY, '{"event":"changed-user"}');

      rig.paths.expired('401');
      await tmSettleUntil(() => rig.bus.types().includes('session.expired'), 'the other tabs were told of the expiry');

      expect(await caches.has(NAME)).toBe(false);
      expect((await indexedDB.databases()).map((database) => database.name)).not.toContain(NAME);
      expect([localStorage.getItem(KEY), sessionStorage.getItem(KEY), sessionStorage.getItem(DRAFT)]).toEqual([null, null, '{"v":1}']);
      expect(sessionStorage.getItem(TM_SESSION_END_KEY)).toBe('{"event":"changed-user"}');
      // The real cache ran, not the testing providers' fake.
      expect(rig.cache.sweeps()).toEqual([]);
    });
  });
});
