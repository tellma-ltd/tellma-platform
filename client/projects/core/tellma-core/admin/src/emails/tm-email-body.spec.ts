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
  ɵTmEmailBody,
  type ɵTmEmailAttachment,
  ɵtmEmailDocument,
  ɵtmEmailFetchInline,
  ɵtmEmailInlineFiles,
  ɵtmEmailResolveInline,
} from './tm-email-body';

// The email body viewer: the frame document's prefix and the `cid:`
// rewriting, as pure functions; the inline images' fetch, with its 2 MiB
// cap and its abort; and, in a real browser, the frame itself: sandboxed,
// from an object URL revoked when the viewer goes, holding exactly the
// prefixed document, which loads nothing remote while the same HTML without
// the prefix would; the HTML / Text control; and the view's telemetry.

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
  it('prefixes the policy and the base to the HTML as written, without parsing it', () => {
    const html = '<!DOCTYPE html><html><head><script>alert(1)</script></head><body><p>Hi</p></body></html>';

    expect(ɵTM_EMAIL_DOCUMENT_PREFIX).toBe(
      // eslint-disable-next-line tm/csp-only-in-csp-specs -- the frame document's own policy, compared as text; this spec never installs it in the test page
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"><base target="_blank">`,
    );
    expect(ɵtmEmailDocument(html)).toBe(ɵTM_EMAIL_DOCUMENT_PREFIX + html);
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

    const resolved = await ɵtmEmailFetchInline(files, fetch, urlOf, abort.signal);

    expect([...resolved.keys()].sort()).toEqual(['limit', 'one']);
    expect(resolved.get('one')).toBe(PNG_DATA_URL);
    expect(resolved.get('limit')).toMatch(/^data:image\/gif;base64,/);
    expect(calls.map((call) => call.signal)).toEqual(Array.from({ length: 5 }, () => abort.signal));
  });
});

describe('tm-email-body', () => {
  let rig: TmEntityRig;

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
  async function render(inputs: { html: string | null; text?: string; attachments?: readonly ɵTmEmailAttachment[] }): Promise<ComponentFixture<ɵTmEmailBody>> {
    const fixture = TestBed.createComponent(ɵTmEmailBody);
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
    expect(await (await fetch(url)).text()).toBe(ɵtmEmailDocument(`<p dir="rtl">مرحبا</p><img src="${PNG_DATA_URL}" alt="Logo">`));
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

    // Without the prefix, the probe sends the remote requests, which the server answers, and shows the object URL's image.
    const bare = await probe(html);
    const answered = (bare.frame.contentWindow!.performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((entry) => entry.responseStatus > 0)
      .map((entry) => entry.name);
    expect(answered).toEqual(expect.arrayContaining([`${remote}/sheet.css`, `${remote}/image.png`]));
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
