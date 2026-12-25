// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type HarnessLoader, HarnessPredicate } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, type TmJsonObject, TmPermissions, TmUrls, ɵTmChunkRecovery } from '@tellma/core';
import { TmEntityActions, type TmEntityActionOutcome } from '@tellma/core/entity';
import { TmNotificationSettingsHarness, tmWarmTenant } from '@tellma/core-testing';
import { TmModalHarness, TmSwitchHarness } from '@tellma/core-ui-testing';
import { ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil, TM_T17 } from '../../../src/routes/tm-app.testing.util';

// Another user's Preferences dialog over the fake server, opened as the
// user page's Preferences button opens it: offered for a person only, and
// disabled without the grant or on a Frozen tenant; titled with the user's
// name; the pinned-bar switch read from and written to the user's
// preferences with the user's id, at once, a failed write saying so with
// Try again, and every call sent to the tenant the dialog opened in, even
// one that lands after Close and a tenant switch; the Notifications section
// for the user, whose two grid changes within its wait send one write, with
// no test delivery; and the footer's Close alone.

/** Longer than the 600 ms between the Notifications section's last change and its save. */
const PAST_WAIT_MS = 750;

/** The Preferences action's name. */
const PREFERENCES = 'notification-preferences/save';

/**
 * Waits real time, then lets the app settle.
 *
 * @param ms - The wait, in milliseconds.
 */
async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
  await tmSettle();
}

/** An empty host, whose fixture reaches the document's root, where the dialogs open. */
@Component({ selector: 'tm-test-blank', changeDetection: ChangeDetectionStrategy.OnPush, template: '' })
class TmTestBlank {}

/**
 * Waits for a state a cold chunk produces: the action dialogs' and the
 * section's chunks load on the first open, whose fetch can outlast one wait.
 *
 * @param condition - The state.
 * @param description - What it waits for.
 */
async function settleCold(condition: () => boolean, description: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await tmSettleUntil(condition, description);
      return;
    } catch (error) {
      if (attempt === 3) {
        throw error;
      }
    }
  }
}

/** The topmost open modal. */
function modal(): HTMLElement {
  return [...document.querySelectorAll<HTMLElement>('tm-modal-shell')].at(-1)!;
}

describe("another user's Preferences dialog", () => {
  let rig: TmEntityRig;

  // The dialog's chunk and the Notifications section's entry point load once, so the first test does not time their cold load.
  beforeAll(async () => {
    await Promise.all([import('./tm-user-preferences-dialog'), import('@tellma/core/attention-pages')]);
  });

  /**
   * Starts the app as the system user, `users/preferences/get` and the notification reads answering.
   *
   * @param options - More of the rig's options.
   */
  async function start(options: TmEntityRigOptions = {}): Promise<void> {
    rig = await tmEntityRig({ access: { isSystem: true }, ...options });
    rig.names.remember('core.User', [
      { id: 7, name1: 'Huda' },
      { id: 9, name1: 'Billing bot' },
    ]);
    rig.api.respond('users/preferences/get', { preferences: { 'notifications.toasts': 'false' } });
    rig.api.respond('users/notification-preferences/get', []);
  }

  /**
   * Opens the dialog for user 7, as the page's Preferences button does, and waits for both parts.
   *
   * @returns The dialog's end, and its harnesses.
   */
  async function open(): Promise<{ readonly closed: Promise<TmEntityActionOutcome | null>; readonly section: TmNotificationSettingsHarness }> {
    const closed = TestBed.inject(TmEntityActions).dialog('core.User', PREFERENCES, [7]);
    // The dialog's chunk, the Display card's read, then the section's chunks, each waited for in turn.
    await settleCold(() => document.querySelector('tm-user-preferences-dialog') !== null, 'the dialog opens');
    await settleCold(() => document.querySelector('tm-user-preferences-dialog .tm-user-preferences-dialog__pinned-bar') !== null, 'the Display card reads');
    await settleCold(() => document.querySelector('tm-user-preferences-dialog tm-notification-settings') !== null, "the section's shell loads");
    await settleCold(() => document.querySelector('tm-user-preferences-dialog .tm-notification-settings__card') !== null, "the section's body loads");
    await tmSettle();
    return { closed, section: await root().getHarness(TmNotificationSettingsHarness) };
  }

  /** The document root's harness loader. */
  function root(): HarnessLoader {
    return TestbedHarnessEnvironment.documentRootLoader(TestBed.createComponent(TmTestBlank));
  }

  /** The pinned-bar switch. */
  async function pinnedBar(): Promise<TmSwitchHarness> {
    return root().getHarness(new HarnessPredicate(TmSwitchHarness, { selector: '.tm-user-preferences-dialog__pinned-bar' }));
  }

  /**
   * The bodies of the writes to a route.
   *
   * @param route - The route.
   * @returns The bodies, oldest first.
   */
  function writes(route: string): unknown[] {
    return rig.api
      .calls()
      .filter((call) => call.route === route && call.kind === 'write')
      .map((call) => call.body);
  }

  /** The Display card's status line. */
  function status(): string {
    return modal().querySelector('.tm-user-preferences-dialog__status')?.textContent?.trim() ?? '';
  }

  /**
   * The telemetry events of the dialog, by their properties.
   *
   * @returns Their properties.
   */
  function events(): Readonly<Record<string, unknown>>[] {
    return rig.telemetry
      .recent()
      .filter((item) => item.name === 'tm.admin.users.preferences')
      .map((item) => item.props);
  }

  describe('the button', () => {
    /**
     * The names of the actions the page offers on a user.
     *
     * @param record - The user.
     * @returns The names.
     */
    function offered(record: TmJsonObject): string[] {
      return TestBed.inject(TmEntityActions)
        .offered('core.User', { record })
        .map((action) => action.name);
    }

    it('shows for a person and never for a service account', async () => {
      await start();
      expect(offered({ id: 7, kind: 'Individual', state: 'Joined', isActive: true })).toContain(PREFERENCES);
      expect(offered({ id: 9, kind: 'Service', isActive: true })).not.toContain(PREFERENCES);
    });

    it('is disabled with its reason without the grant', async () => {
      await start({ access: { isSystem: false, securables: [{ resource: 'core.User', action: 'Read', hasFilter: false, hasDirectGrant: true }] } });
      expect(TestBed.inject(TmPermissions).disabledReason('core.User', `action:${PREFERENCES}`)()).not.toBeNull();
    });

    it('is enabled on a ReadOnly tenant', async () => {
      await start({ state: 'ReadOnly' });
      expect(TestBed.inject(TmPermissions).disabledReason('core.User', `action:${PREFERENCES}`)()).toBeNull();
    });

    it('is disabled with its reason on a Frozen tenant', async () => {
      await start({ state: 'Frozen' });
      expect(TestBed.inject(TmPermissions).disabledReason('core.User', `action:${PREFERENCES}`)()).toContain('is under maintenance.');
    });
  });

  it("is titled with the user's name, with the hint, and has Close alone", async () => {
    await start();
    const { closed } = await open();
    expect(await (await root().getHarness(TmModalHarness)).getTitle()).toBe('Preferences for Huda');
    expect(modal().textContent).toContain('These apply to Huda on all their devices.');
    const footer = [...modal().querySelectorAll<HTMLButtonElement>('[tmModalFooter] button')].map((button) => button.textContent?.trim());
    expect(footer).toEqual(['Close']);
    modal().querySelector<HTMLButtonElement>('[tmModalFooter] button')!.click();
    await tmSettle();
    expect(await closed).toBeNull();
    expect(document.querySelector('tm-user-preferences-dialog')).toBeNull();
  });

  it("reads the user's pinned bar and writes each change at once with the user's id", async () => {
    await start();
    rig.api.respond('users/preferences/get', { preferences: { 'nav.pinnedBarVisible': 'false' } });
    rig.api.respond('users/preferences/set', { preferences: {} });
    rig.api.respond('users/preferences/delete', { preferences: {} });
    await open();
    const sw = await pinnedBar();
    expect(await sw.isChecked()).toBe(false);
    expect(rig.api.calls().filter((call) => call.route === 'users/preferences/get').map((call) => call.body)).toContainEqual({ userId: 7 });

    await sw.toggle();
    await tmSettleUntil(() => status() === 'All changes saved', 'the save lands');
    // Back on, the default: the key is deleted.
    expect(writes('users/preferences/delete')).toEqual([{ id: 7, arguments: { keys: ['nav.pinnedBarVisible'] } }]);
    await sw.toggle();
    await tmSettleUntil(() => writes('users/preferences/set').length === 1, 'the second save lands');
    expect(writes('users/preferences/set')).toEqual([{ id: 7, arguments: { items: [{ key: 'nav.pinnedBarVisible', value: 'false' }] } }]);
    expect(events()).toEqual([
      { part: 'display', outcome: 'ok' },
      { part: 'display', outcome: 'ok' },
    ]);
  });

  it("says a failed write couldn't save, keeps the administrator's value, and sends it again on Try again", async () => {
    await start();
    let fail = true;
    rig.api.respond('users/preferences/set', () => {
      if (fail) {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server' });
      }
      return { preferences: {} };
    });
    await open();
    const sw = await pinnedBar();
    expect(ɵtmModalsUnsaved()).toEqual([false]);
    await sw.toggle();
    await tmSettleUntil(() => status() === "Couldn't save your changes", 'the failure shows');
    // The value the server does not have is what a reload would lose.
    expect(ɵtmModalsUnsaved()).toEqual([true]);
    expect(await sw.isChecked()).toBe(false);
    fail = false;
    [...modal().querySelectorAll<HTMLButtonElement>('.tm-user-preferences-dialog__status-line button')].find((button) => button.textContent?.trim() === 'Try again')!.click();
    await tmSettleUntil(() => status() === 'All changes saved', 'Try again lands');
    expect(ɵtmModalsUnsaved()).toEqual([false]);
    expect(writes('users/preferences/set')).toHaveLength(2);
    expect(events()).toEqual([
      { part: 'display', outcome: 'error' },
      { part: 'display', outcome: 'ok' },
    ]);
  });

  it('sends a value waiting behind a write to the tenant the dialog opened in, after Close and a switch to another tenant', async () => {
    await start();
    let land!: () => void;
    rig.api.respond('users/preferences/set', () => new Promise((resolve) => (land = () => resolve({ preferences: {} }))));
    rig.api.respond('users/preferences/delete', { preferences: {} });
    await open();
    const sw = await pinnedBar();
    // Off: the first write stays in flight; back on: the value waits behind it.
    await sw.toggle();
    await tmSettleUntil(() => writes('users/preferences/set').length === 1, 'the first write is sent');
    await sw.toggle();
    modal().querySelector<HTMLButtonElement>('[tmModalFooter] button')!.click();
    await tmSettle();
    expect(document.querySelector('tm-user-preferences-dialog')).toBeNull();

    // --- The administrator switches to tenant 18, then the first write lands ---
    await tmWarmTenant(rig.store, { ...TM_T17, tenantId: 18 }, {
      ...rig.docs,
      settings: { ...rig.docs.settings, tenantId: 18 },
      tenant: { ...rig.docs.tenant, id: 18 },
    });
    await TestBed.inject(Router).navigateByUrl('/18');
    await tmSettleUntil(() => TestBed.inject(TmUrls).tenantId() === 18, 'tenant 18 is routed');
    land();
    await tmSettleUntil(() => writes('users/preferences/delete').length === 1, 'the waiting value is sent');
    const tenants = rig.api
      .calls()
      .filter((call) => call.route.startsWith('users/preferences/'))
      .map((call) => ({ route: call.route, tenantId: (call.options as { readonly tenantId?: number }).tenantId }));
    // The Display card's read and the Notifications section's own, then the two writes.
    expect(tenants).toEqual([
      { route: 'users/preferences/get', tenantId: 17 },
      { route: 'users/preferences/get', tenantId: 17 },
      { route: 'users/preferences/set', tenantId: 17 },
      { route: 'users/preferences/delete', tenantId: 17 },
    ]);
  });

  it("saves the user's notification settings with their id, two changes within the wait sending one write, with no test delivery", async () => {
    await start();
    rig.api.respond('users/notification-preferences/save', []);
    const { section } = await open();
    expect(await section.hasTestDelivery()).toBe(false);
    await section.toggleCell('core.assignment', 'email');
    await wait(300);
    await section.toggleCell('core.assignment', 'inbox');
    await wait(PAST_WAIT_MS);
    await tmSettleUntil(() => writes('users/notification-preferences/save').length === 1, 'the save lands');
    await wait(PAST_WAIT_MS);
    expect(writes('users/notification-preferences/save')).toEqual([
      {
        id: 7,
        arguments: {
          preferences: expect.arrayContaining([
            { type: 'core.assignment', channel: 'email', enabled: true },
            { type: 'core.assignment', channel: 'inbox', enabled: false },
          ]),
        },
      },
    ]);
    expect(events()).toEqual([{ part: 'notifications', outcome: 'ok' }]);
  });

  it('disables the pinned-bar switch with the reason while offline', async () => {
    await start();
    await open();
    rig.api.setOnline(false);
    await tmSettle();
    const sw = await pinnedBar();
    expect(await sw.isDisabled()).toBe(true);
    expect(modal().querySelector('.tm-user-preferences-dialog__hidden')?.textContent?.trim()).not.toBe('');
  });

  it("hands the Notifications section's lost code to the recovery reload as a page's chunk, and shows offline when it declines", async () => {
    // A recovery that declines, recording what it was asked.
    const reload = vi.fn(() => false);
    await start({ providers: [{ provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } }] });
    const { TmUserPreferencesDialog } = await import('./tm-user-preferences-dialog');
    const lost = new TypeError('Failed to fetch dynamically imported module: https://acme.example/chunk-ABC.js');
    const load = vi.spyOn(TmUserPreferencesDialog.prototype, 'ɵsettings').mockRejectedValue(lost);
    try {
      void TestBed.inject(TmEntityActions).dialog('core.User', PREFERENCES, [7]);
      // The view's text, not just its element: the element can render a frame before its text.
      await settleCold(
        () => document.querySelector('tm-user-preferences-dialog tm-route-error')?.textContent?.includes("You're offline") === true,
        'the section says why',
      );
      expect(reload).toHaveBeenCalledExactlyOnceWith(lost, 'lazy');
      expect(modal().querySelector('tm-route-error')?.textContent).toContain("You're offline");
    } finally {
      load.mockRestore();
    }
  });

  it("asks for no reload when the dialog closed before the section's code was lost, and still reports it", async () => {
    const reload = vi.fn(() => false);
    await start({ providers: [{ provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } }] });
    const { TmUserPreferencesDialog } = await import('./tm-user-preferences-dialog');
    const lost = new TypeError('Failed to fetch dynamically imported module: https://acme.example/chunk-ABC.js');
    let fail!: (error: unknown) => void;
    const load = vi.spyOn(TmUserPreferencesDialog.prototype, 'ɵsettings').mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    try {
      const closed = TestBed.inject(TmEntityActions).dialog('core.User', PREFERENCES, [7]);
      await settleCold(() => load.mock.calls.length > 0, 'the section starts to load');
      modal().querySelector<HTMLButtonElement>('[tmModalFooter] button')!.click();
      await closed;
      fail(lost);
      await tmSettleUntil(() => rig.telemetry.errors().includes(lost), 'the failure is reported');
      await tmSettle();
      expect(reload).not.toHaveBeenCalled();
    } finally {
      load.mockRestore();
    }
  });
});
