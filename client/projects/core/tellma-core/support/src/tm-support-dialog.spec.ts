// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import {
  TmApiError,
  TmClientStore,
  type TmDistributionInfo,
  type TmJson,
  type TmJsonObject,
  TmRequestLog,
  TmSupport,
  tmEnglish,
  type TmUploadOptions,
  ɵTM_SUPPORT_LOAD,
  type ɵTmSupportModule,
  type ɵTmSupportSnapshot,
} from '@tellma/core';
import {
  type TmFakeApi,
  type TmFakeApiCall,
  type TmFakeTelemetry,
  tmFakeDisplayMedia,
  type TmFakeDisplayMediaOptions,
  TmSupportDialogHarness,
} from '@tellma/core-testing';
import type { TmPageContextSnapshot } from '@tellma/core/page-snapshot';
import { TmErrorDialogHarness, TmModalHarness } from '@tellma/core-ui-testing';
import { TM_MODAL_DATA, TmModal } from '@tellma/core-ui/modal';
import { ɵtmModalsUnsaved } from '@tellma/core-ui/overlay';
import { tmArabic } from '@tellma/locale-ar';
import { page } from 'vitest/browser';

import { TM_T17_DOCS, TM_TEST_SUB, tmAppRig, tmNavigate, tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmAxeViolations, tmUseTheme, tmUseTokens } from '../../src/routes/tm-axe.testing.util';
import { tmAnimationsEnded } from '../../src/routes/tm-layout.testing.util';
import { TM_DISPLAY_MEDIA, type TmDisplayMediaRequest, TmScreenCapture } from './tm-screen-capture';
import { TmSupportDialog, ɵtmSupportTraceIds } from './tm-support-dialog';
import { TM_SUPPORT_DUMP_MAX_BYTES } from './tm-support-dump';

// The support dialog as a user meets it: Compose with the page-data box
// ticked on every open, the warning per the provider's access and the box,
// the counter, View, the dump rebuilt when the box changes, and Ctrl+Enter;
// the screenshot taken with the dialog hidden and the capture announced
// outside it, declined, failed, or attached where capture is missing, with
// the other-windows note, and nothing held once the dialog has gone; a send
// with and without a screenshot, the Sending state's lock and progress, and
// the Sent text per who was alerted; the trace ids' order; a failed send,
// Try again re-sending only the failed step, a re-upload when submit refuses
// the screenshot or the user replaced it, and a dropped connection worded by
// the step it dropped in, in Download only too; Escape aborting an upload;
// the size cap's page-data notice; Download only with its reasons, from the
// 5xx dialog's Report this problem too; and the accessibility rules on every
// state, Unavailable's offline line included, in both themes and both
// directions.

/** The trace id of the error a dialog opens from. */
const REPORTED = '4bf92f3577b34da6a3ce929d0e0e4736';

/** The trace id of a failed send. */
const FAILED = '0af7651916cd43dd8448eb211c80319c';

/** What a test drives. */
interface TmDialogRig {
  /** The fake API. */
  readonly api: TmFakeApi;
  /** The fake telemetry. */
  readonly telemetry: TmFakeTelemetry;
  /** The page's harness loader. */
  readonly loader: HarnessLoader;
  /** The support facade. */
  readonly support: TmSupport;
}

/** How a test sets the app up. */
interface TmDialogRigOptions {
  /** Tenant 17's state; `Active` by default. */
  readonly state?: 'Active' | 'ReadOnly' | 'Frozen';
  /** Whether the provider's support team reads requests; false by default. */
  readonly providerAccess?: boolean;
  /** The screen capture; a granted fake by default. */
  readonly displayMedia?: TmDisplayMediaRequest;
  /** The user's language; English by default. */
  readonly language?: 'en' | 'ar';
  /** The support entry point's loader, when not the real one. */
  readonly load?: () => Promise<ɵTmSupportModule>;
}

/** Starts the app in tenant 17 on the credit review page, with support requests on, and gives what a test drives. */
async function setUp(options: TmDialogRigOptions = {}): Promise<TmDialogRig> {
  const language = options.language ?? 'en';
  const info = { support: { enabled: true, providerAccess: options.providerAccess ?? false } } as TmDistributionInfo;
  const { me, settings, tenant } = TM_T17_DOCS;
  const rig = await tmAppRig({
    languages: [tmEnglish(), tmArabic()],
    docs: {
      ...TM_T17_DOCS,
      tenant: { ...tenant, state: options.state ?? 'Active' },
      me: { ...me, user: { ...me.user, ...(language === 'ar' && { preferredLanguage: 'ar' }) } },
      settings: { ...settings, languages: [...settings.languages, { code: 'ar', nativeName: 'العربية', symbol: 'ع', isRightToLeft: true }] },
    },
    providers: [
      { provide: TM_DISPLAY_MEDIA, useValue: options.displayMedia ?? tmFakeDisplayMedia() },
      ...(options.load === undefined ? [] : [{ provide: ɵTM_SUPPORT_LOAD, useValue: options.load }]),
    ],
  });
  await TestBed.inject(TmClientStore).put({ kind: 'user', sub: TM_TEST_SUB }, 'distribution', { tag: null, savedAt: Date.now(), data: info });
  rig.api.respond('/api/distribution-info', info);
  const harness = await tmNavigate('/17/credit-review?q=al%20faris');
  await tmSettleUntil(() => document.documentElement.lang === language, 'the language applies');
  await tmSettle();
  return { api: rig.api, telemetry: rig.telemetry, loader: TestbedHarnessEnvironment.documentRootLoader(harness.fixture), support: TestBed.inject(TmSupport) };
}

/** Waits for the support dialog's form to replace its placeholder, and gives its harness. */
async function dialogShown(rig: TmDialogRig): Promise<TmSupportDialogHarness> {
  await tmSettleUntil(() => {
    const state = document.querySelector('tm-support-dialog')?.getAttribute('data-tm-state');
    return state !== undefined && state !== null && state !== 'loading';
  }, 'the dialog builds its dump');
  await tmSettle();
  return rig.loader.getHarness(TmSupportDialogHarness);
}

/** Opens the support dialog, as Report a problem does, and gives its harness once its form shows. */
async function openDialog(rig: TmDialogRig, error?: TmApiError): Promise<TmSupportDialogHarness> {
  rig.support.open(error === undefined ? undefined : { error });
  return dialogShown(rig);
}

/** Closes the open dialog through its X, and waits for it to go. */
async function closeDialog(rig: TmDialogRig): Promise<void> {
  await (await rig.loader.getHarness(TmModalHarness)).close();
  await tmSettleUntil(() => document.querySelector('tm-support-dialog') === null, 'the dialog closes');
}

/** The open dialog's element. */
function dialogElement(): HTMLElement {
  return document.querySelector<HTMLElement>('[role="dialog"]')!;
}

/** The calls of one route. */
function callsOf(api: TmFakeApi, route: string): readonly TmFakeApiCall[] {
  return api.calls().filter((call) => call.route === route);
}

/** The submissions sent, oldest first. */
function submissions(api: TmFakeApi): TmJsonObject[] {
  return callsOf(api, 'support-requests/submit').map((call) => call.body as TmJsonObject);
}

/** The screenshot uploads, oldest first. */
function uploads(api: TmFakeApi): readonly TmFakeApiCall[] {
  return callsOf(api, 'blobs/support-screenshot');
}

/** The support telemetry recorded so far, by name, with their properties. */
function events(rig: TmDialogRig, name: string): unknown[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.name === name)
    .map((item) => item.props);
}

/** A staged blob's descriptor, as the upload answers. */
function staged(id: number): TmJsonObject {
  return { id, kind: 'support-screenshot', contentType: 'image/png', size: '1024' };
}

/** A PNG or JPEG image of a size. */
async function image(type: 'image/png' | 'image/jpeg', width = 64, height = 36): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#c0392b';
  context.fillRect(0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob!), type));
}

/** Picks a file in the dialog's Attach image input, as the browser's file picker does. */
function pickFile(file: File): void {
  const input = document.querySelector<HTMLInputElement>('tm-support-dialog input[type="file"]')!;
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Waits until the slot shows a screenshot's preview. */
async function screenshotShown(): Promise<void> {
  await tmSettleUntil(() => document.querySelector('.tm-support-dialog__preview') !== null, 'the screenshot shows');
  await tmSettle();
}

/** The English warning's variants, by the provider's access and the box. */
const WARNINGS = {
  providerWithData:
    "Your administrators and the Acme support team will see what you send, including the data shown on the page and any screenshot. If the page shows something you may not share, untick “Include the data shown on the page” or don't send.",
  providerWithoutData:
    "Your administrators and the Acme support team will see what you send, including any screenshot. If the screenshot shows something you may not share, remove it or don't send.",
  adminsWithData:
    "Your administrators will see what you send, including the data shown on the page and any screenshot. If the page shows something you may not share, untick “Include the data shown on the page” or don't send.",
  adminsWithoutData:
    "Your administrators will see what you send, including any screenshot. If the screenshot shows something you may not share, remove it or don't send.",
} as const;

/** The support dialog over a snapshot of the test's, as the support host renders it. */
@Component({
  imports: [TmSupportDialog],
  template: `<tm-support-dialog [snapshot]="snapshot" />`,
})
class TmDialogHost {
  /** The snapshot. */
  readonly snapshot = inject<ɵTmSupportSnapshot<TmPageContextSnapshot>>(TM_MODAL_DATA);
}

/** A list page's context, with its rows and its state's page data. */
function listContext(rows: string | null, state: TmJson = {}): TmPageContextSnapshot {
  return {
    kind: 'search',
    routeTemplate: '/:t/centers',
    overlay: false,
    entity: 'test.Center',
    title: 'Centers',
    status: 'ready',
    state,
    visible: { columns: ['Code'], rowCount: 1, total: 1, ...(rows === null ? {} : { rows: [{ id: 1, cells: { Code: rows } }] }) },
    errors: [],
    actions: [],
  };
}

/** A list page's snapshot with rows and a state of the test's. */
function listSnapshot(rows: string, state: TmJson = {}): ɵTmSupportSnapshot<TmPageContextSnapshot> {
  return {
    at: Date.now(),
    withData: { current: listContext(rows, state), overlays: [] },
    withoutData: { current: listContext(null), overlays: [] },
    url: '/17/centers?q=al%20faris',
    routeTemplate: '/:t/centers',
    historyLength: 3,
  };
}

describe('TmSupportDialog', () => {
  let removeTokens: () => void;

  // The design tokens, which size the dialog and colour both themes.
  beforeEach(() => {
    removeTokens = tmUseTokens();
  });

  // The lazy chunks the dialog's first open loads (the support host and the
  // page snapshot), loaded once before the first test, so its first open
  // waits on no module transform.
  beforeAll(async () => {
    await Promise.all([
      // eslint-disable-next-line tm/core-import-boundary -- the host chunk is internal to @tellma/core; warming it needs its file
      import('../../src/support/tm-support-host'),
      import('@tellma/core/page-snapshot' as string),
    ]);
  });

  afterEach(async () => {
    removeTokens();
    document.documentElement.removeAttribute('data-theme');
    await page.viewport(1440, 900);
  });

  describe('Compose', () => {
    for (const providerAccess of [false, true]) {
      it(`opens with the box ticked, focus in the message, and the warning ${providerAccess ? 'naming the support team' : 'naming the administrators'}`, async () => {
        const rig = await setUp({ providerAccess });
        let dialog = await openDialog(rig);
        expect(await dialog.getState()).toBe('compose');
        expect(await (await rig.loader.getHarness(TmModalHarness)).getTitle()).toBe('Report a problem');
        await tmSettleUntil(() => document.activeElement?.tagName === 'TEXTAREA', 'focus starts in the message');
        expect(await dialog.getFooterButtons()).toEqual(['Download instead', 'Cancel', 'Send']);
        expect(await dialog.getScreenshotButtons()).toEqual(['Take screenshot', 'Attach image']);
        expect(await dialog.getNotice()).toBeNull();

        // --- Ticked: the data variant; unticked: the screenshot's ---
        const box = (await dialog.getPageDataBox())!;
        expect(await box.isChecked()).toBe(true);
        expect(await box.isDisabled()).toBe(false);
        expect(await box.getLabelText()).toBe('Include the data shown on the page');
        expect(await dialog.getWarning()).toBe(providerAccess ? WARNINGS.providerWithData : WARNINGS.adminsWithData);
        expect(dialogElement().querySelector('.tm-support-dialog__warning')?.getAttribute('role')).toBe('note');
        await box.toggle();
        expect(await dialog.getWarning()).toBe(providerAccess ? WARNINGS.providerWithoutData : WARNINGS.adminsWithoutData);

        // --- The box's state is never remembered: ticked again on the next open ---
        await closeDialog(rig);
        dialog = await openDialog(rig);
        expect(await (await dialog.getPageDataBox())!.isChecked()).toBe(true);
      });
    }

    it('shows the counter from 1,800 characters and holds at most 2,000', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      const textarea = dialogElement().querySelector('textarea')!;
      expect(textarea.getAttribute('maxlength')).toBe('2000');
      expect(textarea.hasAttribute('dir')).toBe(false);
      await dialog.setMessage('x'.repeat(1799));
      expect(await dialog.getCounter()).toBeNull();
      await dialog.setMessage('x'.repeat(1800));
      expect(await dialog.getCounter()).toBe('1,800 / 2,000');
      await dialog.setMessage('x'.repeat(2000));
      expect(await dialog.getCounter()).toBe('2,000 / 2,000');
      expect(textarea.getAttribute('aria-describedby')).toContain(document.querySelector('.tm-form-field__hint')!.id);
    });

    it('shows the dump View holds, with page data while the box is ticked and without once it is not', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      const withData = (await dialog.viewDump()) as TmJsonObject;
      expect(withData).toMatchObject({ format: 'tellma-support-dump', includesPageData: true, page: { url: '/17/credit-review?q=al%20faris' } });
      const json = dialogElement().querySelector('.tm-support-dialog__json')!;
      expect(json.getAttribute('dir')).toBe('ltr');
      await (await dialog.getPageDataBox())!.toggle();
      await tmSettle();
      const withoutData = (await dialog.viewDump()) as TmJsonObject;
      expect(withoutData).toMatchObject({ includesPageData: false, page: { url: '/17/credit-review' } });
      await (await dialog.getButton('Hide')).click();
      expect(dialogElement().querySelector('.tm-support-dialog__json')).toBeNull();
    });

    it('rebuilds the dump when the box changes, with the requests made since', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      const traceId = 'feedc0de'.repeat(4);
      const traced = (dump: unknown): boolean => ((dump as TmJsonObject)['requests'] as TmJsonObject[]).some((request) => request['traceId'] === traceId);
      expect(traced(await dialog.viewDump())).toBe(false);
      const box = (await dialog.getPageDataBox())!;
      await box.toggle();
      // A request made while the box is unticked: the next build reads it.
      TestBed.inject(TmRequestLog).begin({ traceId, route: 'centers', tenantId: 17, method: 'GET', background: false }).end({ outcome: 'ok' });
      await box.toggle();
      await tmSettleUntil(() => document.querySelector('.tm-support-dialog__json')?.textContent?.includes(traceId) === true, 'the dump is rebuilt');
      expect(await dialog.viewDump()).toMatchObject({ includesPageData: true });
      expect(traced(await dialog.viewDump())).toBe(true);
    });
  });

  describe('the screenshot', () => {
    it('hides the dialog while it captures, then shows the preview, its Download and no note for a tab', async () => {
      const fake = tmFakeDisplayMedia();
      const seen: unknown[] = [];
      const displayMedia: TmDisplayMediaRequest = (options) => {
        // The panel and the backdrop as the browser's prompt finds them: hidden, and where they were.
        seen.push(getComputedStyle(document.querySelector('.tm-modal-panel')!).visibility);
        seen.push(getComputedStyle(document.querySelector('.tm-modal-backdrop')!).visibility);
        seen.push(dialogElement().getBoundingClientRect().toJSON());
        return fake(options);
      };
      const rig = await setUp({ displayMedia });
      const dialog = await openDialog(rig);
      // The dialog's entrance animation ends first, so its box is final.
      await tmAnimationsEnded();
      const before = dialogElement().getBoundingClientRect().toJSON();
      const slot = document.querySelector<HTMLElement>('.tm-support-dialog__slot')!;
      const [width, height] = [slot.offsetWidth, slot.offsetHeight];
      await (await dialog.getButton('Take screenshot')).click();
      expect(seen).toEqual(['hidden', 'hidden', before]);
      await screenshotShown();
      expect(getComputedStyle(document.querySelector('.tm-modal-panel')!).visibility).toBe('visible');
      // The slot is a fixed 16:9 box: the preview takes its place without resizing it.
      const preview = document.querySelector<HTMLElement>('.tm-support-dialog__slot')!;
      expect([preview.offsetWidth, preview.offsetHeight]).toEqual([width, height]);
      expect(Math.abs(width / height - 16 / 9)).toBeLessThan(0.02);
      expect(await dialog.getScreenshotButtons()).toEqual(['Remove', 'Retake', 'Download']);
      expect(await dialog.getScreenshotNote()).toBe('');
      expect(await dialog.getAnnouncement()).toBe('Screenshot added.');
      // The capture itself is announced through the app's announcer, which the hidden dialog does not hide.
      await tmSettleUntil(() => document.querySelector('.cdk-live-announcer-element')?.textContent === 'Taking a screenshot', 'the capture is announced');
      expect(dialogElement().contains(document.querySelector('.cdk-live-announcer-element'))).toBe(false);
      expect(fake.streams[0]!.getTracks().every((track) => track.readyState === 'ended')).toBe(true);
      expect(events(rig, 'tm.support.screenshot')).toEqual([{ outcome: 'taken', surface: 'browser' }]);

      // --- Download: the distribution's slug, the local time and the type's extension ---
      const names: string[] = [];
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        names.push(this.download);
      });
      onTestFinished(() => click.mockRestore());
      await (await dialog.getScreenshotButton('Download')).click();
      expect(names.at(-1)).toMatch(/^acme-screenshot-\d{8}-\d{6}\.png$/);

      // --- Remove: the slot returns to its buttons ---
      await (await dialog.getScreenshotButton('Remove')).click();
      expect(await dialog.hasScreenshot()).toBe(false);
      expect(await dialog.getAnnouncement()).toBe('Screenshot removed.');
    });

    for (const surface of ['window', 'monitor'] as const) {
      it(`adds the other-windows note to a ${surface}'s screenshot`, async () => {
        const rig = await setUp({ displayMedia: tmFakeDisplayMedia({ surface }) });
        const dialog = await openDialog(rig);
        await (await dialog.getButton('Take screenshot')).click();
        await screenshotShown();
        expect(await dialog.getScreenshotNote()).toBe('Check the screenshot. It may show other windows.');
      });
    }

    for (const outcome of ['declined', 'failed'] as const satisfies readonly TmFakeDisplayMediaOptions['outcome'][]) {
      it(`returns as it was when the user declines, and says so when the capture fails (${outcome})`, async () => {
        const rig = await setUp({ displayMedia: tmFakeDisplayMedia({ outcome }) });
        const dialog = await openDialog(rig);
        await (await dialog.getButton('Take screenshot')).click();
        await tmSettleUntil(() => document.querySelector('tm-support-dialog button[disabled]') === null, 'the capture ends');
        await tmSettle();
        expect(getComputedStyle(document.querySelector('.tm-modal-panel')!).visibility).toBe('visible');
        expect(await dialog.hasScreenshot()).toBe(false);
        expect(await dialog.getScreenshotNote()).toBe(outcome === 'declined' ? '' : "Couldn't take a screenshot. You can attach one instead.");
        expect(await dialog.getState()).toBe('compose');
      });
    }

    it('offers Attach image alone where the browser cannot capture, and uploads the attached file with its extension', async () => {
      const rig = await setUp();
      Object.defineProperty(TestBed.inject(TmScreenCapture), 'supported', { value: false });
      const dialog = await openDialog(rig);
      expect(await dialog.getScreenshotButtons()).toEqual(['Attach image']);
      expect(await dialog.getScreenshotNote()).toBe('');
      expect(dialogElement().textContent).toContain("Use your device's screenshot keys to capture the whole screen.");
      // Attach image opens the file picker.
      const input = document.querySelector<HTMLInputElement>('tm-support-dialog input[type="file"]')!;
      expect(input.accept).toBe('image/png,image/jpeg,image/webp');
      const picker = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      await (await dialog.getButton('Attach image')).click();
      expect(picker).toHaveBeenCalledOnce();

      // --- A file that is not an image is refused; a JPEG is taken ---
      pickFile(new File(['notes'], 'notes.txt', { type: 'text/plain' }));
      await tmSettleUntil(() => document.querySelector('.tm-support-dialog__note--error') !== null, 'the refusal shows');
      expect(await dialog.getScreenshotNote()).toBe("Couldn't attach that image. Choose a PNG, JPEG or WebP image.");
      pickFile(new File([await image('image/jpeg')], 'shot.jpg', { type: 'image/jpeg' }));
      await screenshotShown();
      expect(await dialog.getScreenshotNote()).toBe('');
      expect(await dialog.getScreenshotButtons()).toEqual(['Remove', 'Retake', 'Download']);

      // --- Sent: the upload names the file by its type ---
      rig.api.respond('blobs/support-screenshot', staged(9001));
      rig.api.respond('support-requests/submit', { id: 1042, administratorsNotified: true });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the request is sent');
      expect(uploads(rig.api).map((call) => (call.options as TmUploadOptions).fileName)).toEqual(['screenshot.jpg']);
      expect((uploads(rig.api)[0]!.body as Blob).type).toBe('image/jpeg');
      expect(submissions(rig.api)[0]).toMatchObject({ screenshotId: 9001 });
    });

    it('holds nothing taken or attached once the dialog has gone', async () => {
      // --- A capture that lands after Escape closed the dialog ---
      const fake = tmFakeDisplayMedia();
      let grant!: () => void;
      const displayMedia: TmDisplayMediaRequest = (options) => new Promise((resolve) => (grant = () => resolve(fake(options))));
      const rig = await setUp({ displayMedia });
      const urls = vi.spyOn(URL, 'createObjectURL');
      onTestFinished(() => urls.mockRestore());
      let dialog = await openDialog(rig);
      await (await dialog.getButton('Take screenshot')).click();
      dialogElement().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await tmSettleUntil(() => document.querySelector('tm-support-dialog') === null, 'Escape closes');
      grant();
      await tmSettleUntil(() => events(rig, 'tm.support.screenshot').length === 1, 'the capture lands');
      await tmSettle();
      expect(fake.streams[0]!.getTracks().every((track) => track.readyState === 'ended')).toBe(true);
      expect(urls).not.toHaveBeenCalled();

      // --- A file still being read when Cancel closed the dialog ---
      const capture = TestBed.inject(TmScreenCapture);
      let read!: (shot: Awaited<ReturnType<TmScreenCapture['fromFile']>>) => void;
      const fromFile = vi.spyOn(capture, 'fromFile').mockImplementation(() => new Promise((resolve) => (read = resolve)));
      onTestFinished(() => fromFile.mockRestore());
      dialog = await openDialog(rig);
      pickFile(new File([await image('image/jpeg')], 'shot.jpg', { type: 'image/jpeg' }));
      await (await dialog.getButton('Cancel')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog') === null, 'Cancel closes');
      read({ blob: await image('image/jpeg'), width: 64, height: 36, surface: 'file' });
      await tmSettle();
      expect(urls).not.toHaveBeenCalled();
    });
  });

  describe('Send', () => {
    for (const [notified, providerAccess, text] of [
      [true, true, 'Your administrators and the Acme support team have been notified.'],
      [true, false, 'Your administrators have been notified.'],
      [false, true, 'The Acme support team has been notified.'],
      [false, false, 'Quote it when you talk to support.'],
    ] as const) {
      it(`sends without a screenshot and says who was alerted (administrators ${notified}, provider ${providerAccess})`, async () => {
        const rig = await setUp({ providerAccess });
        const dialog = await openDialog(rig, new TmApiError({ kind: 'server', status: 500, code: 'internal', traceId: REPORTED }));
        rig.api.respond('support-requests/submit', { id: 1042, administratorsNotified: notified });
        await dialog.setMessage('  Saving a center hangs for a minute, then fails.  ');
        const dump = (await dialog.viewDump()) as TmJsonObject;
        await (await dialog.getButton('Send')).click();
        await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the request is sent');
        await tmSettle();

        // --- One submit: no upload, the dump inline, its page-data flag and the reported trace id first ---
        expect(uploads(rig.api)).toEqual([]);
        const [submission] = submissions(rig.api);
        expect(submission).toMatchObject({
          message: 'Saving a center hangs for a minute, then fails.',
          routeTemplate: '/:t/credit-review',
          pageUrl: '/17/credit-review?q=al%20faris',
          includesPageData: true,
          screenshotId: null,
        });
        expect(submission!['dump']).toEqual(dump);
        expect((submission!['dump'] as TmJsonObject)['includesPageData']).toBe(submission!['includesPageData']);
        expect((submission!['traceIds'] as string[])[0]).toBe(REPORTED);
        expect((submission!['traceIds'] as string[]).length).toBeLessThanOrEqual(20);

        // --- Sent: the number, who was alerted, the reference, and Close focused ---
        expect(await dialog.getSent()).toEqual({
          heading: 'Your request number is 1042.',
          text,
          reference: 'Acme support request 1042, tenant 17',
        });
        expect(await dialog.getFooterButtons()).toEqual(['Close']);
        await tmSettleUntil(() => document.activeElement?.textContent?.trim() === 'Close', 'Close takes focus');
        expect(events(rig, 'tm.support.sent')).toEqual([{ screenshot: false, pageData: true }]);
      });
    }

    it('sends with a screenshot: the fields lock and the upload shows its progress, then the request carries the staged id', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      await (await dialog.getButton('Take screenshot')).click();
      await screenshotShown();
      let upload!: (descriptor: TmJsonObject) => void;
      rig.api.respond('blobs/support-screenshot', (call: TmFakeApiCall) => {
        (call.options as TmUploadOptions).onProgress?.(0.5);
        return new Promise((resolve) => (upload = resolve));
      });
      rig.api.respond('support-requests/submit', { id: 1043, administratorsNotified: true });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => uploads(rig.api).length === 1, 'the upload starts');
      await tmSettle();

      // --- Sending: locked, busy, and the upload's progress ---
      expect(await dialog.getState()).toBe('sending');
      expect(await (await dialog.getMessage())!.isReadonly()).toBe(true);
      expect(await (await dialog.getPageDataBox())!.isDisabled()).toBe(true);
      expect(await (await dialog.getButton('Send')).isPending()).toBe(true);
      expect(await (await dialog.getUploadProgress())!.getValue()).toBe(50);
      expect((uploads(rig.api)[0]!.options as TmUploadOptions).fileName).toBe('screenshot.png');

      upload(staged(9001));
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the request is sent');
      expect(submissions(rig.api)[0]).toMatchObject({ screenshotId: 9001, message: null });
      expect(events(rig, 'tm.support.sent')).toEqual([{ screenshot: true, pageData: true }]);
    });

    describe('the trace ids', () => {
      /** A trace id from a number: 32 lowercase hex digits. */
      const id = (n: number): string => n.toString(16).padStart(32, '0');
      /** A dump of errors (oldest first) and requests (newest first). */
      const dumpOf = (
        errors: readonly (string | undefined)[],
        requests: readonly { readonly traceId: string; readonly slow?: boolean; readonly outcome?: string }[],
        reported?: string,
      ): Parameters<typeof ɵtmSupportTraceIds>[0] =>
        ({
          ...(reported === undefined ? {} : { reported: { traceId: reported, kind: 'server', code: 'internal' } }),
          errors: errors.map((traceId) => (traceId === undefined ? {} : { traceId })),
          requests: requests.map((request) => ({ slow: false, outcome: 'ok', ...request })),
        }) as unknown as Parameters<typeof ɵtmSupportTraceIds>[0];

      it("puts the reported error's first, then the errors newest first, then slow and failed requests, then the newest, each once", () => {
        const dump = dumpOf(
          [id(1), undefined, id(2)],
          [{ traceId: id(10) }, { traceId: id(11), slow: true }, { traceId: id(12) }, { traceId: id(13), outcome: 'error' }, { traceId: id(2) }],
        );
        expect(ɵtmSupportTraceIds(dump, id(99))).toEqual([id(99), id(2), id(1), id(11), id(13), id(10), id(12)]);
      });

      it("takes the dump's reported error when the dialog opened from none", () => {
        expect(ɵtmSupportTraceIds(dumpOf([id(1)], [], id(5)), undefined)).toEqual([id(5), id(1)]);
      });

      it('keeps only 32 lowercase hexadecimal digits, and at most 20', () => {
        const requests = Array.from({ length: 30 }, (_, index) => ({ traceId: id(100 + index) }));
        const ids = ɵtmSupportTraceIds(dumpOf(['NOT-A-TRACE-ID'], [{ traceId: id(7).toUpperCase().replace(/0/g, 'A') }, ...requests]), 'short');
        expect(ids).toEqual(requests.slice(0, 20).map((request) => request.traceId));
      });
    });

    it('sends on Ctrl+Enter', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      rig.api.respond('support-requests/submit', { id: 1044, administratorsNotified: false });
      await dialog.setMessage('Ctrl+Enter sends.');
      await dialog.pressSendShortcut();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the request is sent');
      expect(submissions(rig.api)).toHaveLength(1);
    });
  });

  describe('Failed', () => {
    it('re-sends only the failed submit, its screenshot staged once', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      await (await dialog.getButton('Take screenshot')).click();
      await screenshotShown();
      rig.api.respond('blobs/support-screenshot', staged(9001));
      rig.api.respond('support-requests/submit', () => {
        throw new TmApiError({
          kind: 'server',
          status: 500,
          code: 'internal',
          traceId: FAILED,
          problem: { code: 'internal', instance: FAILED, status: 500, title: 'Something went wrong' },
        });
      });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the send fails');
      await tmSettle();
      expect(await dialog.getFailure()).toEqual({ heading: "We couldn't confirm the request was sent", text: 'Something went wrong', reference: FAILED });
      expect(await dialog.getFooterButtons()).toEqual(['Download instead', 'Cancel', 'Try again']);
      expect(events(rig, 'tm.support.send-failed')).toEqual([{ screenshot: true, pageData: true, stage: 'submit', kind: 'server' }]);

      rig.api.respond('support-requests/submit', { id: 1045, administratorsNotified: true });
      await (await dialog.getButton('Try again')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the retry is sent');
      expect(uploads(rig.api)).toHaveLength(1);
      expect(submissions(rig.api).map((submission) => submission['screenshotId'])).toEqual([9001, 9001]);
    });

    it('uploads again when the upload failed, and when submit refused the staged screenshot', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      await (await dialog.getButton('Take screenshot')).click();
      await screenshotShown();

      // --- The upload fails: Try again uploads ---
      rig.api.respond('blobs/support-screenshot', () => {
        throw new TmApiError({ kind: 'unavailable', status: 503, code: 'unavailable', traceId: FAILED });
      });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the upload fails');
      expect(submissions(rig.api)).toEqual([]);
      expect(events(rig, 'tm.support.send-failed')).toEqual([{ screenshot: true, pageData: true, stage: 'upload', kind: 'unavailable' }]);

      // --- Submit refuses the staged screenshot: Try again uploads it again ---
      let next = 9001;
      rig.api.respond('blobs/support-screenshot', () => staged(next++));
      rig.api.respond('support-requests/submit', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          traceId: FAILED,
          problem: {
            code: 'validation',
            instance: FAILED,
            status: 422,
            errors: [{ code: 'Blob.NotAttachable', message: 'The screenshot can no longer be attached.', path: 'ScreenshotId' }],
          },
        });
      });
      await (await dialog.getButton('Try again')).click();
      await tmSettleUntil(() => submissions(rig.api).length === 1, 'the submit is refused');
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the submit fails');
      await tmSettle();
      expect((await dialog.getFailure())?.text).toBe('The screenshot can no longer be attached.');
      rig.api.respond('support-requests/submit', { id: 1046, administratorsNotified: true });
      await (await dialog.getButton('Try again')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the retry is sent');
      expect(uploads(rig.api)).toHaveLength(3);
      expect(submissions(rig.api).map((submission) => submission['screenshotId'])).toEqual([9001, 9002]);
    });

    it('uploads the screenshot again when the user replaced it after a failed submit', async () => {
      const displayMedia = tmFakeDisplayMedia();
      const rig = await setUp({ displayMedia });
      const dialog = await openDialog(rig);
      await (await dialog.getButton('Take screenshot')).click();
      await screenshotShown();
      let next = 9001;
      rig.api.respond('blobs/support-screenshot', () => staged(next++));
      rig.api.respond('support-requests/submit', () => {
        throw new TmApiError({ kind: 'server', status: 500, code: 'internal', traceId: FAILED });
      });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the submit fails');

      // --- Retake: a new screenshot, which Try again uploads ---
      await (await dialog.getScreenshotButton('Retake')).click();
      await tmSettleUntil(
        () => displayMedia.streams.length === 2 && document.querySelector('tm-support-dialog button[disabled]') === null,
        'the new screenshot shows',
      );
      rig.api.respond('support-requests/submit', { id: 1050, administratorsNotified: true });
      await (await dialog.getButton('Try again')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the retry is sent');
      expect(uploads(rig.api)).toHaveLength(2);
      expect(uploads(rig.api)[1]!.body).not.toBe(uploads(rig.api)[0]!.body);
      expect(submissions(rig.api).map((submission) => submission['screenshotId'])).toEqual([9001, 9002]);
    });

    it('says a dropped submit may have gone through, in Download only while offline and in Failed once back', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      // The connection drops with the submit in flight, as the app's API reports it.
      rig.api.respond('support-requests/submit', () => {
        rig.api.setOnline(false);
        throw new TmApiError({ kind: 'offline', code: 'outcome-unknown', traceId: FAILED });
      });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="download-only"]') !== null, 'the send fails offline');
      await tmSettle();
      const unconfirmed = {
        heading: "We couldn't confirm the request was sent",
        text: 'The connection dropped before the answer came, so it may have gone through.',
        reference: FAILED,
      };
      expect(await dialog.getFailure()).toEqual(unconfirmed);
      expect((await dialog.getDownloadOnly())?.heading).toBe("You're offline.");

      // --- Back online: Failed, with the same words and Try again ---
      rig.api.setOnline(true);
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the dialog offers a retry');
      await tmSettle();
      expect(await dialog.getFailure()).toEqual(unconfirmed);
      expect(await dialog.getFooterButtons()).toEqual(['Download instead', 'Cancel', 'Try again']);
      expect(events(rig, 'tm.support.send-failed')).toEqual([{ screenshot: false, pageData: true, stage: 'submit', kind: 'offline' }]);
    });

    it('says it holds input while a message is typed and not sent', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      expect(ɵtmModalsUnsaved()).toEqual([false]);
      const message = document.querySelector<HTMLTextAreaElement>('tm-support-dialog textarea')!;
      message.value = 'The totals are wrong';
      message.dispatchEvent(new Event('input', { bubbles: true }));
      await tmSettle();
      expect(ɵtmModalsUnsaved()).toEqual([true]);
      rig.api.respond('support-requests/submit', { id: 1050, administratorsNotified: true });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the request is sent');
      expect(ɵtmModalsUnsaved()).toEqual([false]);
    });

    it("never says a request was not sent when the server could not tell, and words it by the server's detail", async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      const detail = 'Your change may have been saved. Check the records before you try again.';
      rig.api.respond('support-requests/submit', () => {
        const problem = { code: 'commit-unknown', status: 503, instance: FAILED, title: 'Unconfirmed', detail };
        throw new TmApiError({ kind: 'unavailable', status: 503, code: 'commit-unknown', traceId: FAILED, problem });
      });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the send fails');
      await tmSettle();
      expect(await dialog.getFailure()).toEqual({ heading: "We couldn't confirm the request was sent", text: detail, reference: FAILED });
    });

    for (const status of [502, 200]) {
      it(`never says a request was not sent when a gateway cut off its answer, or nothing could read it (${status})`, async () => {
        const rig = await setUp();
        const dialog = await openDialog(rig);
        rig.api.respond('support-requests/submit', () => {
          throw new TmApiError({ kind: 'server', status, code: 'unexpected-response', traceId: FAILED });
        });
        await (await dialog.getButton('Send')).click();
        await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the send fails');
        await tmSettle();
        expect((await dialog.getFailure())?.heading).toBe("We couldn't confirm the request was sent");
        expect(await dialog.getFooterButtons()).toContain('Try again');
      });
    }

    it('says a request was not sent when the server proves it wrote nothing', async () => {
      const rig = await setUp();
      const dialog = await openDialog(rig);
      rig.api.respond('support-requests/submit', () => {
        throw new TmApiError({ kind: 'unavailable', status: 503, code: 'dependency-unavailable', traceId: FAILED });
      });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the send fails');
      await tmSettle();
      expect((await dialog.getFailure())?.heading).toBe("Couldn't send the request");
    });

    for (const code of ['outcome-unknown', 'network'] as const) {
      it(`says the connection dropped before the request was sent when the upload drops (${code})`, async () => {
        const rig = await setUp();
        const dialog = await openDialog(rig);
        await (await dialog.getButton('Take screenshot')).click();
        await screenshotShown();
        rig.api.respond('blobs/support-screenshot', () => {
          throw new TmApiError({ kind: 'offline', code, traceId: FAILED });
        });
        await (await dialog.getButton('Send')).click();
        await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the upload fails');
        await tmSettle();
        expect(await dialog.getFailure()).toEqual({
          heading: "Couldn't send the request",
          text: 'The connection dropped before the request was sent.',
          reference: FAILED,
        });
        expect(submissions(rig.api)).toEqual([]);
      });
    }

    it('aborts an upload in flight on Escape and closes, but awaits a submit sent', async () => {
      const rig = await setUp();
      let dialog = await openDialog(rig);
      await (await dialog.getButton('Take screenshot')).click();
      await screenshotShown();
      rig.api.respond('blobs/support-screenshot', () => new Promise(() => undefined));
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => uploads(rig.api).length === 1, 'the upload starts');
      const signal = (uploads(rig.api)[0]!.options as TmUploadOptions).signal;
      dialogElement().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await tmSettleUntil(() => document.querySelector('tm-support-dialog') === null, 'Escape closes');
      expect(signal.aborted).toBe(true);

      // --- A submit in flight: Escape and Cancel wait for it ---
      dialog = await openDialog(rig);
      let answer!: (receipt: TmJsonObject) => void;
      rig.api.respond('support-requests/submit', () => new Promise((resolve) => (answer = resolve)));
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => submissions(rig.api).length === 1, 'the submit is sent');
      await tmSettle();
      expect(await (await dialog.getButton('Cancel')).isDisabled()).toBe(true);
      dialogElement().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await tmSettle();
      expect(document.querySelector('tm-support-dialog')).not.toBeNull();
      answer({ id: 1047, administratorsNotified: true });
      await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the request is sent');
    });
  });

  describe('the page-data notice', () => {
    it('says the rows were left out after the first step, and keeps the box', async () => {
      const rig = await setUp();
      TestBed.inject(TmModal).open(TmDialogHost, { size: 'md', role: 'dialog', title: 'Report a problem', data: listSnapshot('x'.repeat(TM_SUPPORT_DUMP_MAX_BYTES + 1000)) });
      const dialog = await dialogShown(rig);
      expect(await dialog.getNotice()).toBe("The rows shown on the page are too large to send, so they're left out.");
      expect(dialogElement().querySelector('.tm-support-dialog__notice')?.querySelector('[role="status"]')).not.toBeNull();
      const box = (await dialog.getPageDataBox())!;
      expect(await box.isChecked()).toBe(true);
      expect(await box.isDisabled()).toBe(false);
      expect(await dialog.getWarning()).toBe(WARNINGS.adminsWithData);
      rig.api.respond('support-requests/submit', { id: 1048, administratorsNotified: true });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => submissions(rig.api).length === 1, 'the request is sent');
      expect(submissions(rig.api)[0]).toMatchObject({ includesPageData: true, dump: { includesPageData: true, truncated: ['visibleRows'] } });
    });

    it('says the data was left out after the third step, with the box unticked and disabled and the unticked warning', async () => {
      const rig = await setUp();
      const big = 'x'.repeat(TM_SUPPORT_DUMP_MAX_BYTES + 1000);
      TestBed.inject(TmModal).open(TmDialogHost, { size: 'md', role: 'dialog', title: 'Report a problem', data: listSnapshot(big, { query: { q: big } }) });
      const dialog = await dialogShown(rig);
      await tmSettleUntil(() => document.querySelector('.tm-support-dialog__notice') !== null, 'the notice shows');
      expect(await dialog.getNotice()).toBe("The data shown on the page is too large to send, so it's left out.");
      const box = (await dialog.getPageDataBox())!;
      expect(await box.isChecked()).toBe(false);
      expect(await box.isDisabled()).toBe(true);
      expect(await dialog.getWarning()).toBe(WARNINGS.adminsWithoutData);
      rig.api.respond('support-requests/submit', { id: 1049, administratorsNotified: true });
      await (await dialog.getButton('Send')).click();
      await tmSettleUntil(() => submissions(rig.api).length === 1, 'the request is sent');
      const [submission] = submissions(rig.api);
      expect(submission).toMatchObject({ includesPageData: false, pageUrl: '/17/centers', dump: { includesPageData: false } });
      expect((submission!['dump'] as TmJsonObject)['truncated']).toContain('pageData');
    });
  });

  describe('Download only', () => {
    for (const [state, reason] of [
      ['ReadOnly', 'Acme is read-only.'],
      ['Frozen', 'This tenant is under maintenance.'],
    ] as const) {
      it(`offers the files alone on a ${state} tenant, with its reason and no page data`, async () => {
        const rig = await setUp({ state });
        const dialog = await openDialog(rig);
        expect(await dialog.getState()).toBe('download-only');
        expect(await dialog.getDownloadOnly()).toEqual({
          heading: reason,
          text: 'Download the diagnostic file and screenshot, then send them to your support contact.',
          reference: null,
        });
        expect(await dialog.getMessage()).toBeNull();
        expect(await dialog.getPageDataBox()).toBeNull();
        expect(await dialog.getWarning()).toBeNull();
        expect(await dialog.getFooterButtons()).toEqual(['Close']);
        expect(await dialog.getScreenshotButtons()).toEqual(['Take screenshot', 'Attach image']);
        expect(await dialog.viewDump()).toMatchObject({ includesPageData: false, page: { url: '/17/credit-review' } });
      });
    }

    it("says the user is offline, and opens in Download only from the 5xx dialog's Report this problem on a read-only tenant", async () => {
      const rig = await setUp({ state: 'ReadOnly' });
      rig.api.setOnline(false);
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const presenter = TestBed.inject(TmErrorPresenter);
      void presenter.present(new TmApiError({ kind: 'server', status: 500, code: 'internal', traceId: REPORTED }), { kind: 'save' });
      const error = await rig.loader.getHarness(TmErrorDialogHarness);
      if (!(await error.isDetailsOpen())) {
        await error.toggleDetails();
      }
      await error.runAction('Report this problem');
      const dialog = await dialogShown(rig);
      expect(await dialog.getState()).toBe('download-only');
      expect((await dialog.getDownloadOnly())?.heading).toBe("You're offline.");
      rig.api.setOnline(true);
      await tmSettle();
      expect((await dialog.getDownloadOnly())?.heading).toBe('Acme is read-only.');
      // The reported error is in the dump, which leaves page data out.
      expect(await dialog.viewDump()).toMatchObject({ includesPageData: false, reported: { traceId: REPORTED, kind: 'server', code: 'internal' } });
    });
  });

  describe('accessibility', () => {
    /**
     * Runs the accessibility rules on the open dialog, at rest, in the theme
     * the test put the page in once the app had started.
     *
     * @param theme - The theme the page must still be in.
     * @returns The violations, one line each.
     */
    function violations(theme: 'light' | 'dark'): Promise<string[]> {
      return tmAxeViolations(dialogElement(), theme);
    }

    for (const language of ['en', 'ar'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        it(`passes the accessibility rules in every state (${language}, ${theme})`, async () => {
          const rig = await setUp({ language });
          tmUseTheme(theme);
          const dialog = await openDialog(rig);
          expect(getComputedStyle(dialogElement()).direction).toBe(language === 'ar' ? 'rtl' : 'ltr');

          // --- Compose, with the JSON open and a screenshot's preview ---
          await dialog.viewDump();
          document.querySelector<HTMLButtonElement>('.tm-support-dialog__shot-actions button')!.click();
          await screenshotShown();
          expect(await violations(theme)).toEqual([]);

          // --- Failed ---
          rig.api.respond('blobs/support-screenshot', staged(9001));
          rig.api.respond('support-requests/submit', () => {
            throw new TmApiError({ kind: 'server', status: 500, code: 'internal', traceId: FAILED, problem: { code: 'internal', instance: FAILED, status: 500 } });
          });
          document.querySelector<HTMLButtonElement>('.tm-modal__footer button:last-child')!.click();
          await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="failed"]') !== null, 'the send fails');
          expect(await violations(theme)).toEqual([]);

          // --- Sending, then Sent ---
          let answer!: (receipt: TmJsonObject) => void;
          rig.api.respond('support-requests/submit', () => new Promise((resolve) => (answer = resolve)));
          document.querySelector<HTMLButtonElement>('.tm-modal__footer button:last-child')!.click();
          await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sending"]') !== null, 'the retry is sent');
          expect(await violations(theme)).toEqual([]);
          answer({ id: 1050, administratorsNotified: true });
          await tmSettleUntil(() => document.querySelector('tm-support-dialog[data-tm-state="sent"]') !== null, 'the request is sent');
          expect(await violations(theme)).toEqual([]);
        });

        it(`passes the accessibility rules in Download only (${language}, ${theme})`, async () => {
          const rig = await setUp({ language, state: 'ReadOnly' });
          tmUseTheme(theme);
          await openDialog(rig);
          expect(await violations(theme)).toEqual([]);
        });

        it(`passes the accessibility rules in Unavailable, when the support entry point does not load (${language}, ${theme})`, async () => {
          const rig = await setUp({ language, load: () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')) });
          tmUseTheme(theme);
          rig.support.open();
          await tmSettleUntil(() => document.querySelector('tm-support-offline tm-kbd') !== null, 'the offline line shows');
          expect(await violations(theme)).toEqual([]);
        });
      }
    }

    it('fills the screen below sm', async () => {
      await page.viewport(390, 844);
      const rig = await setUp();
      await openDialog(rig);
      // The box is read where the dialog rests: its entrance animation starts it scaled to 0.98, which on a
      // loaded machine can still hold when the form shows (358 × 0.98 = 350.84 of a 358 px panel).
      await tmAnimationsEnded();
      const box = dialogElement().getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(390 * 0.9);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    });
  });
});
