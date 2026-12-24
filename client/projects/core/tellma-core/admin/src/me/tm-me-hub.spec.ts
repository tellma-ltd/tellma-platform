// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { type HarnessLoader, manualChangeDetection } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  TmApiError,
  TmCacheRefresher,
  TmDeviceZone,
  type TmJsonObject,
  type TmLaunchDocs,
  TmLaunchCache,
  TmLocalization,
  type TmMeResult,
  TmPageContexts,
  tmPinnedBarVisibleKey,
  TmPreferences,
  type TmUserProfileView,
  ɵTM_STATE_PARTS,
} from '@tellma/core';
import { ɵTM_DETAILS_RECORD, type ɵTmDetailsRecordState } from '@tellma/core/details';
import { TmDrafts } from '@tellma/core/drafts';
import { type TmFakeApiCall, TmDetailsPageHarness, tmWarmTenant } from '@tellma/core-testing';
import { TmTheme } from '@tellma/core-ui';
import {
  TmAlertHarness,
  TmCheckboxHarness,
  TmFormFieldHarness,
  TmMenuTriggerHarness,
  TmSegmentedHarness,
  TmSelectHarness,
  TmSwitchHarness,
} from '@tellma/core-ui-testing';
import Bell from 'lucide/dist/esm/icons/bell.mjs';
import { page } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { TM_T17, TM_TEST_SUB, tmSettle, tmSettleUntil, tmTestMembership } from '../../../src/routes/tm-app.testing.util';
import { TmMeProfileLayout } from './tm-me-profile-layout';

// My settings on its route, in a warm tenant 17: the nav with the current
// section marked and Account in a new tab, and below md the menu of the
// same links; the bare route showing Profile, with no request, as the
// stored documents hold it; Profile's Save sending the eight members with
// the base's stamp and adopting the result; a locale change landing while
// Profile is in edit mode rebasing the edit, so Save sends the new stamp;
// Language & region's changes coalescing into one write, "Tenant default"
// sending a reset, and a refused write marking its field with Try again;
// the automatic time zone applying at once; Display's theme and pinned bar;
// the scope line of a member of several tenants; a Profile draft resumed
// after a reload over a locale change taking the new stamp; Profile's leave
// guard on a section change; another tenant's refusal kept out of Language
// & region's status; and a read-only tenant locking Profile alone, a
// frozen one every control that writes to it but the device's own.

/** The profile's stamp in the stored `me` document. */
const STAMP = '2026-11-01T00:00:00.0000000+00:00';

/** A later stamp, after a write to the row. */
const LATER = '2026-11-20T00:00:00.0000000+00:00';

/** The identity server's account page, as the distribution document names it. */
const ACCOUNT_URL = 'https://id.example.com/account?client_id=acme';

/** The user's documents, which the app revalidates in the background on its own. */
const USER_READS: readonly string[] = ['/bff/user', '/api/distribution-info'];

/** The section headings, in the nav's order. */
const SECTIONS = ['Profile', 'Language & region', 'Display', 'Notifications'];

/**
 * A 422 naming one member's error.
 *
 * @param path - The member's path.
 * @param message - The message.
 * @returns The error.
 */
function invalid(path: string, message: string): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: { code: 'validation', status: 422, instance: 'trace-1', title: 'The request has errors', errors: [{ code: 'Users.RegionNotOffered', message, path }] },
  });
}

/** A 409 for a newer version of the row. */
function conflict(): TmApiError {
  return new TmApiError({
    kind: 'conflict',
    status: 409,
    code: 'concurrency-conflict',
    problem: { code: 'concurrency-conflict', status: 409, instance: 'trace-2', title: 'The profile changed' },
  });
}

describe('the My settings hub', () => {
  let rig: TmEntityRig;

  beforeEach(async () => {
    await page.viewport(1280, 900);
  });

  afterEach(async () => {
    await page.viewport(1280, 900);
  });

  /**
   * Starts the app in tenant 17, with the user's memberships and the
   * distribution's account page stored and answered by the server alike.
   *
   * @param options - The rig's options.
   * @param tenants - How many tenants the user is a member of.
   */
  async function start(options: TmEntityRigOptions = {}, tenants = 1): Promise<void> {
    rig = await tmEntityRig(options);
    const user = { kind: 'user', sub: TM_TEST_SUB } as const;
    const distribution = { support: { enabled: false, providerAccess: false }, identity: { authority: 'https://id.example.com', mode: 'Standalone', accountUrl: ACCOUNT_URL } };
    await rig.store.put(user, 'distribution', { tag: null, savedAt: Date.now(), data: distribution });
    const memberships = [17, 18, 19].slice(0, tenants).map((id) => tmTestMembership(id));
    await rig.store.put(user, 'tenants', { tag: null, savedAt: Date.now(), data: memberships });
    // The app revalidates the user's documents in the background; the server answers the same.
    rig.api.respond('/bff/user', { tenants: memberships });
    rig.api.respond('/api/distribution-info', distribution);
  }

  /** Holds the user's documents' background revalidation, so nothing the hub renders can come from an answer. */
  function holdUserReads(): void {
    for (const route of USER_READS) {
      rig.api.respond(route, () => new Promise(() => undefined));
    }
  }

  /**
   * The calls made since a point, but the user's documents' background revalidation.
   *
   * @param before - The number of calls made before the point.
   * @returns The calls' routes.
   */
  function callsSince(before: number): string[] {
    return rig.api
      .calls()
      .slice(before)
      .map((call) => call.route)
      .filter((route) => !USER_READS.includes(route));
  }

  /**
   * Opens a URL of the hub, and waits for its section's heading.
   *
   * @param url - The URL.
   * @param heading - The heading it shows.
   */
  async function open(url: string, heading: string): Promise<void> {
    await rig.router.navigateByUrl(url);
    await tmSettleUntil(() => title()?.textContent?.trim().startsWith(heading) === true, `the ${heading} section shows`);
    await tmSettle();
  }

  /** The section's heading. */
  function title(): HTMLElement | null {
    return document.querySelector<HTMLElement>('tm-me-hub [tmPageTitle]');
  }

  /** The fixture's harness loader. */
  function loader(): HarnessLoader {
    return TestbedHarnessEnvironment.loader(rig.router.fixture);
  }

  /** The nav's links, as their names and whether each is current. */
  function navLinks(): { readonly name: string; readonly current: string | null }[] {
    return [...document.querySelectorAll<HTMLAnchorElement>('tm-me-hub nav a')].map((link) => ({ name: link.textContent!.replace(/\s+/g, ' ').trim(), current: link.getAttribute('aria-current') }));
  }

  /** The calls the hub made of a route. */
  function calls(route: string): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === route);
  }

  /** Profile's record, once its layout renders. */
  function record(): ɵTmDetailsRecordState<TmUserProfileView> {
    const layout = rig.router.fixture.debugElement.query(By.directive(TmMeProfileLayout));
    return layout.injector.get(ɵTM_DETAILS_RECORD) as ɵTmDetailsRecordState<TmUserProfileView>;
  }

  /** Profile's page harness. */
  async function profile(): Promise<TmDetailsPageHarness> {
    return loader().getHarness(TmDetailsPageHarness);
  }

  /**
   * Waits for the leave question, which a navigation waits on, and answers
   * it. A harness would wait for the app to be stable, which it is not until
   * the navigation ends, so this reads the dialog's elements.
   *
   * @param answer - The answer's label.
   * @returns The question's title.
   */
  async function answerLeave(answer: string): Promise<string> {
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question shows');
    const shell = document.querySelector('tm-modal-shell:has(tm-confirm-content)')!;
    const asked = shell.querySelector('.tm-modal__title')?.textContent?.trim() ?? '';
    [...shell.querySelectorAll<HTMLButtonElement>('.tm-confirm__choice')].find((choice) => choice.textContent?.trim() === answer)!.click();
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') === null, 'the question closes');
    return asked;
  }

  /** Enters Profile's edit mode and changes the mobile number. */
  async function editMobile(): Promise<void> {
    await (await profile()).click('edit');
    await tmSettleUntil(() => record().mode() === 'edit', 'edit mode');
    record().model.update((model) => ({ ...model, contactMobile: '+966500000000' }));
    await tmSettle();
  }

  /**
   * Answers `users/me/save` as the server would: a stamp other than the row's
   * current one meets a conflict.
   *
   * @param current - The row's current stamp.
   */
  function checkStamp(current: () => string): void {
    rig.api.respond('users/me/save', (call: TmFakeApiCall) => {
      if ((call.body as { readonly modifiedAt: string }).modifiedAt !== current()) {
        throw conflict();
      }
      return saved({ ...(call.body as TmJsonObject), modifiedAt: '2026-11-21T00:00:00.0000000+00:00' } as Partial<TmUserProfileView>);
    });
  }

  /**
   * Edits Profile and reloads the tab with the edit's draft kept, after a
   * change elsewhere moved the stored row: the new app starts with the moved
   * row stored and the draft in the tab's storage.
   *
   * @param moved - The stored row's members after the move.
   */
  async function reloadWithDraft(moved: Partial<TmUserProfileView>): Promise<void> {
    await start();
    await open('/17/me/profile', 'Profile');
    await landed();
    await editMobile();
    const drafts = TestBed.inject(TmDrafts);
    const key = drafts.key(17, 'core.User/me', record().model().id);
    await tmSettleUntil(() => drafts.load(key) !== undefined, 'the draft is kept');
    const draft = drafts.load(key)!;
    drafts.clear(key);

    // --- The reload ---
    TestBed.resetTestingModule();
    await start();
    const docs = rig.docs;
    await rig.move({ ...docs, me: { ...docs.me!, user: { ...docs.me!.user, ...moved } } } satisfies TmLaunchDocs);
    TestBed.inject(TmDrafts).save(key, draft);
    await rig.router.navigateByUrl('/17/me/profile');
    await tmSettleUntil(() => rig.router.fixture.debugElement.query(By.directive(TmMeProfileLayout)) !== null && record().mode() === 'edit', 'the draft resumes');
    await tmSettle();
  }

  /** Waits for Profile's record to land. */
  async function landed(): Promise<void> {
    await tmSettleUntil(() => rig.router.fixture.debugElement.query(By.directive(TmMeProfileLayout)) !== null && record().landed(), 'the profile lands');
  }

  /**
   * The answer of `users/me/save`: the stored `me` document with the saved profile.
   *
   * @param user - The saved profile's members.
   * @returns The answer.
   */
  function saved(user: Partial<TmUserProfileView>): TmMeResult {
    const me = TestBed.inject(TmLaunchCache).docs.me()!;
    return { ...me, user: { ...me.user, ...user } };
  }

  /**
   * A Language & region field's select.
   *
   * @param field - The field's element, such as `tm-region-field`.
   * @returns Its harness.
   */
  async function fieldSelect(field: string): Promise<TmSelectHarness> {
    return (await loader().getChildLoader(field)).getHarness(TmSelectHarness);
  }

  /**
   * The option texts of a select, the default option first.
   *
   * @param target - The select.
   * @returns The texts.
   */
  async function options(target: TmSelectHarness): Promise<string[]> {
    await target.open();
    const texts = await Promise.all((await target.getOptions()).map((option) => option.getText()));
    await target.close();
    return texts;
  }

  /** The Language & region section's status line. */
  function status(): string {
    return document.querySelector('.tm-me-region__status')?.textContent?.trim() ?? '';
  }

  /** Waits for a timer's span of real time, as the locale write's coalescing delay needs. */
  async function wait(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await tmSettle();
  }

  // --- The nav ---

  describe('the nav', () => {
    it('marks the current section, follows a link to the next, and opens Account in a new tab', async () => {
      await start();
      await open('/17/me/region', 'Language & region');

      expect(document.querySelector('tm-me-hub nav')?.getAttribute('aria-labelledby')).toBe(document.querySelector('tm-me-hub nav h2')?.id);
      expect(document.querySelector('tm-me-hub nav h2')?.textContent?.trim()).toBe('My settings');
      expect(navLinks()).toEqual([
        { name: 'Profile', current: null },
        { name: 'Language & region', current: 'page' },
        { name: 'Display', current: null },
        { name: 'Notifications', current: null },
        { name: 'Account (opens in a new tab)', current: null },
      ]);
      const account = [...document.querySelectorAll<HTMLAnchorElement>('tm-me-hub nav a')].at(-1)!;
      expect([account.target, account.rel]).toEqual(['_blank', 'noopener']);
      expect(account.href).toBe(`${ACCOUNT_URL}&return_url=${encodeURIComponent(location.href)}&ui_locales=en`);
      expect(document.title).toBe('Language & region · My settings · Acme');

      // A link is a navigation: the URL, the current link, the heading, focus and the title follow.
      document.querySelector<HTMLAnchorElement>('tm-me-hub nav a[href="/17/me/display"]')!.click();
      await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/me/display', 'the display section opens');
      await tmSettleUntil(() => document.activeElement === title(), 'focus moves to the heading');
      expect(title()?.textContent?.trim()).toBe('Display');
      expect(navLinks().find((link) => link.current === 'page')?.name).toBe('Display');
      expect(document.title).toBe('Display · My settings · Acme');
    });

    it("draws Notifications' link with Lucide's bell", async () => {
      await start();
      await open('/17/me/display', 'Display');
      const svg = document.querySelector('tm-me-hub nav a[href="/17/me/notifications"] tm-icon svg')!;
      const drawn = [...svg.children].map((child) => [child.tagName, Object.fromEntries([...child.attributes].map((attribute) => [attribute.name, attribute.value]))]);
      expect(drawn).toEqual(Bell.map(([tag, attributes]) => [tag, Object.fromEntries(Object.entries(attributes).map(([name, value]) => [name, String(value)]))]));
    });

    it('offers the same links in a menu below md, its button naming the current section', async () => {
      await page.viewport(600, 900);
      await start();
      await open('/17/me/display', 'Display');

      expect(document.querySelector('tm-me-hub nav')).toBeNull();
      const trigger = await loader().getHarness(TmMenuTriggerHarness);
      expect(await trigger.getText()).toBe('Display');
      await trigger.open();
      const menu = await trigger.getMenu();
      expect(await menu.getItemLabels()).toEqual([...SECTIONS, 'Account']);
      expect([...document.querySelectorAll('[aria-current="page"]')].map((item) => item.textContent?.trim())).toEqual(['Display']);
      expect(await menu.getLinkHref('Language & region')).toBe('/17/me/region');

      await menu.clickItem('Notifications');
      await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/me/notifications', 'the notifications section opens');
      expect(await trigger.getText()).toBe('Notifications');
    });

    it('leaves Account out while the distribution document names no account page', async () => {
      rig = await tmEntityRig();
      await open('/17/me/display', 'Display');
      expect(navLinks().map((link) => link.name)).toEqual(SECTIONS);
    });

    it('says a tenant-scoped section applies in this tenant only to a member of several, never on Display', async () => {
      await start({}, 2);
      await open('/17/me/region', 'Language & region');
      expect(document.querySelector('.tm-me-hub__scope')?.textContent?.trim()).toBe('Applies in Acme Trading only.');
      await open('/17/me/display', 'Display');
      expect(document.querySelector('.tm-me-hub__scope')).toBeNull();
      await open('/17/me', 'Profile');
      await landed();
      expect(document.querySelector('tm-me-profile-layout tm-scope-line')?.textContent?.trim()).toBe('Applies in Acme Trading only.');
    });

    it("publishes each section's page context: Language & region and Display in edit mode, and clean while nothing failed to save", async () => {
      await start();
      const contexts = TestBed.inject(TmPageContexts);
      await open('/17/me/region', 'Language & region');
      expect([contexts.current()?.kind, contexts.current()?.routeTemplate, contexts.current()?.state()]).toEqual([
        'settings',
        '/:t/me/region',
        { category: 'region', mode: 'edit', dirty: false },
      ]);
      await open('/17/me/display', 'Display');
      expect([contexts.current()?.routeTemplate, contexts.current()?.title()]).toEqual(['/:t/me/display', 'Display']);
      await open('/17/me/profile', 'Profile');
      await landed();
      expect([contexts.current()?.kind, contexts.current()?.state()]).toEqual(['settings', { category: 'profile', mode: 'view', dirty: false }]);
    });
  });

  // --- Profile ---

  describe('Profile', () => {
    it('shows on the bare route without rewriting it, from the stored documents, with no request', async () => {
      await start();
      holdUserReads();
      const before = rig.api.calls().length;
      await open('/17/me', 'Profile');
      await landed();

      expect(TestBed.inject(Location).path()).toBe('/17/me');
      expect(navLinks()[0]).toEqual({ name: 'Profile', current: 'page' });
      expect(record().model().name1).toBe('Farah');
      expect(document.querySelector('tm-me-profile-layout')?.textContent).toContain('Farah');
      expect(document.title).toBe('Profile · My settings · Acme');
      expect(callsSince(before)).toEqual([]);
      expect(await (await profile()).isEnabled('edit')).toBe(true);
    });

    it('shows neither an Active badge nor an Actions menu, which a profile has no use for', async () => {
      await start();
      await open('/17/me', 'Profile');
      await landed();
      // The record's actions have loaded: their component stands in the toolbar.
      await tmSettleUntil(() => document.querySelector('tm-me-hub tm-details-actions') !== null, 'the record actions load');
      await tmSettle();
      expect(document.querySelector('tm-me-hub .tm-details__actions')).toBeNull();
      expect(document.querySelector('tm-me-hub .tm-details__badge')).toBeNull();
    });

    it("stands the scope line at the band's padding, with the card one gap under it", async () => {
      await start({}, 2);
      await open('/17/me', 'Profile');
      await landed();
      for (const { width, padding } of [
        { width: 1280, padding: 14 },
        { width: 412, padding: 10 },
      ]) {
        await page.viewport(width, 900);
        await tmSettle();
        const band = document.querySelector('tm-me-hub .tm-details__band')!;
        // The tokens are not loaded here, so the test sets the band's padding, which they would give.
        (band as HTMLElement).style.setProperty('--tm-details-band-padding', `${padding}px`);
        const top = band.getBoundingClientRect().top;
        const line = document.querySelector('tm-me-profile-layout tm-scope-line')!.getBoundingClientRect();
        const card = document.querySelector('tm-me-profile-layout tm-details-card')!.getBoundingClientRect();
        expect({ width, line: Math.abs(line.top - top - padding) <= 1, gap: Math.round(card.top - line.bottom) }).toEqual({ width, line: true, gap: 10 });
      }
    });

    it('asks before Cancel discards a signature that still uploads, and still offers Crop once the upload lands', async () => {
      await start();
      await open('/17/me/profile', 'Profile');
      await landed();
      let finish!: (blob: TmJsonObject) => void;
      rig.api.respond('blobs/user-signature', () => new Promise<TmJsonObject>((resolve) => (finish = resolve)));
      await (await profile()).click('edit');
      await tmSettleUntil(() => document.querySelector('tm-signature-field input[type="file"]') !== null, 'the signature editor loads');
      const signature = document.querySelector<HTMLElement>('tm-signature-field')!;

      await manualChangeDetection(async () => {
        // --- A picture picked and framed, its upload held ---
        const canvas = new OffscreenCanvas(300, 100);
        canvas.getContext('2d')!.fillRect(0, 0, 300, 100);
        const files = new DataTransfer();
        files.items.add(new File([await canvas.convertToBlob({ type: 'image/png' })], 'signature.png', { type: 'image/png' }));
        const input = signature.querySelector<HTMLInputElement>('input[type="file"]')!;
        input.files = files.files;
        input.dispatchEvent(new Event('change'));
        await tmSettleUntil(() => signature.querySelector('.tm-image__done') !== null && calls('blobs/user-signature').length === 1, 'the upload starts');
        signature.querySelector<HTMLElement>('.tm-image__done')!.click();
        await tmSettle();

        // --- Cancel asks, and Keep editing keeps the picture ---
        await (await profile()).click('cancel');
        expect(await answerLeave('Keep editing')).toBe('Discard changes?');
        expect(record().mode()).toBe('edit');

        // --- So does a sign-out: the tab answers that it holds unsaved work, though no draft holds the picture ---
        expect(TestBed.inject(TmDrafts).dirtyCount()).toBe(0);
        expect(TestBed.inject(ɵTM_STATE_PARTS).draftsService?.dirtyCount()).toBe(1);

        // --- The upload lands: the picture can still be framed again ---
        finish({ id: 61, kind: 'user-signature', contentType: 'image/png', size: '512' });
        await tmSettleUntil(() => record().model().signatureId === 61, 'the upload lands');
        await tmSettle();
      });
      expect(signature.querySelector('[data-tm-image-action="adjust"]')).not.toBeNull();
    });

    it('saves the eight members with the base stamp, and adopts the result as the me document', async () => {
      await start();
      await open('/17/me/profile', 'Profile');
      await landed();
      rig.api.respond('users/me/save', (call: TmFakeApiCall) => saved({ ...(call.body as TmJsonObject), modifiedAt: LATER } as Partial<TmUserProfileView>));

      await (await profile()).click('edit');
      await tmSettleUntil(() => record().mode() === 'edit', 'edit mode');
      record().model.update((model) => ({ ...model, contactEmail: 'farah@example.com', gender: 'Female' }));
      await tmSettle();
      await (await profile()).click('save');
      await tmSettleUntil(() => record().mode() === 'view', 'the save lands');

      expect(calls('users/me/save').map((call) => call.body)).toEqual([
        {
          name1: 'Farah',
          name2: null,
          name3: null,
          imageId: null,
          signatureId: null,
          gender: 'Female',
          contactEmail: 'farah@example.com',
          contactMobile: null,
          modifiedAt: STAMP,
          concurrency: 'Check',
        },
      ]);
      const me = TestBed.inject(TmLaunchCache).docs.me()!.user;
      expect([me.contactEmail, me.modifiedAt]).toEqual(['farah@example.com', LATER]);
      expect(rig.telemetry.recent().filter((item) => item.name === 'tm.admin.profile.saved').map((item) => item.props)).toEqual([{ outcome: 'ok' }]);
    });

    for (const outcome of ['lands', 'is refused']) {
      it(`counts as an own write of the tab, so one that ${outcome} after a later write's result asks for one sync`, async () => {
        await start();
        await open('/17/me/profile', 'Profile');
        await landed();
        let finish!: () => void;
        const held = new Promise<void>((resolve) => (finish = resolve));
        rig.api.respond('users/me/save', async (call: TmFakeApiCall) => {
          // The server's answer, whose bag is older than the write below.
          const answer = saved({ ...(call.body as TmJsonObject), modifiedAt: LATER } as Partial<TmUserProfileView>);
          await held;
          if (outcome === 'is refused') {
            throw conflict();
          }
          return answer;
        });
        await (await profile()).click('edit');
        await tmSettleUntil(() => record().mode() === 'edit', 'edit mode');
        record().model.update((model) => ({ ...model, gender: 'Female' }));
        await tmSettle();
        await manualChangeDetection(async () => (await profile()).click('save'));
        await tmSettleUntil(() => calls('users/me/save').length === 1, 'the save is sent');

        // --- A preferences write starts later and ends first ---
        const refresher = TestBed.inject(TmCacheRefresher);
        const end = refresher.ɵwriting(17);
        refresher.adopt(17, { preferences: { preferences: { 'nav.pinned': '[9]' }, preferencesTag: 'P9' } });
        end();
        await tmSettle();
        expect(calls('client/sync')).toEqual([]);

        finish();
        await tmSettleUntil(() => calls('client/sync').length > 0, 'the sync is sent');
        expect(calls('client/sync')).toHaveLength(1);
      });
    }

    it('never disables Edit while the stored profile moves under it, and a press at that moment edits the moved row', async () => {
      await start();
      await open('/17/me/profile', 'Profile');
      await landed();
      const edit = document.querySelector<HTMLButtonElement>('.tm-details__edit')!;
      const flips: boolean[] = [];
      // The press comes the moment the profile's new copy is being taken, as when the launch's own refresh of it lands.
      const watch = new MutationObserver(() => flips.push(edit.disabled));
      watch.observe(edit, { attributes: true, attributeFilter: ['disabled'] });
      onTestFinished(() => watch.disconnect());
      const docs = rig.docs;
      await rig.move({ ...docs, me: { ...docs.me!, user: { ...docs.me!.user, modifiedAt: LATER } } } satisfies TmLaunchDocs);
      await tmSettleUntil(() => record().entity()?.modifiedAt === LATER, 'the page takes the moved row');
      expect(flips).toEqual([]);

      edit.click();
      await tmSettleUntil(() => record().mode() === 'edit', 'edit mode');
      expect(record().base()?.modifiedAt).toBe(LATER);
    });

    it('rebases an edit over a locale change, so Save sends the new stamp and meets no conflict', async () => {
      await start();
      await open('/17/me/profile', 'Profile');
      await landed();
      // The server refuses any stamp but the row's current one.
      let current = STAMP;
      rig.api.respond('users/me/locale', () => {
        current = LATER;
        return { preferredRegion: 'GB', modifiedAt: LATER, preferencesTag: 'P2' };
      });
      rig.api.respond('users/me/save', (call: TmFakeApiCall) => {
        const body = call.body as { readonly modifiedAt: string };
        if (body.modifiedAt !== current) {
          throw conflict();
        }
        return saved({ ...(call.body as TmJsonObject), modifiedAt: '2026-11-21T00:00:00.0000000+00:00' } as Partial<TmUserProfileView>);
      });

      await (await profile()).click('edit');
      await tmSettleUntil(() => record().mode() === 'edit', 'edit mode');
      record().model.update((model) => ({ ...model, contactMobile: '+966500000000' }));
      await tmSettle();

      // The session menu's switch: the localization applies it and the locale write saves it.
      TestBed.inject(TmLocalization).setLocale({ region: 'GB' });
      await tmSettleUntil(() => record().base()?.modifiedAt === LATER, 'the edit rebases');
      expect(record().model().contactMobile).toBe('+966500000000');
      expect(record().dirty()).toBe(true);

      await (await profile()).click('save');
      await tmSettleUntil(() => record().mode() === 'view', 'the save lands');
      expect(calls('users/me/save').map((call) => (call.body as { readonly modifiedAt: string }).modifiedAt)).toEqual([LATER]);
      expect(document.querySelector('tm-modal-shell')).toBeNull();
    });

    it('keeps every field editable when a locale change rebases an edit nothing has changed yet', async () => {
      await start();
      await open('/17/me/profile', 'Profile');
      await landed();
      rig.api.respond('users/me/locale', () => ({ preferredRegion: 'GB', modifiedAt: LATER, preferencesTag: 'P2' }));
      // The mobile number's editor, which the stored row leaves empty: the wire omits its member.
      const mobile = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('[data-tm-field="ContactMobile"] input');
      expect(Object.hasOwn(TestBed.inject(TmLaunchCache).docs.me()!.user, 'contactMobile')).toBe(false);

      await (await profile()).click('edit');
      await tmSettleUntil(() => record().mode() === 'edit' && mobile() !== null, 'edit mode, with the mobile number editable');

      // The session menu's switch, before any change: the clean edit follows the moved row.
      TestBed.inject(TmLocalization).setLocale({ region: 'GB' });
      await tmSettleUntil(() => record().base()?.modifiedAt === LATER, 'the edit rebases');
      await tmSettle();
      expect(record().dirty()).toBe(false);
      expect(record().model().contactMobile).toBeNull();
      expect(mobile()).not.toBeNull();
      expect(document.querySelector('[data-tm-field="ContactMobile"] .tm-field__lock')).toBeNull();
    });

    it('shows the moved row on a Cancel after a locale change rebased the edit, and the next Edit saves with its stamp', async () => {
      await start();
      await open('/17/me/profile', 'Profile');
      await landed();
      // The server refuses any stamp but the row's current one, which the locale write moves.
      let current = STAMP;
      rig.api.respond('users/me/locale', () => {
        current = LATER;
        return { preferredRegion: 'GB', modifiedAt: LATER, preferencesTag: 'P2' };
      });
      checkStamp(() => current);

      // --- Edit, the session menu's switch while the edit is clean, then Cancel ---
      await (await profile()).click('edit');
      await tmSettleUntil(() => record().mode() === 'edit', 'edit mode');
      TestBed.inject(TmLocalization).setLocale({ region: 'GB' });
      await tmSettleUntil(() => record().base()?.modifiedAt === LATER, 'the edit rebases');
      await (await profile()).click('cancel');
      await tmSettleUntil(() => record().mode() === 'view', 'view mode');
      // The page shows the moved row, not the one the edit started from.
      expect([record().model().modifiedAt, record().model().preferredRegion]).toEqual([LATER, 'GB']);

      // --- Edit again, change a field and Save: the save sends the moved row's stamp ---
      await (await profile()).click('edit');
      await tmSettleUntil(() => record().mode() === 'edit', 'edit mode again');
      record().model.update((model) => ({ ...model, contactMobile: '+966500000000' }));
      await tmSettle();
      await (await profile()).click('save');
      await tmSettleUntil(() => record().mode() === 'view', 'the save lands');
      expect(calls('users/me/save').map((call) => (call.body as { readonly modifiedAt: string }).modifiedAt)).toEqual([LATER]);
      expect(document.querySelector('tm-modal-shell')).toBeNull();
    });

    it('resumes a draft after a reload over a locale change with the new stamp, so Save meets no conflict', async () => {
      await reloadWithDraft({ preferredRegion: 'GB', modifiedAt: LATER });
      checkStamp(() => LATER);
      expect([record().model().contactMobile, record().model().preferredRegion, record().base()?.modifiedAt]).toEqual(['+966500000000', 'GB', LATER]);
      expect(rig.telemetry.recent().filter((item) => item.name === 'tm.details.draft-restored').map((item) => item.props)).toEqual([
        { mode: 'edit', stale: false, saving: false, reconciled: false },
      ]);

      await (await profile()).click('save');
      await tmSettleUntil(() => record().mode() === 'view', 'the save lands');
      expect(calls('users/me/save').map((call) => (call.body as { readonly modifiedAt: string }).modifiedAt)).toEqual([LATER]);
      expect(document.querySelector('tm-modal-shell')).toBeNull();
    });

    it("keeps the draft's stamp when it resumes over a move that changed a profile member", async () => {
      await reloadWithDraft({ name1: 'Farah K.', modifiedAt: LATER });
      expect([record().model().contactMobile, record().model().name1, record().base()?.modifiedAt]).toEqual(['+966500000000', 'Farah K.', STAMP]);
      expect(rig.telemetry.recent().filter((item) => item.name === 'tm.details.draft-restored').map((item) => item.props)).toEqual([
        { mode: 'edit', stale: true, saving: false, reconciled: false },
      ]);
    });

    it('asks before a dirty Profile leaves for another section, and stays until the question is answered', async () => {
      await start();
      await open('/17/me/profile', 'Profile');
      await landed();
      await editMobile();
      const location = TestBed.inject(Location);

      document.querySelector<HTMLAnchorElement>('tm-me-hub nav a[href="/17/me/region"]')!.click();
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question shows');
      expect(location.path()).toBe('/17/me/profile');
      expect(await answerLeave('Stay')).toBe('Leave without saving?');
      await tmSettle();
      expect([location.path(), record().mode(), record().model().contactMobile]).toEqual(['/17/me/profile', 'edit', '+966500000000']);

      // Asked again, Discard changes leaves for the section.
      document.querySelector<HTMLAnchorElement>('tm-me-hub nav a[href="/17/me/region"]')!.click();
      await answerLeave('Discard changes');
      await tmSettleUntil(() => location.path() === '/17/me/region', 'the section opens');
      await tmSettleUntil(() => title()?.textContent?.trim() === 'Language & region', 'its heading shows');
    });

    it("keeps the base when a move changed a profile member, so Save meets the server's conflict", async () => {
      await start();
      await open('/17/me/profile', 'Profile');
      await landed();
      await (await profile()).click('edit');
      await tmSettleUntil(() => record().mode() === 'edit', 'edit mode');

      // Another tab saved a new name.
      const docs = rig.docs;
      await rig.move({ ...docs, me: { ...docs.me!, user: { ...docs.me!.user, name1: 'Farah K.', modifiedAt: LATER } } } satisfies TmLaunchDocs);
      await tmSettle();
      expect(record().base()?.modifiedAt).toBe(STAMP);
    });
  });

  // --- Language & region ---

  describe('Language & region', () => {
    it('renders the stored values with no request, and coalesces two changes within 600 ms into one write', async () => {
      await start();
      holdUserReads();
      const before = rig.api.calls().length;
      await open('/17/me/region', 'Language & region');
      await tmSettleUntil(() => document.querySelector('tm-me-region tm-region-field tm-select') !== null, 'the fields render');
      expect(callsSince(before)).toEqual([]);
      expect(await (await fieldSelect('tm-time-zone-field')).getTriggerText()).toBe('Tenant default (Asia/Riyadh)');

      rig.api.respond('users/me/locale', (call: TmFakeApiCall) => ({ preferredRegion: (call.body as { readonly region?: string }).region, modifiedAt: LATER, preferencesTag: 'P2' }));
      const region = await fieldSelect('tm-region-field');
      const [, first, second] = await options(region);
      await region.selectOption(first!);
      await region.selectOption(second!);
      // An option reads its label and a sample under it; the trigger shows the label alone, at once.
      const shown = await region.getTriggerText();
      expect([shown !== '', second!.startsWith(shown), first!.startsWith(shown)]).toEqual([true, true, false]);
      await tmSettleUntil(() => calls('users/me/locale').length === 1, 'the write goes out');
      await wait(800);
      expect(calls('users/me/locale')).toHaveLength(1);
      await tmSettleUntil(() => status() === 'All changes saved', 'the save lands');
      const sent = calls('users/me/locale')[0]!.body as { readonly region: string };
      expect(Object.keys(sent)).toEqual(['region']);
      expect(TestBed.inject(TmLaunchCache).docs.me()?.user.preferredRegion).toBe(sent.region);

      // "Tenant default" sends the member in reset.
      rig.api.respond('users/me/locale', { modifiedAt: '2026-11-21T00:00:00.0000000+00:00', preferencesTag: 'P3' });
      await region.selectOption((await options(region))[0]!);
      await tmSettleUntil(() => calls('users/me/locale').length === 2, 'the reset goes out');
      expect(calls('users/me/locale')[1]!.body).toEqual({ reset: ['Region'] });
      await tmSettleUntil(() => status() === 'All changes saved', 'the reset lands');
      expect(await region.isPlaceholderShown()).toBe(true);
    });

    it('takes back a choice whose files did not load, so that the field says what is in force and the same choice can be made again', async () => {
      // A calendar whose module is lost, as the browser reports it.
      let loads = 0;
      const load = (): Promise<never> => {
        loads++;
        return Promise.reject(new TypeError('Failed to fetch dynamically imported module: https://acme.example/chunk-ABC.js'));
      };
      await start({ calendars: ['gc', 'uq'], calendarDefinitions: [{ code: 'uq', load }] });
      await open('/17/me/region', 'Language & region');
      await tmSettleUntil(() => document.querySelector('tm-me-region tm-calendar-field tm-select') !== null, 'the fields render');
      const calendar = await fieldSelect('tm-calendar-field');
      expect(await calendar.isPlaceholderShown()).toBe(true);

      for (const attempt of [1, 2]) {
        await calendar.selectOption((await options(calendar)).at(-1)!);
        await tmSettleUntil(() => document.querySelector('.tm-toast') !== null, 'the message shows');
        await tmSettle();
        expect([loads, await calendar.isPlaceholderShown()]).toEqual([attempt, true]);
        document.querySelector<HTMLButtonElement>('.tm-toast__close')!.click();
        await tmSettleUntil(() => document.querySelector('.tm-toast') === null, 'the message goes');
      }
      expect(calls('users/me/locale')).toEqual([]);
    });

    it("says a refused write couldn't be saved, marks its field with the server's message, and saves on Try again", async () => {
      await start();
      await open('/17/me/region', 'Language & region');
      await tmSettleUntil(() => document.querySelector('tm-me-region tm-region-field tm-select') !== null, 'the fields render');
      rig.api.respond('users/me/locale', () => {
        throw invalid('region', 'This region is not offered.');
      });
      const region = await fieldSelect('tm-region-field');
      await region.selectOption((await options(region))[1]!);
      await tmSettleUntil(() => status() === "Couldn't save your changes", 'the write is refused');

      const field = await (await loader().getChildLoader('tm-region-field')).getHarness(TmFormFieldHarness);
      expect(await field.getErrorTexts()).toEqual(['This region is not offered.']);
      const retry = [...document.querySelectorAll<HTMLButtonElement>('tm-me-region button')].find((button) => button.textContent?.trim() === 'Try again')!;
      expect(retry).toBeDefined();
      // The refused choice waits in memory alone, so the page says that it holds something unsaved.
      const state = (): unknown => TestBed.inject(TmPageContexts).current()?.state();
      expect(state()).toEqual({ category: 'region', mode: 'edit', dirty: true });

      rig.api.respond('users/me/locale', (call: TmFakeApiCall) => ({ preferredRegion: (call.body as { readonly region?: string }).region, modifiedAt: LATER, preferencesTag: 'P2' }));
      retry.click();
      await tmSettleUntil(() => status() === 'All changes saved', 'Try again saves');
      expect(state()).toEqual({ category: 'region', mode: 'edit', dirty: false });
      expect(calls('users/me/locale').map((call) => call.body)).toEqual([calls('users/me/locale')[0]!.body, calls('users/me/locale')[0]!.body]);
      expect(document.querySelector('tm-me-region button')).toBeNull();
    });

    it("shows another tenant's refusal neither in its status nor with Try again", async () => {
      await start({}, 2);
      await open('/17/me/region', 'Language & region');
      await tmSettleUntil(() => document.querySelector('tm-me-region tm-region-field tm-select') !== null, 'the fields render');
      rig.api.respond('users/me/locale', () => {
        throw invalid('region', 'This region is not offered.');
      });
      const region = await fieldSelect('tm-region-field');
      await region.selectOption((await options(region))[1]!);
      await tmSettleUntil(() => status() === "Couldn't save your changes", 'the write is refused');

      // The tab enters tenant 18, where nothing was refused.
      await tmWarmTenant(rig.store, { ...TM_T17, tenantId: 18 }, { ...rig.docs, settings: { ...rig.docs.settings, tenantId: 18 }, tenant: { ...rig.docs.tenant, id: 18 } });
      await open('/18/me/region', 'Language & region');
      await tmSettleUntil(() => document.querySelector('tm-me-region tm-region-field tm-select') !== null, 'the fields render');
      expect(status()).toBe('');
      expect(document.querySelector('tm-me-region button')).toBeNull();
      expect(TestBed.inject(TmPageContexts).current()?.state()).toEqual({ category: 'region', mode: 'edit', dirty: false });
      const field = await (await loader().getChildLoader('tm-region-field')).getHarness(TmFormFieldHarness);
      expect(await field.getErrorTexts()).toEqual([]);
    });

    it('applies the automatic time zone at once, on this device', async () => {
      await start();
      await open('/17/me/region', 'Language & region');
      const auto = await (await loader().getChildLoader('tm-auto-time-zone')).getHarness(TmCheckboxHarness);
      expect(await auto.getLabelText()).toBe("Change my time zone automatically when this device's time zone changes");
      expect(await auto.isChecked()).toBe(false);

      await auto.toggle();
      expect(await auto.isChecked()).toBe(true);
      await tmSettleUntil(() => TestBed.inject(TmDeviceZone).auto(), 'the device stores the choice');
      expect(await auto.isChecked()).toBe(true);
      expect(calls('users/me/locale')).toEqual([]);
    });
  });

  // --- Display ---

  describe('Display', () => {
    it("sets the theme on the device and the tenant's pinned bar at once", async () => {
      await start();
      rig.api.respond('users/me/preferences/set', { preferences: { 'nav.pinnedBarVisible': 'false' }, preferencesTag: 'P2' });
      await open('/17/me/display', 'Display');
      const theme = await loader().getHarness(TmSegmentedHarness);
      expect(await theme.getLabels()).toEqual(['System', 'Light', 'Dark']);

      await theme.check('Dark');
      expect(TestBed.inject(TmTheme).setting()).toBe('dark');
      const pinned = await loader().getHarness(TmSwitchHarness);
      expect(await pinned.getLabelText()).toBe('Show the pinned bar');
      expect(await pinned.isChecked()).toBe(true);
      await pinned.toggle();
      expect(TestBed.inject(TmPreferences).get(tmPinnedBarVisibleKey)()).toBe(false);
      await tmSettleUntil(() => calls('users/me/preferences/set').length === 1, 'the curated key flushes at once');
      TestBed.inject(TmTheme).set('system');
    });
  });

  // --- Notifications ---

  describe('Notifications', () => {
    it("frames the notification settings under the hub's heading, with their page context", async () => {
      await start();
      rig.api.respond('notification-preferences/get', []);
      await open('/17/me/notifications', 'Notifications');
      await tmSettleUntil(() => document.querySelector('tm-me-hub tm-notification-settings-page') !== null, 'the settings render');

      expect(document.title).toBe('Notifications · My settings · Acme');
      expect(navLinks().find((link) => link.current === 'page')?.name).toBe('Notifications');
      const contexts = TestBed.inject(TmPageContexts);
      expect([contexts.current()?.routeTemplate, (contexts.current()?.state() as { readonly category: string }).category]).toEqual(['/:t/me/notifications', 'notifications']);
    });

    it("says a change's save status in the header, with Try again after a failure, and takes no room for it over the cards", async () => {
      await start();
      rig.api.respond('notification-preferences/get', []);
      rig.api.respond('notification-preferences/save', () => {
        throw new TmApiError({ kind: 'server', status: 500 });
      });
      await open('/17/me/notifications', 'Notifications');
      const line = (): HTMLElement => document.querySelector<HTMLElement>('tm-me-hub tm-page-header .tm-me-hub__status-line')!;
      const cell = (): HTMLInputElement | undefined =>
        [...document.querySelectorAll<HTMLInputElement>('.tm-notification-settings__grid input')].find((input) => !input.disabled);
      await tmSettleUntil(() => cell() !== undefined, 'the switches render');
      expect(line().textContent?.trim()).toBe('');
      expect(document.querySelector('.tm-notification-settings__header')).toBeNull();

      cell()!.click();
      await tmSettleUntil(() => line().querySelector('button') !== null, 'the save fails');
      expect(line().querySelector('[role="status"]')?.textContent?.trim()).toBe("Couldn't save your changes");
      rig.api.respond('notification-preferences/save', (call: TmFakeApiCall) => call.body);
      line().querySelector('button')!.click();
      await tmSettleUntil(() => line().textContent?.trim() === 'All changes saved', 'the save succeeds');
      expect(line().querySelector('button')).toBeNull();
    });
  });

  // --- The tenant's state ---

  describe("the tenant's state", () => {
    it('disables Profile alone on a read-only tenant', async () => {
      await start({ state: 'ReadOnly' });
      await open('/17/me', 'Profile');
      await landed();
      const harness = await profile();
      expect(await harness.isEnabled('edit')).toBe(false);
      expect(await harness.getDisabledReason('edit')).toBe('Acme Trading is read-only.');

      await open('/17/me/region', 'Language & region');
      await tmSettleUntil(() => document.querySelector('tm-me-region tm-region-field tm-select') !== null, 'the fields render');
      expect(await (await fieldSelect('tm-region-field')).isDisabled()).toBe(false);
      expect(await loader().getAllHarnesses(TmAlertHarness)).toEqual([]);
      await open('/17/me/display', 'Display');
      expect(await (await loader().getHarness(TmSwitchHarness)).isDisabled()).toBe(false);
    });

    it('disables every control that writes to a frozen tenant under its notice, but not the theme or the automatic time zone', async () => {
      await start({ state: 'Frozen' });
      // The alert reads its kind first, for a screen reader.
      const notice = "Info:Acme Trading is under maintenance, so these settings can't change now.";
      await open('/17/me', 'Profile');
      await landed();
      expect(await (await profile()).isEnabled('edit')).toBe(false);
      expect(await (await loader().getHarness(TmAlertHarness)).getText()).toBe(notice);

      await open('/17/me/region', 'Language & region');
      await tmSettleUntil(() => document.querySelector('tm-me-region tm-region-field tm-select') !== null, 'the fields render');
      expect(await (await loader().getHarness(TmAlertHarness)).getText()).toBe(notice);
      for (const field of ['tm-language-field', 'tm-calendar-field', 'tm-time-zone-field', 'tm-region-field']) {
        expect({ field, disabled: await (await fieldSelect(field)).isDisabled() }).toEqual({ field, disabled: true });
      }
      expect(await (await loader().getHarness(TmCheckboxHarness)).isDisabled()).toBe(false);

      await open('/17/me/display', 'Display');
      expect(await (await loader().getHarness(TmSwitchHarness)).isDisabled()).toBe(true);
      expect(await (await loader().getHarness(TmSegmentedHarness)).isDisabled('Dark')).toBe(false);
    });
  });
});
