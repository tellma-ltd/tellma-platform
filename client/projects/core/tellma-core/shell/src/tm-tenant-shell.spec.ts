// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { RouterTestingHarness } from '@angular/router/testing';
import { type TmLaunchDocs, TM_RESERVED_SHORTCUTS, TmApiError, TmShellMain, TmShortcuts, tmFeature } from '@tellma/core';
import { TmFakeSession, TmTenantShellHarness, tmTestShellSlot, tmWarmTenant } from '@tellma/core-testing';
import { TM_BLOB_FETCHER, type TmBlobFetcher, type TmBlobFetchResult } from '@tellma/core-ui/blob-fetcher';
import { tmAvatarTone } from '@tellma/core-ui/initials';
import { TmToasts } from '@tellma/core-ui/toast';
import type {} from '@vitest/browser-playwright';
import { cdp, page, userEvent } from 'vitest/browser';

import {
  TM_COLD_SYNC,
  TM_T17,
  TM_T17_DOCS,
  tmAppRig,
  tmNavigate,
  tmRouteTestFeature,
  tmSettle,
  tmSettleUntil,
  tmTestMembership,
  type TmAppRig,
  type TmAppRigOptions,
} from '../../src/routes/tm-app.testing.util';
import { tmPressAt } from '../../src/routes/tm-press.testing.util';
import { TM_HISTORY_HOST } from './app-bar/tm-installed-mode';
import { TM_SHELL_PANELS_LOAD } from './app-bar/tm-shell-overlays';
import { TM_SHELL_BRAND_RATIOS } from './frame/tm-shell-frame';
import { TmLauncher } from './launcher/tm-launcher';
import { TM_SHELL_ERROR_VIEWS } from './tm-shell-errors';

// The tenant shell in a whole test app, through its harness: each of its
// states (warm, a cold sync pending with the session button anchored at the
// inline end through the synced names, failed, client-outdated, a tenant that is gone
// or unavailable, a replaced main), the app bar's names, avatar tone,
// markers with their popovers, slots, reserved boxes, session button keys
// and installed-mode history (through the Navigation API or the router, a
// replace keeping Forward), the wordmark's and the mark's boxes before their
// files load, Menu's keyboard focus ring below sm (in forced colors too),
// the bell's full-height hover, Mod+/, the overlays' chunk landing with nothing
// in the bar moving, presses made before it lands and while it lands, the
// chunk failing to load, and a tenant switch,
// which closes the shell's overlays and clears the launcher's text. The
// overlays and the history buttons live in lazily loaded chunks, so each
// wait is on the state it produces.

/** What replaces the route host in the replaced state. */
@Component({
  selector: 'tm-test-tenant-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="tm-test-tenant-state">Unavailable: {{ reason() }}</p>`,
})
class TmTestTenantState {
  /** Why the tenant is unavailable. */
  readonly reason = input('');
}

/** A history move's result whose promises reject, as a move with no entry that way does. */
function refusedMove(): NavigationResult {
  const refused = (): Promise<never> => Promise.reject(new DOMException('No entry', 'InvalidStateError'));
  return { committed: refused(), finished: refused() } as NavigationResult;
}

/** The Navigation API, answering from fields a test sets. */
class TmFakeNavigation extends EventTarget {
  /** Whether Back has an entry. */
  canGoBack = false;
  /** Whether Forward has an entry. */
  canGoForward = false;
  /** The moves asked for. */
  readonly moves: string[] = [];

  /** Asks for a move back. */
  back(): NavigationResult {
    this.moves.push('back');
    return refusedMove();
  }

  /** Asks for a move forward. */
  forward(): NavigationResult {
    this.moves.push('forward');
    return refusedMove();
  }

  /** Changes the entry, as a navigation does. */
  enter(canGoBack: boolean, canGoForward: boolean): void {
    this.canGoBack = canGoBack;
    this.canGoForward = canGoForward;
    this.dispatchEvent(new Event('currententrychange'));
  }
}

/** A display-mode query a test switches. */
class TmFakeDisplayMode extends EventTarget {
  /** Whether the mode matches. */
  matches: boolean;

  /** Creates the query in a mode. */
  constructor(matches: boolean) {
    super();
    this.matches = matches;
  }

  /** Switches the mode, as installing the app or opening it in a tab does. */
  set(matches: boolean): void {
    this.matches = matches;
    this.dispatchEvent(new Event('change'));
  }
}

/** Presses a key combination on the page. */
function press(init: KeyboardEventInit, target: EventTarget = document.body): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
}

/** The default theme's values that the app bar's focus and hover read: the test app has no global theme. */
const BAR_THEME = {
  '--ink-900': '#001722',
  '--white': '#fefefe',
  '--accent': '#4ca0b6',
  '--teal-400': '#4ca0b6',
  '--focus-ring-color': '#3e899d',
  '--focus-ring-width': '2px',
  '--focus-ring-offset': '2px',
  '--focus-ring-halo-width': '3px',
  '--border-width': '1px',
  '--field-radius': '6px',
  '--radius-md': '6px',
  '--tm-app-bar-height': '40px',
  'block-size': '40px',
};

/** A computed colour's channels, alpha last. */
function channels(color: string): readonly [number, number, number, number] {
  const probe = document.createElement('canvas').getContext('2d')!;
  // The canvas reads every CSS colour syntax a computed style returns and
  // gives its sRGB bytes back.
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a! / 255];
}

/** The WCAG 2 contrast ratio of a colour, composited over an opaque background, against that background. */
function contrastOn(color: string, background: string): number {
  const [br, bg, bb] = channels(background);
  const [r, g, b, alpha] = channels(color);
  const over = [r * alpha + br * (1 - alpha), g * alpha + bg * (1 - alpha), b * alpha + bb * (1 - alpha)];
  const luminance = ([red, green, blue]: readonly number[]): number => {
    const linear = (value: number): number => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(red!) + 0.7152 * linear(green!) + 0.0722 * linear(blue!);
  };
  const [light, dark] = [luminance(over), luminance([br, bg, bb])].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/** Tenant 17's documents with other facts. */
function docsWith(tenant: Partial<TmLaunchDocs['tenant']>): TmLaunchDocs {
  return { ...TM_T17_DOCS, tenant: { ...TM_T17_DOCS.tenant, ...tenant } };
}

describe('the tenant shell', () => {
  let rig: TmAppRig;
  let router: RouterTestingHarness;

  afterEach(() => TestBed.resetTestingModule());

  /** Starts the app. */
  async function start(options: TmAppRigOptions = {}): Promise<void> {
    rig = await tmAppRig(options);
  }

  /** Opens a tenant URL and waits for the shell's app bar. */
  async function open(url = '/17'): Promise<TmTenantShellHarness> {
    router = await tmNavigate(url);
    await tmSettleUntil(() => document.querySelector('tm-tenant-shell tm-app-bar') !== null, 'the tenant shell renders');
    return TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmTenantShellHarness);
  }

  /** The routes the API was called on. */
  const routes = (): string[] => rig.api.calls().map((call) => call.route);

  describe('warm', () => {
    it('renders the app bar complete from the documents, with no request before its first frame', async () => {
      await start();
      // Records the calls made when the bar first shows the tenant's name.
      let calls: string[] | null = null;
      const observer = new MutationObserver(() => {
        if (calls === null && document.querySelector('tm-app-bar .tm-app-bar__tenant') !== null) {
          calls = routes();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      const shell = await open();
      observer.disconnect();
      expect(calls).toEqual([]);
      expect(await shell.getMain()).toBe('page');
      expect(await shell.getTenantName()).toBe('Acme');
      expect(await shell.getUserName()).toBe('Farah');
      expect(await shell.getAccountName()).toBe('Account: Farah, Acme');
      expect(await shell.getHomeHref()).toBe('/17');
      expect(await shell.getMarkers()).toEqual([]);
      expect(await shell.getAvatarTone()).toBe(tmAvatarTone('core.User:42'));
    });

    it("places the bell's and the tray's 30 px buttons and reserves help's and the assistant's boxes", async () => {
      await start();
      const shell = await open();
      expect(await shell.getReservedSlots()).toEqual(['help', 'assistant']);
      const bell = document.querySelector<HTMLElement>('tm-app-bar [data-tm-slot="bell"] button')!;
      const tray = document.querySelector<HTMLElement>('tm-app-bar [data-tm-slot="tray"] button')!;
      expect([bell.offsetWidth, bell.offsetHeight, tray.offsetWidth, tray.offsetHeight]).toEqual([30, 30, 30, 30]);
      const [help, assistant] = Array.from(document.querySelectorAll<HTMLElement>('tm-app-bar span[data-tm-slot]'));
      expect([help.offsetWidth, assistant.offsetWidth]).toEqual([0, 0]);
    });
  });

  describe('cold', () => {
    it("shows the profile's name and a skeleton for the tenant's while the sync runs, then the documents' names", async () => {
      await start({ cold: true });
      let answer: (value: unknown) => void = () => undefined;
      rig.api.respond('client/sync', () => new Promise((resolve) => (answer = resolve)));
      const shell = await open();
      expect(await shell.getUserName()).toBe(TestBed.inject(TmFakeSession).profile()?.name);
      expect(await shell.isTenantNameLoading()).toBe(true);
      expect(await shell.getTenantName()).toBeNull();
      expect(await shell.getAccountName()).toBe(`Account: ${TestBed.inject(TmFakeSession).profile()?.name}`);
      expect(await shell.getMarkers()).toEqual([]);
      expect(await shell.getAvatarTone()).toBeNull();
      expect(await shell.getMain()).toBe('page');
      // The pinned bar's row holds three chip skeletons until the pins land.
      expect(document.querySelectorAll('tm-pinned-bar tm-skeleton').length).toBe(3);
      answer(TM_COLD_SYNC);
      await tmSettleUntil(() => document.querySelector('tm-app-bar .tm-app-bar__tenant') !== null, 'the tenant name renders');
      expect(await shell.getTenantName()).toBe('Acme');
      expect(await shell.getUserName()).toBe('Farah');
      expect(document.querySelectorAll('tm-pinned-bar tm-skeleton').length).toBe(0);
    });

    // The widths at which the session button shows names: the tenant's
    // alone (sm to md) and the user's with the tenant's (from lg).
    for (const width of [800, 1100]) {
      for (const dir of ['ltr', 'rtl'] as const) {
        it(`fits the session names while keeping the button at the inline end (${width} px, ${dir})`, async () => {
          const viewport = [window.innerWidth, window.innerHeight] as const;
          await page.viewport(width, 900);
          // The tokens the button's geometry reads, at the default theme's
          // values: the test app loads no theme, and an unsized avatar would
          // take its initials' width.
          const root = document.documentElement.style;
          const tokens = { '--avatar-size-sm': '24px', '--space-1': '4px', '--space-2': '8px' };
          for (const [name, value] of Object.entries(tokens)) {
            root.setProperty(name, value);
          }
          try {
            await start({ cold: true });
            let answer: (value: unknown) => void = () => undefined;
            rig.api.respond('client/sync', () => new Promise((resolve) => (answer = resolve)));
            await open();
            // The bar's own direction, which the language's would set on the document.
            document.querySelector('tm-app-bar')!.setAttribute('dir', dir);
            await tmSettle();
            const button = document.querySelector<HTMLElement>('.tm-app-bar__session')!;
            const end = (): number => {
              const { left, right } = button.getBoundingClientRect();
              return dir === 'rtl' ? left : right;
            };
            // The cold names: the profile's user name and the tenant's skeleton.
            expect(button.querySelector('.tm-app-bar__tenant-skeleton')).not.toBeNull();
            const coldEnd = end();
            const coldWidth = button.getBoundingClientRect().width;
            answer(TM_COLD_SYNC);
            await tmSettleUntil(
              () => button.querySelector('.tm-app-bar__tenant') !== null,
              'the tenant name renders',
            );
            await tmSettle();
            expect(end()).toEqual(coldEnd);
            // Short synced names release the placeholder's space instead of
            // leaving an empty fixed-width tail at the end of the app bar.
            expect(button.getBoundingClientRect().width).toBeLessThan(coldWidth);
            expect(button.getBoundingClientRect().width).toBeLessThanOrEqual(260);
          } finally {
            for (const name of Object.keys(tokens)) {
              root.removeProperty(name);
            }
            await page.viewport(...viewport);
          }
        });
      }
    }

    it('shows the error state of a failed sync with Retry, which runs the sync again', async () => {
      await start({ cold: true });
      rig.api.respond('client/sync', () => {
        throw new TmApiError({ kind: 'server', status: 500 });
      });
      const shell = await open();
      await tmSettleUntil(() => document.querySelector('tm-tenant-shell main tm-error-state') !== null, 'the error state renders');
      expect(await shell.getMain()).toBe('error');
      expect(await shell.isTenantNameLoading()).toBe(true);
      // A failed sync leaves the pinned bar's row empty.
      expect(document.querySelector('tm-pinned-bar nav')?.children.length).toBe(0);
      rig.api.respond('client/sync', TM_COLD_SYNC);
      await shell.clickErrorAction('Try again');
      await tmSettleUntil(() => document.querySelector('tm-tenant-shell main tm-error-state') === null, 'the error state ends');
      expect(await shell.getMain()).toBe('page');
      expect(await shell.getTenantName()).toBe('Acme');
    });

    it("shows the client-outdated view's error state for a sync the server refused as outdated", async () => {
      await start({ cold: true });
      rig.api.respond('client/sync', () => {
        throw new TmApiError({ kind: 'client-outdated', status: 412, code: 'client-outdated' });
      });
      const shell = await open();
      await tmSettleUntil(() => document.querySelector('tm-tenant-shell main tm-error-state') !== null, 'the error state renders');
      expect(await shell.getMain()).toBe('error');
      expect(await shell.getError()).toContain('Reload');
    });

    it('says the sync failed, with Try again, when the error views cannot load', async () => {
      const missing = new TypeError('Failed to fetch dynamically imported module');
      await start({ cold: true, providers: [{ provide: TM_SHELL_ERROR_VIEWS, useValue: () => Promise.reject(missing) }] });
      rig.api.respond('client/sync', () => {
        throw new TmApiError({ kind: 'offline' });
      });
      const shell = await open();
      await tmSettleUntil(() => document.querySelector('.tm-tenant-shell__failed') !== null, 'the failure line renders');
      expect(await shell.getError()).toBe("Couldn't load this tenant. Try again");
      expect(rig.telemetry.errors()).toEqual([missing]);
      rig.api.respond('client/sync', TM_COLD_SYNC);
      await shell.clickErrorAction('Try again');
      await tmSettleUntil(() => document.querySelector('.tm-tenant-shell__failed') === null, 'the failure line ends');
      expect(await shell.getMain()).toBe('page');
    });

    it('says the sync failed, with Try again in place of the route host, for a failure that is not an API error', async () => {
      await start({ cold: true });
      const failure = new TypeError('Failed to fetch');
      rig.api.respond('client/sync', () => Promise.reject(failure));
      const shell = await open();
      await tmSettleUntil(() => document.querySelector('.tm-tenant-shell__failed') !== null, 'the failure line renders');
      expect(await shell.getMain()).toBe('error');
      expect(await shell.getError()).toBe("Couldn't load this tenant. Try again");
      expect(document.querySelector('tm-tenant-shell main router-outlet')).toBeNull();
      expect(document.querySelector('tm-tenant-shell main tm-error-state')).toBeNull();
      expect(rig.telemetry.errors()).toEqual([failure]);
      rig.api.respond('client/sync', TM_COLD_SYNC);
      await shell.clickErrorAction('Try again');
      await tmSettleUntil(() => document.querySelector('.tm-tenant-shell__failed') === null, 'the failure line ends');
      expect(await shell.getMain()).toBe('page');
      expect(await shell.getTenantName()).toBe('Acme');
    });

    it('leaves a tenant that is gone to the error presenter, which opens the picker with its notice', async () => {
      await start({ cold: true });
      rig.api.respond('client/sync', () => {
        throw new TmApiError({ kind: 'tenant-not-found', status: 404, code: 'tenant-not-found' });
      });
      router = await tmNavigate('/17');
      await tmSettleUntil(() => rig.router.url.startsWith('/tenants'), 'the picker opens');
      expect(document.querySelector('.tm-tenant-shell__error')).toBeNull();
    });

    it("leaves an unavailable tenant to the error presenter, whose tenant-state page replaces the route host", async () => {
      await start({ cold: true });
      rig.api.respond('client/sync', () => {
        throw new TmApiError({ kind: 'tenant-unavailable', status: 403, code: 'tenant-suspended' });
      });
      const shell = await open();
      await tmSettleUntil(() => document.querySelector('tm-tenant-shell main tm-error-state') !== null, 'the tenant-state page renders');
      expect(await shell.getMain()).toBe('replaced');
      expect(await shell.getError()).toBeNull();
    });
  });

  it('shows what replaces the route host in main, under the same app bar', async () => {
    await start();
    const shell = await open();
    TestBed.inject(TmShellMain).replace(TmTestTenantState, { reason: 'suspended' });
    await tmSettleUntil(() => document.querySelector('.tm-test-tenant-state') !== null, 'the replacement renders');
    expect(await shell.getMain()).toBe('replaced');
    expect(document.querySelector('tm-tenant-shell main .tm-test-tenant-state')?.textContent).toBe('Unavailable: suspended');
    expect(await shell.getTenantName()).toBe('Acme');
  });

  describe('markers', () => {
    it('shows none for a live, active tenant, and the sandbox and the state for the others, in the account name too', async () => {
      await start({ docs: docsWith({ category: 'Sandbox', liveTenantId: 2, state: 'ReadOnly' }) });
      const shell = await open();
      expect(await shell.getMarkers()).toEqual(['Sandbox', 'Read-only']);
      expect(await shell.getAccountName()).toBe('Account: Farah, Acme, sandbox, read-only');
    });

    it('names maintenance for a frozen tenant', async () => {
      await start({ docs: docsWith({ state: 'Frozen' }) });
      const shell = await open();
      expect(await shell.getMarkers()).toEqual(['Maintenance']);
      expect(await shell.getAccountName()).toBe('Account: Farah, Acme, under maintenance');
      const popover = await shell.openMarker('Maintenance');
      expect(await popover.getText()).toBe('Acme is under maintenance. You can view data but not change it until it ends.');
    });

    it("opens the sandbox's popover with a link to its live tenant while the user's list holds it", async () => {
      await start({
        docs: docsWith({ category: 'Sandbox', liveTenantId: 2 }),
        tenants: [tmTestMembership(17, { name1: 'Acme Training', category: 'Sandbox', liveTenantId: 2 }), tmTestMembership(2, { name1: 'Acme' })],
      });
      const shell = await open();
      const popover = await shell.openMarker('Sandbox');
      expect(await popover.getAriaLabel()).toBe('Sandbox');
      const link = document.querySelector('.tm-session-panels__link');
      expect(document.querySelector('.tm-session-panels__message')?.textContent).toBe("You're in a sandbox. Changes here don't affect live data.");
      expect([link?.textContent, link?.getAttribute('href')]).toEqual(['Open Acme', '/2']);
    });

    it("leaves the live tenant's link out while the user's list lacks it", async () => {
      await start({ docs: docsWith({ category: 'Sandbox', liveTenantId: 2 }), tenants: [] });
      const shell = await open();
      const popover = await shell.openMarker('Sandbox');
      expect(await popover.getText()).toBe("You're in a sandbox. Changes here don't affect live data.");
    });
  });

  describe('slots', () => {
    it("draws each slot's button with its count in its name, and opens its panel", async () => {
      const pending = signal<number | null>(3);
      const feature = tmFeature({ ...tmRouteTestFeature(), appBar: [tmTestShellSlot('acme-approvals', { labelKey: 'Acme_Approvals', count: pending })] });
      await start({ features: [feature], strings: { en: { Acme_Approvals: 'Approvals' } } });
      const shell = await open();
      expect(await shell.getSlots()).toEqual([{ id: 'acme-approvals', name: 'Approvals, 3' }]);
      pending.set(0);
      await tmSettle();
      expect(await shell.getSlots()).toEqual([{ id: 'acme-approvals', name: 'Approvals' }]);
      await shell.clickSlot('acme-approvals');
      await tmSettleUntil(() => document.querySelector('.tm-test-shell-slot-panel') !== null, 'the panel renders');
    });
  });

  describe('the session button', () => {
    it('opens the menu on its first row with ArrowDown and on its last with ArrowUp', async () => {
      await start();
      await open();
      const button = document.querySelector<HTMLButtonElement>('.tm-app-bar__session')!;
      button.focus();
      press({ key: 'ArrowDown' }, button);
      await tmSettleUntil(() => document.activeElement?.closest('.tm-session-menu') != null, 'the menu takes focus');
      expect(document.activeElement?.textContent).toContain('Acme');
      press({ key: 'Escape' }, document.activeElement!);
      await tmSettleUntil(() => document.activeElement === button, 'focus returns');
      press({ key: 'ArrowUp' }, button);
      await tmSettleUntil(() => document.activeElement?.closest('.tm-session-menu') != null, 'the menu takes focus');
      expect(document.activeElement?.textContent).toContain('Sign out');
    });

    it("moves nothing in the app bar when the overlays' chunk lands", async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      await start({ providers: [{ provide: TM_SHELL_PANELS_LOAD, useValue: () => gate.then(() => import('./session/tm-session-panels')) }] });
      await open();
      const button = document.querySelector<HTMLButtonElement>('.tm-app-bar__session')!;
      // Every box the bar lays out, and the session button's face, which the
      // chunk's avatar replaces; the chunk's own host lays out nothing.
      const boxes = (): string[] =>
        [...document.querySelectorAll('tm-app-bar > *, .tm-app-bar__face, tm-session-avatar tm-avatar')]
          .filter((element) => !element.matches('tm-session-panels') && element.getClientRects().length > 0)
          .map((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            const name = element.matches('.tm-app-bar__face, tm-avatar') ? 'face' : element.className;
            return `${name} ${x} ${y} ${width} ${height}`;
          });
      // The wordmark's box follows its image, which loads in its own time,
      // not with the chunk: the boxes are taken once it has loaded or failed.
      await document
        .querySelector<HTMLImageElement>('.tm-app-bar__wordmark img')
        ?.decode()
        .catch(() => undefined);
      const before = boxes();
      release();
      await tmSettleUntil(() => button.querySelector('tm-session-avatar') !== null, 'the chunk lands');
      await tmSettle();
      expect(boxes()).toEqual(before);
    });

    it("lets two presses made before the overlays' chunk lands cancel out", async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      await start({ providers: [{ provide: TM_SHELL_PANELS_LOAD, useValue: () => gate.then(() => import('./session/tm-session-panels')) }] });
      await open();
      const button = document.querySelector<HTMLButtonElement>('.tm-app-bar__session')!;
      button.click();
      button.click();
      release();
      await tmSettleUntil(() => button.querySelector('tm-session-avatar') !== null, 'the chunk lands');
      await tmSettle();
      expect(document.querySelector('.tm-menu__panel.tm-session-menu')).toBeNull();
      expect(button.getAttribute('aria-expanded')).toBe('false');
    });

    it("opens the menu once the overlays' chunk lands after three presses, two of which cancel out", async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      await start({ providers: [{ provide: TM_SHELL_PANELS_LOAD, useValue: () => gate.then(() => import('./session/tm-session-panels')) }] });
      await open();
      const button = document.querySelector<HTMLButtonElement>('.tm-app-bar__session')!;
      button.click();
      button.click();
      button.click();
      release();
      await tmSettleUntil(() => document.querySelector('.tm-menu__panel.tm-session-menu') !== null, 'the menu opens');
      await tmSettle();
      expect(document.querySelector('.tm-menu__panel.tm-session-menu')).not.toBeNull();
      expect(button.getAttribute('aria-expanded')).toBe('true');
    });

    // The browser makes a click of a press only when what was pressed is still
    // in the page at the release, and the button's contents are replaced soon
    // after the page renders: its face by the chunk's avatar, the avatar's
    // initials by the photo, and a cold launch's skeleton by the tenant's name.
    describe('a press during which its contents are replaced', () => {
      let viewport: readonly [number, number];

      beforeEach(async () => {
        viewport = [window.innerWidth, window.innerHeight];
        // Wide enough for the button to show its names.
        await page.viewport(1100, 900);
        // The test app has no theme, and a skeleton's bar has no height of its own.
        document.documentElement.style.setProperty('--skeleton-bar-height', '8px');
      });

      afterEach(async () => {
        // The pointer leaves the button, or it would hover the next test's.
        await userEvent.unhover(document.body);
        document.documentElement.style.removeProperty('--skeleton-bar-height');
        await page.viewport(...viewport);
      });

      /** Presses a part of the session button, replaces it, and releases: the menu opens. */
      async function pressWhile(part: string, replace: () => void, replacement: string): Promise<void> {
        const button = document.querySelector<HTMLButtonElement>('.tm-app-bar__session')!;
        const lift = await tmPressAt(button.querySelector(part)!, 'mouse');
        replace();
        await tmSettleUntil(() => button.querySelector(part) === null && button.querySelector(replacement) !== null, `${replacement} replaces ${part}`);
        await lift();
        await tmSettleUntil(() => document.querySelector('.tm-menu__panel.tm-session-menu') !== null, 'the menu opens');
        expect(button.getAttribute('aria-expanded')).toBe('true');
      }

      it("opens the menu once the chunk's avatar replaces the initials", async () => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => (release = resolve));
        await start({ providers: [{ provide: TM_SHELL_PANELS_LOAD, useValue: () => gate.then(() => import('./session/tm-session-panels')) }] });
        await open();
        await pressWhile('.tm-app-bar__face', release, 'tm-session-avatar');
      });

      it("opens the menu once the photo replaces the avatar's initials", async () => {
        let answer: ((result: TmBlobFetchResult) => void) | null = null;
        const fetcher: TmBlobFetcher = () => new Promise((resolve) => (answer = resolve));
        await start({
          docs: { ...TM_T17_DOCS, me: { ...TM_T17_DOCS.me, user: { ...TM_T17_DOCS.me.user, imageId: 7 } } },
          providers: [{ provide: TM_BLOB_FETCHER, useValue: fetcher }],
        });
        await open();
        await tmSettleUntil(() => answer !== null, 'the photo is asked for');
        const blob = await new Promise<Blob | null>((resolve) => document.createElement('canvas').toBlob(resolve));
        await pressWhile('.tm-avatar__face', () => answer!({ status: 200, blob, etag: null }), '.tm-avatar__image img');
      });

      it("opens the menu once the tenant's name replaces its skeleton", async () => {
        await start({ cold: true });
        let answer: (value: unknown) => void = () => undefined;
        rig.api.respond('client/sync', () => new Promise((resolve) => (answer = resolve)));
        await open();
        await pressWhile('.tm-app-bar__tenant-skeleton', () => answer(TM_COLD_SYNC), '.tm-app-bar__tenant');
      });
    });

    it("opens the menu on the gesture after the overlays' chunk failed to load", async () => {
      let failing = true;
      const missing = new TypeError('Failed to fetch dynamically imported module');
      await start({
        providers: [{ provide: TM_SHELL_PANELS_LOAD, useValue: () => (failing ? Promise.reject(missing) : import('./session/tm-session-panels')) }],
      });
      const shell = await open();
      // The idle load fails first; a press loads again, fails the same way and opens nothing.
      await tmSettleUntil(() => rig.telemetry.errors().length > 0, 'the idle load fails');
      document.querySelector<HTMLButtonElement>('.tm-app-bar__session')!.click();
      await tmSettleUntil(() => rig.telemetry.errors().length > 1, 'the press loads again and fails');
      expect(document.querySelector('.tm-session-menu')).toBeNull();
      expect(rig.telemetry.errors()).toEqual([missing, missing]);
      failing = false;
      const menu = await shell.openSessionMenu();
      expect(await menu.getItemLabels()).toContain('Sign out');
    });
  });

  describe('the wordmark', () => {
    // The unit runner serves no brand file, so the image may be loading or failed: each box comes from its file's ratio alone.
    for (const [width, box] of [
      [1000, [(14 * 736) / 208, 14]],
      [576, [(14 * 736) / 208, 14]],
      [575, [18 * 1.5, 18]],
    ] as const) {
      it(`has its file's box whether or not the file has loaded (${width} px)`, async () => {
        const viewport = [window.innerWidth, window.innerHeight] as const;
        await page.viewport(width, 900);
        try {
          await start({ providers: [{ provide: TM_SHELL_BRAND_RATIOS, useValue: { 'wordmark-on-dark': 736 / 208, 'mark-on-dark': 1.5 } }] });
          await open();
          const image = document.querySelector<HTMLImageElement>('.tm-app-bar__wordmark img')!;
          const { width: inline, height: block } = image.getBoundingClientRect();
          expect(inline).toBeCloseTo(box[0], 1);
          expect(block).toBe(box[1]);
          // Both insets belong to the wordmark link's symmetric clickable area.
          const link = document.querySelector<HTMLElement>('.tm-app-bar__wordmark')!;
          const style = getComputedStyle(link);
          const insets = (Number.parseFloat(style.paddingInlineStart) || 0) + (Number.parseFloat(style.paddingInlineEnd) || 0);
          expect(link.getBoundingClientRect().width).toBeCloseTo(box[0] + insets, 1);
        } finally {
          await page.viewport(...viewport);
        }
      });
    }
  });

  describe('the app bar hit areas', () => {
    for (const width of [375, 700, 1200]) {
      for (const dir of ['ltr', 'rtl'] as const) {
        it(`targets the full row height and both page edges (${width} px, ${dir})`, async () => {
          const viewport = [window.innerWidth, window.innerHeight] as const;
          await page.viewport(width, 900);
          try {
            await start({ docs: docsWith({ category: 'Sandbox' }), providers: [{ provide: TM_HISTORY_HOST, useValue: { installed: null, standalone: true, navigation: null } }] });
            await open();
            await tmSettleUntil(() => document.querySelector('tm-shell-history button') !== null, 'the history controls render');
            const bar = document.querySelector<HTMLElement>('tm-app-bar')!;
            bar.setAttribute('dir', dir);
            // The test app has no global theme: supply the geometry used by the hit areas.
            const tokens = {
              '--space-1': '4px', '--space-2': '8px', '--space-3': '12px', '--space-4': '16px',
              '--border-width': '1px', '--field-padding-xsm': '10px', '--field-radius': '6px',
              '--avatar-size-sm': '24px', '--tm-app-bar-height': '40px', 'block-size': '40px',
              '--warning-border': 'gray',
            };
            for (const [name, value] of Object.entries(tokens)) {
              bar.style.setProperty(name, value);
            }
            await tmSettle();
            const row = bar.getBoundingClientRect();
            // Hit-test the real browser target above and below each visible button's visual box.
            for (const button of bar.querySelectorAll<HTMLButtonElement>('button')) {
              if (button.getClientRects().length === 0) continue;
              const box = button.getBoundingClientRect();
              for (const y of [row.top + 1, row.bottom - 1]) {
                expect(document.elementFromPoint(box.left + box.width / 2, y)?.closest('button'), button.className).toBe(button);
              }
            }
            const wordmark = bar.querySelector('.tm-app-bar__wordmark')!;
            const session = bar.querySelector('.tm-app-bar__session')!;
            for (const control of [wordmark, session]) {
              const style = getComputedStyle(control);
              expect(style.paddingInlineStart).toBe(style.paddingInlineEnd);
            }
            const inlineStart = dir === 'rtl' ? row.right - 1 : row.left + 1;
            const inlineEnd = dir === 'rtl' ? row.left + 1 : row.right - 1;
            expect(document.elementFromPoint(inlineStart, row.top + 1)?.closest('a')).toBe(wordmark);
            expect(document.elementFromPoint(inlineEnd, row.bottom - 1)?.closest('button')).toBe(session);
          } finally {
            await page.viewport(...viewport);
          }
        });
      }
    }
  });

  describe("the app bar's focus and hover", () => {
    /** Opens the shell at a width, with the default theme's values on the bar. */
    async function themedBar(width: number): Promise<HTMLElement> {
      const viewport = [window.innerWidth, window.innerHeight] as const;
      await page.viewport(width, 900);
      onTestFinished(() => page.viewport(...viewport));
      await start();
      await open();
      const bar = document.querySelector<HTMLElement>('tm-app-bar')!;
      for (const [name, value] of Object.entries(BAR_THEME)) {
        bar.style.setProperty(name, value);
      }
      await tmSettle();
      return bar;
    }

    for (const forced of [false, true]) {
      it(`rings Menu at 3:1 against the bar when the keyboard focuses it below sm${forced ? ', in forced colors' : ''}`, async () => {
        const bar = await themedBar(375);
        if (forced) {
          await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
          onTestFinished(async () => {
            await cdp().send('Emulation.setEmulatedMedia', { features: [] });
          });
          expect(matchMedia('(forced-colors: active)').matches).toBe(true);
        }
        bar.querySelector<HTMLElement>('.tm-app-bar__wordmark')!.focus();
        await userEvent.keyboard('{Tab}');
        const menu = bar.querySelector<HTMLElement>('.tm-app-bar__menu')!;
        expect(document.activeElement).toBe(menu);
        expect(menu.matches(':focus-visible')).toBe(true);
        // The ring is Menu's own or its group's, at 3:1 against the bar: the outer shadow of the token ring,
        // or, in forced colors, where shadows are removed, the solid outline of the ring's width beneath it.
        const background = getComputedStyle(bar).backgroundColor;
        const styles = [menu, menu.closest<HTMLElement>('.tm-app-bar__group')!].map((element) => getComputedStyle(element));
        const outlines = styles
          .filter((style) => style.outlineStyle === 'solid' && Number.parseFloat(style.outlineWidth) >= 2)
          .map((style) => style.outlineColor);
        const shadows = styles.flatMap((style) => style.boxShadow.match(/rgba?\([^)]*\)/g)?.slice(-1) ?? []);
        const rings = [...outlines, ...shadows].map((color) => contrastOn(color, background));
        expect(Math.max(0, ...rings)).toBeGreaterThanOrEqual(3);
      });
    }

    it("paints the bell's hover on its full-height surface", async () => {
      const bar = await themedBar(1200);
      const bell = bar.querySelector<HTMLElement>('[data-tm-slot="bell"] button')!;
      const surface = (): CSSStyleDeclaration => getComputedStyle(bell, '::before');
      expect(channels(surface().backgroundColor)[3]).toBe(0);
      // A real pointer over the button, through the browser's input pipeline.
      const pointer = page.elementLocator(bell);
      await pointer.hover();
      onTestFinished(() => pointer.unhover());
      expect(Number.parseFloat(surface().height)).toBe(bar.getBoundingClientRect().height);
      expect(channels(surface().backgroundColor)[3]).toBeGreaterThan(0);
      // The 30 px button itself stays the visual box the badges anchor to.
      expect(bell.offsetHeight).toBe(30);
    });
  });

  it('opens the Shortcuts dialog on Mod+/, listing the shortcuts active when it opens', async () => {
    await start();
    await open();
    press({ key: '/', code: 'Slash', ctrlKey: true });
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-shortcuts-dialog section') !== null, 'the shortcuts render');
    const general = document.querySelector('tm-shortcuts-dialog section');
    expect(general?.querySelector('h3')?.textContent?.trim()).toBe('General');
    const labels = Array.from(general?.querySelectorAll('tbody tr td:first-child') ?? []).map((cell) => cell.textContent?.trim());
    expect(labels).toContain('Keyboard shortcuts');
    expect(labels).toContain('Go to the latest message');
  });

  describe("the toasts' key", () => {
    /** Presses Alt+Shift+J on a target, and says whether a shortcut took it. */
    const pressToasts = (target: EventTarget): boolean => {
      const event = new KeyboardEvent('keydown', { key: 'J', code: 'KeyJ', altKey: true, shiftKey: true, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it("registers every platform shortcut the shell owns, with its reserved keys, the toasts' from fields and over modals", async () => {
      await start();
      await open();
      const active = TestBed.inject(TmShortcuts).active();
      for (const reserved of TM_RESERVED_SHORTCUTS.filter((entry) => entry.owner === 'shell')) {
        expect(active.find((shortcut) => shortcut.id === reserved.id)?.keys, reserved.id).toBe(reserved.keys);
      }
      expect(active.find((shortcut) => shortcut.id === 'tm.toasts.focus')).toMatchObject({ scope: 'global', inFields: true, overModals: true });
    });

    it('moves focus from a field to the newest toast, and lets the key go on while no toast shows', async () => {
      await start();
      await open();
      const field = document.createElement('input');
      document.body.append(field);
      try {
        field.focus();
        expect(pressToasts(field)).toBe(false);
        expect(document.activeElement).toBe(field);

        TestBed.inject(TmToasts).show({ tone: 'success', title: 'First' });
        TestBed.inject(TmToasts).show({ tone: 'success', title: 'Saved' });
        await tmSettle();
        expect(pressToasts(field)).toBe(true);
        expect(document.activeElement?.closest('.tm-toast')?.textContent).toContain('Saved');
      } finally {
        field.remove();
      }
    });

    it('moves focus to the newest toast over a modal dialog', async () => {
      await start();
      await open();
      press({ key: '/', code: 'Slash', ctrlKey: true });
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-shortcuts-dialog section') !== null, 'the dialog opens');
      TestBed.inject(TmToasts).show({ tone: 'success', title: 'Saved' });
      await tmSettle();
      expect(pressToasts(document.activeElement ?? document.body)).toBe(true);
      expect(document.activeElement?.closest('.tm-toast')?.textContent).toContain('Saved');
    });
  });

  describe('installed mode', () => {
    /** A display-mode query that matches. */
    const installed = (): MediaQueryList => new TmFakeDisplayMode(true) as unknown as MediaQueryList;

    it('shows no Back and Forward in a browser tab', async () => {
      await start();
      const shell = await open();
      expect(await shell.hasHistoryButtons()).toBe(false);
    });

    it('enables Back after a navigation and Forward after a Back, through the router without the Navigation API', async () => {
      await start({ providers: [{ provide: TM_HISTORY_HOST, useValue: { installed: installed(), standalone: false, navigation: null } }] });
      const shell = await open();
      // The app's bootstrap has the router follow history moves; a test router waits to be asked.
      rig.router.setUpLocationChangeListener();
      expect((await shell.getHistoryState()).forward).toBe(false);
      await router.navigateByUrl('/17/centers');
      await tmSettle();
      expect(await shell.getHistoryState()).toEqual({ back: true, forward: false });
      await shell.back();
      await tmSettleUntil(() => rig.router.url === '/17', 'Back lands');
      expect((await shell.getHistoryState()).forward).toBe(true);
      await shell.forward();
      await tmSettleUntil(() => rig.router.url === '/17/centers', 'Forward lands');
      expect(await shell.getHistoryState()).toEqual({ back: true, forward: false });
      const sources = rig.telemetry.recent().filter((item) => item.name === 'tm.shell.navigated').map((item) => item.props);
      expect(sources).toEqual([{ source: 'back' }, { source: 'forward' }]);
    });

    it('keeps Forward after a replace until the next push, through the router without the Navigation API', async () => {
      await start({ providers: [{ provide: TM_HISTORY_HOST, useValue: { installed: installed(), standalone: false, navigation: null } }] });
      const shell = await open();
      rig.router.setUpLocationChangeListener();
      await router.navigateByUrl('/17/centers');
      await tmSettle();
      await shell.back();
      await tmSettleUntil(() => rig.router.url === '/17', 'Back lands');
      expect((await shell.getHistoryState()).forward).toBe(true);
      // A replace (a query change, say) keeps the entry beyond it.
      await rig.router.navigate(['/17'], { queryParams: { q: 'a' }, replaceUrl: true });
      await tmSettle();
      expect(rig.router.url).toBe('/17?q=a');
      expect((await shell.getHistoryState()).forward).toBe(true);
      // The next push drops it.
      await router.navigateByUrl('/17/centers');
      await tmSettle();
      expect(await shell.getHistoryState()).toEqual({ back: true, forward: false });
    });

    it("follows the Navigation API's answers and moves through it", async () => {
      const navigation = new TmFakeNavigation();
      navigation.canGoBack = true;
      await start({ providers: [{ provide: TM_HISTORY_HOST, useValue: { installed: installed(), standalone: false, navigation } }] });
      const shell = await open();
      expect(await shell.getHistoryState()).toEqual({ back: true, forward: false });
      navigation.enter(true, true);
      await tmSettle();
      expect(await shell.getHistoryState()).toEqual({ back: true, forward: true });
      await shell.back();
      await shell.forward();
      await tmSettle();
      // Each move's refused promises are settled, so none surfaces as an error.
      expect(navigation.moves).toEqual(['back', 'forward']);
      expect(rig.telemetry.errors()).toEqual([]);
    });

    it('draws Back and Forward once the app is installed while it runs, and drops them when it opens in a tab', async () => {
      const mode = new TmFakeDisplayMode(false);
      await start({ providers: [{ provide: TM_HISTORY_HOST, useValue: { installed: mode, standalone: false, navigation: new TmFakeNavigation() } }] });
      const shell = await open();
      expect(await shell.hasHistoryButtons()).toBe(false);
      mode.set(true);
      await tmSettle();
      expect(await shell.hasHistoryButtons()).toBe(true);
      expect(await shell.getHistoryState()).toEqual({ back: false, forward: false });
      mode.set(false);
      await tmSettle();
      expect(await shell.hasHistoryButtons()).toBe(false);
    });
  });

  it("closes the shell's overlays and clears the launcher's text on a tenant switch", async () => {
    await start();
    const beta = { ...TM_T17_DOCS, settings: { ...TM_T17_DOCS.settings, tenantId: 18, names: ['Beta', null] }, tenant: { ...TM_T17_DOCS.tenant, id: 18 } };
    await tmWarmTenant(rig.store, { ...TM_T17, tenantId: 18 }, beta);
    const shell = await open();
    TestBed.inject(TmLauncher).setQuery('cent');
    await shell.openSessionMenu();
    await router.navigateByUrl('/18');
    await tmSettleUntil(() => document.querySelector('.tm-session-menu') === null, 'the session menu closes');
    expect(TestBed.inject(TmLauncher).query()).toBe('');
    // A tenant switch creates a new shell.
    await tmSettleUntil(() => document.querySelector('tm-app-bar .tm-app-bar__tenant')?.textContent === 'Beta', "the new tenant's shell renders");
    const next = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmTenantShellHarness);
    expect(await next.getHomeHref()).toBe('/18');
  });
});
