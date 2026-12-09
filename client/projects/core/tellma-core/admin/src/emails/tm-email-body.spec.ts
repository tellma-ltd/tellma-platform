// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TmUrls } from '@tellma/core';
import type { TmBlobFetcher } from '@tellma/core-ui/blob-fetcher';
import { TmSegmentedHarness } from '@tellma/core-ui-testing';

import { tmEntityRig, type TmEntityRig } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import {
  ɵTM_EMAIL_DOCUMENT_PREFIX,
  ɵTM_EMAIL_INLINE_IMAGE_MAX_BYTES,
  ɵTM_EMAIL_INLINE_IMAGE_WAIT_MS,
  ɵTmEmailBody,
  type ɵTmEmailAttachment,
  ɵtmEmailDocument,
  ɵtmEmailFetchInline,
  ɵtmEmailInlineFiles,
  ɵtmEmailResolveInline,
} from './tm-email-body';

// The email body viewer: the frame document's prefix, after a leading
// doctype, past the comments the parser lets precede it, or first, each
// case checked against the browser's own parser; the `cid:` rewriting; the
// inline images' fetch, with its 2 MiB cap, its abort and its bounded wait;
// and, in a real browser, the frame itself: sandboxed, from a UTF-8 object
// URL revoked when the viewer goes, holding exactly the prefixed document,
// which loads nothing remote while the same HTML without the prefix would,
// keeps a doctype's standards mode, runs no script, follows no refresh, and
// is shown again when the frame leaves it, with no history entry added; the
// view switch, which shows the same document again; the busy view while the
// inline images resolve; the placeholder before the email lands; the HTML /
// Text control; and the view's telemetry.

/** A 1 × 1 PNG. */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

/** The PNG as a `data:` URL. */
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * A blob fetcher over fixed answers by URL, recording the URLs and signals it was asked with.
 *
 * @param answers - The blob each URL answers, or an error.
 * @returns The fetcher and its calls.
 */
function fetcher(answers: Readonly<Record<string, Blob | Error>>): { readonly fetch: TmBlobFetcher; readonly calls: { url: string; signal?: AbortSignal }[] } {
  const calls: { url: string; signal?: AbortSignal }[] = [];
  return {
    calls,
    fetch: (url, options) => {
      calls.push({ url, ...(options?.signal && { signal: options.signal }) });
      const answer = answers[url];
      return answer instanceof Blob ? Promise.resolve({ status: 200, blob: answer, etag: null }) : Promise.reject(answer ?? new Error('not found'));
    },
  };
}

describe('the email document', () => {
  it('prefixes the policy, the prefetch switch and the base to HTML without a doctype, as written, without parsing it', () => {
    const html = '<html><head><script>alert(1)</script></head><body><p>Hi</p></body></html>';

    expect(ɵTM_EMAIL_DOCUMENT_PREFIX).toBe(
      // eslint-disable-next-line tm/csp-only-in-csp-specs -- the frame document's own policy, compared as text; this spec never installs it in the test page
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">` +
        `<meta http-equiv="x-dns-prefetch-control" content="off"><base target="_blank">`,
    );
    expect(ɵtmEmailDocument(html)).toBe(ɵTM_EMAIL_DOCUMENT_PREFIX + html);
  });

  it('puts the tags after the doctype the HTML starts with, past a byte order mark and white space, ending it at its first ">"', () => {
    expect(ɵtmEmailDocument('<!DOCTYPE html><p>Hi</p>')).toBe(`<!DOCTYPE html>${ɵTM_EMAIL_DOCUMENT_PREFIX}<p>Hi</p>`);
    expect(ɵtmEmailDocument('\uFEFF\r\n <!doctype HTML PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN">\n<html>')).toBe(
      `\uFEFF\r\n <!doctype HTML PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN">${ɵTM_EMAIL_DOCUMENT_PREFIX}\n<html>`,
    );
    expect(ɵtmEmailDocument('<!DOCTYPE html SYSTEM "a>b"><p>Hi</p>')).toBe(`<!DOCTYPE html SYSTEM "a>${ɵTM_EMAIL_DOCUMENT_PREFIX}b"><p>Hi</p>`);
  });
});

describe("the email's inline images", () => {
  const attachments: readonly ɵTmEmailAttachment[] = [
    { contentId: '<logo@acme>', fileId: 51 },
    { contentId: 'Chart.PNG@01D9', fileId: 52 },
    { contentId: 'unused@acme', fileId: 53 },
    { contentId: 'gone@acme', fileId: null },
    { contentId: null, fileId: 54 },
  ];

  it('fetches each referenced Content-ID an attachment holds, once, whatever its brackets, escapes and case', () => {
    const html =
      '<img src="cid:logo@acme"><img src=\'CID:logo%40acme\'><div style="background:url(cid:chart.png@01d9)"></div><img src="cid:gone@acme"><img src="cid:other@acme">';

    expect([...ɵtmEmailInlineFiles(html, attachments)]).toEqual([
      ['logo@acme', 51],
      ['chart.png@01d9', 52],
    ]);
  });

  it('writes each resolved reference as its data: URL and leaves any other as written', () => {
    const html = '<img src="cid:logo@acme"><img src="CID:logo%40acme"><p style="background:url(cid:chart.png@01d9)">cid:other</p>';
    const resolved = new Map([['logo@acme', PNG_DATA_URL]]);

    expect(ɵtmEmailResolveInline(html, resolved)).toBe(
      `<img src="${PNG_DATA_URL}"><img src="${PNG_DATA_URL}"><p style="background:url(cid:chart.png@01d9)">cid:other</p>`,
    );
    expect(ɵtmEmailResolveInline(html, new Map())).toBe(html);
  });

  it('resolves an image up to 2 MiB, and leaves a larger one, a part that is no image and a failed fetch unresolved', async () => {
    const urlOf = (fileId: number): string => `/17/blobs/${fileId}`;
    const { fetch, calls } = fetcher({
      '/17/blobs/1': new Blob([PNG], { type: 'image/png' }),
      '/17/blobs/2': new Blob([new Uint8Array(ɵTM_EMAIL_INLINE_IMAGE_MAX_BYTES + 1)], { type: 'image/png' }),
      '/17/blobs/3': new Blob(['<script>'], { type: 'text/html' }),
      '/17/blobs/4': new Error('500'),
      '/17/blobs/5': new Blob([new Uint8Array(ɵTM_EMAIL_INLINE_IMAGE_MAX_BYTES)], { type: 'image/gif' }),
    });
    const abort = new AbortController();
    const files = new Map([
      ['one', 1],
      ['large', 2],
      ['page', 3],
      ['failed', 4],
      ['limit', 5],
    ]);

    const resolved = await ɵtmEmailFetchInline(files, fetch, urlOf, abort.signal, ɵTM_EMAIL_INLINE_IMAGE_WAIT_MS);

    expect([...resolved.keys()].sort()).toEqual(['limit', 'one']);
    expect(resolved.get('one')).toBe(PNG_DATA_URL);
    expect(resolved.get('limit')).toMatch(/^data:image\/gif;base64,/);
    expect(calls).toHaveLength(5);
    // Each fetch's signal follows the caller's abort.
    abort.abort();
    expect(calls.every((call) => call.signal?.aborted === true)).toBe(true);
  });

  it('stops waiting when the wait runs out, keeps what resolved by then, aborts the rest and adds no late arrival', async () => {
    let late: (answer: { status: number; blob: Blob; etag: null }) => void = () => undefined;
    const signals: AbortSignal[] = [];
    const fetch: TmBlobFetcher = (url, options) => {
      signals.push(options!.signal!);
      return url === '/17/blobs/1'
        ? Promise.resolve({ status: 200, blob: new Blob([PNG], { type: 'image/png' }), etag: null })
        : new Promise((resolve) => (late = resolve));
    };
    const files = new Map([
      ['one', 1],
      ['hung', 2],
    ]);

    const resolved = await ɵtmEmailFetchInline(files, fetch, (fileId) => `/17/blobs/${fileId}`, new AbortController().signal, 50);

    expect([...resolved.keys()]).toEqual(['one']);
    expect(signals[1]!.aborted).toBe(true);
    late({ status: 200, blob: new Blob([PNG], { type: 'image/png' }), etag: null });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([...resolved.keys()]).toEqual(['one']);
  });
});

describe('the prefix after the comments before a doctype, as the parser reads them', () => {
  /** A remote image whose element, made before the policy, would load. */
  const IMAGE = '<img src="https://remote.invalid/p.png">';

  // Each case: the HTML, where the prefix goes (the offset), and whether the browser then renders it in a standards mode.
  const cases: readonly (readonly [string, string, number, boolean])[] = [
    ['a comment', '<!-- a comment --><!DOCTYPE html><p>Hi</p>', 33, true],
    ['white space between comments', '<!-- one -->\r\n\t<!-- two -->\n<!doctype html><p>Hi</p>', 43, true],
    [
      'an XML declaration, a bogus comment',
      '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd"><p>Hi</p>',
      160,
      true,
    ],
    ['"<!" that opens neither a doctype nor a comment, a bogus comment', '<!x-y><![CDATA[ a ]]><!doctype html><p>Hi</p>', 36, true],
    ['comments the opener\'s own dashes end', '<!--><!---><!doctype html><p>Hi</p>', 26, true],
    ['a comment "--!>" ends', '<!-- a --!><!doctype html><p>Hi</p>', 26, true],
    ['"--!>" that shares the opener\'s dashes, which ends nothing', '<!---!><!doctype html>--><!doctype html><p>Hi</p>', 40, true],
    ['an element the parser makes inside what reads as a comment to a lazy match', `<!-->${IMAGE}--><!doctype html><p>Hi</p>`, 0, false],
    ['a comment that never ends', '<!-- open <!doctype html><p>Hi</p>', 0, false],
    ['text before the doctype', 'x<!doctype html><p>Hi</p>', 0, false],
  ];

  for (const [what, html, at, standards] of cases) {
    it(`places it right after ${what}`, async () => {
      const text = ɵtmEmailDocument(html);
      expect(text).toBe(html.slice(0, at) + ɵTM_EMAIL_DOCUMENT_PREFIX + html.slice(at));

      // The browser's own parser agrees: the doctype set the mode, and the policy comes before every element it limits.
      const url = URL.createObjectURL(new Blob([text], { type: 'text/html;charset=utf-8' }));
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-same-origin');
      frame.src = url;
      document.body.append(frame);
      try {
        await tmSettleUntil(() => frame.contentDocument?.URL === url && frame.contentDocument.readyState === 'complete', 'the document loads');
        const parsed = frame.contentDocument!;
        expect(parsed.compatMode).toBe(standards ? 'CSS1Compat' : 'BackCompat');
        expect(parsed.querySelector('meta, img')!.outerHTML).toBe(ɵTM_EMAIL_DOCUMENT_PREFIX.slice(0, ɵTM_EMAIL_DOCUMENT_PREFIX.indexOf('>') + 1));
      } finally {
        frame.remove();
        URL.revokeObjectURL(url);
      }
    });
  }
});

describe('tm-email-body', () => {
  let rig: TmEntityRig;

  /** The `src` of each load the viewer's frame reported, oldest first, since the last render. */
  let loads: string[] = [];

  /** The session history's length as each of those loads was heard, before the viewer handles it. */
  let depths: number[] = [];

  /** The URL of an email attachment's file. */
  function blobUrl(fileId: number): string {
    return TestBed.inject(TmUrls).blob('email-attachment', fileId);
  }

  /**
   * Renders the viewer over a body, and waits until its view shows.
   *
   * @param inputs - The viewer's inputs.
   * @returns The fixture.
   */
  async function render(inputs: {
    html: string | null;
    text?: string;
    attachments?: readonly ɵTmEmailAttachment[];
    ready?: boolean;
  }): Promise<ComponentFixture<ɵTmEmailBody>> {
    const fixture = TestBed.createComponent(ɵTmEmailBody);
    // A load does not bubble, but an ancestor's capturing listener hears it, from the frame's first load on.
    loads = [];
    depths = [];
    (fixture.nativeElement as HTMLElement).addEventListener(
      'load',
      (event) => {
        // The frame's initial empty document, before its URL is set, is no load of the document's: the viewer ignores it too.
        if (event.target instanceof HTMLIFrameElement && event.target.getAttribute('src') !== null) {
          loads.push(event.target.getAttribute('src')!);
          depths.push(history.length);
        }
      },
      true,
    );
    fixture.componentRef.setInput('ready', inputs.ready ?? true);
    fixture.componentRef.setInput('html', inputs.html);
    fixture.componentRef.setInput('text', inputs.text ?? 'Hi there');
    fixture.componentRef.setInput('attachments', inputs.attachments ?? []);
    await tmSettle();
    return fixture;
  }

  /** The viewer's frame, or `null`. */
  function frameOf(fixture: ComponentFixture<ɵTmEmailBody>): HTMLIFrameElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('iframe');
  }

  /**
   * Loads a document into a probe frame the test can look into: same-origin,
   * still with no scripts, and waits for its load.
   *
   * @param text - The document.
   * @returns The frame, and a disposal.
   */
  async function probe(text: string): Promise<{ readonly frame: HTMLIFrameElement; dispose(): void }> {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/html' }));
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.src = url;
    document.body.append(frame);
    await tmSettleUntil(() => frame.contentDocument?.URL === url && frame.contentDocument.readyState === 'complete', 'the probe loads');
    // The subresources the document asked for have settled once its load has fired.
    await new Promise((resolve) => setTimeout(resolve, 100));
    return {
      frame,
      dispose: () => {
        frame.remove();
        URL.revokeObjectURL(url);
      },
    };
  }

  /**
   * Waits a while for what a frame might still do.
   *
   * @param ms - How long.
   */
  function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Loads a document into a frame of the given sandbox the test cannot look
   * into, and waits for its first load.
   *
   * @param text - The document.
   * @param sandbox - The sandbox, or `null` for none.
   * @returns The frame's loads so far, and a disposal.
   */
  async function opaque(text: string, sandbox: string | null): Promise<{ readonly loads: () => number; dispose(): void }> {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/html;charset=utf-8' }));
    const frame = document.createElement('iframe');
    let count = 0;
    frame.addEventListener('load', () => (count += 1));
    if (sandbox !== null) {
      frame.setAttribute('sandbox', sandbox);
    }
    frame.src = url;
    document.body.append(frame);
    await tmSettleUntil(() => count > 0, 'the frame loads');
    return {
      loads: () => count,
      dispose: () => {
        frame.remove();
        URL.revokeObjectURL(url);
      },
    };
  }

  /**
   * Collects the messages the test page receives.
   *
   * @returns The messages' data so far, and a disposal.
   */
  function messages(): { readonly seen: unknown[]; dispose(): void } {
    const seen: unknown[] = [];
    const listener = (event: MessageEvent): void => void seen.push(event.data);
    window.addEventListener('message', listener);
    return { seen, dispose: () => window.removeEventListener('message', listener) };
  }

  beforeEach(async () => {
    rig = await tmEntityRig();
  });

  it('shows the HTML in a sandboxed frame from an object URL that holds the prefixed document, its inline image resolved, and revokes it on leave', async () => {
    rig.api.respond(blobUrl(51), { status: 200, blob: new Blob([PNG], { type: 'image/png' }), etag: null });
    const html = '<p dir="rtl">مرحبا</p><img src="cid:logo@acme" alt="Logo">';
    const fixture = await render({ html, attachments: [{ contentId: 'logo@acme', fileId: 51 }] });
    await tmSettleUntil(() => frameOf(fixture) !== null, 'the frame shows');

    const frame = frameOf(fixture)!;
    expect(frame.getAttribute('sandbox')).toBe('allow-popups allow-popups-to-escape-sandbox');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame.getAttribute('title')).toBe('Email body');
    expect(frame.hasAttribute('srcdoc')).toBe(false);
    expect(frame.src).toMatch(/^blob:/);
    const url = frame.src;
    const response = await fetch(url);
    // The bytes are UTF-8, and an opaque-origin frame inherits no encoding: the type names the charset.
    expect(response.headers.get('content-type')).toBe('text/html;charset=utf-8');
    expect(await response.text()).toBe(ɵtmEmailDocument(`<p dir="rtl">مرحبا</p><img src="${PNG_DATA_URL}" alt="Logo">`));
    expect(fixture.nativeElement.textContent).toContain("Remote images and links to them aren't loaded.");

    fixture.destroy();
    await expect(fetch(url)).rejects.toThrow();
  });

  it('loads nothing remote in the frame, while the same HTML without the prefix would', async () => {
    const remote = `${location.origin}/tm-email-probe`;
    const pixel = URL.createObjectURL(new Blob([PNG], { type: 'image/png' }));
    const html = [
      `<link rel="stylesheet" href="${remote}/sheet.css">`,
      `<style>@import url("${remote}/import.css"); @font-face { font-family: probe; src: url("${remote}/font.woff2"); } p { font-family: probe; }</style>`,
      `<p style="background-image: url('${remote}/background.png')">Hi</p>`,
      `<img id="remote" src="${remote}/image.png">`,
      `<img id="blob" src="${pixel}">`,
      `<img id="inline" src="${PNG_DATA_URL}">`,
      `<video poster="${remote}/poster.png"></video>`,
    ].join('');
    const fixture = await render({ html });
    await tmSettleUntil(() => frameOf(fixture) !== null, 'the frame shows');
    const shown = await (await fetch(frameOf(fixture)!.src)).text();

    // Without the prefix, the probe sends every remote request, which the server answers, and shows the object URL's image:
    // each vector below is one the engine fetches when nothing stops it, so the guarded run's silence means something.
    const bare = await probe(html);
    const answered = (bare.frame.contentWindow!.performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((entry) => entry.responseStatus > 0)
      .map((entry) => entry.name);
    expect(answered).toEqual(
      expect.arrayContaining(['sheet.css', 'import.css', 'font.woff2', 'background.png', 'image.png', 'poster.png'].map((file) => `${remote}/${file}`)),
    );
    expect(bare.frame.contentDocument!.querySelector<HTMLImageElement>('#blob')!.naturalWidth).toBe(1);
    bare.dispose();

    // The viewer's document sends none: the engine refuses each load before its request, and only the data: image shows.
    const guarded = await probe(shown);
    const refused = guarded.frame.contentWindow!.performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    expect(refused.filter((entry) => entry.responseStatus !== 0 || entry.requestStart !== 0 || entry.transferSize !== 0).map((entry) => entry.name)).toEqual([]);
    const images = guarded.frame.contentDocument!;
    expect(images.querySelector<HTMLImageElement>('#remote')!.naturalWidth).toBe(0);
    expect(images.querySelector<HTMLImageElement>('#blob')!.naturalWidth).toBe(0);
    expect(images.querySelector<HTMLImageElement>('#inline')!.naturalWidth).toBe(1);
    guarded.dispose();
    URL.revokeObjectURL(pixel);
  });

  it("keeps a doctype's standards mode, its policy still in force, where HTML without one renders in quirks mode", async () => {
    const remote = `${location.origin}/tm-email-probe/standards.png`;
    const fixture = await render({ html: `<!DOCTYPE html><html><body><img id="remote" src="${remote}"></body></html>` });
    await tmSettleUntil(() => frameOf(fixture) !== null, 'the frame shows');

    const standards = await probe(await (await fetch(frameOf(fixture)!.src)).text());
    expect(standards.frame.contentDocument!.compatMode).toBe('CSS1Compat');
    expect(standards.frame.contentDocument!.querySelector<HTMLImageElement>('#remote')!.naturalWidth).toBe(0);
    const requested = standards.frame.contentWindow!.performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    expect(requested.filter((entry) => entry.responseStatus !== 0 || entry.requestStart !== 0).map((entry) => entry.name)).toEqual([]);
    standards.dispose();

    const quirks = await probe(ɵtmEmailDocument('<p>Hi</p>'));
    expect(quirks.frame.contentDocument!.compatMode).toBe('BackCompat');
    quirks.dispose();
  });

  it('runs none of the email\'s scripts, where a frame that allows them would', async () => {
    const html = `<script>parent.postMessage('tm-email-ran', '*')</script><img src="data:," onerror="parent.postMessage('tm-email-ran', '*')">`;

    // The same HTML, bare, in a frame that allows scripts, posts twice.
    const control = messages();
    const scripted = await opaque(html, 'allow-scripts');
    await tmSettleUntil(() => control.seen.length >= 2, 'the scripts run');
    scripted.dispose();
    control.dispose();

    const heard = messages();
    const fixture = await render({ html });
    await tmSettleUntil(() => loads.length > 0, 'the frame loads');
    await pause(500);
    expect(heard.seen).toEqual([]);
    expect(frameOf(fixture)).not.toBeNull();
    heard.dispose();
  });

  it('follows no refresh the email declares, where a frame without the sandbox would', async () => {
    const html = `<meta http-equiv="refresh" content="0;url=${location.origin}/tm-email-probe/refreshed"><p>Hi</p>`;

    // The same HTML, bare, in a frame with no sandbox, loads again as it follows the refresh.
    const control = await opaque(html, null);
    await tmSettleUntil(() => control.loads() > 1, 'the refresh is followed');
    control.dispose();

    const fixture = await render({ html });
    await tmSettleUntil(() => loads.length > 0, 'the frame loads');
    const url = frameOf(fixture)!.getAttribute('src');
    await pause(800);
    expect(loads).toEqual([url]);
    expect(frameOf(fixture)!.getAttribute('src')).toBe(url);
  });

  it('shows the document again when the frame leaves it, replacing the history entry rather than adding one', async () => {
    const fixture = await render({ html: '<p>Hi</p><a target="_self" href="https://remote.invalid/self">Here</a>' });
    await tmSettleUntil(() => loads.length > 0, 'the frame loads');
    const frame = frameOf(fixture)!;
    const url = frame.getAttribute('src')!;
    const shown = await (await fetch(url)).text();

    // A navigation away, as a link aimed at the frame itself makes on click.
    frame.contentWindow!.location.href = `${location.origin}/tm-email-probe/away`;
    await tmSettleUntil(() => loads.length >= 3, 'the document shows again');
    await pause(300);

    // The load away, then the document again from the same object URL, which stays valid.
    expect(loads).toEqual([url, url, url]);
    expect(frame.getAttribute('src')).toBe(url);
    expect(await (await fetch(url)).text()).toBe(shown);
    // The navigation away added an entry, so the test sees the history; the document came back without one of its own.
    expect(depths[1]).toBeGreaterThan(depths[0]!);
    expect(depths[2]).toBe(depths[1]);
    expect(history.length).toBe(depths[1]);
    expect(rig.telemetry.recent().filter((item) => item.name === 'tm.admin.email.body')).toHaveLength(1);

    fixture.destroy();
    await expect(fetch(url)).rejects.toThrow();
  });

  it('shows the same document again when the view switches from HTML to Text and back, with no history entry', async () => {
    const fixture = await render({ html: '<p>Hi</p>', text: 'Hi' });
    await tmSettleUntil(() => loads.length > 0, 'the frame loads');
    const url = frameOf(fixture)!.getAttribute('src')!;
    const depth = history.length;
    const control = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmSegmentedHarness);

    await control.check('Text');
    await tmSettle();
    expect(frameOf(fixture)).toBeNull();
    await control.check('HTML');
    await tmSettleUntil(() => loads.length >= 2, 'the new frame loads');
    await pause(300);

    // The new frame's first load is the document's own: nothing is shown again, and the URL stays the same.
    expect(loads).toEqual([url, url]);
    expect(frameOf(fixture)!.getAttribute('src')).toBe(url);
    expect(history.length).toBe(depth);
    expect(
      rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.admin.email.body')
        .map((item) => item.props['mode']),
    ).toEqual(['html', 'text', 'html']);
  });

  it("holds the control's row and the frame's place until the email lands, then reports its first view once", async () => {
    const fixture = await render({ html: null, text: '', ready: false });
    const element = fixture.nativeElement as HTMLElement;
    // The unit runner loads no theme: the sizes the geometry reads, as the default theme sets them.
    element.style.setProperty('--field-height-sm', '30px');
    element.style.setProperty('--space-2', '8px');
    const held = element.getBoundingClientRect().height;

    expect(element.querySelector('[data-tm-email-pending]')).not.toBeNull();
    expect(element.querySelector('tm-segmented')).toBeNull();
    expect(element.querySelector('pre')).toBeNull();
    expect(rig.telemetry.recent().filter((item) => item.name === 'tm.admin.email.body')).toEqual([]);

    // The read lands with HTML.
    fixture.componentRef.setInput('html', '<p>Hi</p>');
    fixture.componentRef.setInput('text', 'Hi');
    fixture.componentRef.setInput('ready', true);
    await tmSettleUntil(() => frameOf(fixture) !== null, 'the frame shows');

    expect(element.querySelector('tm-segmented')).not.toBeNull();
    expect(element.getBoundingClientRect().height).toBe(held);
    expect(
      rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.admin.email.body')
        .map((item) => item.props),
    ).toEqual([{ mode: 'html', inlineImages: '0' }]);
  });

  it('shows busy while an inline image is fetched, then, when the wait runs out, the document with the image unresolved', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      rig.api.respond(blobUrl(51), () => new Promise(() => undefined));
      const fixture = await render({ html: '<p>Hi</p><img src="cid:logo@acme">', attachments: [{ contentId: 'logo@acme', fileId: 51 }] });
      await tmSettleUntil(() => rig.api.calls().some((call) => call.route === blobUrl(51)), 'the image is fetched');

      const pending = (fixture.nativeElement as HTMLElement).querySelector('[data-tm-email-pending]')!;
      expect(pending.getAttribute('aria-busy')).toBe('true');
      expect(pending.querySelector('tm-spinner')).not.toBeNull();
      expect(frameOf(fixture)).toBeNull();

      await vi.advanceTimersByTimeAsync(ɵTM_EMAIL_INLINE_IMAGE_WAIT_MS);
      await tmSettleUntil(() => frameOf(fixture) !== null, 'the frame shows');

      expect(await (await fetch(frameOf(fixture)!.src)).text()).toBe(ɵtmEmailDocument('<p>Hi</p><img src="cid:logo@acme">'));
      const signal = (rig.api.calls().find((call) => call.route === blobUrl(51))!.options as { readonly signal?: AbortSignal }).signal!;
      expect(signal.aborted).toBe(true);
      expect(
        rig.telemetry
          .recent()
          .filter((item) => item.name === 'tm.admin.email.body')
          .map((item) => item.props),
      ).toEqual([{ mode: 'html', inlineImages: '0' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts the inline images still being fetched when it goes, and shows no frame for them', async () => {
    rig.api.respond(blobUrl(51), () => new Promise(() => undefined));
    const fixture = await render({ html: '<img src="cid:logo@acme">', attachments: [{ contentId: 'logo@acme', fileId: 51 }] });
    await tmSettleUntil(() => rig.api.calls().some((call) => call.route === blobUrl(51)), 'the image is fetched');

    expect(frameOf(fixture)).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-tm-email-pending]')).not.toBeNull();
    const signal = (rig.api.calls().find((call) => call.route === blobUrl(51))!.options as { readonly signal?: AbortSignal }).signal!;
    expect(signal.aborted).toBe(false);

    fixture.destroy();
    expect(signal.aborted).toBe(true);
  });

  it('switches to the text, wrapping in its own direction, and reports each view shown', async () => {
    const fixture = await render({ html: '<p>Hi</p>', text: 'Hi there,\nSee you.' });
    await tmSettleUntil(() => frameOf(fixture) !== null, 'the frame shows');
    const control = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmSegmentedHarness);
    expect(await control.getAriaLabel()).toBe('Body format');
    expect(await control.getLabels()).toEqual(['HTML', 'Text']);
    expect(await control.getCheckedLabel()).toBe('HTML');

    await control.check('Text');
    await tmSettle();

    const text = (fixture.nativeElement as HTMLElement).querySelector('pre')!;
    expect(frameOf(fixture)).toBeNull();
    expect(text.getAttribute('dir')).toBe('auto');
    expect(text.textContent).toBe('Hi there,\nSee you.');
    expect(getComputedStyle(text).whiteSpace).toBe('pre-wrap');
    expect(fixture.componentInstance.mode()).toBe('text');
    expect(
      rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.admin.email.body')
        .map((item) => item.props),
    ).toEqual([
      { mode: 'html', inlineImages: '0' },
      { mode: 'text', inlineImages: '0' },
    ]);
  });

  it('shows a plain-text email as its text, with no control, at the frame’s fixed height', async () => {
    const fixture = await render({ html: null, text: 'Plain' });

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('tm-segmented')).toBeNull();
    expect(frameOf(fixture)).toBeNull();
    const text = element.querySelector('pre')!;
    expect(text.textContent).toBe('Plain');
    expect(text.getBoundingClientRect().height).toBe(window.innerWidth < 576 ? 320 : 480);
  });
});
