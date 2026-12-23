// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location, NgComponentOutlet } from '@angular/common';
import { SpyLocation } from '@angular/common/testing';
import { type HarnessLoader, manualChangeDetection } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, type TmJsonObject, TmPageContexts, type TmSecurableMetadata } from '@tellma/core';
import { TmDetailsKit, TmFieldGroup, ɵTM_DETAILS_RECORD, type ɵTmDetailsRecordState } from '@tellma/core/details';
import { TmEntityActions, type TmEntityActionOutcome } from '@tellma/core/entity';
import { TmDetailsPageHarness, type TmFakeApiCall, type TmFakeDetails, TmFieldHarness, TmMembershipsHarness, tmFakeDetails } from '@tellma/core-testing';
import { TM_NOW } from '@tellma/core-ui';
import { tmIsApplePlatform } from '@tellma/core-ui/keys';
import { TmTabGroupHarness } from '@tellma/core-ui-testing';
import { ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { TmMeProfileLayout } from '../me/tm-me-profile-layout';
import { TmUserDetails, TmUserStateBadge } from './tm-user-details';

// The user page over the recorded user model, its layout rendered in a fake
// details record: the tabs inside the card, the invitation state's badge,
// the fields a person and a service account show, the memberships grid
// with its Period words, its window editor writing both bounds as one undo
// step on a stored row and on the placeholder row, the places its errors
// land and where a summary item takes the user, the Role picker's filter,
// the signature on its paper and while it uploads, the Sign-in tab in each state with every
// delivery answer, and the Access tab's checks as the tabs switch. The Invite and Issue credentials dialogs open through the
// entity's actions as the page opens them, over the fake server: every
// invite outcome, the results a 502 got to reported on close, a step-up's
// question, the sandbox and sensitive lines, and the credentials shown
// once, never reaching a page context, storage, the telemetry or the
// outcome, however the dialog closes, Back asking first.

/** 09:00 on 20 Nov 2026, three hours ahead of UTC. */
const NOW = Date.parse('2026-11-20T09:00:00+03:00');

/** An hour, in milliseconds. */
const HOUR = 3_600_000;

/**
 * A user as `users/get` returns it.
 *
 * @param patch - What differs from a joined person with three memberships.
 * @returns The user.
 */
function user(patch: TmJsonObject = {}): TmJsonObject {
  return {
    id: 7,
    name1: 'Huda',
    kind: 'Individual',
    email: 'huda@example.com',
    state: 'Joined',
    joinedAt: '2026-11-01T08:00:00+03:00',
    isActive: true,
    roleMemberships: [
      { id: 71, userId: 7, roleId: 3, startsAt: null, endsAt: null, notes: null },
      { id: 72, userId: 7, roleId: 4, startsAt: '2026-11-01T00:00:00+03:00', endsAt: '2026-11-19T00:00:00+03:00', notes: 'Audit' },
      { id: 73, userId: 7, roleId: 3, startsAt: '2026-11-25T14:00:00+03:00', endsAt: '2026-11-25T15:00:00+03:00', notes: null },
    ],
    createdAt: '2026-11-01T08:00:00.0000000+00:00',
    createdById: 1,
    modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
    modifiedById: 1,
    ...patch,
  };
}

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-user-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestUserHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/** A layout of Kind, an enum the declaration leaves as text, and State, which it lists among its badges. */
@Component({
  selector: 'tm-test-user-enums',
  imports: [TmDetailsKit],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-field path="Kind" /><tm-field path="State" />`,
})
class TmTestUserEnums {}

/** What a spec drives once the layout renders. */
interface TmTestRendered {
  /** The fake details context. */
  readonly details: TmFakeDetails<TmJsonObject>;
  /** The record's state behind it. */
  readonly record: ɵTmDetailsRecordState<TmJsonObject>;
  /** The fixture. */
  readonly fixture: ComponentFixture<TmTestUserHost>;
  /** The fixture's harness loader. */
  readonly loader: HarnessLoader;
}

/**
 * Sends a key with the platform's Mod to an element, as the user does.
 *
 * @param target - The element.
 * @param key - The key.
 */
function modKey(target: Element, key: string): void {
  const apple = tmIsApplePlatform();
  target.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: !apple, metaKey: apple, bubbles: true, cancelable: true }));
}

/** The open modals, topmost last. */
function modals(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('tm-modal-shell')];
}

/**
 * Clicks a button of the topmost modal by its text, and settles.
 *
 * @param text - The button's text.
 */
async function choose(text: string): Promise<void> {
  const button = [...modals().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].find((candidate) => candidate.textContent?.trim() === text);
  expect(button, `a button "${text}"`).toBeDefined();
  button!.click();
  await tmSettle();
}

describe('the user page', () => {
  let rig: TmEntityRig;

  /**
   * Starts the app as the system user, the clock at `now`.
   *
   * @param options - The rig's options.
   * @param now - The clock.
   */
  async function start(options: TmEntityRigOptions = {}, now: () => number = () => NOW): Promise<void> {
    rig = await tmEntityRig({ access: { isSystem: true }, providers: [{ provide: TM_NOW, useValue: now }], ...options });
    rig.names.remember('core.User', [
      { id: 7, name1: 'Huda' },
      { id: 8, name1: 'Omar' },
      { id: 9, name1: 'Billing bot' },
    ]);
    rig.names.remember('core.Role', [
      { id: 3, name1: 'Clerk' },
      { id: 4, name1: 'Auditor' },
    ]);
  }

  /**
   * Renders the user layout over a user.
   *
   * @param record - The user, or `null` for a new one.
   * @param layout - The layout.
   * @returns What the spec drives.
   */
  async function render(record: TmJsonObject | null = user(), layout: Type<unknown> = TmUserDetails): Promise<TmTestRendered> {
    const details = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>(
        record === null
          ? { entity: 'core.User', mode: 'create' }
          : { entity: 'core.User', record: { entity: record, related: {}, extras: { permissions: [], activity: { columns: [{ name: 'UserId' }, { name: 'LastActiveAt' }], rows: [[7, '2026-11-20T08:00:00+03:00']] } } } },
      ),
    );
    const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
    const fixture = TestBed.createComponent(TmTestUserHost);
    fixture.componentRef.setInput('layout', layout);
    fixture.componentRef.setInput('injector', injector);
    await tmSettleUntil(() => fixture.nativeElement.querySelector('tm-user-memberships tm-grid') !== null || layout !== TmUserDetails, 'the layout renders');
    await tmSettle();
    return { details, record: injector.get(ɵTM_DETAILS_RECORD) as ɵTmDetailsRecordState<TmJsonObject>, fixture, loader: TestbedHarnessEnvironment.loader(fixture) };
  }

  /**
   * Switches to edit mode and waits for the placeholder row, which shows once the edit columns load.
   *
   * @param rendered - The rendering.
   */
  async function edit(rendered: TmTestRendered): Promise<void> {
    rendered.details.edit();
    await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-user-memberships .tm-grid__row--placeholder') !== null, 'the edit columns load');
    await tmSettle();
  }

  /**
   * The memberships in the working copy.
   *
   * @param rendered - The rendering.
   * @returns The rows.
   */
  function memberships(rendered: TmTestRendered): TmJsonObject[] {
    return rendered.details.model()['roleMemberships'] as TmJsonObject[];
  }

  /**
   * Commits the open Period pane with Mod+Enter, from its first choice.
   *
   * @param rendered - The rendering.
   */
  async function commitPane(rendered: TmTestRendered): Promise<void> {
    modKey(rendered.fixture.nativeElement.querySelector('[data-tm-popup] input[type="radio"]')!, 'Enter');
    await tmSettle();
  }

  /**
   * Closes the open Period pane with Escape, from its first choice, writing nothing.
   *
   * @param rendered - The rendering.
   */
  async function cancelPane(rendered: TmTestRendered): Promise<void> {
    rendered.fixture.nativeElement
      .querySelector('[data-tm-popup] input[type="radio"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await tmSettle();
  }

  /**
   * Undoes the grid's last change with Mod+Z on its active cell.
   *
   * @param rendered - The rendering.
   */
  async function undo(rendered: TmTestRendered): Promise<void> {
    modKey(rendered.fixture.nativeElement.querySelector('tm-user-memberships [role="gridcell"][tabindex="0"]')!, 'z');
    await tmSettle();
  }

  /**
   * The telemetry items of a name, by their properties.
   *
   * @param name - The item's name.
   * @returns Their properties.
   */
  function telemetry(name: string): Readonly<Record<string, unknown>>[] {
    return rig.telemetry
      .recent()
      .filter((item) => item.name === name)
      .map(({ props }) => props);
  }

  describe('the layout', () => {
    it('puts the Roles, Sign-in, Access and Signature tabs inside the card, below the fields', async () => {
      await start();
      const rendered = await render();
      const card: HTMLElement = rendered.fixture.nativeElement.querySelector('tm-details-card');
      expect(card.querySelector('tm-user-fields')).not.toBeNull();
      expect(card.querySelector('tm-user-tabs tm-details-tabs')).not.toBeNull();
      const tabs = await rendered.loader.getHarness(TmTabGroupHarness);
      const labels = await Promise.all((await tabs.getTabs()).map((tab) => tab.getLabel()));
      expect(labels.slice(1).map((label) => label.trim())).toEqual(['Signature', 'Sign-in', 'Access']);
      expect(await (await tabs.getSelectedTab())!.getLabel()).toBe(labels[0]);
    });

    it('shows the Access tab to a reader of roles only', async () => {
      await start({ access: { isSystem: false, securables: [{ resource: 'core.User', action: 'Read', hasFilter: false, hasDirectGrant: true }] } });
      const rendered = await render();
      const tabs = await rendered.loader.getHarness(TmTabGroupHarness);
      const labels = await Promise.all((await tabs.getTabs()).map((tab) => tab.getLabel()));
      expect(labels.map((label) => label.trim())).not.toContain('Access');
    });

    it("shows a person's contact and locale fields, the signature in its own tab, the email locked once invited", async () => {
      await start();
      const rendered = await render();
      const paths = async (): Promise<string[]> => Promise.all((await rendered.loader.getAllHarnesses(TmFieldHarness)).map((field) => field.getPath()));
      const fields = await paths();
      expect(fields.slice(0, 3)).toEqual(['Name', 'ImageId', 'Kind']);
      expect(fields).toEqual(expect.arrayContaining(['Email', 'ContactEmail', 'ContactMobile', 'Gender', 'PreferredLanguage', 'PreferredDigits']));
      expect(fields).not.toContain('SignatureId');
      await (await rendered.loader.getHarness(TmTabGroupHarness)).selectTab('Signature');
      expect(await paths()).toContain('SignatureId');
      await edit(rendered);
      const email = await rendered.loader.getHarness(TmFieldHarness.with({ path: 'Email' }));
      expect(await email.isLocked()).toBe(true);
      expect(await email.getHint()).toBe("Sign-in email. It can't change after the invitation is sent.");
    });

    it('shows a service account its name, image and kind only, and no Signature tab', async () => {
      await start();
      const rendered = await render(user({ kind: 'Service', state: null, email: null, subject: 'svc-7' }));
      const paths = await Promise.all((await rendered.loader.getAllHarnesses(TmFieldHarness)).map((field) => field.getPath()));
      // The audit card's fields follow the user's own.
      expect(paths.filter((path) => !/^(Created|Modified)/u.test(path))).toEqual(['Name', 'ImageId', 'Kind']);
      const labels = await Promise.all((await (await rendered.loader.getHarness(TmTabGroupHarness)).getTabs()).map((tab) => tab.getLabel()));
      expect(labels.map((label) => label.trim())).not.toContain('Signature');
    });

    it('shows an empty signature as the empty image box, 480 by 220, with the image glyph', async () => {
      await start();
      const rendered = await render();
      await (await rendered.loader.getHarness(TmTabGroupHarness)).selectTab('Signature');
      const signature: HTMLElement = rendered.fixture.nativeElement.querySelector('tm-signature-field');
      const paper = signature.querySelector('.tm-signature-field__paper--empty') as HTMLElement;
      expect(paper.getAttribute('role')).toBe('img');
      expect(paper.getAttribute('aria-label')).toBe('No signature');
      expect(paper.querySelector('tm-icon')).not.toBeNull();
      // The paper is 480 wide, or as wide as the tab allows on a narrower screen.
      const { width, height } = paper.getBoundingClientRect();
      expect(width).toBe(Math.min(480, paper.parentElement!.clientWidth));
      expect(height).toBeCloseTo((width * 220) / 480, 1);
    });

    it('draws a signature on its 480 by 220 paper, in its own tab, in the paper colour', async () => {
      await start();
      const paper = 'rgb(1, 2, 3)';
      document.documentElement.style.setProperty('--surface-paper', paper);
      try {
        const rendered = await render(user({ signatureId: 31 }));
        await (await rendered.loader.getHarness(TmTabGroupHarness)).selectTab('Signature');
        const box = rendered.fixture.nativeElement.querySelector('tm-signature-field .tm-signature-field__paper') as HTMLElement;
        expect(box.querySelector('img')!.getAttribute('src')).toBe('/17/blobs/user-signature/31');
        expect(box.querySelector('img')!.getAttribute('alt')).toBe('Signature');
        const { width, height } = box.getBoundingClientRect();
        expect(width).toBe(Math.min(480, box.parentElement!.clientWidth));
        expect(height).toBeCloseTo((width * 220) / 480, 1);
        expect(getComputedStyle(box).backgroundColor).toBe(paper);
      } finally {
        document.documentElement.style.removeProperty('--surface-paper');
      }
    });

    /** Picks a 300 by 100 picture in the signature's editor, as the file dialog hands it over, and waits for the crop pane. */
    async function pickSignature(signature: HTMLElement): Promise<void> {
      const canvas = new OffscreenCanvas(300, 100);
      canvas.getContext('2d')!.fillRect(0, 0, 300, 100);
      const files = new DataTransfer();
      files.items.add(new File([await canvas.convertToBlob({ type: 'image/png' })], 'signature.png', { type: 'image/png' }));
      const input = signature.querySelector<HTMLInputElement>('input[type="file"]')!;
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
      await tmSettleUntil(() => signature.querySelector('.tm-image__done') !== null, 'the crop pane opens');
    }

    /** Whether each control lies wholly inside a box, as a user needs to reach it. */
    function reachable(controls: readonly Element[], box: HTMLElement): boolean[] {
      const outer = box.getBoundingClientRect();
      return controls.map((control) => {
        const { left, right, width } = control.getBoundingClientRect();
        return width > 0 && left >= outer.left && right <= outer.right;
      });
    }

    for (const [viewport, dir] of [
      [390, 'ltr'],
      [390, 'rtl'],
      [320, 'ltr'],
      [320, 'rtl'],
    ] as const) {
      it(`keeps the signature's edit controls inside its tab at ${viewport} px, ${dir}`, async () => {
        await start();
        rig.api.respond('blobs/user-signature', () => ({ id: 61, kind: 'user-signature', contentType: 'image/png', size: '512' }));
        const rendered = await render();
        const page = rendered.fixture.nativeElement as HTMLElement;
        page.style.inlineSize = `${viewport}px`;
        page.dir = dir;
        await (await rendered.loader.getHarness(TmTabGroupHarness)).selectTab('Signature');
        await edit(rendered);
        const signature = page.querySelector<HTMLElement>('tm-signature-field')!;
        const panel = signature.closest<HTMLElement>('.tm-tab-group__panel')!;
        const image = signature.querySelector<HTMLElement>('tm-image')!;

        // The paper keeps its ratio as it narrows.
        const { width, height } = image.getBoundingClientRect();
        expect(width).toBeLessThanOrEqual(viewport);
        expect(width / height).toBeCloseTo(480 / 220, 1);

        // The crop bar's zoom and Done, then the three actions of a picked signature.
        await pickSignature(signature);
        expect(reachable([...signature.querySelectorAll('.tm-image__zoom, .tm-image__done')], panel)).toEqual([true, true]);
        signature.querySelector<HTMLElement>('.tm-image__done')!.click();
        await tmSettleUntil(() => signature.querySelectorAll('[data-tm-image-action]').length === 3, 'the actions show');
        expect(reachable([...signature.querySelectorAll('[data-tm-image-action]')], panel)).toEqual([true, true, true]);
      });
    }

    it("asks before the page's Cancel discards a signature that still uploads, and still offers Crop once the upload lands", async () => {
      await start();
      rig.api.respond('users/get', () => ({ entities: [user()], related: {}, extras: { permissions: [] } }));
      let finish!: (blob: TmJsonObject) => void;
      rig.api.respond('blobs/user-signature', () => new Promise<TmJsonObject>((resolve) => (finish = resolve)));
      await rig.router.navigateByUrl('/17/users/7');
      await tmSettleUntil(() => document.querySelector('tm-user-tabs tm-details-tabs') !== null, 'the user lands');
      const loader = TestbedHarnessEnvironment.loader(rig.router.fixture);
      const page = await loader.getHarness(TmDetailsPageHarness);
      await (await loader.getHarness(TmTabGroupHarness)).selectTab('Signature');
      await page.click('edit');
      await tmSettleUntil(() => document.querySelector('tm-signature-field input[type="file"]') !== null, 'the signature editor loads');
      const signature = document.querySelector<HTMLElement>('tm-signature-field')!;

      await manualChangeDetection(async () => {
        await pickSignature(signature);
        await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'blobs/user-signature'), 'the upload starts');
        signature.querySelector<HTMLElement>('.tm-image__done')!.click();
        await tmSettle();

        // --- Cancel asks, and Keep editing keeps the picture ---
        await page.click('cancel');
        await tmSettleUntil(() => modals().length === 1, 'the question opens');
        expect(modals()[0]!.textContent).toContain('Discard changes?');
        await choose('Keep editing');
        expect(await page.getMode()).toBe('edit');

        // --- The upload lands: the picture can still be framed again ---
        finish({ id: 61, kind: 'user-signature', contentType: 'image/png', size: '512' });
        await tmSettleUntil(() => signature.querySelector('tm-progress-ring') === null, 'the upload lands');
        await tmSettle();
      });
      expect(signature.querySelector('[data-tm-image-action="adjust"]')).not.toBeNull();
      expect(signature.querySelector('.tm-image__crop-view')).not.toBeNull();
    });

    it("spans My settings' signature card, so the paper has room for its full size beside one-column fields", async () => {
      await start();
      const rendered = await render(user(), TmMeProfileLayout);
      const page = rendered.fixture.nativeElement as HTMLElement;
      page.style.inlineSize = '700px';
      rendered.details.edit();
      await tmSettleUntil(() => page.querySelector('tm-signature-field tm-image') !== null, 'the editor shows');
      const { width, height } = page.querySelector('tm-signature-field tm-image')!.getBoundingClientRect();
      expect([width, height]).toEqual([480, 220]);
      // On a phone the editor stays inside the card.
      page.style.inlineSize = '320px';
      const card = page.querySelector<HTMLElement>('tm-signature-field')!.closest<HTMLElement>('tm-card')!;
      expect(reachable([page.querySelector('tm-signature-field tm-image')!], card)).toEqual([true]);
    });
  });

  describe('the enums', () => {
    it('shows an enum as text, and one the declaration lists among its badges as a badge in its tone', async () => {
      await start();
      const rendered = await render(user({ state: 'Joined' }), TmTestUserEnums);
      await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('[data-tm-field="State"] tm-badge') !== null, 'the state renders');
      const kind: HTMLElement = rendered.fixture.nativeElement.querySelector('[data-tm-field="Kind"]');
      expect(kind.querySelector('tm-badge')).toBeNull();
      // The rig's string pack has no enum labels, so the label is its key: Individual's, as text.
      expect(kind.querySelector('.tm-field__box')?.textContent?.trim()).toMatch(/Individual$/u);
      const state: HTMLElement = rendered.fixture.nativeElement.querySelector('[data-tm-field="State"] tm-badge');
      expect(state.textContent?.trim()).toMatch(/Joined$/u);
      expect(state.getAttribute('data-tone')).toBe('success');
    });
  });

  describe('the state badge', () => {
    it.each([
      ['New', 'Not invited'],
      ['Invited', 'Invited'],
      ['Joined', 'Joined'],
    ])("reads a person's %s state as %s", async (state, text) => {
      await start();
      const rendered = await render(user({ state }), TmUserStateBadge);
      expect(rendered.fixture.nativeElement.querySelector('tm-badge')?.textContent?.trim()).toBe(text);
    });

    it('shows none for a service account', async () => {
      await start();
      const rendered = await render(user({ kind: 'Service', state: null }), TmUserStateBadge);
      expect(rendered.fixture.nativeElement.querySelector('tm-badge')).toBeNull();
    });
  });

  describe('the memberships', () => {
    it("shows each window's words, and the hint under the grid", async () => {
      await start();
      const rendered = await render();
      const grid = await rendered.loader.getHarness(TmMembershipsHarness);
      const [permanent, expired, scheduled] = await grid.getPeriods();
      expect(permanent).toBe('Permanent');
      expect(expired).toBe('Expired');
      expect(scheduled).toMatch(/^Scheduled · .+–.+ \(.+\)$/u);
      expect(await grid.getHint()).toBe("Public roles apply to everyone and don't need members.");
      expect(rendered.fixture.nativeElement.querySelector('tm-user-memberships .tm-user-memberships__expired')?.textContent).toBe('Expired');
    });

    it('re-renders the words at the next boundary among the rows', async () => {
      // The page reads the time through the injected clock alone, and the spec moves that clock:
      // a slow render cannot pass the boundary, and the boundary's timer, which reads the clock
      // again, finds it passed only once the spec has moved it. The muted style reads the clock at
      // each check while the words wait for that timer, so the wait is on the words.
      let now = NOW;
      await start({}, () => now);
      const soon = new Date(NOW + 400).toISOString();
      const rendered = await render(user({ roleMemberships: [{ id: 71, userId: 7, roleId: 3, startsAt: null, endsAt: soon, notes: null }] }));
      const grid = await rendered.loader.getHarness(TmMembershipsHarness);
      expect((await grid.getPeriods())[0]).toMatch(/^Active until /u);

      now = NOW + 401;
      await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('.tm-user-memberships__expired')?.textContent?.trim() === 'Expired', 'the window ends');
      expect((await grid.getPeriods())[0]).toBe('Expired');
    });

    it('reads a window committed just past a minute boundary as active, not scheduled', async () => {
      // The page draws its rows before the minute turns, and the window is committed after it.
      // Now writes the commit's minute as the start, which is after the instant the rows were
      // drawn at, and no boundary lies ahead of the commit to draw the words again: the new row's
      // words must read the clock as they are written.
      let now = NOW - 10_000;
      await start({}, () => now);
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmMembershipsHarness);

      now = NOW + 5_000;
      await grid.openPeriod(3);
      const editor = await grid.getWindowEditor();
      await editor.choose('Time-limited');
      await tmSettle();
      expect(await editor.getBounds()).toEqual({ starts: 'Now', ends: '1 hour' });
      await commitPane(rendered);

      const added = memberships(rendered)[3]!;
      expect(Date.parse(added['startsAt'] as string)).toBe(NOW);
      expect(Date.parse(added['endsAt'] as string)).toBe(NOW + HOUR);
      expect((await grid.getPeriods())[3]).toMatch(/^Active until /u);
    });

    it("writes both bounds from the Period pane as one undo step, and the undo restores both", async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmMembershipsHarness);

      const pane = await grid.openPeriod(0);
      const editor = await grid.getWindowEditor();
      expect(await editor.getChoice()).toBe('Permanent');
      await editor.choose('Time-limited');
      await tmSettle();
      // Time-limited's Starts and Ends make the pane a labelled group.
      expect(await pane.isGroup()).toBe(true);
      expect(await pane.getLabel()).toBe('Period');
      expect(await editor.getBounds()).toEqual({ starts: 'Now', ends: '1 hour' });
      await editor.endBy('4 hours');
      await commitPane(rendered);

      const [first] = memberships(rendered);
      expect(Date.parse(first!['startsAt'] as string)).toBe(NOW);
      expect(Date.parse(first!['endsAt'] as string)).toBe(NOW + 4 * HOUR);

      await undo(rendered);
      expect(memberships(rendered)[0]).toMatchObject({ startsAt: null, endsAt: null });
    });

    it('changes nothing when a stored window is reopened and committed as it stands', async () => {
      await start();
      // The bounds as the server writes them: seven fraction digits, at the stored offset.
      const window = { startsAt: '2026-11-25T11:00:00.0000000+00:00', endsAt: '2026-11-25T12:00:00.0000000+00:00' };
      const rendered = await render(user({ roleMemberships: [{ id: 73, userId: 7, roleId: 3, ...window, notes: null }] }));
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmMembershipsHarness);

      await grid.openPeriod(0);
      expect(await (await grid.getWindowEditor()).getBounds()).toEqual({ starts: 'Date and time', ends: '1 hour' });
      await commitPane(rendered);
      expect(memberships(rendered)[0]).toMatchObject(window);
      expect(rendered.record.dirty()).toBe(false);
    });

    it('reopens a stored window as its duration or as Custom, and Permanent clears both bounds', async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmMembershipsHarness);

      // An hour from 14:00 reopens as 1 hour from that start.
      await grid.openPeriod(2);
      const hour = await grid.getWindowEditor();
      expect(await hour.getBounds()).toEqual({ starts: 'Date and time', ends: '1 hour' });
      expect(await hour.getDateTimeFields()).toHaveLength(1);
      await cancelPane(rendered);

      // Eighteen days is no duration the editor offers, so it reopens as Custom.
      await grid.openPeriod(1);
      const editor = await grid.getWindowEditor();
      expect(await editor.getBounds()).toEqual({ starts: 'Date and time', ends: 'Custom' });
      expect(await editor.getDateTimeFields()).toHaveLength(2);
      await editor.choose('Permanent');
      await commitPane(rendered);
      expect(memberships(rendered)[1]).toMatchObject({ startsAt: null, endsAt: null });
    });

    it('adds a time-limited membership from the placeholder row, the undo removing it', async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const grid = await rendered.loader.getHarness(TmMembershipsHarness);

      await grid.openPeriod(3);
      const editor = await grid.getWindowEditor();
      await editor.choose('Time-limited');
      await editor.endBy('1 day');
      await commitPane(rendered);

      const added = memberships(rendered)[3]!;
      expect(added['id']).toBeLessThan(0);
      expect(Date.parse(added['startsAt'] as string)).toBe(NOW);
      expect(Date.parse(added['endsAt'] as string)).toBe(NOW + 24 * HOUR);

      await undo(rendered);
      expect(memberships(rendered)).toHaveLength(3);
    });

    it('deletes a stored membership with Mod+Alt+Minus, one row after another', async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const apple = tmIsApplePlatform();
      const grid = await (await rendered.loader.getHarness(TmMembershipsHarness)).getGrid();
      for (const expected of [[71, 73], [71]]) {
        await grid.clickCell(1, 0);
        await tmSettle();
        const active = (rendered.fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('tm-user-memberships [role="gridcell"][tabindex="0"]')!;
        active.dispatchEvent(new KeyboardEvent('keydown', { key: '-', code: 'Minus', altKey: true, ctrlKey: !apple, metaKey: apple, bubbles: true, cancelable: true }));
        await tmSettle();
        expect(memberships(rendered).map((row) => row['id'])).toEqual(expected);
      }
    });

    it('opens the pane read-only with F2 in view mode', async () => {
      await start();
      const rendered = await render();
      const grid = await rendered.loader.getHarness(TmMembershipsHarness);
      const pane = await grid.openPeriod(2, 'f2');
      expect(await pane.isReadonly()).toBe(true);
    });

    it("lands an overlap and an escalation on the row's Role, an end's errors on its Period, and takes a summary item to the cell that shows it", async () => {
      await start();
      const rendered = await render();
      await edit(rendered);
      const rows = memberships(rendered);
      // The server's paths: an overlap at the start, an escalation at the role, an end's error at the end.
      rendered.record.errors.set([
        { segments: ['roleMemberships', 0, 'startsAt'], value: rows[0]!['startsAt']!, error: { kind: 'server', message: 'This membership overlaps another of the same role.' } },
        { segments: ['roleMemberships', 1, 'endsAt'], value: rows[1]!['endsAt']!, error: { kind: 'server', message: 'The end is before the start.' } },
        { segments: ['roleMemberships', 2, 'roleId'], value: rows[2]!['roleId']!, error: { kind: 'server', message: "You can't grant a role with more access than your own." } },
      ]);
      // A failed save touches the form, which shows its errors.
      rendered.record.form().markAsTouched();
      await tmSettle();
      const memberGrid = await rendered.loader.getHarness(TmMembershipsHarness);
      expect(await memberGrid.getErrorCells()).toEqual([
        { row: 0, col: 0 },
        { row: 1, col: 1 },
        { row: 2, col: 0 },
      ]);

      // The save summary reveals a row at the error's member: the start's on Role, the end's on Period.
      const collection = rendered.record.collections().get('RoleMemberships')!;
      const grid = await memberGrid.getGrid();
      collection.reveal(71, { column: 'StartsAt' });
      await tmSettle();
      expect(await grid.getActiveCell()).toEqual({ row: 0, col: 0 });
      collection.reveal(72, { column: 'EndsAt' });
      await tmSettle();
      expect(await grid.getActiveCell()).toEqual({ row: 1, col: 1 });
      collection.reveal(73, { column: 'RoleId' });
      await tmSettle();
      expect(await grid.getActiveCell()).toEqual({ row: 2, col: 0 });
    });

    it('offers active roles that are not public in the Role picker', async () => {
      await start();
      rig.api.respond('roles/query', { rows: { columns: [], rows: [] } });
      const rendered = await render();
      await edit(rendered);
      const grid = await (await rendered.loader.getHarness(TmMembershipsHarness)).getGrid();
      await grid.openEditor(3, 0, 'type', 'Cl');
      // The picker's search, not a display-name read.
      const searches = (): string[] =>
        rig.api
          .calls()
          .filter((call) => call.route === 'roles/query' && (call.body as { readonly search?: unknown }).search !== undefined)
          .map((call) => JSON.stringify(call.body));
      await tmSettleUntil(() => searches().length > 0, "the picker's search");
      expect(searches()[0]).toContain('IsActive = true and IsPublic = false');
    });

    it('creates a user with a time-limited membership', async () => {
      await start();
      const rendered = await render(null);
      await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-user-memberships tm-grid') !== null, 'the grid renders');
      await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-user-memberships .tm-grid__row--placeholder') !== null, 'the edit columns load');
      rendered.details.update((model) => ({ ...model, kind: 'Individual', name: 'Lina', email: 'lina@example.com' }));
      await tmSettle();
      const email = await rendered.loader.getHarness(TmFieldHarness.with({ path: 'Email' }));
      expect(await email.getMode()).toBe('edit');
      expect(await email.isLocked()).toBe(false);

      const grid = await rendered.loader.getHarness(TmMembershipsHarness);
      await grid.openPeriod(0);
      const editor = await grid.getWindowEditor();
      await editor.choose('Time-limited');
      await editor.endBy('1 week');
      await commitPane(rendered);
      const [added] = memberships(rendered);
      expect(Date.parse(added!['endsAt'] as string)).toBe(NOW + 7 * 24 * HOUR);
    });
  });

  describe('the Sign-in tab', () => {
    /**
     * Renders a user and opens the Sign-in tab.
     *
     * @param record - The user.
     * @returns The rendering and the tab's element.
     */
    async function signIn(record: TmJsonObject): Promise<{ readonly rendered: TmTestRendered; readonly tab: () => HTMLElement }> {
      const rendered = await render(record);
      await (await rendered.loader.getHarness(TmTabGroupHarness)).selectTab('Sign-in');
      await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-user-sign-in') !== null, 'the tab renders');
      return { rendered, tab: () => rendered.fixture.nativeElement.querySelector('tm-user-sign-in') as HTMLElement };
    }

    it('says a new person is not invited yet, and when every user was last active', async () => {
      await start();
      const { tab } = await signIn(user({ state: 'New' }));
      expect(tab().textContent).toContain('Not invited yet.');
      expect(tab().textContent).toContain('Last active');
      expect(tab().querySelectorAll('tm-relative-time').length).toBe(1);
    });

    it("shows a service account's client id, then the deactivation note", async () => {
      await start();
      const { tab } = await signIn(user({ kind: 'Service', state: null, subject: 'svc-7' }));
      expect(tab().querySelector('.tm-user-sign-in__client')?.textContent).toBe('svc-7');
      expect(tab().querySelector('tm-copy-button')).not.toBeNull();
      expect(tab().textContent).toContain('Deactivating this account deletes its credentials.');
    });

    it("says when a person was invited, the invitation's status and its last error, and when a person joined", async () => {
      await start();
      const invited = await signIn(
        user({ state: 'Invited', invitedAt: '2026-11-19T09:00:00+03:00', inviteStatus: 'Invited', lastInviteError: 'The mailbox does not exist.' }),
      );
      expect(invited.tab().textContent).toContain('Invited');
      // The invitation's time and the last activity's.
      expect(invited.tab().querySelectorAll('tm-relative-time').length).toBe(2);
      expect(invited.tab().querySelector('tm-value')).not.toBeNull();
      expect(invited.tab().querySelector('.tm-user-sign-in__error')?.textContent).toBe('The mailbox does not exist.');
      invited.rendered.fixture.destroy();

      const joined = await signIn(user());
      expect(joined.tab().textContent).toContain('Joined');
      expect(joined.tab().querySelectorAll('tm-relative-time').length).toBe(2);
      expect(joined.tab().querySelector('.tm-user-sign-in__error')).toBeNull();
      expect([...joined.tab().querySelectorAll('button')].map((button) => button.textContent?.trim())).not.toContain('Check delivery');
    });

    it.each([
      ['Pending', {}, 'Waiting to send', false],
      ['Sent', { expectsDeliveryEvents: true }, 'Sent', false],
      ['Accepted', { expectsDeliveryEvents: false }, 'Sent', true],
      ['Delivered', { updatedUtc: '2026-11-20T05:00:00Z' }, 'Delivered', false],
      ['Bounced', { reason: 'Mailbox full' }, 'Bounced: Mailbox full', false],
      ['Rejected', { reason: 'Blocked' }, 'Rejected: Blocked', false],
      ['Complained', { reason: 'Marked as spam' }, 'Complained: Marked as spam', false],
      ['Abandoned', { reason: 'Gave up' }, 'Abandoned: Gave up', false],
      ['NotFound', {}, 'Sent by another application', false],
      ['Queued', {}, 'Sent by another application', false],
    ] as const)("reads a %s delivery as its line", async (state, delivery, line, untracked) => {
      await start();
      const { tab } = await signIn(user({ state: 'Invited', invitedAt: '2026-11-19T09:00:00+03:00', inviteStatus: 'Invited' }));
      rig.api.respond('users/invitation-status', [{ id: 7, delivery: { state, ...delivery } }]);
      [...tab().querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === 'Check delivery')!.click();
      const answer = (): string => tab().querySelector('.tm-user-sign-in__line')?.textContent?.replace(/\s+/gu, ' ').trim() ?? '';
      await tmSettleUntil(() => answer().startsWith(line), 'the answer shows');
      expect(answer().includes("Delivery isn't tracked")).toBe(untracked);
      // Delivered tells when.
      expect(tab().querySelector('.tm-user-sign-in__line tm-relative-time') !== null).toBe(state === 'Delivered');
      expect(telemetry('tm.admin.users.delivery').map((props) => props['outcome'])).toEqual([state]);
    });

    it('reads no delivery as sent by another application', async () => {
      await start();
      const { tab } = await signIn(user({ state: 'Invited', invitedAt: '2026-11-19T09:00:00+03:00', inviteStatus: 'Invited' }));
      rig.api.respond('users/invitation-status', [{ id: 7, delivery: null }]);
      [...tab().querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === 'Check delivery')!.click();
      await tmSettleUntil(() => tab().textContent?.includes('Sent by another application') ?? false, 'the answer shows');
    });

    it('aborts a pending Check delivery when the user leaves', async () => {
      await start();
      const { rendered, tab } = await signIn(user({ state: 'Invited', invitedAt: '2026-11-19T09:00:00+03:00', inviteStatus: 'Invited' }));
      rig.api.respond('users/invitation-status', () => new Promise(() => undefined));
      [...tab().querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === 'Check delivery')!.click();
      const call = (): { readonly signal?: AbortSignal } | undefined => rig.api.calls().find((candidate) => candidate.route === 'users/invitation-status')?.options;
      await tmSettleUntil(() => call() !== undefined, 'the check is sent');
      expect(call()!.signal!.aborted).toBe(false);
      rendered.fixture.destroy();
      expect(call()!.signal!.aborted).toBe(true);
      expect(telemetry('tm.admin.users.delivery')).toEqual([]);
    });

    it("checks an invitation's delivery, the answer replacing the button, and a failure offering Retry", async () => {
      await start();
      const { tab } = await signIn(user({ state: 'Invited', invitedAt: '2026-11-19T09:00:00+03:00', inviteStatus: 'Invited' }));
      rig.api.respond('users/invitation-status', () => {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server' });
      });
      const button = (): HTMLButtonElement | undefined => [...tab().querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === 'Check delivery');
      button()!.click();
      await tmSettleUntil(() => tab().textContent?.includes("Couldn't check delivery") ?? false, 'the failure shows');

      rig.api.respond('users/invitation-status', [{ id: 7, delivery: { state: 'Sent', expectsDeliveryEvents: false, updatedUtc: '2026-11-19T09:01:00Z' } }]);
      [...tab().querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === 'Retry')!.click();
      await tmSettleUntil(() => tab().textContent?.includes("Delivery isn't tracked") ?? false, 'the answer shows');
      expect(button()).toBeUndefined();
      expect(rig.api.calls().filter((call) => call.route === 'users/invitation-status').map((call) => call.body)).toEqual([{ ids: [7] }, { ids: [7] }]);
      expect(telemetry('tm.admin.users.delivery').map((props) => props['outcome'])).toEqual(['error', 'Sent']);
    });
  });

  describe('the Access tab', () => {
    /**
     * Securables beside the rig's own: a widget's actions.
     *
     * @param count - How many.
     * @returns The securables.
     */
    function widgets(count: number): TmSecurableMetadata[] {
      return Array.from({ length: count }, (_, index) => {
        const action = `S${String(index + 1).padStart(3, '0')}`;
        return {
          resource: 'acme.Widget',
          action,
          isSensitive: false,
          feature: 'acme',
          featureLabelKey: 'Feature',
          resourceLabelKey: 'Acme_Widget_Plural',
          actionLabelKey: `Acme_Widget_${action}`,
          actionLabelFallback: `Step ${action}`,
        };
      });
    }

    /**
     * The pairs an `access/check` call checks, as raw names.
     *
     * @param call - The call.
     * @returns The pairs.
     */
    function pairsOf(call: TmFakeApiCall): string[] {
      return (call.body as { readonly securables: readonly { readonly resource: string; readonly action: string }[] }).securables.map(
        ({ resource, action }) => `${resource} · ${action}`,
      );
    }

    it('aborts the checks in flight when another tab is selected, keeps the rows that landed, and checks the rest when the tab is selected again', async () => {
      await start({ securables: widgets(250) });
      // Each check waits for the test, then denies every pair it checks.
      const held: (() => void)[] = [];
      rig.api.respond(
        'access/check',
        (call: { readonly body: { readonly securables: readonly TmJsonObject[] } }) =>
          new Promise((resolve) =>
            held.push(() => resolve(call.body.securables.map((pair) => ({ ...pair, outcome: 'Denied', isAllowed: false, grants: [], problems: [] })))),
          ),
      );
      const checks = (): TmFakeApiCall[] => rig.api.calls().filter((call) => call.route === 'access/check');
      const rows = (): number => rendered.fixture.nativeElement.querySelectorAll('.tm-user-access__row').length;
      const rendered = await render();
      const tabs = await rendered.loader.getHarness(TmTabGroupHarness);
      const first = await (await tabs.getTabs())[0]!.getLabel();
      await tabs.selectTab('Access');
      await tmSettleUntil(() => checks().length === 2, 'both chunks are in flight');
      const [landed, cut] = checks() as [TmFakeApiCall, TmFakeApiCall];
      held.shift()!();
      await tmSettleUntil(() => rows() === pairsOf(landed).length, "the first chunk's rows show");

      // --- Leaving the tab aborts the chunk in flight; the tab stays rendered with its rows ---
      await tabs.selectTab(first.trim());
      await tmSettle();
      expect((cut.options as { readonly signal: AbortSignal }).signal.aborted).toBe(true);
      expect(checks()).toHaveLength(2);
      expect(rows()).toBe(pairsOf(landed).length);

      // --- Coming back checks only the pairs still without a decision, the rows staying meanwhile ---
      await tabs.selectTab('Access');
      await tmSettleUntil(() => checks().length === 3, 'the rest is checked again');
      expect(rows()).toBe(pairsOf(landed).length);
      expect(pairsOf(checks()[2]!)).toEqual(pairsOf(cut));
      held.splice(0).forEach((release) => release());
      await tmSettleUntil(() => rows() === pairsOf(landed).length + pairsOf(cut).length, 'every row shows');

      // --- Once every pair has its decision, switching tabs sends nothing ---
      await tabs.selectTab(first.trim());
      await tabs.selectTab('Access');
      await tmSettle();
      expect(checks()).toHaveLength(3);
    }, 30_000);
  });

  describe('the Invite dialog', () => {
    /**
     * Opens the Invite dialog over users, as the page's action does.
     *
     * @param ids - The users.
     * @returns The dialog's end, which resolves once it closes.
     */
    async function openInvite(ids: readonly number[]): Promise<{ readonly closed: Promise<TmEntityActionOutcome | null> }> {
      const closed = TestBed.inject(TmEntityActions).dialog('core.User', 'invite', ids);
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-invite-dialog') !== null, 'the dialog opens');
      return { closed };
    }

    /** The open dialog's text. */
    function dialogText(): string {
      return modals().at(-1)?.textContent ?? '';
    }

    /** The Invite action's label. */
    function inviteLabel(): string {
      return rig.entities
        .get('core.User')
        .actions.find((candidate) => candidate.name === 'invite')!
        .label();
    }

    it('invites one person and closes once their invitation is sent', async () => {
      await start();
      rig.api.respond('users/invite', [{ id: 7, status: 'Invited', error: null }]);
      const { closed } = await openInvite([7]);
      expect(dialogText()).toContain('Invite Huda?');
      expect(dialogText()).toContain('Each person gets an email from the identity server to set up their sign-in, and a welcome email with a link to Acme Trading.');
      // Invite is not sensitive here, so the dialog does not warn of the identity check.
      expect(dialogText()).not.toContain("You'll be asked to confirm it's you.");

      await choose(inviteLabel());
      const outcome = await closed;
      expect(outcome).toEqual({ kind: 'own', result: [{ id: 7, status: 'Invited', error: null }] });
      expect(modals()).toHaveLength(0);
      expect(telemetry('tm.admin.users.invite')).toEqual([{ count: '1', outcome: 'ok' }]);
    });

    it("says on a sandbox that no one is emailed, and warns of the identity check when Invite is sensitive", async () => {
      const sensitive: TmSecurableMetadata = {
        resource: 'core.User',
        action: 'Invite',
        isSensitive: true,
        feature: 'core',
        featureLabelKey: 'Feature',
        resourceLabelKey: 'Users',
        actionLabelKey: 'Action_Invite',
      };
      await start({ category: 'Sandbox', securables: [sensitive] });
      await openInvite([7]);
      expect(dialogText()).toContain('This is a sandbox. Only people who already have an account are added, and no one gets an invitation email.');
      expect(dialogText()).not.toContain('Each person gets an email');
      expect(dialogText()).toContain("You'll be asked to confirm it's you.");
    });

    it('lists the results of a bulk invite, a failed row by its error', async () => {
      await start();
      rig.api.respond('users/invite', [
        { id: 7, status: 'Reinvited', error: null },
        { id: 8, status: null, error: 'The identity server refused the address.' },
      ]);
      const { closed } = await openInvite([7, 8]);
      expect(dialogText()).toContain('Invite 2 users?');
      await choose(inviteLabel());
      expect(dialogText()).toContain('Huda: Invitation sent again');
      expect(dialogText()).toContain('Omar: The identity server refused the address.');
      expect(telemetry('tm.admin.users.invite')).toEqual([{ count: '2-10', outcome: 'mixed' }]);
      await choose('Close');
      expect(await closed).toMatchObject({ kind: 'own' });
    });

    it("shows a failed row's server code as its message, a code without a dot included", async () => {
      await start({ labels: { en: { Unique: 'This value is already used by another record.', Users_SubjectMismatch: 'This email belongs to another account.' } } });
      rig.api.respond('users/invite', [
        { id: 7, status: null, error: 'Unique' },
        { id: 8, status: null, error: 'Users.SubjectMismatch' },
      ]);
      await openInvite([7, 8]);
      await choose(inviteLabel());
      expect(dialogText()).toContain('Huda: This value is already used by another record.');
      expect(dialogText()).toContain('Omar: This email belongs to another account.');
    });

    it("shows a 422's errors in the alert, the dialog staying open", async () => {
      await start();
      rig.api.respond('users/invite', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: {
            code: 'validation',
            status: 422,
            instance: 'trace-1',
            title: 'The request has errors',
            errors: [{ path: 'ids[0]', code: 'Users.AlreadyJoined', message: 'Huda has already joined.' }],
          },
        });
      });
      await openInvite([7]);
      await choose(inviteLabel());
      // The alert shows once the error presenter's code has loaded, and its live region takes the text just after it is in the page.
      const alert = (): string => modals().at(-1)!.querySelector('.tm-action-dialog__failure')?.textContent?.trim() ?? '';
      await tmSettleUntil(() => alert() !== '', 'the alert shows');
      expect(alert()).toContain('Huda has already joined.');
      expect(dialogText()).toContain('Invite Huda?');
      expect(telemetry('tm.admin.users.invite')).toEqual([{ count: '1', outcome: 'invalid' }]);
    });

    it('reads a 502 through rethrow: the results the server got to, then a retry for the users it never attempted', async () => {
      await start();
      rig.api.respond('users/invite', () => {
        throw new TmApiError({
          kind: 'partial-failure',
          status: 502,
          code: 'partial-failure',
          problem: {
            code: 'partial-failure',
            status: 502,
            instance: 'trace-2',
            title: 'The identity server stopped responding',
            errorDetails: { results: [{ id: 7, status: 'Invited', error: null }], failed: ['8', '9'] },
          },
        });
      });
      await openInvite([7, 8, 9]);
      await choose(inviteLabel());
      expect(dialogText()).toContain('Huda: Invitation sent');
      expect(dialogText()).toContain("2 weren't attempted because the identity server stopped responding.");
      expect(telemetry('tm.admin.users.invite')).toEqual([{ count: '2-10', outcome: 'partial' }]);

      rig.api.respond('users/invite', [
        { id: 8, status: 'Invited', error: null },
        { id: 9, status: 'Active', error: null },
      ]);
      await choose('Try again for these');
      expect((rig.api.calls().filter((call) => call.route === 'users/invite').at(-1)!.body as { readonly ids: unknown }).ids).toEqual([8, 9]);
      expect(dialogText()).toContain('Omar: Invitation sent');
      expect(dialogText()).toContain('Billing bot: Added: already had an account');
      expect(dialogText()).not.toContain("weren't attempted");
    });

    it('reports the results a 502 got to when the user closes the list, so the page re-reads them', async () => {
      await start();
      rig.api.respond('users/invite', () => {
        throw new TmApiError({
          kind: 'partial-failure',
          status: 502,
          code: 'partial-failure',
          problem: {
            code: 'partial-failure',
            status: 502,
            instance: 'trace-2',
            title: 'The identity server stopped responding',
            errorDetails: { results: [{ id: 7, status: 'Invited', error: null }], failed: ['8'] },
          },
        });
      });
      const { closed } = await openInvite([7, 8]);
      await choose(inviteLabel());
      expect(dialogText()).toContain('Huda: Invitation sent');
      await choose('Close');
      expect(await closed).toEqual({ kind: 'own', result: [{ id: 7, status: 'Invited', error: null }] });
    });

    it("asks the user to confirm it's them on a step-up, with nothing in the dialog's alert", async () => {
      await start();
      rig.api.respond('users/invite', () => {
        throw new TmApiError({ kind: 'step-up', status: 401, code: 'step-up-required' });
      });
      await openInvite([7]);
      await choose(inviteLabel());
      await tmSettleUntil(() => (modals().at(-1)?.textContent ?? '').includes("Confirm it's you"), 'the step-up dialog opens');
      await choose('Cancel');
      expect(dialogText()).toContain('Invite Huda?');
      expect(modals().at(-1)!.querySelector('.tm-action-dialog__failure')).toBeNull();
      expect(telemetry('tm.admin.users.invite')).toEqual([{ count: '1', outcome: 'error' }]);
    });

    it("shows a 500 in the dialog's alert", async () => {
      await start();
      rig.api.respond('users/invite', () => {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server' });
      });
      await openInvite([7]);
      await choose(inviteLabel());
      await tmSettleUntil(() => modals().at(-1)!.querySelector('.tm-action-dialog__failure') !== null, 'the alert shows');
      expect(telemetry('tm.admin.users.invite')).toEqual([{ count: '1', outcome: 'error' }]);
    });
  });

  describe('the Issue credentials dialog', () => {
    /** The secret the server issues. */
    const SECRET = 'tm-secret-6f1c2e9a';

    /**
     * Opens the dialog over the service account and issues its credentials.
     *
     * @returns The dialog's end.
     */
    async function issue(): Promise<{ readonly closed: Promise<TmEntityActionOutcome | null> }> {
      rig.api.respond('users/get', { entities: [{ id: 9, kind: 'Service', name1: 'Billing bot', subject: 'svc-9' }], related: {}, extras: {} });
      rig.api.respond('users/issue-credentials', { id: 9, clientId: 'svc-9', clientSecret: SECRET });
      const closed = TestBed.inject(TmEntityActions).dialog('core.User', 'issue-credentials', [9]);
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-credentials-dialog') !== null, 'the dialog opens');
      await tmSettle();
      expect(modals().at(-1)!.textContent).toContain('Issue credentials for Billing bot?');
      expect(modals().at(-1)!.textContent).toContain('The current secret stops working at once.');
      const label = rig.entities
        .get('core.User')
        .actions.find((candidate) => candidate.name === 'issue-credentials')!
        .label();
      await choose(label);
      await tmSettleUntil(() => document.querySelector('tm-credentials-dialog input') !== null, 'the credentials show');
      return { closed };
    }

    it('shows the credentials once, and the secret reaches no page context, storage or telemetry', async () => {
      await start();
      const { closed } = await issue();
      const values = [...document.querySelectorAll<HTMLInputElement>('tm-credentials-dialog input')].map((field) => field.value);
      expect(values).toEqual(['svc-9', SECRET]);
      expect(modals().at(-1)!.textContent).toContain('Credentials for Billing bot');
      expect(modals().at(-1)!.textContent).toContain('This secret is shown only once.');

      const contexts = TestBed.inject(TmPageContexts);
      expect(JSON.stringify([contexts.current()?.state?.() ?? null, contexts.overlays().map((context) => context.state?.() ?? null)])).not.toContain(SECRET);
      const stored = [sessionStorage, localStorage].flatMap((storage) => Object.keys(storage).map((key) => storage.getItem(key) ?? ''));
      expect(stored.join('\n')).not.toContain(SECRET);

      await choose('Done');
      await choose('Close');
      const outcome = await closed;
      expect(JSON.stringify(outcome)).not.toContain(SECRET);
      // No result leaves the dialog, so an assistant that ran it receives none.
      expect(outcome).toEqual({ kind: 'own', result: null });
      expect(JSON.stringify(rig.telemetry.recent())).not.toContain(SECRET);
      expect(telemetry('tm.admin.users.credentials')).toEqual([{ rotation: true, copied: false, outcome: 'ok' }]);
    });

    it.each(['the close button', 'Escape', 'the backdrop'] as const)('reports no result, and asks nothing, when %s closes it after a copy', async (via) => {
      await start();
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      try {
        const { closed } = await issue();
        document.querySelector<HTMLButtonElement>('tm-credentials-dialog tm-copy-button button')!.click();
        await tmSettleUntil(() => writeText.mock.calls.length > 0, 'the copy');
        await tmSettle();
        if (via === 'the close button') {
          modals().at(-1)!.querySelector<HTMLButtonElement>('.tm-modal__close')!.click();
        } else if (via === 'Escape') {
          document.querySelector('tm-credentials-dialog input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        } else {
          [...document.querySelectorAll<HTMLElement>('.cdk-overlay-backdrop')].at(-1)!.click();
        }
        const outcome = await closed;
        expect(outcome).toEqual({ kind: 'own', result: null });
        expect(JSON.stringify(outcome)).not.toContain(SECRET);
        await tmSettleUntil(() => telemetry('tm.admin.users.credentials').length > 0, 'the telemetry');
        expect(telemetry('tm.admin.users.credentials')).toEqual([{ rotation: true, copied: true, outcome: 'ok' }]);
      } finally {
        writeText.mockRestore();
      }
    });

    it('asks before closing when nothing was copied, and stays open on Keep open', async () => {
      await start();
      await issue();
      await choose('Done');
      expect(modals().at(-1)!.textContent).toContain('Close without copying the secret?');
      await choose('Keep open');
      expect(document.querySelector('tm-credentials-dialog')).not.toBeNull();
      // A secret not copied yet is lost with the document too.
      expect(ɵtmModalsUnsaved()).toEqual([true]);
      // Escape asks too, and Close leaves without the secret.
      document.querySelector('tm-credentials-dialog input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await tmSettleUntil(() => (modals().at(-1)?.textContent ?? '').includes('Close without copying the secret?'), 'the guard asks');
      await choose('Close');
      await tmSettleUntil(() => modals().length === 0, 'the dialog closes');
    });

    it('asks before Back closes it when nothing was copied, and keeps the secret on screen on Keep open', async () => {
      await start();
      const location = TestBed.inject(Location) as SpyLocation;
      // The router hears the history's steps, as a browser's Back.
      TestBed.inject(Router).setUpLocationChangeListener();
      await rig.router.navigateByUrl('/17?step=1');
      await rig.router.navigateByUrl('/17?step=2');
      await issue();
      location.back();
      await tmSettleUntil(() => (modals().at(-1)?.textContent ?? '').includes('Close without copying the secret?'), 'the guard asks');
      await choose('Keep open');
      expect([...document.querySelectorAll<HTMLInputElement>('tm-credentials-dialog input')].map((field) => field.value)).toEqual(['svc-9', SECRET]);
    });
  });
});
