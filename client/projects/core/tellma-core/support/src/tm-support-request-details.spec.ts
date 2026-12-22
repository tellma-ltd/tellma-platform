// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injector, input, type Provider, type Type } from '@angular/core';
import { type ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type TmJsonObject, TmUrls, ɵTM_API_UPDATES, type ɵTmApiUpdateCheck, ɵTmChunkRecovery } from '@tellma/core';
import { tmFakeDetails } from '@tellma/core-testing';
import { TmFilePreview } from '@tellma/core-ui/file-preview';
import { TM_SUPPORT_STRINGS_AR } from '@tellma/locale-ar/support-strings';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmAxeViolations, tmUseTheme, tmUseTokens } from '../../src/routes/tm-axe.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../src/session/tm-session.testing.util';
import { TmSupportRequestDetails } from './tm-support-request-details';

// The support request details layout over the recorded entity model, in a
// fake details record: the request's fields with the page's in-app link and
// the versions' Differs badge, the message in its own direction and the
// trace ids as references, the two downloads, the diagnostic file's summary
// with the screenshot's thumbnail and its full image, a dump that does not
// parse, the shell's placeholder and its chunk error view, and the
// accessibility rules in both languages and both themes.

/** Core's labels of the request's members, as the server's English strings give them. */
const LABELS = {
  Core_SupportRequest_Message: 'Message',
  Core_SupportRequest_UiVersion: 'App version',
  Core_SupportRequest_ServerVersion: 'Server version',
  Core_SupportRequest_RouteTemplate: 'Page',
  Core_SupportRequest_TraceIds: 'Trace ids',
  Core_SupportRequest_IncludesPageData: 'Includes page data',
  Core_SupportRequest_ExpiresAt: 'Expires at',
};

/** The request's screenshot's blob id. */
const SHOT = 51;

/** The trace ids the request names. */
const TRACES = ['0af7651916cd43dd8448eb211c80319c', 'b7ad6b7169203331b7ad6b7169203331'];

/** A dump as the support dialog sends it, in part: two errors, three requests of which one was slow, the browser and the locale. */
const DUMP = {
  format: 'tellma-support-dump',
  formatVersion: 1,
  createdAt: '2026-12-01T10:15:00.000+03:00',
  includesPageData: false,
  truncated: [],
  distribution: { slug: 'acme', displayName: 'Acme' },
  locale: {
    language: 'ar',
    region: 'SA',
    digits: 'Latin',
    locale: 'ar-SA',
    dir: 'rtl',
    calendar: 'gc',
    timeZone: 'Asia/Riyadh',
    deviceTimeZone: 'Asia/Riyadh',
    zoneAuto: true,
    theme: 'system',
    effectiveTheme: 'dark',
  },
  environment: { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0', viewport: { width: 1440, height: 900, dpr: 2 } },
  errors: [
    { fingerprint: 'TypeError@chunk-K3J7Q2M9.js:1:2345', errorClass: 'TypeError', routeTemplate: '/:t/centers', at: Date.parse('2026-12-01T07:10:00Z') },
    {
      fingerprint: 'TmApiError@server.internal',
      errorClass: 'TmApiError',
      routeTemplate: '/:t/credit-review',
      status: 500,
      traceId: TRACES[0],
      at: Date.parse('2026-12-01T07:14:00Z'),
    },
  ],
  requests: [
    { traceId: TRACES[0], route: 'customers/query', method: 'POST', durationMs: 4200, outcome: 'error', status: 500, slow: true },
    { traceId: 'c'.repeat(32), route: 'centers/query', method: 'POST', durationMs: 120, outcome: 'ok', status: 200, slow: false },
    { traceId: 'd'.repeat(32), route: 'client/sync', method: 'POST', durationMs: 90, outcome: 'ok', status: 200, slow: false },
  ],
};

/** The stored dump, as the `get` returns it: the text the dialog sent. */
const STORED = JSON.stringify(DUMP);

/**
 * A support request, as the details read returns it.
 *
 * @param patch - Its members over a request with a message, two trace ids and a screenshot.
 * @returns The request.
 */
function request(patch: TmJsonObject = {}): TmJsonObject {
  return {
    id: 1042,
    createdAt: '2026-12-01T07:15:00.0000000+00:00',
    createdById: 7,
    modifiedAt: '2026-12-01T07:15:00.0000000+00:00',
    modifiedById: 7,
    message: 'تعذّر حفظ العميل\nThe save failed twice.',
    uiVersion: '1.4.0+3f9c2ab',
    serverVersion: '1.4.1+77e01aa',
    routeTemplate: '/:t/credit-review',
    pageUrl: '/17/credit-review',
    traceIds: TRACES.join(','),
    userAgent: 'Mozilla/5.0',
    includesPageData: false,
    dumpJson: STORED,
    screenshotId: SHOT,
    expiresAt: '2026-12-31T07:15:00.0000000+00:00',
    ...patch,
  };
}

/** The screenshot's blob, as the read relates it. */
function blob(variants = 'thumb'): TmJsonObject {
  return { id: SHOT, kind: 'support-screenshot', fileName: 'screenshot-20261201-101500.png', contentType: 'image/png', size: '48213', variants };
}

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-support-request-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestSupportRequestHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

describe('the support request details page', () => {
  let rig: TmEntityRig;

  /**
   * Starts the app as the system user.
   *
   * @param language - The user's language.
   * @param deferBlocks - How the shell's deferred block runs: through, or by the test's hand.
   * @param providers - Seams the test replaces.
   */
  async function start(language: 'en' | 'ar' = 'en', deferBlocks = DeferBlockBehavior.Playthrough, providers: readonly Provider[] = []): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      language,
      labels: { en: LABELS },
      deferBlocks,
      tmStrings: { ar: { supportRequest: TM_SUPPORT_STRINGS_AR['supportRequest']! } },
      providers,
    });
  }

  /**
   * Renders the layout over a request, and waits for its body.
   *
   * @param record - The request.
   * @param related - The screenshot's blob, or `null` without one.
   * @returns The host's fixture.
   */
  async function render(record: TmJsonObject = request(), related: TmJsonObject | null = blob()): Promise<ComponentFixture<TmTestSupportRequestHost>> {
    const details = TestBed.runInInjectionContext(() =>
      tmFakeDetails<TmJsonObject>({
        entity: 'core.SupportRequest',
        record: { entity: record, related: { 'core.User': [{ id: 7, name1: 'Huda' }], ...(related !== null && { 'core.Blob': [related] }) }, extras: {} },
      }),
    );
    const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
    const fixture = TestBed.createComponent(TmTestSupportRequestHost);
    fixture.componentRef.setInput('layout', TmSupportRequestDetails);
    fixture.componentRef.setInput('injector', injector);
    await tmSettleUntil(() => host(fixture).querySelector('tm-support-dump-summary') !== null, "the layout's body renders");
    await tmSettle();
    return fixture;
  }

  /** The host's element. */
  function host(fixture: ComponentFixture<unknown>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  /** A field's text as rendered, its label then its value, with its spaces collapsed. */
  function field(fixture: ComponentFixture<unknown>, path: string): string {
    return (host(fixture).querySelector<HTMLElement>(`tm-field[path="${path}"]`)?.innerText ?? '').replace(/\s+/g, ' ').trim();
  }

  /** A button by its text. */
  function button(fixture: ComponentFixture<unknown>, text: string): HTMLButtonElement {
    const found = [...host(fixture).querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);
    if (found === undefined) {
      throw new Error(`No button reads '${text}'.`);
    }
    return found;
  }

  /** Records the files the page saves: each one's name and content. */
  function recordSaves(): { readonly name: string; readonly blob: Blob }[] {
    const saved: { name: string; blob: Blob }[] = [];
    const urls = new Map<string, Blob>();
    vi.spyOn(URL, 'createObjectURL').mockImplementation((content) => {
      const url = `blob:test/${urls.size}`;
      urls.set(url, content as Blob);
      return url;
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, blob: urls.get(this.href)! });
    });
    return saved;
  }

  let removeTokens: () => void;

  // The design tokens, which size the page and colour both themes.
  beforeEach(() => {
    removeTokens = tmUseTokens();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeTokens();
    document.documentElement.removeAttribute('data-theme');
  });

  describe('the request', () => {
    beforeEach(() => start());

    it('shows its number, when and by whom it was sent, the page as an in-app link, both builds with Differs, the page data and the expiry', async () => {
      const fixture = await render();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

      expect(field(fixture, 'Id')).toMatch(/^Number 1,?042$/);
      expect(field(fixture, 'CreatedAt')).toMatch(/^Sent /);
      // The sender's avatar's initial, then the name.
      expect(field(fixture, 'CreatedBy')).toMatch(/^From .*Huda$/);
      expect(field(fixture, 'UiVersion')).toContain('1.4.0+3f9c2ab');
      expect(field(fixture, 'ServerVersion')).toContain('1.4.1+77e01aa Differs');
      expect(host(fixture).querySelector('tm-field[path="IncludesPageData"]')).not.toBeNull();
      expect(host(fixture).querySelector('tm-field[path="ExpiresAt"]')).not.toBeNull();

      // The page: an app path, in a left-to-right isolate, that navigates in the app on a plain click.
      const link = host(fixture).querySelector<HTMLAnchorElement>('tm-field[path="RouteTemplate"] a')!;
      expect(link.textContent?.trim()).toBe('/17/credit-review');
      expect(link.getAttribute('dir')).toBe('ltr');
      expect(link.getAttribute('href')).toContain('/17/credit-review');
      link.click();
      expect(navigate).toHaveBeenCalledWith('/17/credit-review');
    });

    it('shows no Differs badge for the same build, and the route template as text when the page is not an app path', async () => {
      const fixture = await render(request({ serverVersion: '1.4.0+3f9c2ab', pageUrl: 'https://elsewhere.example/17' }));

      expect(field(fixture, 'ServerVersion')).toBe('Server version 1.4.0+3f9c2ab');
      expect(host(fixture).querySelector('tm-field[path="RouteTemplate"] a')).toBeNull();
      expect(field(fixture, 'RouteTemplate')).toContain('/:t/credit-review');
    });

    it('never links a page address that a browser would resolve off the app', async () => {
      // A backslash reads as a slash, and a tab or a line break is dropped, as the browser parses an address.
      for (const pageUrl of ['/\\evil.example/x', '/\t/evil.example/x', '/\n/evil.example', '//evil.example/x']) {
        const fixture = await render(request({ pageUrl }));
        const link = host(fixture).querySelector<HTMLAnchorElement>('tm-field[path="RouteTemplate"] a');
        if (link !== null) {
          expect(new URL(link.href).origin, pageUrl).toBe(document.location.origin);
        }
        fixture.destroy();
      }
    });

    it('shows the message in its own direction, and each trace id as a reference', async () => {
      const fixture = await render();

      const message = host(fixture).querySelector('.tm-support-request__message')!;
      expect(message.getAttribute('dir')).toBe('auto');
      expect(message.textContent).toBe('تعذّر حفظ العميل\nThe save failed twice.');
      const traces = host(fixture).querySelector('.tm-support-request__traces')!;
      expect(traces.getAttribute('aria-label')).toBe('Trace ids');
      const chips = [...traces.querySelectorAll('tm-reference')].map((chip) => chip.textContent ?? '');
      expect(chips).toHaveLength(2);
      TRACES.forEach((trace, index) => expect(chips[index]).toContain(trace));
    });

    it('says when the sender wrote no message, and shows no trace ids it does not have', async () => {
      const fixture = await render(request({ message: null, traceIds: null }));

      expect(host(fixture).querySelector('.tm-support-request__none')?.textContent?.trim()).toBe('No message.');
      expect(host(fixture).querySelector('.tm-support-request__traces')).toBeNull();
    });
  });

  describe('the downloads', () => {
    beforeEach(() => start());

    it('saves the stored diagnostic file as it was sent, named by the distribution and the number', async () => {
      const fixture = await render();
      const saved = recordSaves();

      button(fixture, 'Download diagnostic file').click();

      expect(saved.map((file) => file.name)).toEqual(['acme-support-request-1042.json']);
      expect(saved[0]!.blob.type).toBe('application/json');
      expect(await saved[0]!.blob.text()).toBe(STORED);
    });

    it('reads the screenshot through the blob GET and saves it under its stored name', async () => {
      const fixture = await render();
      const saved = recordSaves();
      const url = TestBed.inject(TmUrls).blob('support-screenshot', SHOT);
      const png = new Blob(['png'], { type: 'image/png' });
      rig.api.respond(url, { status: 200, blob: png, etag: null });

      button(fixture, 'Download screenshot').click();
      await tmSettleUntil(() => saved.length > 0, 'the screenshot saves');

      expect(saved).toEqual([{ name: 'screenshot-20261201-101500.png', blob: png }]);
      expect(host(fixture).querySelector('.tm-support-request__failed')?.textContent?.trim()).toBe('');
    });

    it('says so when the screenshot cannot be read, and saves nothing', async () => {
      const fixture = await render();
      const saved = recordSaves();
      rig.api.respond(TestBed.inject(TmUrls).blob('support-screenshot', SHOT), () => Promise.reject(new Error('offline')));

      button(fixture, 'Download screenshot').click();
      await tmSettleUntil(() => host(fixture).querySelector('.tm-support-request__failed')?.textContent?.trim() !== '', 'the failure shows');

      expect(host(fixture).querySelector('.tm-support-request__failed')?.textContent?.trim()).toBe("Couldn't download the file.");
      expect(saved).toEqual([]);
    });

    it('offers no screenshot download for a request without one', async () => {
      const fixture = await render(request({ screenshotId: null }), null);

      expect(() => button(fixture, 'Download screenshot')).toThrow();
      expect(host(fixture).querySelector('.tm-support-dump-summary__none')?.textContent?.trim()).toBe('No screenshot.');
    });
  });

  describe("the diagnostic file's summary", () => {
    beforeEach(() => start());

    it('lists the latest error first, the slow requests alone, the browser and the locale', async () => {
      const fixture = await render();
      const summary = host(fixture).querySelector('tm-support-dump-summary')!;
      const [errors, slow] = [...summary.querySelectorAll('.tm-support-dump-summary__list')];

      const errorItems = [...errors!.querySelectorAll('li')].map((item) => item.querySelector('.tm-support-dump-summary__code')?.textContent);
      expect(errorItems).toEqual(['TmApiError@server.internal', 'TypeError@chunk-K3J7Q2M9.js:1:2345']);
      expect(errors!.querySelector('li tm-reference')?.textContent).toContain(TRACES[0]);
      const slowItems = [...slow!.querySelectorAll('li')];
      expect(slowItems).toHaveLength(1);
      expect((slowItems[0] as HTMLElement).innerText.replace(/\s+/g, ' ')).toContain('POST customers/query 4.2 s 500');
      const facts = summary.querySelector<HTMLElement>('.tm-support-dump-summary__facts')!.innerText.replace(/\s+/g, ' ');
      expect(facts).toContain('Mozilla/5.0 (Windows NT 10.0) Chrome/131.0');
      expect(facts).toContain('1440 × 900 at 2x');
      expect(facts).toContain('ar (ar-SA)');
      expect(facts).toContain('Asia/Riyadh');
      expect(facts).toContain('system (dark)');
    });

    it('shows the thumbnail through the blob GET in its fixed box, and opens the full image on click', async () => {
      const preview = vi.spyOn(TestBed.inject(TmFilePreview), 'open').mockReturnValue(undefined as never);
      const urls = TestBed.inject(TmUrls);
      const full = new Blob(['full'], { type: 'image/png' });
      rig.api.respond(urls.blob('support-screenshot', SHOT, { variant: 'thumb' }), () => new Promise(() => undefined));
      rig.api.respond(urls.blob('support-screenshot', SHOT), { status: 200, blob: full, etag: null });
      const fixture = await render();

      const box = host(fixture).querySelector<HTMLElement>('.tm-support-dump-summary__shot')!;
      expect(box.getBoundingClientRect().height).toBe(162);
      expect(box.querySelector('tm-image')).not.toBeNull();
      // The thumbnail is read once its box nears the viewport.
      box.scrollIntoView();
      await tmSettleUntil(() => rig.api.calls().some((call) => call.kind === 'fetch-blob' && call.route.includes('variant=thumb')), 'the thumbnail is read');

      const open = box.querySelector<HTMLButtonElement>('button')!;
      expect(open.getAttribute('aria-label')).toBe('Open the screenshot');
      open.click();
      await tmSettleUntil(() => preview.mock.calls.length > 0, 'the preview opens');
      const [file] = preview.mock.calls[0]!;
      expect(file).toMatchObject({ name: 'screenshot-20261201-101500.png', type: 'image/png', size: 48213 });
      const source = file.source as (signal: AbortSignal) => Promise<Blob>;
      await expect(source(new AbortController().signal)).resolves.toBe(full);
    });

    it('shows a placeholder for a screenshot whose thumbnail is not there yet', async () => {
      const fixture = await render(request(), blob(''));

      const box = host(fixture).querySelector('.tm-support-dump-summary__shot')!;
      expect(box.querySelector('tm-image')).toBeNull();
      expect(box.querySelector('button tm-icon')).not.toBeNull();
    });

    it('says the diagnostic file cannot be read, and still offers its download', async () => {
      const fixture = await render(request({ dumpJson: '{"format": "tellma-support-dump", "errors": [' }));

      expect(host(fixture).querySelector('tm-support-dump-summary [role="note"]')?.textContent?.trim()).toBe("The diagnostic file can't be read.");
      expect(button(fixture, 'Download diagnostic file')).toBeDefined();
    });
  });

  describe('the shell', () => {
    /** The faked browser, which counts the page's reloads. */
    let browser: TmFakeSessionHost;

    /**
     * Starts the app with the shell's block in the test's hand, and the worker's update check answering as given.
     *
     * @param update - What the update check answers.
     * @param more - More providers, such as a recovery in the test's hand.
     */
    async function startShell(update: ɵTmApiUpdateCheck, ...more: Provider[]): Promise<void> {
      browser = new TmFakeSessionHost();
      await start('en', DeferBlockBehavior.Manual, [
        { provide: ɵTM_API_UPDATES, useValue: { check: () => Promise.resolve(update) } },
        tmFakeSessionHostProvider(browser),
        ...more,
      ]);
    }

    /**
     * Renders the shell over a request, with its block failed to load.
     *
     * @returns The host's fixture.
     */
    async function failed(): Promise<ComponentFixture<TmTestSupportRequestHost>> {
      const details = TestBed.runInInjectionContext(() =>
        tmFakeDetails<TmJsonObject>({ entity: 'core.SupportRequest', record: { entity: request(), related: {}, extras: {} } }),
      );
      const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
      const fixture = TestBed.createComponent(TmTestSupportRequestHost);
      fixture.componentRef.setInput('layout', TmSupportRequestDetails);
      fixture.componentRef.setInput('injector', injector);
      await tmSettleUntil(() => host(fixture).querySelector('tm-support-request-details') !== null, 'the shell renders');
      const [block] = await fixture.getDeferBlocks();
      await block!.render(DeferBlockState.Error);
      await tmSettleUntil(() => host(fixture).querySelector('tm-route-error button') !== null, 'the error view shows');
      return fixture;
    }

    it("shows offline with Try again, which reloads the page, when its chunk does not load and no update explains it", async () => {
      await startShell('none');
      const fixture = await failed();

      const view = host(fixture).querySelector('tm-route-error')!;
      expect(view.textContent).toContain("You're offline");
      expect(rig.telemetry.recent().some((item) => item.name === 'tm.error.captured' && JSON.stringify(item).includes('tm-support-request-details'))).toBe(true);
      button(fixture, 'Try again')!.click();
      await tmSettle();
      expect(browser.reloads).toBe(1);
    });

    it("hands its lost chunk to the recovery reload as a page's chunk, and shows offline when it declines", async () => {
      // A recovery that declines, recording what it was asked.
      const reload = vi.fn(() => false);
      await startShell('none', { provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } });
      const fixture = await failed();

      expect(reload).toHaveBeenCalledExactlyOnceWith(expect.any(Error), 'lazy');
      expect(host(fixture).querySelector('tm-route-error')!.textContent).toContain("You're offline");
    });

    it('keeps the offline view on Try again while the browser is offline, and says the app is offline', async () => {
      await startShell('none');
      const fixture = await failed();
      const said = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');

      const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      try {
        button(fixture, 'Try again')!.click();
        await tmSettle();
      } finally {
        offline.mockRestore();
      }
      expect(browser.reloads).toBe(0);
      expect(host(fixture).querySelector('tm-route-error')!.textContent).toContain("You're offline");
      expect(said).toHaveBeenCalledWith("You're offline");
    });

    it('shows client-outdated with Reload when the worker has an update', async () => {
      await startShell('ready');
      const fixture = await failed();

      const view = host(fixture).querySelector('tm-route-error')!;
      expect(view.textContent).toContain('was updated');
      expect(button(fixture, 'Reload')).toBeDefined();
      expect([...view.querySelectorAll('button')].map((candidate) => candidate.textContent?.trim())).not.toContain('Try again');
    });

    it("holds the body's place with a skeleton", async () => {
      await start('en', DeferBlockBehavior.Manual);
      const details = TestBed.runInInjectionContext(() =>
        tmFakeDetails<TmJsonObject>({ entity: 'core.SupportRequest', record: { entity: request(), related: {}, extras: {} } }),
      );
      const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
      const fixture = TestBed.createComponent(TmTestSupportRequestHost);
      fixture.componentRef.setInput('layout', TmSupportRequestDetails);
      fixture.componentRef.setInput('injector', injector);
      await tmSettleUntil(() => host(fixture).querySelector('tm-support-request-details') !== null, 'the shell renders');
      const [block] = await fixture.getDeferBlocks();

      await block!.render(DeferBlockState.Placeholder);
      expect(host(fixture).querySelector('.tm-support-request-details__placeholder tm-skeleton')).not.toBeNull();
    });
  });

  describe('accessibility', () => {
    for (const language of ['en', 'ar'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        it(`passes the accessibility rules (${language}, ${theme})`, async () => {
          await start(language);
          rig.api.respond(TestBed.inject(TmUrls).blob('support-screenshot', SHOT, { variant: 'thumb' }), () => new Promise(() => undefined));
          const fixture = await render();
          // The theme once the app has started, which writes the user's own.
          tmUseTheme(theme);

          expect(getComputedStyle(host(fixture).querySelector('tm-support-dump-summary')!).direction).toBe(language === 'ar' ? 'rtl' : 'ltr');
          expect(await tmAxeViolations(host(fixture), theme)).toEqual([]);
        });
      }
    }
  });
});
