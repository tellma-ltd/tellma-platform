// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT, inject, Injectable, InjectionToken } from '@angular/core';
import { TmTelemetry } from '@tellma/core';

// The screenshot (spec 0026 §11): one frame of a screen-capture stream,
// taken after the browser's own consent prompt, else an image the user
// attaches. The capture asks for the current tab with every hint a browser
// may recognise, plays the granted stream in a muted, off-screen video,
// waits for two of its frames (so the frame shows the page as it is once the
// support dialog has hidden itself), draws the second to a canvas of the
// stream's own size, stops every track and encodes a PNG. A tab whose
// content does not change sends no frame after its first, so a first frame
// followed by 250 ms without another is taken as it is. Nothing reaches
// the user's display except the browser's prompt. A frame that does not
// arrive within 3 s fails the capture. An image over 8 MiB, captured or
// attached, is drawn again from the original at half its dimensions, then a
// quarter, and so on, in its own type, until it fits, so every screenshot
// fits the blob kind's limit. DOM rasterising is approximate and is not
// used.

/** What the capture does to the display media call: the browser's own picker. */
export type TmDisplayMediaRequest = (options: DisplayMediaStreamOptions) => Promise<MediaStream>;

/**
 * The browser's screen-capture call, `navigator.mediaDevices.getDisplayMedia`.
 * A test replaces it with `tmFakeDisplayMedia()` from `@tellma/core-testing`.
 *
 * @example
 * ```ts
 * TestBed.configureTestingModule({ providers: [{ provide: TM_DISPLAY_MEDIA, useValue: tmFakeDisplayMedia() }] });
 * ```
 */
export const TM_DISPLAY_MEDIA = new InjectionToken<TmDisplayMediaRequest>('TM_DISPLAY_MEDIA', {
  providedIn: 'root',
  factory: () => {
    const devices = inject(DOCUMENT).defaultView?.navigator.mediaDevices;
    return (options) =>
      typeof devices?.getDisplayMedia === 'function'
        ? devices.getDisplayMedia(options)
        : Promise.reject(new DOMException('Screen capture is not available in this browser.', 'NotSupportedError'));
  },
});

/**
 * The largest screenshot, in bytes: 8 MiB, the `support-screenshot` blob
 * kind's limit. Internal: a test lowers it so that a small image needs the
 * halvings a large one would.
 */
export const ɵTM_SCREENSHOT_MAX_BYTES = new InjectionToken<number>('ɵTM_SCREENSHOT_MAX_BYTES', {
  providedIn: 'root',
  factory: () => 8_388_608,
});

/**
 * How long a first frame waits for a second before it stands, in
 * milliseconds: 250, since a still surface sends no second. Internal: a test
 * lengthens it so that a slow machine's second frame still comes first.
 */
export const ɵTM_SCREENSHOT_STILL_MS = new InjectionToken<number>('ɵTM_SCREENSHOT_STILL_MS', {
  providedIn: 'root',
  factory: () => 250,
});

/** A screenshot: the image, its size, and the surface it shows. */
export interface TmScreenshot {
  /** The image: a PNG when captured; an attached image keeps its type. */
  readonly blob: Blob;
  /** The image's width, in pixels. */
  readonly width: number;
  /** The image's height, in pixels. */
  readonly height: number;
  /** What the image shows: a browser tab, a window, a whole screen, or a file the user attached. */
  readonly surface: 'browser' | 'window' | 'monitor' | 'file';
}

/** The capture's options, with the hints that only some browsers recognise. */
interface TmDisplayMediaOptions extends DisplayMediaStreamOptions {
  /** Offers the current tab first (Chromium). */
  readonly preferCurrentTab?: boolean;
  /** Lets the user pick the current tab (Chromium). */
  readonly selfBrowserSurface?: 'include' | 'exclude';
  /** Hides the "share this tab instead" switch (Chromium). */
  readonly surfaceSwitching?: 'include' | 'exclude';
  /** Leaves whole screens out of the picker (Chromium). */
  readonly monitorTypeSurfaces?: 'include' | 'exclude';
}

/** The capture's options: the current tab, preselected where the browser can. */
const OPTIONS: TmDisplayMediaOptions = {
  video: { displaySurface: 'browser' },
  audio: false,
  preferCurrentTab: true,
  selfBrowserSurface: 'include',
  surfaceSwitching: 'exclude',
  monitorTypeSurfaces: 'exclude',
};

/** How long the granted stream has to deliver its frames, in milliseconds. */
const FRAME_TIMEOUT_MS = 3_000;

/** The image types an attached file may have. */
const ATTACHABLE: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/webp']);

/** The surfaces a capture track may report. */
const SURFACES: ReadonlySet<string> = new Set(['browser', 'window', 'monitor']);

/**
 * An error the screenshot raises, named `TmScreenCaptureError`.
 *
 * @param message - What went wrong.
 * @returns The error.
 */
function captureError(message: string): Error {
  return Object.assign(new Error(message), { name: 'TmScreenCaptureError' });
}

/**
 * Whether the user declined the capture, in the browser's picker or by policy.
 *
 * @param error - What the display media call rejected with.
 * @returns Whether it is a `NotAllowedError`.
 */
function declined(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { readonly name?: unknown }).name === 'NotAllowedError';
}

/**
 * A canvas's content encoded as an image.
 *
 * @param canvas - The canvas.
 * @param type - The image type asked for; a browser that cannot encode it gives a PNG.
 * @returns The image.
 */
function encode(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob === null ? reject(captureError('The image could not be encoded.')) : resolve(blob)), type),
  );
}

/**
 * The screenshot: capture from the screen where the browser offers it, and
 * an attached image everywhere. Both keep every image within 8 MiB, and
 * both report the outcome as `tm.support.screenshot`.
 *
 * @example
 * ```ts
 * // Inside a click handler, before any await: the browser asks for the user's consent.
 * const shot = await inject(TmScreenCapture).capture();
 * if (shot !== null) {
 *   preview(shot.blob);
 * }
 * ```
 */
@Injectable({ providedIn: 'root' })
export class TmScreenCapture {
  readonly #document = inject(DOCUMENT);
  readonly #displayMedia = inject(TM_DISPLAY_MEDIA);
  readonly #maxBytes = inject(ɵTM_SCREENSHOT_MAX_BYTES);
  readonly #stillMs = inject(ɵTM_SCREENSHOT_STILL_MS);
  readonly #telemetry = inject(TmTelemetry);

  /** Whether this browser can capture the screen: a secure page with `getDisplayMedia`. */
  readonly supported: boolean = ((window) =>
    window?.isSecureContext === true && typeof window.navigator.mediaDevices?.getDisplayMedia === 'function')(this.#document.defaultView);

  /**
   * Captures one frame of the screen the user shares. Call it inside a click
   * handler, before any await, since the browser asks only within the
   * user's gesture.
   *
   * @returns The screenshot, a PNG; `null` when the user declined.
   * @throws Error named `TmScreenCaptureError`, or the browser's own, when the capture failed or no frame came within 3 s.
   */
  capture(): Promise<TmScreenshot | null> {
    // --- The browser's picker, asked in the caller's gesture ---
    let granted: Promise<MediaStream>;
    try {
      granted = this.#displayMedia(OPTIONS);
    } catch (error) {
      granted = Promise.reject(error);
    }
    return granted.then(
      (stream) =>
        this.#grab(stream).then(
          (shot) => this.#report('taken', shot),
          (error: unknown) => this.#fail(error),
        ),
      (error: unknown) => {
        if (declined(error)) {
          this.#telemetry.event('tm.support.screenshot', { outcome: 'declined' });
          return null;
        }
        return this.#fail(error);
      },
    );
  }

  /**
   * Takes an image the user attached, where capture is missing or as well:
   * a PNG, JPEG or WebP file, drawn smaller when over 8 MiB.
   *
   * @param file - The file.
   * @returns The screenshot, its surface `file`.
   * @throws Error named `TmScreenCaptureError` when the file is not such an image, or the browser cannot read it.
   */
  async fromFile(file: File): Promise<TmScreenshot> {
    // --- The user's file: one of another type, or one the browser cannot decode, is refused, not a fault ---
    let bitmap: ImageBitmap;
    try {
      if (!ATTACHABLE.has(file.type)) {
        throw captureError('Only PNG, JPEG and WebP images can be attached.');
      }
      bitmap = await createImageBitmap(file);
    } catch (error) {
      return this.#fail(error, 'file', false);
    }
    // --- The image, drawn smaller when too large: a failure here is a fault ---
    try {
      const fitted = await this.#fit(bitmap, bitmap.width, bitmap.height, file);
      return this.#report('attached', { ...fitted, surface: 'file' });
    } catch (error) {
      return this.#fail(error, 'file');
    } finally {
      bitmap.close();
    }
  }

  /**
   * Plays the granted stream off screen, waits for two frames, draws the
   * second, stops the stream and encodes the frame.
   *
   * @param stream - The stream the user shared.
   * @returns The screenshot.
   */
  async #grab(stream: MediaStream): Promise<TmScreenshot> {
    const [track] = stream.getVideoTracks();
    const reported = track?.getSettings().displaySurface;
    // A browser that does not say which surface was shared may have shared a window or a screen.
    const surface = (reported !== undefined && SURFACES.has(reported) ? reported : 'monitor') as TmScreenshot['surface'];
    const video = this.#document.createElement('video');
    let canvas: HTMLCanvasElement;
    try {
      canvas = await this.#draw(video, stream, track);
    } finally {
      // Every track stops at once, whatever happened, so the browser's sharing indicator goes away.
      for (const each of stream.getTracks()) {
        each.stop();
      }
      video.pause();
      video.srcObject = null;
      video.remove();
    }
    const fitted = await this.#fit(canvas, canvas.width, canvas.height, await encode(canvas, 'image/png'));
    return { ...fitted, surface };
  }

  /**
   * Plays the stream in a muted, off-screen player and draws its second
   * frame to a canvas of the stream's own size.
   *
   * @param video - The player, which the caller removes.
   * @param stream - The stream the user shared.
   * @param track - The stream's video track.
   * @returns The canvas holding the frame.
   */
  async #draw(video: HTMLVideoElement, stream: MediaStream, track: MediaStreamTrack | undefined): Promise<HTMLCanvasElement> {
    if (track === undefined) {
      throw captureError('The shared stream has no video.');
    }
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;top:0;left:-100000px;width:1px;height:1px;pointer-events:none';
    video.srcObject = stream;
    this.#document.body.append(video);
    await this.#frames(video, track);
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      throw captureError('The shared stream has no frame size.');
    }
    const canvas = this.#document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    return canvas;
  }

  /**
   * Waits until the player has shown two frames of the stream (or one, when
   * no second follows within 250 ms): by the video frame callback, else two
   * animation frames after the first data.
   *
   * @param video - The player.
   * @param track - The stream's video track, whose end fails the wait.
   * @returns A promise that settles after the second frame.
   * @throws Error named `TmScreenCaptureError` when no frame comes within 3 s, or the stream ends first.
   */
  #frames(video: HTMLVideoElement, track: MediaStreamTrack): Promise<void> {
    const window = this.#document.defaultView!;
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => fail(captureError('No frame arrived in time.')), FRAME_TIMEOUT_MS);
      let still: number | undefined;
      const ended = (): void => fail(captureError('The user stopped sharing.'));
      const done = (): void => {
        window.clearTimeout(timer);
        window.clearTimeout(still);
        track.removeEventListener('ended', ended);
      };
      const fail = (error: unknown): void => {
        done();
        reject(error);
      };
      track.addEventListener('ended', ended, { once: true });
      const succeed = (): void => {
        done();
        resolve();
      };
      if (typeof (video as Partial<Pick<HTMLVideoElement, 'requestVideoFrameCallback'>>).requestVideoFrameCallback === 'function') {
        // Each callback runs once a new frame reaches the compositor. Only a
        // surface that changes sends more than one, so the first frame stands
        // once a still surface has sent nothing for a moment.
        let frames = 0;
        const next = (): void => {
          video.requestVideoFrameCallback(() => {
            if (++frames >= 2) {
              succeed();
              return;
            }
            still = window.setTimeout(succeed, this.#stillMs);
            next();
          });
        };
        next();
      } else {
        // The fallback: two animation frames after the first frame's data.
        video.addEventListener('loadeddata', () => window.requestAnimationFrame(() => window.requestAnimationFrame(succeed)), { once: true });
      }
      video.play().catch(fail);
    });
  }

  /**
   * An image within the size limit: as it is when it fits, else drawn from
   * the source at half the dimensions, then a quarter, and so on, in the
   * image's own type, until it fits.
   *
   * @param source - What the image was made from, drawn again at each step.
   * @param width - The source's width, in pixels.
   * @param height - The source's height, in pixels.
   * @param image - The image at full size.
   * @returns The image that fits, with its size.
   */
  async #fit(source: CanvasImageSource, width: number, height: number, image: Blob): Promise<Omit<TmScreenshot, 'surface'>> {
    let fitted = { blob: image, width, height };
    for (let scale = 2; fitted.blob.size > this.#maxBytes; scale *= 2) {
      const smaller = { width: Math.max(1, Math.round(width / scale)), height: Math.max(1, Math.round(height / scale)) };
      if (smaller.width === fitted.width && smaller.height === fitted.height) {
        throw captureError('The image cannot be made small enough.');
      }
      const canvas = this.#document.createElement('canvas');
      canvas.width = smaller.width;
      canvas.height = smaller.height;
      canvas.getContext('2d')!.drawImage(source, 0, 0, smaller.width, smaller.height);
      fitted = { blob: await encode(canvas, image.type || 'image/png'), ...smaller };
    }
    return fitted;
  }

  /**
   * Reports a screenshot taken or attached.
   *
   * @param outcome - How it came.
   * @param shot - The screenshot.
   * @returns The screenshot.
   */
  #report(outcome: 'taken' | 'attached', shot: TmScreenshot): TmScreenshot {
    this.#telemetry.event('tm.support.screenshot', { outcome, surface: shot.surface });
    return shot;
  }

  /**
   * Reports a failed screenshot, and fails with its error.
   *
   * @param error - The failure.
   * @param surface - The surface, when known.
   * @param fault - Whether it is the app's fault, reported as an error too, rather than a file the user picked that is refused.
   * @returns Never: it throws the error.
   */
  #fail(error: unknown, surface?: 'file', fault = true): never {
    this.#telemetry.event('tm.support.screenshot', { outcome: 'failed', ...(surface === undefined ? {} : { surface }) });
    if (fault) {
      this.#telemetry.error(error, { where: 'tm.support.screenshot' });
    }
    throw error;
  }
}
