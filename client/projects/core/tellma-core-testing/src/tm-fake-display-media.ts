// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// A stand-in for the browser's screen capture, `getDisplayMedia`, which a
// test provides for `TM_DISPLAY_MEDIA` of @tellma/core/support. A granted
// capture answers a real stream drawn from a canvas the test can paint, a
// corner pixel changing each tick so the stream keeps sending frames, as a
// live surface does (or one frame alone, as a still one does), its first
// frame optionally painted apart so a test can tell it from the next, whose track
// reports the surface the test picked; a stalled one answers a
// stream that never delivers a frame; a declined or failed one rejects as a
// browser does. Every call and every stream is recorded, so a test can check
// the options asked for and that the capture stopped each track.

/** How a fake capture answers. */
export type TmFakeDisplayMediaOutcome = 'granted' | 'declined' | 'stalled' | 'failed';

/** How a fake capture answers, and what its stream shows. */
export interface TmFakeDisplayMediaOptions {
  /**
   * How the capture answers: `granted` (the default) with a stream that
   * delivers frames; `declined` rejects with `NotAllowedError`, as when the
   * user cancels the picker; `stalled` answers a stream that never delivers a
   * frame; `failed` rejects with `NotReadableError`.
   */
  readonly outcome?: TmFakeDisplayMediaOutcome;
  /** The stream's width, in pixels; 320 by default. */
  readonly width?: number;
  /** The stream's height, in pixels; 180 by default. */
  readonly height?: number;
  /** Whether a granted stream sends one frame alone, as a surface whose content does not change; false by default. */
  readonly still?: boolean;
  /** The surface the track reports, `browser` by default; `null` reports none, as some browsers do. */
  readonly surface?: 'browser' | 'window' | 'monitor' | null;
  /**
   * Paints the stream's frame; by default a solid fill. Called before the
   * first frame (and again before the second when `firstFrame` is given).
   */
  readonly paint?: (context: CanvasRenderingContext2D, width: number, height: number) => void;
  /**
   * Paints the first frame alone, over `paint`'s; the frames after it show
   * `paint`'s again. Lets a test tell which frame a capture drew.
   */
  readonly firstFrame?: (context: CanvasRenderingContext2D, width: number, height: number) => void;
}

/** The fake capture: a `getDisplayMedia` stand-in that records its calls and streams. */
export interface TmFakeDisplayMedia {
  /**
   * Answers a capture as the options say.
   *
   * @param options - What the caller asked the browser for.
   * @returns The stream, or a rejection.
   */
  (options: DisplayMediaStreamOptions): Promise<MediaStream>;
  /** The options of every call, oldest first. */
  readonly calls: readonly DisplayMediaStreamOptions[];
  /** Every stream answered, oldest first. */
  readonly streams: readonly MediaStream[];
}

/** How often a granted stream delivers a frame, in milliseconds. */
const FRAME_MS = 16;

/**
 * A fake screen capture for `TM_DISPLAY_MEDIA`.
 *
 * @param options - How it answers, and what its stream shows.
 * @returns The fake, which records its calls and streams.
 *
 * @example
 * ```ts
 * const displayMedia = tmFakeDisplayMedia({ surface: 'window' });
 * TestBed.configureTestingModule({ providers: [{ provide: TM_DISPLAY_MEDIA, useValue: displayMedia }] });
 * // … press Take screenshot …
 * expect(displayMedia.streams[0]!.getTracks().every((track) => track.readyState === 'ended')).toBe(true);
 * ```
 */
export function tmFakeDisplayMedia(options: TmFakeDisplayMediaOptions = {}): TmFakeDisplayMedia {
  const calls: DisplayMediaStreamOptions[] = [];
  const streams: MediaStream[] = [];
  const { outcome = 'granted', width = 320, height = 180, surface = 'browser' } = options;

  const fake = (asked: DisplayMediaStreamOptions): Promise<MediaStream> => {
    calls.push(asked);
    // --- The refusals, as a browser words them ---
    if (outcome === 'declined') {
      return Promise.reject(new DOMException('Permission denied by user.', 'NotAllowedError'));
    }
    if (outcome === 'failed') {
      return Promise.reject(new DOMException('Could not start the capture.', 'NotReadableError'));
    }

    // --- A canvas's stream, painted once (and again after a first frame painted apart) ---
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    const paint = (): void => {
      if (options.paint === undefined) {
        context.fillStyle = '#3a6ea5';
        context.fillRect(0, 0, width, height);
      } else {
        options.paint(context, width, height);
      }
    };
    // Frames only on request: a stalled stream asks for none. The canvas stays
    // unpainted until the first frame's tick, since Chromium sends a painted
    // canvas as a frame of its own, which would show the first frame twice.
    const stream = canvas.captureStream(0);
    const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
    // --- The surface the track reports ---
    const settings = track.getSettings.bind(track);
    Object.defineProperty(track, 'getSettings', {
      value: (): MediaTrackSettings => ({ ...settings(), ...(surface === null ? {} : { displaySurface: surface }) }),
    });
    if (outcome === 'granted') {
      // A changed frame each tick until the capture stops the track; a still surface's first alone.
      let tick = 0;
      const timer = setInterval(() => {
        if (track.readyState === 'ended' || (options.still === true && tick > 0)) {
          clearInterval(timer);
          return;
        }
        if (tick === 0) {
          paint();
          options.firstFrame?.(context, width, height);
        } else if (tick === 1 && options.firstFrame !== undefined) {
          paint();
        }
        context.fillStyle = tick++ % 2 === 0 ? '#000000' : '#ffffff';
        context.fillRect(0, 0, 1, 1);
        track.requestFrame();
      }, FRAME_MS);
    }
    streams.push(stream);
    return Promise.resolve(stream);
  };
  return Object.assign(fake, { calls, streams });
}
