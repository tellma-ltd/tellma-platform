// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import type { RouterTestingHarness } from '@angular/router/testing';
import { TmLocalization, type TmLanguageDefinition, TmShortcuts, tmEnglish } from '@tellma/core';
import { TmFakeSession, TmPageContextHarness } from '@tellma/core-testing';
import { TmToasts } from '@tellma/core-ui/toast';
import { TmMenuTriggerHarness } from '@tellma/core-ui-testing';
import { page } from 'vitest/browser';

import { tmAppRig, tmNavigate, tmSettleUntil, tmTestMembership, type TmAppRig, type TmAppRigOptions } from '../../../src/routes/tm-app.testing.util';
import { tmUseTokens } from '../../../src/routes/tm-axe.testing.util';
import { tmEndInset, tmGapOf, tmSpaceBetween } from '../../../src/routes/tm-layout.testing.util';
import { TM_SHELL_BRAND_RATIOS } from '../frame/tm-shell-frame';

// The tenantless shell's app bar, on the picker and the signed-out page:
// the wordmark, the language menu (absent with one language, a switch
// without a request with two), the account menu (My account to the
// identity's account page, returning here in the active language, and Sign
// out), the mark, the globe and the avatar below the width where the
// tenant shell's bar shows its mark, and the signed-out bar, which shows the
// wordmark alone. Then the signed-out page itself, with and without a user
// signed in elsewhere.

/** Arabic, with the strings the bar reads. */
const ARABIC: TmLanguageDefinition = {
  code: 'ar',
  dir: 'rtl',
  strings: () => Promise.resolve({ tm: {}, tmUi: {} }),
};

/** The account page of the test distribution's identity. */
const ACCOUNT_URL = 'https://id.example.com/account?client_id=acme';

describe('the tenantless shell', () => {
  let rig: TmAppRig;
  let router: RouterTestingHarness;

  afterEach(() => TestBed.resetTestingModule());

  /**
   * Starts the app with one membership and opens a URL, waiting for its page's chunk.
   *
   * @param url - The URL.
   * @param options - The rig's options.
   * @param before - What the test scripts before the page opens.
   */
  async function open(url: string, options: TmAppRigOptions = {}, before: () => void = () => undefined): Promise<void> {
    rig = await tmAppRig({ tenants: [tmTestMembership(17, { name1: 'Acme' })], ...options });
    before();
    router = await tmNavigate(url);
    await tmSettleUntil(() => document.querySelector('tm-tenantless-shell h1') !== null, 'the page renders');
  }

  /** The harness loader over the whole document. */
  function loader(): HarnessLoader {
    return TestbedHarnessEnvironment.documentRootLoader(router.fixture);
  }

  /** The bar's menu triggers, in order. */
  function triggers(): Promise<TmMenuTriggerHarness[]> {
    return loader().getAllHarnesses(TmMenuTriggerHarness);
  }

  /** The wordmark's link and its image's text. */
  function wordmark(): { readonly href: string | null; readonly alt: string | null } {
    const link = document.querySelector('.tm-tenantless-shell__wordmark');
    return { href: link?.getAttribute('href') ?? null, alt: link?.querySelector('img')?.getAttribute('alt') ?? null };
  }

  describe('the app bar', () => {
    it('shows the wordmark, linked to the landing, and the account menu, but no language menu with one language', async () => {
      await open('/tenants');
      expect(wordmark()).toEqual({ href: '/', alt: 'Acme' });
      const [account, ...rest] = await triggers();
      expect(rest).toEqual([]);
      // The name over the email; the avatar's initials are drawn below sm only.
      const who = [...document.querySelectorAll('.tm-tenantless-shell__who > span')].map((element) => element.textContent);
      expect(who).toEqual(['Test User', 'test.user@example.com']);
      expect(await account.getText()).toContain('Test User');
    });

    it('switches between two languages from the language menu, with no request', async () => {
      await open('/tenants', { languages: [tmEnglish(), ARABIC] });
      const [language] = await triggers();
      expect((await language.getText()).replace(/\s+/g, ' ')).toBe('Language: English');
      await language.open();
      const menu = await language.getMenu();
      expect(await menu.getItemLabels()).toEqual(['English', 'العربية']);
      expect(await menu.isChecked('English')).toBe(true);
      const calls = rig.api.calls().length;
      await menu.clickItem('العربية');
      const l10n = TestBed.inject(TmLocalization);
      await tmSettleUntil(() => l10n.language() === 'ar', 'Arabic is active');
      expect(rig.api.calls()).toHaveLength(calls);
    });

    it("links My account to the identity's account page, returning here in the active language", async () => {
      await open('/tenants', {}, () =>
        rig.api.respond('/api/distribution-info', {
          identity: { authority: 'https://id.example.com', mode: 'Standalone', accountUrl: ACCOUNT_URL },
        }),
      );
      // The picker's read stores the distribution's document beside the memberships.
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === '/api/distribution-info'), 'the distribution is read');
      const [account] = await triggers();
      await account.open();
      await tmSettleUntil(() => document.querySelector('.tm-menu__panel a[href]') !== null, 'My account shows');
      const menu = await account.getMenu();
      expect(await menu.getItemLabels()).toEqual(['My account', 'Sign out']);
      const href = await menu.getLinkHref('My account');
      expect(href).toBe(`${ACCOUNT_URL}&return_url=${encodeURIComponent(document.location.href)}&ui_locales=en`);
    });

    it('signs out from the account menu', async () => {
      await open('/tenants');
      const [account] = await triggers();
      await account.open();
      await (await account.getMenu()).clickItem('Sign out');
      expect(TestBed.inject(TmFakeSession).signOuts()).toBe(1);
    });

    it("takes Alt+Shift+J, which moves focus to the newest toast, on the picker and the signed-out page", async () => {
      for (const url of ['/tenants', '/signed-out']) {
        await open(url);
        expect(TestBed.inject(TmShortcuts).active().find((shortcut) => shortcut.id === 'tm.toasts.focus'), url).toMatchObject({
          keys: 'Alt+Shift+J',
          inFields: true,
          overModals: true,
        });
        TestBed.inject(TmToasts).show({ tone: 'success', title: 'Saved' });
        await tmSettleUntil(() => document.querySelector('.tm-toast') !== null, 'the toast shows');
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'J', code: 'KeyJ', altKey: true, shiftKey: true, bubbles: true }));
        expect(document.activeElement?.closest('.tm-toast'), url).not.toBeNull();
        TestBed.resetTestingModule();
      }
    });

    it('shows the wordmark alone on the signed-out page', async () => {
      await open('/signed-out', { languages: [tmEnglish(), ARABIC] });
      expect(wordmark()).toEqual({ href: '/', alt: 'Acme' });
      expect(await triggers()).toEqual([]);
    });

    // The tenant shell's app bar switches at the same width, so the logo does not change as a tenant opens.
    for (const [width, narrow] of [
      [575, true],
      [576, false],
    ] as const) {
      it(`shows ${narrow ? 'the mark, the globe and the avatar' : 'the wordmark and the names'} at ${width} px`, async () => {
        const viewport = [window.innerWidth, window.innerHeight] as const;
        await page.viewport(width, 900);
        try {
          // The unit runner serves no brand file: each image's box comes from its file's ratio alone.
          const ratios = { 'wordmark-on-dark': 736 / 208, 'mark-on-dark': 1.5 };
          await open('/tenants', { languages: [tmEnglish(), ARABIC], providers: [{ provide: TM_SHELL_BRAND_RATIOS, useValue: ratios }] });
          const image = document.querySelector('.tm-tenantless-shell__wordmark img')!.getBoundingClientRect();
          expect(image.height).toBe(narrow ? 18 : 14);
          expect(image.width).toBeCloseTo(narrow ? 18 * 1.5 : 14 * (736 / 208), 1);
          // The globe and the avatar, then the language's and the account's names.
          const shown = (selector: string): boolean[] =>
            [...document.querySelectorAll<HTMLElement>(selector)].map((element) => element.getClientRects().length > 0 && element.getBoundingClientRect().width > 1);
          expect(shown('.tm-tenantless-shell__narrow')).toEqual([narrow, narrow]);
          expect(shown('.tm-tenantless-shell__wide')).toEqual([!narrow, !narrow]);
        } finally {
          await page.viewport(...viewport);
        }
      });
    }

    // The bar's gap narrows below sm; at either width the menus take no place of their own in the bar.
    for (const [width, gap] of [
      [575, 6],
      [576, 8],
    ] as const) {
      it(`keeps one gap between the language and account buttons, and ends the account's at the padding, at ${width} px`, async () => {
        // The theme's tokens, so the bar has its gap and its padding: without them both are none from sm, and an extra
        // item in the bar would move nothing.
        onTestFinished(tmUseTokens());
        const viewport = [window.innerWidth, window.innerHeight] as const;
        await page.viewport(width, 900);
        try {
          await open('/tenants', { languages: [tmEnglish(), ARABIC] });
          const bar = document.querySelector('.tm-tenantless-shell__bar')!;
          const [language, account, ...rest] = bar.querySelectorAll('.tm-tenantless-shell__button');
          expect(rest).toEqual([]);
          expect(tmGapOf(bar)).toBe(gap);
          expect(tmSpaceBetween(language!, account!)).toBeCloseTo(gap, 1);
          expect(tmEndInset(account!, bar)).toBeCloseTo(0, 1);
        } finally {
          await page.viewport(...viewport);
        }
      });
    }
  });

  describe('the signed-out page', () => {
    /** The page's text, block by block. */
    const blocks = (): string[] =>
      [...document.querySelectorAll('.tm-signed-out-page :is(h1, p, button, a)')].map((element) => element.textContent?.trim() ?? '');

    it('offers Sign in back to the landing and, while a user is signed in elsewhere, Continue', async () => {
      await open('/signed-out');
      expect(blocks()).toEqual([
        'You signed out',
        "You're signed out of Acme on this device.",
        "You're signed in as Test User.",
        'Sign in',
        'Continue',
      ]);
      expect(document.querySelector('.tm-signed-out-page a')?.getAttribute('href')).toBe('/');
      document.querySelector<HTMLButtonElement>('.tm-signed-out-page button')?.click();
      expect(TestBed.inject(TmFakeSession).signIns()).toEqual([{ returnUrl: '/' }]);
    });

    it('offers only Sign in while no user is signed in, and calls no API', async () => {
      rig = await tmAppRig();
      TestBed.inject(TmFakeSession).setProfile(null);
      router = await tmNavigate('/signed-out');
      await tmSettleUntil(() => document.querySelector('tm-signed-out-page h1') !== null, 'the page renders');
      expect(blocks()).toEqual(['You signed out', "You're signed out of Acme on this device.", 'Sign in']);
      expect(rig.api.calls()).toEqual([]);
    });

    it('registers its page context, which says whether a user is signed in', async () => {
      await open('/signed-out');
      expect(TestBed.inject(TmPageContextHarness).current()).toMatchObject({
        kind: 'custom',
        routeTemplate: '/signed-out',
        title: 'You signed out',
        status: 'ready',
        state: { signedIn: true },
      });
    });
  });
});
