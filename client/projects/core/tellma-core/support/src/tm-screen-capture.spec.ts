// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmTelemetry } from '@tellma/core';
import { type TmFakeDisplayMedia, type TmFakeDisplayMediaOptions, TmFakeTelemetry, tmFakeDisplayMedia } from '@tellma/core-testing';

import { TM_DISPLAY_MEDIA, ɵTM_SCREENSHOT_MAX_BYTES, ɵTM_SCREENSHOT_STILL_MS, TmScreenCapture } from './tm-screen-capture';

// The screenshot's capture against a fake of the browser's: the options it
// asks with, a granted stream drawn to a PNG of its own size with every
// track stopped, the second frame drawn rather than the first, the surface
// the track reports (or a screen when it reports none), a declined prompt, a
// failure, a stream that delivers no frame in 3 s, an image too large halved
// twice, and attached files (their types, one that is not an image, which is
// refused without an error report, one too large, kept in its own type).

/** A deterministic noise painter, which no image format compresses well. */
function noise(seed: number): NonNullable<TmFakeDisplayMediaOptions['paint']> {
  return (context, width, height) => {
    const image = context.createImageData(width, height);
    let state = seed;
    for (let index = 0; index < image.data.length; index += 4) {
      // A xorshift generator, so the same seed paints the same pixels.
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      image.data[index] = state & 0xff;
      image.data[index + 1] = (state >>> 8) & 0xff;
      image.data[index + 2] = (state >>> 16) & 0xff;
      image.data[index + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  };
}

/**
 * An image drawn from a blob at a smaller size, encoded in a type.
 *
 * @param blob - The image.
 * @param width - The width to draw at.
 * @param height - The height to draw at.
 * @param type - The type to encode.
 * @returns The smaller image.
 */
async function redraw(blob: Blob, width: number, height: number, type: string): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob((encoded) => resolve(encoded!), type));
}

/**
 * The service over a fake capture, with a size limit and a still wait of the test's.
 *
 * @param displayMedia - The fake capture.
 * @param maxBytes - The largest image, in bytes.
 * @param stillMs - How long a first frame waits for a second, in milliseconds.
 * @returns The service.
 */
function captureWith(displayMedia: TmFakeDisplayMedia, maxBytes = 8_388_608, stillMs = 250): TmScreenCapture {
  return Injector.create({
    providers: [
      { provide: TmScreenCapture },
      { provide: TM_DISPLAY_MEDIA, useValue: displayMedia },
      { provide: ɵTM_SCREENSHOT_MAX_BYTES, useValue: maxBytes },
      { provide: ɵTM_SCREENSHOT_STILL_MS, useValue: stillMs },
    ],
    parent: TestBed.inject(Injector),
  }).get(TmScreenCapture);
}

/** The screenshot telemetry recorded so far. */
function screenshotEvents(): unknown[] {
  return (TestBed.inject(TmTelemetry) as TmFakeTelemetry)
    .recent()
    .filter((item) => item.name === 'tm.support.screenshot')
    .map((item) => item.props);
}

/** Whether every track of every stream the fake answered has stopped. */
function allStopped(displayMedia: TmFakeDisplayMedia): boolean {
  return displayMedia.streams.every((stream) => stream.getTracks().every((track) => track.readyState === 'ended'));
}

describe('TmScreenCapture', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [{ provide: TmTelemetry, useClass: TmFakeTelemetry }] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is supported on a secure page with the browser's capture", () => {
    expect(TestBed.inject(TmScreenCapture).supported).toBe(true);
  });

  it("asks for the current tab, draws its frame to a PNG of the stream's size and stops every track", async () => {
    const displayMedia = tmFakeDisplayMedia({ width: 320, height: 180 });
    const shot = await captureWith(displayMedia).capture();

    expect(displayMedia.calls).toEqual([
      {
        video: { displaySurface: 'browser' },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        surfaceSwitching: 'exclude',
        monitorTypeSurfaces: 'exclude',
      },
    ]);
    expect(shot).toMatchObject({ width: 320, height: 180, surface: 'browser' });
    expect(shot!.blob.type).toBe('image/png');
    const bitmap = await createImageBitmap(shot!.blob);
    expect([bitmap.width, bitmap.height]).toEqual([320, 180]);
    bitmap.close();
    expect(allStopped(displayMedia)).toBe(true);
    expect(document.querySelector('video')).toBeNull();
    expect(screenshotEvents()).toEqual([{ outcome: 'taken', surface: 'browser' }]);
  });

  it('draws the second frame, not the first', async () => {
    // The first frame red all over; the frames after it the default blue.
    const displayMedia = tmFakeDisplayMedia({
      firstFrame: (context, width, height) => {
        context.fillStyle = '#ff0000';
        context.fillRect(0, 0, width, height);
      },
    });
    // A still wait long enough that a busy machine's second frame comes first, inside the 3 s deadline.
    const shot = await captureWith(displayMedia, 8_388_608, 2_500).capture();
    const bitmap = await createImageBitmap(shot!.blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    // The centre, away from the corner pixel each frame changes; a video's colours are near, not exact.
    const [red, , blue] = context.getImageData(160, 90, 1, 1).data;
    expect(red).toBeLessThan(128);
    expect(blue).toBeGreaterThan(128);
  });

  it('keeps the surface the track reports, and takes a track that reports none for a screen', async () => {
    expect((await captureWith(tmFakeDisplayMedia({ surface: 'window' })).capture())?.surface).toBe('window');
    expect((await captureWith(tmFakeDisplayMedia({ surface: 'monitor' })).capture())?.surface).toBe('monitor');
    expect((await captureWith(tmFakeDisplayMedia({ surface: null })).capture())?.surface).toBe('monitor');
  });

  it('takes the first frame of a surface that sends no second', async () => {
    const displayMedia = tmFakeDisplayMedia({ still: true });
    expect(await captureWith(displayMedia).capture()).toMatchObject({ width: 320, height: 180, surface: 'browser' });
    expect(allStopped(displayMedia)).toBe(true);
  });

  it('answers null when the user declines, and reports it without an error', async () => {
    const displayMedia = tmFakeDisplayMedia({ outcome: 'declined' });
    expect(await captureWith(displayMedia).capture()).toBeNull();
    expect(screenshotEvents()).toEqual([{ outcome: 'declined' }]);
    expect((TestBed.inject(TmTelemetry) as TmFakeTelemetry).errors()).toEqual([]);
  });

  it("fails with the browser's error when the capture cannot start, and reports it", async () => {
    await expect(captureWith(tmFakeDisplayMedia({ outcome: 'failed' })).capture()).rejects.toMatchObject({ name: 'NotReadableError' });
    expect(screenshotEvents()).toEqual([{ outcome: 'failed' }]);
    expect((TestBed.inject(TmTelemetry) as TmFakeTelemetry).errors()).toHaveLength(1);
  });

  it('fails when no frame arrives within 3 s, and stops the stream', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const displayMedia = tmFakeDisplayMedia({ outcome: 'stalled' });
    let failure: unknown = null;
    const capture = captureWith(displayMedia)
      .capture()
      .catch((error: unknown) => (failure = error));
    await vi.advanceTimersByTimeAsync(2_999);
    expect(failure).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await capture;
    expect(failure).toMatchObject({ name: 'TmScreenCaptureError' });
    expect(allStopped(displayMedia)).toBe(true);
    expect(document.querySelector('video')).toBeNull();
    expect(screenshotEvents()).toEqual([{ outcome: 'failed' }]);
  });

  it('halves an image over the limit, from the original, until it fits', async () => {
    // --- The full frame's size, and its half and quarter, measured ---
    const paint = noise(0x2545f491);
    const full = await captureWith(tmFakeDisplayMedia({ width: 640, height: 360, paint })).capture();
    const half = await redraw(full!.blob, 320, 180, 'image/png');
    const quarter = await redraw(full!.blob, 160, 90, 'image/png');
    expect(half.size).toBeGreaterThan(quarter.size);

    // --- A limit between the half and the quarter takes two halvings ---
    const limit = Math.floor((half.size + quarter.size) / 2);
    const shot = await captureWith(tmFakeDisplayMedia({ width: 640, height: 360, paint }), limit).capture();
    expect(shot).toMatchObject({ width: 160, height: 90, surface: 'browser' });
    expect(shot!.blob.type).toBe('image/png');
    expect(shot!.blob.size).toBeLessThanOrEqual(limit);
    const bitmap = await createImageBitmap(shot!.blob);
    expect([bitmap.width, bitmap.height]).toEqual([160, 90]);
    bitmap.close();
  });

  it('takes an attached PNG, JPEG or WebP image as it is, and refuses any other file', async () => {
    const capture = TestBed.inject(TmScreenCapture);
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 100;
    noise(7)(canvas.getContext('2d')!, 200, 100);
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((encoded) => resolve(encoded!), type));
      const shot = await capture.fromFile(new File([blob], 'shot', { type }));
      expect(shot).toMatchObject({ width: 200, height: 100, surface: 'file' });
      expect(shot.blob.type).toBe(type);
    }
    await expect(capture.fromFile(new File(['not an image'], 'notes.txt', { type: 'text/plain' }))).rejects.toMatchObject({
      name: 'TmScreenCaptureError',
    });
    await expect(capture.fromFile(new File(['not an image'], 'fake.png', { type: 'image/png' }))).rejects.toBeDefined();
    expect(screenshotEvents()).toEqual([
      { outcome: 'attached', surface: 'file' },
      { outcome: 'attached', surface: 'file' },
      { outcome: 'attached', surface: 'file' },
      { outcome: 'failed', surface: 'file' },
      { outcome: 'failed', surface: 'file' },
    ]);
    // A file the user picked that is refused is their input, not the app's fault.
    expect((TestBed.inject(TmTelemetry) as TmFakeTelemetry).errors()).toEqual([]);
  });

  it('halves an attached image over the limit in its own type', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 200;
    noise(11)(canvas.getContext('2d')!, 400, 200);
    const jpeg = await new Promise<Blob>((resolve) => canvas.toBlob((encoded) => resolve(encoded!), 'image/jpeg'));
    const half = await redraw(jpeg, 200, 100, 'image/jpeg');
    const shot = await captureWith(tmFakeDisplayMedia(), half.size).fromFile(new File([jpeg], 'shot.jpg', { type: 'image/jpeg' }));
    expect(shot).toMatchObject({ width: 200, height: 100, surface: 'file' });
    expect(shot.blob.type).toBe('image/jpeg');
    expect(shot.blob.size).toBeLessThanOrEqual(half.size);
  });
});
