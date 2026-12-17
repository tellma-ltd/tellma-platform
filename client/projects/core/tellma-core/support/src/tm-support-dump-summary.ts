// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject, Injector, input, type InputSignal } from '@angular/core';
import { TmApi, type TmJson, TmLocalization, TmUrls } from '@tellma/core';
import { TmL10n } from '@tellma/core-ui';
import { TmReference } from '@tellma/core-ui/copy';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmImage } from '@tellma/core-ui/image';
import ImageIcon from 'lucide/dist/esm/icons/image.mjs';

// The diagnostic file's summary on the support request page (spec 0026
// §12.5): the stored dump, parsed as the `get` returned it, shown as the
// screenshot, the captured errors, the slow requests, the browser and the
// locale. The screenshot is a fixed 16:9 box, so its arrival moves nothing:
// its thumbnail comes through the blob GET (the app's interceptors apply)
// and a click opens the full image in the file preview. The dump is read
// defensively, member by member: it is what a client sent, perhaps an older
// or a truncated one, so a member of the wrong shape is skipped rather than
// failing the page. JSON, routes, trace ids and the user agent sit in
// `dir="ltr"` isolates (spec 0026 §14's RTL rule).

/** The blob kind of a support request's screenshot. */
const SCREENSHOT_KIND = 'support-screenshot';

/** The screenshot box's width, in CSS pixels; its height keeps 16:9. The styles' box matches. */
const SHOT_WIDTH = 288;

/** The screenshot box's height, in CSS pixels. */
const SHOT_HEIGHT = 162;

/** A blob URL as built: the thumbnail's URL names its variant already. */
const AS_IS = (src: string): string => src;

/** A support request's screenshot, as the details read related it. Internal. */
export interface TmSupportScreenshotFile {
  /** The blob's id. */
  readonly id: number;
  /** The file's name. */
  readonly name: string;
  /** The file's media type, such as `image/png`; empty when unknown. */
  readonly type: string;
  /** The file's size in bytes, when known. */
  readonly size: number | null;
  /** Whether the blob has its thumbnail variant yet. */
  readonly thumbnail: boolean;
}

/** One captured error, as the summary lists it. */
interface ErrorItem {
  /** The class and the first frame, or the request error's kind and code. */
  readonly fingerprint: string;
  /** The page's route template. */
  readonly route: string;
  /** When it was captured, formatted; empty when the dump does not say. */
  readonly time: string;
  /** The HTTP status, when the error was a request's. */
  readonly status: number | null;
  /** The request's trace id, when the error was a request's. */
  readonly traceId: string | null;
}

/** One slow request, as the summary lists it. */
interface SlowItem {
  /** The method and the route, such as `POST centers/query`. */
  readonly request: string;
  /** How long it took, in seconds with one decimal; empty while it was pending. */
  readonly seconds: string;
  /** The HTTP status, or the outcome while there was none. */
  readonly result: string;
  /** The request's trace id. */
  readonly traceId: string | null;
}

/** The parts of a dump the summary shows. */
interface Summary {
  /** The captured errors, newest first. */
  readonly errors: readonly ErrorItem[];
  /** The slow requests, newest first. */
  readonly slow: readonly SlowItem[];
  /** The browser's user agent; empty when the dump does not say. */
  readonly userAgent: string;
  /** The viewport's size and pixel ratio, worded; empty when the dump does not say. */
  readonly viewport: string;
  /** The language and its regional locale, such as `ar (ar-SA)`. */
  readonly language: string;
  /** The display calendar, such as `gc`. */
  readonly calendar: string;
  /** The display zone, such as `Asia/Riyadh`. */
  readonly timeZone: string;
  /** The theme and the one in effect, such as `system (dark)`. */
  readonly theme: string;
}

/**
 * A plain object, else `undefined`.
 *
 * @param value - What the dump holds.
 * @returns The object, or `undefined` for anything else.
 */
function objectOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Readonly<Record<string, unknown>>) : undefined;
}

/**
 * A string member, else empty.
 *
 * @param value - What the dump holds.
 * @returns The string, or an empty one for anything else.
 */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * A finite number member, else `null`.
 *
 * @param value - What the dump holds.
 * @returns The number, or `null` for anything else.
 */
function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * An array member's plain objects; anything else is skipped.
 *
 * @param value - What the dump holds.
 * @returns The plain objects, or none when it is not an array.
 */
function objectsOf(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) ? value.map(objectOf).filter((item) => item !== undefined) : [];
}

/**
 * A text and, in parentheses, a second one when there is one, such as `ar (ar-SA)`.
 *
 * @param text - The text.
 * @param aside - The second text, or an empty one.
 * @returns The text with its aside.
 */
function withAside(text: string, aside: string): string {
  return aside === '' || aside === text ? text : `${text} (${aside})`;
}

/**
 * Parses the stored dump: its JSON text, or its JSON when the read already
 * parsed it.
 *
 * @param stored - The dump as the record holds it.
 * @returns The dump's root object, or `null` when it is absent or not an object.
 */
export function tmParseSupportDump(stored: TmJson | undefined): Readonly<Record<string, unknown>> | null {
  if (typeof stored !== 'string') {
    return objectOf(stored) ?? null;
  }
  try {
    return objectOf(JSON.parse(stored)) ?? null;
  } catch {
    return null;
  }
}

/**
 * A support request's diagnostic file, summarised: the screenshot's
 * thumbnail, which opens the full image, then the captured errors, the
 * slow requests, the browser and the locale. Internal: the support request
 * details page shows it.
 */
@Component({
  selector: 'tm-support-dump-summary',
  imports: [TmIcon, TmImage, TmReference],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The screenshot: a fixed 16:9 box, its thumbnail a button that opens the full image -->
    <div class="tm-support-dump-summary__shot">
      @if (screenshot(); as shot) {
        <button type="button" class="tm-support-dump-summary__open" [attr.aria-label]="openLabel()" (click)="open(shot)">
          @if (shot.thumbnail) {
            <tm-image mode="view" [src]="thumbUrl(shot)" alt="" [width]="shotWidth" [height]="shotHeight" [srcForSize]="asIs" />
          } @else {
            <tm-icon size="lg" [svg]="imageIcon" />
          }
        </button>
      } @else {
        <p class="tm-support-dump-summary__none">{{ noScreenshot() }}</p>
      }
    </div>

    @if (summary(); as parsed) {
      <!-- The captured errors, newest first -->
      <section class="tm-support-dump-summary__part" [attr.aria-label]="errorsLabel()">
        <h3 class="tm-support-dump-summary__heading">{{ errorsLabel() }}</h3>
        @if (parsed.errors.length > 0) {
          <ul class="tm-support-dump-summary__list">
            @for (item of parsed.errors; track $index) {
              <li class="tm-support-dump-summary__item">
                <span class="tm-support-dump-summary__code" dir="ltr">{{ item.fingerprint }}</span>
                @if (item.status !== null) {
                  <span dir="ltr">{{ item.status }}</span>
                }
                <span class="tm-support-dump-summary__aside" dir="ltr">{{ item.route }}</span>
                <span class="tm-support-dump-summary__aside">{{ item.time }}</span>
                @if (item.traceId; as trace) {
                  <tm-reference [value]="trace" />
                }
              </li>
            }
          </ul>
        } @else {
          <p class="tm-support-dump-summary__none">{{ noErrors() }}</p>
        }
      </section>

      <!-- The slow requests, newest first -->
      <section class="tm-support-dump-summary__part" [attr.aria-label]="slowLabel()">
        <h3 class="tm-support-dump-summary__heading">{{ slowLabel() }}</h3>
        @if (parsed.slow.length > 0) {
          <ul class="tm-support-dump-summary__list">
            @for (item of parsed.slow; track $index) {
              <li class="tm-support-dump-summary__item">
                <span class="tm-support-dump-summary__code" dir="ltr">{{ item.request }}</span>
                <span>{{ item.seconds }}</span>
                <span class="tm-support-dump-summary__aside" dir="ltr">{{ item.result }}</span>
                @if (item.traceId; as trace) {
                  <tm-reference [value]="trace" />
                }
              </li>
            }
          </ul>
        } @else {
          <p class="tm-support-dump-summary__none">{{ noSlow() }}</p>
        }
      </section>

      <!-- The browser and the locale -->
      <dl class="tm-support-dump-summary__facts">
        <div>
          <dt>{{ browserLabel() }}</dt>
          <dd>
            <span dir="ltr">{{ parsed.userAgent }}</span>
            @if (parsed.viewport !== '') {
              <span class="tm-support-dump-summary__aside">{{ parsed.viewport }}</span>
            }
          </dd>
        </div>
        <div>
          <dt>{{ localeLabel() }}</dt>
          <dd dir="ltr">{{ parsed.language }}</dd>
        </div>
        <div>
          <dt>{{ calendarLabel() }}</dt>
          <dd dir="ltr">{{ parsed.calendar }}</dd>
        </div>
        <div>
          <dt>{{ timeZoneLabel() }}</dt>
          <dd dir="ltr">{{ parsed.timeZone }}</dd>
        </div>
        <div>
          <dt>{{ themeLabel() }}</dt>
          <dd dir="ltr">{{ parsed.theme }}</dd>
        </div>
      </dl>
    } @else {
      <!-- A dump that does not parse: said once, with the download still offered by the page -->
      <p class="tm-support-dump-summary__none" role="note">{{ unreadable() }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
      min-inline-size: 0;
    }

    /* The screenshot's box: fixed at the thumbnail's 288 by 162, so its arrival moves nothing. */
    .tm-support-dump-summary__shot {
      display: flex;
      align-items: center;
      inline-size: 288px;
      max-inline-size: 100%;
      block-size: 162px;
    }

    .tm-support-dump-summary__open {
      display: grid;
      place-items: center;
      inline-size: 100%;
      block-size: 100%;
      padding: 0;
      overflow: hidden;
      border: var(--border-width) solid var(--border-subtle);
      border-radius: var(--radius-sm, 4px);
      background: var(--surface-subtle);
      color: var(--text-secondary);
      cursor: pointer;
    }

    .tm-support-dump-summary__open:focus-visible {
      outline: var(--focus-ring-width) solid transparent;
      box-shadow: var(--focus-ring);
    }

    .tm-support-dump-summary__part {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      min-inline-size: 0;
    }

    .tm-support-dump-summary__heading {
      margin: 0;
      font-size: var(--text-sm);
      font-weight: 600;
    }

    .tm-support-dump-summary__list {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    /* One line per item, wrapping only when the parts do not fit. */
    .tm-support-dump-summary__item {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-3);
      min-inline-size: 0;
    }

    .tm-support-dump-summary__code {
      font-family: var(--font-mono);
      overflow-wrap: anywhere;
    }

    .tm-support-dump-summary__aside,
    .tm-support-dump-summary__none {
      color: var(--text-secondary);
    }

    .tm-support-dump-summary__none {
      margin: 0;
    }

    .tm-support-dump-summary__facts {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
      gap: var(--space-3) var(--space-4);
      margin: 0;
    }

    .tm-support-dump-summary__facts dt {
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }

    .tm-support-dump-summary__facts dd {
      display: flex;
      flex-direction: column;
      margin: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class TmSupportDumpSummary {
  /** The API, which reads the full image. */
  readonly #api = inject(TmApi);

  /** The tenant's URLs, which name the screenshot's blob. */
  readonly #urls = inject(TmUrls);

  /** The app's localization. */
  readonly #l10n = inject(TmLocalization);

  /** The reader's formats: the locale and the display zone. */
  readonly #formats = inject(TmL10n);

  /** The summary's injector, which the file preview's service is read from. */
  readonly #injector = inject(Injector);

  /** The stored dump: its JSON text as the details read returned it. */
  readonly dumpJson: InputSignal<TmJson | undefined> = input<TmJson | undefined>(undefined);

  /** The request's screenshot, or `null` without one. */
  readonly screenshot: InputSignal<TmSupportScreenshotFile | null> = input<TmSupportScreenshotFile | null>(null);

  /** The screenshot box's width. */
  protected readonly shotWidth = SHOT_WIDTH;

  /** The screenshot box's height. */
  protected readonly shotHeight = SHOT_HEIGHT;

  /** A blob URL as built. */
  protected readonly asIs = AS_IS;

  /** The placeholder of a screenshot whose thumbnail is not there. */
  protected readonly imageIcon = ImageIcon;

  // --- Labels ---

  /** The thumbnail button's name. */
  protected readonly openLabel = this.#l10n.ɵtext('tm.supportRequest.openScreenshot');

  /** "No screenshot." */
  protected readonly noScreenshot = this.#l10n.ɵtext('tm.supportRequest.noScreenshot');

  /** "Errors". */
  protected readonly errorsLabel = this.#l10n.ɵtext('tm.supportRequest.errors');

  /** "No errors were captured." */
  protected readonly noErrors = this.#l10n.ɵtext('tm.supportRequest.noErrors');

  /** "Slow requests". */
  protected readonly slowLabel = this.#l10n.ɵtext('tm.supportRequest.slow');

  /** "No slow requests." */
  protected readonly noSlow = this.#l10n.ɵtext('tm.supportRequest.noSlow');

  /** "Browser". */
  protected readonly browserLabel = this.#l10n.ɵtext('tm.supportRequest.browser');

  /** "Language and region". */
  protected readonly localeLabel = this.#l10n.ɵtext('tm.supportRequest.locale');

  /** "Calendar". */
  protected readonly calendarLabel = this.#l10n.ɵtext('tm.supportRequest.calendar');

  /** "Time zone". */
  protected readonly timeZoneLabel = this.#l10n.ɵtext('tm.supportRequest.timeZone');

  /** "Theme". */
  protected readonly themeLabel = this.#l10n.ɵtext('tm.supportRequest.theme');

  /** "The diagnostic file can't be read." */
  protected readonly unreadable = this.#l10n.ɵtext('tm.supportRequest.unreadable');

  /** The dump's root, parsed once per stored value. */
  readonly #dump = computed(() => tmParseSupportDump(this.dumpJson()));

  /** What the summary shows of the dump, in the reader's formats; `null` when the dump does not parse. */
  protected readonly summary = computed<Summary | null>(() => {
    const dump = this.#dump();
    if (dump === null) {
      return null;
    }
    const clock = new Intl.DateTimeFormat(this.#formats.locale(), { dateStyle: 'medium', timeStyle: 'medium', timeZone: this.#formats.timeZone() });
    const locale = objectOf(dump['locale']);
    const environment = objectOf(dump['environment']);
    const viewport = objectOf(environment?.['viewport']);
    const width = numberOf(viewport?.['width']);
    const height = numberOf(viewport?.['height']);
    return {
      // The dump holds its errors oldest first; the summary leads with the latest.
      errors: objectsOf(dump['errors'])
        .map((error) => {
          const at = numberOf(error['at']);
          return {
            fingerprint: textOf(error['fingerprint']) || textOf(error['errorClass']),
            route: textOf(error['routeTemplate']),
            time: at === null ? '' : clock.format(at),
            status: numberOf(error['status']),
            traceId: textOf(error['traceId']) || null,
          };
        })
        .reverse(),
      // The requests are newest first already; a slow one reached 3 s, pending or not.
      slow: objectsOf(dump['requests'])
        .filter((request) => request['slow'] === true)
        .map((request) => {
          const ms = numberOf(request['durationMs']);
          const status = numberOf(request['status']);
          return {
            request: `${textOf(request['method'])} ${textOf(request['route'])}`.trim(),
            seconds: ms === null ? '' : this.#l10n.ɵtext('tm.supportRequest.seconds', { value: this.#formats.formatNumber(ms / 1000, { minDecimals: 1, maxDecimals: 1 }) })(),
            result: status === null ? textOf(request['outcome']) : String(status),
            traceId: textOf(request['traceId']) || null,
          };
        }),
      userAgent: textOf(environment?.['userAgent']),
      viewport:
        width === null || height === null
          ? ''
          : this.#l10n.ɵtext('tm.supportRequest.viewport', { width, height, dpr: numberOf(viewport?.['dpr']) ?? 1 })(),
      language: withAside(textOf(locale?.['language']), textOf(locale?.['locale'])),
      calendar: textOf(locale?.['calendar']),
      timeZone: withAside(textOf(locale?.['timeZone']), textOf(locale?.['deviceTimeZone'])),
      theme: withAside(textOf(locale?.['theme']), textOf(locale?.['effectiveTheme'])),
    };
  });

  /**
   * The thumbnail's URL.
   *
   * @param shot - The screenshot.
   * @returns The URL of its `thumb` variant.
   */
  protected thumbUrl(shot: TmSupportScreenshotFile): string {
    return this.#urls.blob(SCREENSHOT_KIND, shot.id, { variant: 'thumb' });
  }

  /**
   * Opens the full image in the file preview, whose chunk loads on the first
   * open; the read ends when the preview closes.
   *
   * @param shot - The screenshot.
   */
  protected open(shot: TmSupportScreenshotFile): void {
    const url = this.#urls.blob(SCREENSHOT_KIND, shot.id);
    void import('@tellma/core-ui/file-preview').then(({ TmFilePreview }) =>
      this.#injector.get(TmFilePreview).open({
        name: shot.name,
        ...(shot.type !== '' && { type: shot.type }),
        ...(shot.size !== null && { size: shot.size }),
        // The preview's signal aborts the read once it closes.
        source: (signal: AbortSignal) =>
          this.#api.fetchBlob(url, { signal }).then(({ blob }) => {
            if (blob === null) {
              throw new Error(`The screenshot at ${url} came back empty.`);
            }
            return blob;
          }),
      }),
    );
  }
}
