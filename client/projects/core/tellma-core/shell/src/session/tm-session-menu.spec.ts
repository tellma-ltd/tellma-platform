// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { RouterTestingHarness } from '@angular/router/testing';
import { TmAppVersion, type TmLanguageDefinition, type TmLaunchDocs, tmEnglish, tmFeature, TmLocalization, ɵTM_SUPPORT_LOAD } from '@tellma/core';
import { TmFakeSession, type TmSessionMenuHarness, TmTenantShellHarness, tmTestShellSlot } from '@tellma/core-testing';
import { type TmBreakpoint, TmBreakpoints, TmTheme } from '@tellma/core-ui';
import { TmModalHarness } from '@tellma/core-ui-testing';
import { tmAvatarTone } from '@tellma/core-ui/initials';
import { tmFormatKeys } from '@tellma/core-ui/keys';

import {
  TM_T17_DOCS,
  tmAppRig,
  tmNavigate,
  tmRouteTestFeature,
  tmSettle,
  tmSettleUntil,
  type TmAppRig,
  type TmAppRigOptions,
} from '../../../src/routes/tm-app.testing.util';
import { TM_SHELL_SUPPORT, type TmShellSupport } from '../tm-shell-support';

// The session menu through its harness, opened from the tenant shell's
// session button: its header and avatar tone, the tenant card, the rows and
// the conditions that show them (two languages, two calendars, the slots
// below sm and none from sm up), and what each row does, Report a problem
// opening the support dialog through the primary's facade.

/** Every width class in ascending order. */
const ORDER: readonly TmBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'];

/** The viewport's breakpoints at a fixed width class. */
function breakpoints(widest: TmBreakpoint): Partial<TmBreakpoints> {
  return {
    current: signal(widest).asReadonly(),
    atLeast: (breakpoint: TmBreakpoint) => signal(ORDER.indexOf(widest) >= ORDER.indexOf(breakpoint)).asReadonly(),
  };
}

/** Arabic, offered beside English, with no strings of its own. */
const ARABIC: TmLanguageDefinition = { code: 'ar', dir: 'rtl', strings: () => Promise.resolve({ tm: {}, tmUi: {} }) };

/** Tenant 17 in English and Arabic, on the Gregorian and Umm al-Qura calendars. */
const BILINGUAL: TmLaunchDocs = {
  ...TM_T17_DOCS,
  settings: {
    ...TM_T17_DOCS.settings,
    languages: [
      { code: 'en', nativeName: 'English', symbol: 'En', isRightToLeft: false },
      { code: 'ar', nativeName: 'العربية', symbol: 'ع', isRightToLeft: true },
    ],
    calendars: ['gc', 'uq'],
  },
};

describe('the session menu', () => {
  let rig: TmAppRig;
  let router: RouterTestingHarness;

  afterEach(() => TestBed.resetTestingModule());

  /** Starts the app at a width class, opens tenant 17 and its session menu. */
  async function open(options: TmAppRigOptions = {}, widest: TmBreakpoint = 'xl'): Promise<TmSessionMenuHarness> {
    rig = await tmAppRig({ ...options, providers: [{ provide: TmBreakpoints, useValue: breakpoints(widest) }, ...(options.providers ?? [])] });
    router = await tmNavigate('/17');
    await tmSettleUntil(() => document.querySelector('tm-tenant-shell tm-app-bar') !== null, 'the tenant shell renders');
    const shell = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmTenantShellHarness);
    return shell.openSessionMenu();
  }

  it('shows who the user is, with the avatar on the tone of the user record key', async () => {
    const menu = await open();
    expect(await menu.getUserName()).toBe('Farah');
    expect(await menu.getEmail()).toBe(TestBed.inject(TmFakeSession).profile()?.email);
    expect(await menu.getAvatarTone()).toBe(tmAvatarTone('core.User:42'));
  });

  it('lists the tenant card, My settings, the theme, the shortcuts, About, Report a problem and Sign out with one language and one calendar', async () => {
    const menu = await open();
    expect(await menu.getItemLabels()).toEqual(['Acme', 'My settings', 'Theme', 'Keyboard shortcuts', 'About', 'Report a problem', 'Sign out']);
    expect(await menu.getTenantCard()).toEqual({ label: 'Acme', description: 'Tenant 17', detail: 'Switch' });
    expect(await menu.getTenantCardName()).toBe('Acme, Switch tenant');
    expect(await menu.getLinkHref('My settings')).toBe('/17/me');
    const [, , theme] = await menu.getItems();
    expect(await theme.hasSubmenu()).toBe(true);
    expect(await theme.isExpanded()).toBe(false);
  });

  it("shows the app's version on About and the shortcut's keys on Keyboard shortcuts", async () => {
    const menu = await open();
    const rows = await menu.getItems();
    const labels = await menu.getItemLabels();
    expect(await rows[labels.indexOf('About')].getDetail()).toBe(TestBed.inject(TmAppVersion).display);
    const shortcuts = Array.from(document.querySelectorAll('.tm-session-menu [role="menuitem"]')).find((row) => row.textContent?.includes('Keyboard shortcuts'));
    expect(Array.from(shortcuts?.querySelectorAll('.tm-kbd__key') ?? []).map((cap) => cap.textContent)).toEqual(tmFormatKeys('Mod+/'));
  });

  it('switches the theme in its submenu and closes, as the language and the calendar do, with the parent summary updated', async () => {
    const menu = await open();
    const theme = await menu.openSubmenu('Theme');
    expect(await theme.getItemLabels()).toEqual(['System', 'Light', 'Dark']);
    await theme.clickItem('Dark');
    await tmSettleUntil(() => document.querySelector('.tm-session-menu') === null, 'the menu closes');
    expect(TestBed.inject(TmTheme).setting()).toBe('dark');

    const shell = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmTenantShellHarness);
    const again = await shell.openSessionMenu();
    const [, , parent] = await again.getItems();
    expect(await parent.getDetail()).toBe('Dark');
    const reopened = await again.openSubmenu('Theme');
    expect(await reopened.isChecked('Dark')).toBe(true);

    // Both the root and the open submenu use the pointer cursor on enabled rows.
    for (const role of ['menuitem', 'menuitemradio']) {
      const row = document.querySelector(`.tm-session-menu [role="${role}"]:not([aria-disabled="true"])`)!;
      expect(getComputedStyle(row).cursor).toBe('pointer');
    }
  });

  it("adds the markers to the tenant card's second line", async () => {
    const menu = await open({ docs: { ...TM_T17_DOCS, tenant: { ...TM_T17_DOCS.tenant, category: 'Sandbox', liveTenantId: 2, state: 'Frozen' } } });
    expect((await menu.getTenantCard()).description).toBe('Tenant 17 · Sandbox · Under maintenance');
  });

  it('offers the language and the calendar with two of each, by their native names and labels', async () => {
    const menu = await open({
      docs: BILINGUAL,
      languages: [tmEnglish(), ARABIC],
      strings: { en: { Calendar_gc: 'Gregorian', Calendar_uq: 'Umm al-Qura' } },
    });
    expect(await menu.getItemLabels()).toEqual(['Acme', 'My settings', 'Language', 'Calendar', 'Theme', 'Keyboard shortcuts', 'About', 'Report a problem', 'Sign out']);
    const language = await menu.openSubmenu('Language');
    expect(await language.getItemLabels()).toEqual(['English', 'العربية']);
    expect(await language.isChecked('English')).toBe(true);
    const calendar = await menu.openSubmenu('Calendar');
    expect(await calendar.getItemLabels()).toEqual(['Gregorian', 'Umm al-Qura']);
    await calendar.clickItem('Umm al-Qura');
    await tmSettleUntil(() => TestBed.inject(TmLocalization).calendarCode() === 'uq', 'the calendar switches');
    const shell = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmTenantShellHarness);
    await (await (await shell.openSessionMenu()).openSubmenu('Language')).clickItem('العربية');
    await tmSettleUntil(() => TestBed.inject(TmLocalization).language() === 'ar', 'the language switches');
  });

  it('lists the slots below sm, each with its count, and opens a slot in a drawer', async () => {
    const pending = signal<number | null>(4);
    const feature = tmFeature({ ...tmRouteTestFeature(), appBar: [tmTestShellSlot('acme-approvals', { labelKey: 'Acme_Approvals', count: pending })] });
    const menu = await open({ features: [feature], strings: { en: { Acme_Approvals: 'Approvals' } } }, 'xs');
    expect(await menu.getItemLabels()).toEqual(['Acme', 'My settings', 'Theme', 'Keyboard shortcuts', 'About', 'Report a problem', 'Approvals', 'Sign out']);
    const [row] = (await menu.getItems()).slice(-2);
    expect(await row.getDetail()).toBe('4');
    await row.click();
    await tmSettleUntil(() => document.querySelector('tm-modal-shell .tm-test-shell-slot-panel') !== null, 'the drawer shows the panel');
    const drawer = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmModalHarness);
    expect([await drawer.getTitle(), await drawer.getPlacement()]).toEqual(['Approvals', 'end']);
  });

  // From sm up the app bar shows the slots, so the menu repeats none of them.
  for (const widest of ['sm', 'md', 'lg'] as const) {
    it(`lists no slot rows at ${widest}, where the app bar shows the slots`, async () => {
      const feature = tmFeature({ ...tmRouteTestFeature(), appBar: [tmTestShellSlot('acme-approvals', { labelKey: 'Acme_Approvals', count: signal(4) })] });
      const menu = await open({ features: [feature], strings: { en: { Acme_Approvals: 'Approvals' } } }, widest);
      expect(await menu.getItemLabels()).toEqual(['Acme', 'My settings', 'Theme', 'Keyboard shortcuts', 'About', 'Report a problem', 'Sign out']);
    });
  }

  it('switches tenants from the tenant card', async () => {
    const menu = await open();
    await menu.clickItem('Acme');
    await tmSettleUntil(() => rig.router.url === '/tenants', 'the picker opens');
  });

  it('signs out from Sign out', async () => {
    const menu = await open();
    await menu.clickItem('Sign out');
    await tmSettle();
    expect(TestBed.inject(TmFakeSession).signOuts()).toBe(1);
  });

  it('opens About and the shortcuts as dialogs', async () => {
    const menu = await open();
    await menu.clickItem('About');
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-about-dialog') !== null, 'About renders');
    const about = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmModalHarness);
    expect(await about.getTitle()).toBe('About');
    await about.close();
    await tmSettleUntil(() => document.querySelector('tm-modal-shell') === null, 'About closes');
    const shell = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmTenantShellHarness);
    await (await shell.openSessionMenu()).clickItem('Keyboard shortcuts');
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-shortcuts-dialog') !== null, 'the shortcuts render');
    expect(await (await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmModalHarness)).getTitle()).toBe('Keyboard shortcuts');
  });

  it('closes the menu, then opens the support dialog from Report a problem', async () => {
    const opened: boolean[] = [];
    const support: TmShellSupport = {
      // Whether focus was back on the session button, the menu closed, when the dialog was asked for.
      open: () => void opened.push(document.activeElement?.closest('tm-app-bar') !== null && document.activeElement?.closest('.tm-menu__panel') === null),
      diagnostics: () => new Promise(() => undefined),
      offline: () => new Promise(() => undefined),
    };
    const menu = await open({ providers: [{ provide: TM_SHELL_SUPPORT, useValue: support }] });
    await menu.clickItem('Report a problem');
    await tmSettle();
    expect(opened).toEqual([true]);
  });

  it("opens the support facade's dialog over its placeholder while the support entry point loads", async () => {
    const menu = await open({ providers: [{ provide: ɵTM_SUPPORT_LOAD, useValue: () => new Promise(() => undefined) }] });
    await menu.clickItem('Report a problem');
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-support-host') !== null, 'the support dialog opens');
    const dialog = await TestbedHarnessEnvironment.documentRootLoader(router.fixture).getHarness(TmModalHarness);
    expect(await dialog.getTitle()).toBe('Report a problem');
    expect(document.querySelector('tm-modal-shell tm-support-host [aria-busy="true"]')).not.toBeNull();
  });
});
