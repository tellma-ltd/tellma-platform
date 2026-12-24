// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';

import { provideTellmaUi } from '@tellma/core-ui';
import { TmImageHarness } from '@tellma/core-ui-testing';

import {
  TM_BLOB_FETCHER,
  type TmBlobFetchOptions,
  type TmBlobFetchResult,
} from '@tellma/core-ui/blob-fetcher';
import { ɵTM_CACHE_STORAGE } from './internal/blob-cache';
import { TmImage, TmImagePlaceholder } from './tm-image';
import type { TmImageEdit } from './tm-image-types';

/** Encodes a small deterministic PNG. */
async function pngBlob(width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#4ca0b6';
  context.fillRect(0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob!), 'image/png'));
}

@Component({
  imports: [TmImage],
  template: `
    <tm-image
      [src]="src()"
      [etag]="etag()"
      alt="Agent avatar"
      [width]="size()"
      [height]="size()"
      [defer]="false"
      [mode]="mode()"
      [editSrc]="editSrc()"
      [editedSrc]="editedSrc()"
      [maxFileBytes]="maxFileBytes()"
      (imageChange)="edits.push($event)"
    />
  `,
})
class Host {
  readonly size = signal(50);
  readonly src = signal('/img/agent-7');
  readonly etag = signal<string | null>('v1');
  readonly mode = signal<'view' | 'edit'>('view');
  readonly editSrc = signal<string | undefined>(undefined);
  readonly editedSrc = signal<string | null>(null);
  readonly maxFileBytes = signal(20 * 1024 * 1024);
  readonly edits: (TmImageEdit | null)[] = [];
}

@Component({
  imports: [TmImage, TmImagePlaceholder],
  template: `
    <tm-image src="" alt="" [width]="50" [height]="50" [defer]="false">
      <ng-template tmImagePlaceholder><span class="initials">LH</span></ng-template>
    </tm-image>
  `,
})
class PlaceholderHost {}

/** An avatar-like image whose failed load may fall back to its placeholder. */
@Component({
  imports: [TmImage, TmImagePlaceholder],
  template: `
    <tm-image
      src="/img/agent-9"
      [alt]="alt()"
      [width]="50"
      [height]="50"
      [defer]="false"
      [placeholderOnError]="fallback()"
    >
      @if (withTemplate()) {
        <ng-template tmImagePlaceholder><span class="initials">LH</span></ng-template>
      }
    </tm-image>
  `,
})
class FallbackHost {
  readonly alt = signal('Lina Hakim');
  readonly fallback = signal(true);
  readonly withTemplate = signal(true);
}

interface FetcherControl {
  readonly urls: string[];
  fail: boolean;
}

function setupFetcher(): FetcherControl {
  const control: FetcherControl = { urls: [], fail: false };
  TestBed.configureTestingModule({
    providers: [
      provideTellmaUi(),
      { provide: ɵTM_CACHE_STORAGE, useValue: null }, // cache logic has its own spec
      {
        provide: TM_BLOB_FETCHER,
        useValue: async (url: string): Promise<TmBlobFetchResult> => {
          control.urls.push(url);
          if (control.fail) {
            throw new Error('network down');
          }
          return { status: 200, blob: await pngBlob(100, 100), etag: null };
        },
      },
    ],
  });
  return control;
}

/** Two boxes on one URL, each shown while its flag is set. */
@Component({
  imports: [TmImage],
  template: `
    @if (showFirst()) {
      <tm-image src="/img/shared" etag="v1" alt="" [width]="50" [height]="50" [defer]="false" />
    }
    @if (showSecond()) {
      <tm-image src="/img/shared" etag="v1" alt="" [width]="50" [height]="50" [defer]="false" />
    }
  `,
})
class TwinHost {
  readonly showFirst = signal(true);
  readonly showSecond = signal(true);
}

/** A deferred box, which loads only while it is near the viewport. */
@Component({
  imports: [TmImage],
  template: `<tm-image src="/img/agent-7" etag="v1" alt="" [width]="50" [height]="50" />`,
})
class DeferredHost {}

/** One request the pending fetcher holds open. */
interface HeldRequest {
  readonly url: string;
  readonly signal: AbortSignal;
  /** Answers the request with a decodable image. */
  readonly resolve: () => Promise<void>;
}

/**
 * Provides a fetcher that holds every request open until the test answers
 * it, rejecting with the abort reason on abort as the default fetcher does.
 */
function setupPendingFetcher(): HeldRequest[] {
  const held: HeldRequest[] = [];
  TestBed.configureTestingModule({
    providers: [
      provideTellmaUi(),
      { provide: ɵTM_CACHE_STORAGE, useValue: null },
      {
        provide: TM_BLOB_FETCHER,
        useValue: (url: string, options?: TmBlobFetchOptions): Promise<TmBlobFetchResult> =>
          new Promise((resolve, reject) => {
            const signal = options?.signal ?? new AbortController().signal;
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            held.push({
              url,
              signal,
              resolve: async () =>
                resolve({ status: 200, blob: await pngBlob(100, 100), etag: null }),
            });
          }),
      },
    ],
  });
  return held;
}

/**
 * Stands in for `IntersectionObserver` so a test decides when the box is
 * near the viewport.
 */
class FakeIntersectionObserver {
  /** The observers the component created, newest last. */
  static readonly instances: FakeIntersectionObserver[] = [];
  private readonly targets: Element[] = [];

  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.targets.push(target);
  }

  unobserve(): void {}

  disconnect(): void {
    this.targets.length = 0;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  /** Reports every observed target as entering or leaving the viewport. */
  report(isIntersecting: boolean): void {
    const entries = this.targets.map(
      (target) => ({ target, isIntersecting }) as IntersectionObserverEntry,
    );
    this.callback(entries, this as unknown as IntersectionObserver);
  }
}

/**
 * Polls until the predicate holds (the pipeline decodes asynchronously).
 * The budget covers a cold CI runner's first IntersectionObserver tick,
 * decode, and CacheStorage write; a passing run never waits it out.
 */
async function until(
  fixture: ComponentFixture<unknown>,
  predicate: () => boolean,
  timeoutMs = 15000,
): Promise<void> {
  const start = Date.now();
  for (;;) {
    await fixture.whenStable();
    if (predicate()) {
      return;
    }
    if (Date.now() - start > timeoutMs) {
      throw new Error('condition not met in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function query<T extends Element>(fixture: ComponentFixture<unknown>, selector: string): T | null {
  return (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
}

/** The `role="status"` region's current text ('' = nothing announced). */
function noticeText(fixture: ComponentFixture<unknown>): string {
  return (query(fixture, '.tm-image__notice')?.textContent ?? '').trim();
}

/** Feeds one file to the hidden picker input without awaiting an outcome. */
function dispatchPick(fixture: ComponentFixture<unknown>, file: File): void {
  const transfer = new DataTransfer();
  transfer.items.add(file);
  const input = query<HTMLInputElement>(fixture, '.tm-image__file-input')!;
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
}

async function pickFile(fixture: ComponentFixture<unknown>, blob: Blob): Promise<void> {
  dispatchPick(fixture, new File([blob], 'pick.png', { type: blob.type }));
  await until(fixture, () => query(fixture, '.tm-image__crop') !== null);
}

describe('tm-image', () => {
  it('loads the bucketed rendition and renders it with the alt text', async () => {
    const control = setupFetcher();
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '.tm-image__img') !== null);

    // 50px box at dpr 1 → the 64 bucket via the default srcForSize.
    expect(control.urls).toEqual(['/img/agent-7?size=64']);
    const img = query<HTMLImageElement>(fixture, '.tm-image__img')!;
    expect(img.getAttribute('alt')).toBe('Agent avatar');
    expect(img.src.startsWith('blob:')).toBe(true);
  });

  it('an empty src shows the placeholder (custom template included) with no fetch', async () => {
    const control = setupFetcher();
    const fixture = TestBed.createComponent(PlaceholderHost);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(control.urls).toEqual([]);
    expect(query(fixture, '.initials')?.textContent).toBe('LH');
  });

  it('a failing fetch renders the labelled error glyph in the same box', async () => {
    const control = setupFetcher();
    control.fail = true;
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '.tm-image__glyph--error') !== null);
    const glyph = query<HTMLElement>(fixture, '.tm-image__glyph--error')!;
    expect(glyph.getAttribute('aria-label')).toBe('The image could not be loaded');
    const box = query<HTMLElement>(fixture, 'tm-image')!;
    expect(box.getBoundingClientRect().width).toBe(50); // fixed box, no CLS
  });

  it('placeholderOnError: a failing fetch renders the placeholder, named by alt, silently', async () => {
    const control = setupFetcher();
    control.fail = true;
    const fixture = TestBed.createComponent(FallbackHost);
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '.tm-image__fallback') !== null);
    const fallback = query<HTMLElement>(fixture, '.tm-image__fallback')!;
    expect(fallback.querySelector('.initials')?.textContent).toBe('LH');
    expect(fallback.getAttribute('role')).toBe('img');
    expect(fallback.getAttribute('aria-label')).toBe('Lina Hakim');
    expect(query(fixture, '.tm-image__glyph--error')).toBeNull();
    expect(noticeText(fixture)).toBe('');
    // The placeholder fills the same fixed box.
    expect(fallback.getBoundingClientRect().width).toBe(50);
    expect(fallback.getBoundingClientRect().height).toBe(50);
  });

  it('placeholderOnError with a decorative alt hides the fallback from assistive technology', async () => {
    const control = setupFetcher();
    control.fail = true;
    const fixture = TestBed.createComponent(FallbackHost);
    fixture.componentInstance.alt.set('');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '.tm-image__fallback') !== null);
    const fallback = query<HTMLElement>(fixture, '.tm-image__fallback')!;
    expect(fallback.hasAttribute('role')).toBe(false);
    expect(fallback.getAttribute('aria-hidden')).toBe('true');
  });

  it('without placeholderOnError a failing fetch keeps the error glyph and its notice', async () => {
    const control = setupFetcher();
    control.fail = true;
    const fixture = TestBed.createComponent(FallbackHost);
    fixture.componentInstance.fallback.set(false);
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '.tm-image__glyph--error') !== null);
    expect(query(fixture, '.tm-image__fallback')).toBeNull();
    expect(query(fixture, '.initials')).toBeNull();
    expect(noticeText(fixture)).toBe('The image could not be loaded');
  });

  it('placeholderOnError without a placeholder template shows the glyph as usual', async () => {
    const control = setupFetcher();
    control.fail = true;
    const fixture = TestBed.createComponent(FallbackHost);
    fixture.componentInstance.withTemplate.set(false);
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '.tm-image__glyph--error') !== null);
    expect(query(fixture, '.tm-image__fallback')).toBeNull();
    expect(noticeText(fixture)).toBe('The image could not be loaded');
  });

  it('an etag change refetches; the same etag does not', async () => {
    const control = setupFetcher();
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    // Wait for the full first load: flipping the etag while the first
    // fetch is still in flight would (correctly) coalesce onto it.
    await until(fixture, () => query(fixture, '.tm-image__img') !== null);
    expect(control.urls).toHaveLength(1);

    fixture.componentInstance.etag.set('v2');
    await until(fixture, () => control.urls.length === 2);
    expect(control.urls[1]).toBe('/img/agent-7?size=64');
  });

  it('edit mode: picking a file enters fitting and emits the file with the cover fit', async () => {
    setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '[data-tm-image-action="replace"]') !== null);

    await pickFile(fixture, await pngBlob(100, 100));
    expect(host.edits).toHaveLength(1);
    const edit = host.edits[0]!;
    expect(edit.blob).not.toBeNull();
    // A square image in a square box: the cover fit is the whole frame.
    expect(edit.fit.rect).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(edit.fit.focal).toEqual({ x: 0.5, y: 0.5 });
  });

  it('zooming commits an adjusted, clamped fit; Done shows the local preview', async () => {
    setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '[data-tm-image-action="replace"]') !== null);
    await pickFile(fixture, await pngBlob(100, 100));

    const surface = query<HTMLElement>(fixture, '.tm-image__crop')!;
    surface.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 400)); // commit debounce
    await fixture.whenStable();
    expect(host.edits).toHaveLength(2);
    const zoomed = host.edits[1]!;
    expect(zoomed.fit.rect.width).toBeCloseTo(1 / 1.1, 3);
    expect(zoomed.fit.rect.x).toBeGreaterThanOrEqual(0);
    expect(zoomed.fit.rect.x + zoomed.fit.rect.width).toBeLessThanOrEqual(1);

    // Done → the picked image displays cropped per the committed fit.
    query<HTMLButtonElement>(fixture, '.tm-image__edit-bar button')!.click();
    await until(fixture, () => query(fixture, '.tm-image__crop-view') !== null);
    expect(query(fixture, '.tm-image__crop-view img')?.getAttribute('alt')).toBe('Agent avatar');
  });

  it("Done shows the fit the pane shows, even after the host's upload changed the image's source", async () => {
    setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '[data-tm-image-action="replace"]') !== null);
    await pickFile(fixture, await pngBlob(200, 100));

    // Move the crop off the centre; the commit is debounced.
    const surface = query<HTMLElement>(fixture, '.tm-image__crop')!;
    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    await fixture.whenStable();
    const shown = query<HTMLImageElement>(fixture, '.tm-image__crop-img')!.style.transform;

    // The host uploads each committed fit, which hands the box a new source.
    host.src.set('/img/agent-7-uploaded');
    host.etag.set('v2');
    await fixture.whenStable();

    query<HTMLButtonElement>(fixture, '.tm-image__edit-bar button')!.click();
    await until(fixture, () => query(fixture, '.tm-image__crop-view') !== null);
    expect(query<HTMLImageElement>(fixture, '.tm-image__crop-view img')!.style.transform).toBe(shown);
  });

  it("keeps the pick and its Crop when the host's upload changes the source after Done, and drops both for any other source", async () => {
    setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '[data-tm-image-action="replace"]') !== null);
    await pickFile(fixture, await pngBlob(200, 100));
    const surface = query<HTMLElement>(fixture, '.tm-image__crop')!;
    surface.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await fixture.whenStable();
    const framed = query<HTMLImageElement>(fixture, '.tm-image__crop-img')!.style.transform;
    query<HTMLButtonElement>(fixture, '.tm-image__edit-bar button')!.click();
    await until(fixture, () => query(fixture, '.tm-image__crop-view') !== null);
    const shown = query<HTMLImageElement>(fixture, '.tm-image__crop-view img')!.style.transform;

    // The upload lands: the source is now the edit's own.
    host.editedSrc.set('/img/agent-7-uploaded');
    host.src.set('/img/agent-7-uploaded');
    await fixture.whenStable();
    expect(query<HTMLImageElement>(fixture, '.tm-image__crop-view img')?.style.transform).toBe(shown);
    query<HTMLButtonElement>(fixture, '[data-tm-image-action="adjust"]')!.click();
    await until(fixture, () => query(fixture, '.tm-image__crop-img') !== null);
    expect(query<HTMLImageElement>(fixture, '.tm-image__crop-img')!.style.transform).toBe(framed);
    query<HTMLButtonElement>(fixture, '.tm-image__edit-bar button')!.click();
    await until(fixture, () => query(fixture, '.tm-image__crop-view') !== null);

    // Another record's image is not the one picked here.
    host.src.set('/img/agent-8');
    await until(fixture, () => query(fixture, '.tm-image__crop-view') === null);
    expect(query(fixture, '[data-tm-image-action="adjust"]')).toBeNull();
  });

  it('crops alike in a box its page draws narrower: the image follows the pointer, and the fit keeps its ratio', async () => {
    setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.size.set(200);
    host.mode.set('edit');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '[data-tm-image-action="replace"]') !== null);
    // A box asked for at 200 px, drawn at 100 px.
    const box = query<HTMLElement>(fixture, 'tm-image')!;
    box.style.setProperty('max-inline-size', '100px');
    box.style.setProperty('block-size', 'auto', 'important');
    await pickFile(fixture, await pngBlob(300, 100));

    // The cover fit fills the drawn box: a third of the picture, 300 px of it across the 100 px box.
    const surface = query<HTMLElement>(fixture, '.tm-image__crop')!;
    const shown = (): DOMRect => query<HTMLElement>(fixture, '.tm-image__crop-img')!.getBoundingClientRect();
    // Its height is known once the picture has loaded.
    await until(fixture, () => shown().height > 0);
    const start = shown();
    expect([box.offsetWidth, box.offsetHeight]).toEqual([100, 100]);
    expect(start.width).toBeCloseTo(300, 1);
    expect(start.height).toBeCloseTo(100, 1);

    // A 20 px drag moves the picture 20 px under the pointer.
    surface.setPointerCapture = () => undefined;
    const pointer = (type: string, clientX: number): PointerEvent =>
      new PointerEvent(type, { pointerId: 1, clientX, clientY: 50, bubbles: true });
    surface.dispatchEvent(pointer('pointerdown', 60));
    surface.dispatchEvent(pointer('pointermove', 40));
    surface.dispatchEvent(pointer('pointerup', 40));
    await fixture.whenStable();
    expect(shown().left - start.left).toBeCloseTo(-20, 1);

    // The committed fit is what it is at full size, and the preview shows it where the pane did.
    const fit = host.edits.at(-1)!.fit;
    expect(fit.rect.x).toBeCloseTo(1 / 3 + 20 / 300, 4);
    expect(fit.rect.width).toBeCloseTo(1 / 3, 4);
    const committed = shown();
    query<HTMLButtonElement>(fixture, '.tm-image__done')!.click();
    await until(fixture, () => query(fixture, '.tm-image__crop-view') !== null);
    const preview = query<HTMLElement>(fixture, '.tm-image__crop-view img')!.getBoundingClientRect();
    expect(preview.left).toBeCloseTo(committed.left, 1);
    expect(preview.width).toBeCloseTo(committed.width, 1);
  });

  it('re-fitting an existing image fetches the ORIGINAL and emits blob: null', async () => {
    const control = setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    host.editSrc.set('/img/agent-7/original');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '[data-tm-image-action="adjust"]') !== null);

    query<HTMLButtonElement>(fixture, '[data-tm-image-action="adjust"]')!.click();
    await until(fixture, () => query(fixture, '.tm-image__crop') !== null);
    expect(control.urls).toContain('/img/agent-7/original'); // no size param

    const slider = query<HTMLInputElement>(fixture, '.tm-image__zoom')!;
    slider.value = '2';
    slider.dispatchEvent(new Event('input'));
    slider.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(host.edits.length).toBeGreaterThan(0);
    const last = host.edits[host.edits.length - 1]!;
    expect(last.blob).toBeNull(); // the bytes never round-trip
    expect(last.fit.rect.width).toBeCloseTo(0.5, 3);
  });

  it('delete emits null and returns the box to the placeholder', async () => {
    setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '[data-tm-image-action="remove"]') !== null);

    const loader = TestbedHarnessEnvironment.loader(fixture);
    const harness = await loader.getHarness(TmImageHarness);
    expect(await harness.isShowingImage()).toBe(true);
    await harness.clickRemove();
    expect(host.edits).toEqual([null]);
    expect(await harness.isShowingImage()).toBe(false);
    expect(query(fixture, '.tm-image__glyph')).not.toBeNull(); // placeholder glyph
  });

  it('rejections surface through the status region', async () => {
    setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '.tm-image__file-input') !== null);

    dispatchPick(fixture, new File(['not an image'], 'nope.png', { type: 'image/png' }));
    await until(fixture, () => noticeText(fixture) !== '');
    expect(noticeText(fixture)).toBe('The file is not a supported image');
    expect(host.edits).toEqual([]); // nothing emitted
  });

  it('an oversized pick names the ceiling in full, not rounded to whole MB', async () => {
    setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    host.maxFileBytes.set(512 * 1024);
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '.tm-image__file-input') !== null);

    const bytes = new Uint8Array(600 * 1024);
    dispatchPick(fixture, new File([bytes], 'big.png', { type: 'image/png' }));
    await until(fixture, () => noticeText(fixture) !== '');
    expect(noticeText(fixture)).toBe('The file is larger than 0.5 MB');
  });

  it('a load failure announces through the status region, and recovery retracts it', async () => {
    const control = setupFetcher();
    control.fail = true;
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    // The glyph is silent to a screen reader until it is focused; the
    // failure has to reach the live region like every other outcome.
    await until(fixture, () => noticeText(fixture) !== '');
    expect(noticeText(fixture)).toBe('The image could not be loaded');

    control.fail = false;
    fixture.componentInstance.etag.set('v2');
    await until(fixture, () => query(fixture, '.tm-image__img') !== null);
    expect(noticeText(fixture)).toBe('');
  });

  it('a load failure in edit mode shows its notice above the chrome, with the Replace button usable', async () => {
    const control = setupFetcher();
    control.fail = true;
    // The box's sizes come from the theme's tokens, which a unit run does not load.
    const tokens = { '--space-1': '4px', '--space-2': '8px', '--text-xs': '12px', '--image-chrome-button-size': '20px', '--image-chrome-icon-size': '14px' };
    for (const [name, value] of Object.entries(tokens)) {
      document.body.style.setProperty(name, value);
    }
    try {
      // The value editor's box, then a smaller one.
      for (const size of [72, 50]) {
        const fixture = TestBed.createComponent(Host);
        fixture.componentInstance.size.set(size);
        fixture.componentInstance.mode.set('edit');
        fixture.componentInstance.editSrc.set('/img/agent-7/original');
        await fixture.whenStable();
        await until(fixture, () => noticeText(fixture) !== '');

        // The notice's text is longer than the room above the chrome, so it
        // is cut there, and the chrome's buttons cover none of it.
        const replace = query<HTMLElement>(fixture, '[data-tm-image-action="replace"]')!;
        const notice = query<HTMLElement>(fixture, '.tm-image__notice')!;
        const chrome = query<HTMLElement>(fixture, '.tm-image__chrome')!.getBoundingClientRect();
        expect(notice.scrollHeight, `${size} px`).toBeGreaterThan(notice.clientHeight);
        expect(notice.getBoundingClientRect().bottom, `${size} px`).toBeLessThanOrEqual(chrome.top);

        // A pointer at the button's centre lands on the button.
        const box = replace.getBoundingClientRect();
        expect(replace.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)), `${size} px`).toBe(true);
        fixture.destroy();
      }
    } finally {
      for (const name of Object.keys(tokens)) {
        document.body.style.removeProperty(name);
      }
    }
  });

  it('re-opening a stored image restores its committed crop; a new version does not', async () => {
    const control = setupFetcher();
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    host.mode.set('edit');
    host.editSrc.set('/img/agent-7/original');
    await fixture.whenStable();
    await until(fixture, () => query(fixture, '[data-tm-image-action="adjust"]') !== null);

    const openPane = async (): Promise<HTMLInputElement> => {
      query<HTMLButtonElement>(fixture, '[data-tm-image-action="adjust"]')!.click();
      await until(fixture, () => query(fixture, '.tm-image__zoom') !== null);
      return query<HTMLInputElement>(fixture, '.tm-image__zoom')!;
    };
    const closePane = async (): Promise<void> => {
      query<HTMLButtonElement>(fixture, '.tm-image__edit-bar button')!.click();
      await until(fixture, () => query(fixture, '.tm-image__zoom') === null);
    };

    const slider = await openPane();
    slider.value = '2';
    slider.dispatchEvent(new Event('input'));
    slider.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await closePane();

    // Seconds later the user re-opens the pane — their crop is still theirs.
    expect((await openPane()).value).toBe('2');
    await closePane();

    // A different image behind the same box starts at the cover fit again.
    const fetches = control.urls.length;
    host.etag.set('v2');
    await until(fixture, () => control.urls.length > fetches);
    expect((await openPane()).value).toBe('1');
  });

  // ---- cancellation ----

  it('destroying the box mid-fetch aborts its wait', async () => {
    const held = setupPendingFetcher();
    const fixture = TestBed.createComponent(Host);
    await until(fixture, () => held.length === 1);
    expect(held[0].signal.aborted).toBe(false);

    fixture.destroy();
    expect(held[0].signal.aborted).toBe(true);
  });

  it('a src or etag change aborts the old wait, silently', async () => {
    const held = setupPendingFetcher();
    const fixture = TestBed.createComponent(Host);
    await until(fixture, () => held.length === 1);

    fixture.componentInstance.src.set('/img/agent-8');
    await until(fixture, () => held.length === 2);
    expect(held[0].signal.aborted).toBe(true);
    expect(held[1].url).toBe('/img/agent-8?size=64');

    fixture.componentInstance.etag.set('v2');
    await until(fixture, () => held.length === 3);
    expect(held[1].signal.aborted).toBe(true);

    // An abandoned wait is no failure: no glyph, nothing announced.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await fixture.whenStable();
    expect(query(fixture, '.tm-image__glyph--error')).toBeNull();
    expect(noticeText(fixture)).toBe('');

    await held[2].resolve();
    await until(fixture, () => query(fixture, '.tm-image__img') !== null);
  });

  it('two boxes on one URL abort the shared request only when both are gone', async () => {
    const held = setupPendingFetcher();
    const fixture = TestBed.createComponent(TwinHost);
    await until(fixture, () => held.length === 1);
    await fixture.whenStable();
    expect(held).toHaveLength(1); // one request for both boxes

    fixture.componentInstance.showFirst.set(false);
    await fixture.whenStable();
    expect(held[0].signal.aborted).toBe(false);

    fixture.componentInstance.showSecond.set(false);
    await fixture.whenStable();
    expect(held[0].signal.aborted).toBe(true);
  });

  it('two boxes showing one blob share one object URL, revoked with the last of them', async () => {
    const held = setupPendingFetcher();
    const create = vi.spyOn(URL, 'createObjectURL');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    try {
      const fixture = TestBed.createComponent(TwinHost);
      await until(fixture, () => held.length === 1);
      await held[0].resolve();
      const images = (): HTMLImageElement[] => [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLImageElement>(
          'img.tm-image__img',
        ),
      ];
      await until(fixture, () => images().length === 2);
      const [first, second] = images().map((image) => image.getAttribute('src'));
      expect(first).toBe(second);
      expect(create).toHaveBeenCalledTimes(1);

      fixture.componentInstance.showFirst.set(false);
      await fixture.whenStable();
      expect(revoke).not.toHaveBeenCalledWith(first);

      fixture.componentInstance.showSecond.set(false);
      await fixture.whenStable();
      expect(revoke).toHaveBeenCalledWith(first);
    } finally {
      create.mockRestore();
      revoke.mockRestore();
    }
  });

  it('a deferred box that leaves the viewport before its bytes arrive aborts, and reloads on return', async () => {
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    try {
      const held = setupPendingFetcher();
      const fixture = TestBed.createComponent(DeferredHost);
      await fixture.whenStable();
      const observer = FakeIntersectionObserver.instances.at(-1)!;
      expect(held).toHaveLength(0); // deferred: nothing until near the viewport

      observer.report(true);
      await until(fixture, () => held.length === 1);
      observer.report(false);
      await fixture.whenStable();
      expect(held[0].signal.aborted).toBe(true);
      expect(query(fixture, '.tm-image__glyph--error')).toBeNull();

      observer.report(true);
      await until(fixture, () => held.length === 2);
      await held[1].resolve();
      await until(fixture, () => query(fixture, '.tm-image__img') !== null);

      // Loaded bytes stay: leaving and coming back fetches nothing more.
      observer.report(false);
      observer.report(true);
      await fixture.whenStable();
      expect(held).toHaveLength(2);
      expect(held[1].signal.aborted).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
