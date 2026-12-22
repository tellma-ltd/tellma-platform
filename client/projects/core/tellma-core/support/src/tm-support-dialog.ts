// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  type Signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  TM_NOW,
  TmApi,
  TmApiError,
  TmLaunchCache,
  TmLocalization,
  type TmProblemError,
  TmServerText,
  TmSupport,
  TmTelemetry,
  ɵTmClientMetadataStore,
  type ɵTmSupportSnapshot,
} from '@tellma/core';
import type { TmPageContextSnapshot } from '@tellma/core/page-snapshot';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmCheckbox } from '@tellma/core-ui/checkbox';
import { TmReference } from '@tellma/core-ui/copy';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmInput } from '@tellma/core-ui/input';
import { TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import { TmProgressBar } from '@tellma/core-ui/progress';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { tmFileStamp, tmSaveBlob } from './tm-download';
import { TmScreenCapture, type TmScreenshot } from './tm-screen-capture';
import { type TmSupportText, tmSupportText } from './tm-support-strings';
import { tmBuildSupportDump, tmDownloadSupportDump, type TmSupportDump } from './tm-support-dump';

// The support dialog (spec 0026 §12.2): the content the support host shows
// once this entry point lands, over the snapshot the press took.
//
// Its states: Compose while the user can send (TmSupport.canSend); Download
// only, with the reason when one applies, when they cannot; Sending, with
// the fields locked and the screenshot upload's progress; Sent, with the
// request's number and who was alerted; and Failed, the compose form again
// under the failure, where Try again re-sends only the step that failed.
// (Unavailable, when this entry point cannot load, is the support host's.)
//
// The dump: built for the page-data box's state before the form replaces
// the placeholder, and rebuilt whenever that state changes (the box, or
// Download only beginning or ending), since only its page contexts come from
// the snapshot: the request log, the errors, the telemetry, the connection
// and the storage estimate are read at each build. View, Download, Download
// instead and Send all use the latest build, awaiting it while it runs.
// Download only never includes page data. When the size cap cut page data
// from the ticked box's dump, the notice says so, and after the cap's third
// step the box shows unticked and disabled and the warning takes its
// unticked variant.
//
// The screenshot: Take screenshot hides the dialog (visibility only, so
// nothing beneath moves) and calls the browser's capture in the click's own
// gesture; Attach image takes a file. A sent screenshot is staged once, so a
// retry after a failed submit does not upload it again, unless submit
// refused it, or the user replaced it. "Taking a screenshot" goes through the
// app's announcer, outside the dialog, since the dialog's own status region
// is hidden with it.

/** The receipt `support-requests/submit` answers. */
interface TmSupportReceipt {
  /** The request's number. */
  readonly id: number;
  /** Whether the tenant's administrators were notified. */
  readonly administratorsNotified: boolean;
}

/** The screenshot the dialog holds. */
interface TmHeldShot {
  /** The screenshot. */
  readonly shot: TmScreenshot;
  /** Its object URL, which the preview shows. */
  readonly url: string;
  /** When it was taken or attached, in epoch milliseconds. */
  readonly at: number;
}

/** A failed send, as the dialog shows it. */
interface TmSendFailure {
  /** The alert's heading. */
  readonly heading: Signal<string>;
  /** The alert's lines: the problem's errors, else its title and detail. */
  readonly lines: readonly Signal<string>[];
  /** Whether the lines are a list of errors, rather than one message. */
  readonly list: boolean;
  /** The failed call's trace id; empty for none. */
  readonly traceId: string;
}

/** Where a send stands. */
type TmSendPhase = 'compose' | 'sending' | 'sent' | 'failed';

/** The message's limit, in characters, as the server holds it. */
const MESSAGE_MAX = 2000;

/** The message's length from which the counter shows. */
const COUNTER_FROM = 1800;

/** A trace id the server accepts: 32 lowercase hexadecimal digits. */
const TRACE_ID = /^[0-9a-f]{32}$/;

/** The most trace ids a request carries. */
const MAX_TRACE_IDS = 20;

/** A screenshot's file extension, by its image type. */
const EXTENSIONS: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** The next dialog's number, for its elements' ids. */
let nextId = 0;

/**
 * A screenshot's file extension.
 *
 * @param shot - The screenshot.
 * @returns `png`, `jpg` or `webp`.
 */
function extensionOf(shot: TmScreenshot): string {
  return EXTENSIONS[shot.blob.type] ?? 'png';
}

/**
 * The trace ids a request carries: the reported error's first, then those
 * of the dump's errors (newest first), failed and slow requests, then the
 * newest requests', each once, at most 20. Internal: exported for tests.
 *
 * @param dump - The dump sent.
 * @param reported - The trace id of the error the dialog opened from, if any.
 * @returns The trace ids.
 */
export function ɵtmSupportTraceIds(dump: Pick<TmSupportDump, 'reported' | 'errors' | 'requests'>, reported: string | undefined): string[] {
  const ids = new Set<string>();
  const add = (id: string | undefined): void => {
    if (id !== undefined && TRACE_ID.test(id) && ids.size < MAX_TRACE_IDS) {
      ids.add(id);
    }
  };
  add(reported ?? dump.reported?.traceId);
  // The errors are oldest first, the requests newest first.
  for (const error of [...dump.errors].reverse()) {
    add(error.traceId);
  }
  for (const request of dump.requests) {
    if (request.slow || request.outcome === 'error') {
      add(request.traceId);
    }
  }
  for (const request of dump.requests) {
    add(request.traceId);
  }
  return [...ids];
}

/**
 * Whether a failed submit refused the screenshot, so a retry must upload it again.
 *
 * @param error - The failure.
 * @returns Whether one of its errors is at `screenshotId`.
 */
function refusedScreenshot(error: unknown): boolean {
  const errors = error instanceof TmApiError ? error.problem?.['errors'] : undefined;
  return (
    Array.isArray(errors) &&
    errors.some((item) => {
      const path = (item as { readonly path?: unknown } | null)?.path;
      // The server's path casing follows its serializer: matched without regard to case.
      return typeof path === 'string' && path.toLowerCase() === 'screenshotid';
    })
  );
}

/**
 * The support dialog's content: the compose form, or Download only when the
 * user cannot send; then the send's progress, its receipt or its failure.
 *
 * @example
 * ```ts
 * // The support host renders it, over the snapshot the press took.
 * outlet.createComponent(TmSupportDialog).setInput('snapshot', snapshot);
 * ```
 */
@Component({
  selector: 'tm-support-dialog',
  imports: [TmAlert, TmButton, TmCheckbox, TmFormField, TmInput, TmModalFooter, TmProgressBar, TmReference, TmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'tm-support-dialog',
    '[attr.data-tm-state]': 'state()',
    '(keydown)': 'keydown($event)',
  },
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-4);
    }
    /* The placeholder's size, so nothing moves when the form replaces it. */
    .tm-support-dialog__placeholder {
      display: grid;
      gap: var(--space-4);
      min-block-size: 24rem;
    }
    .tm-support-dialog__alert p,
    .tm-support-dialog__alert ul {
      margin: var(--space-1) 0 0;
    }
    .tm-support-dialog__alert ul {
      padding-inline-start: var(--space-5);
    }
    .tm-support-dialog__reference {
      margin-block-start: var(--space-2);
    }
    .tm-support-dialog__section {
      display: grid;
      gap: var(--space-3);
      margin: 0;
      padding: 0;
      border: 0;
      min-inline-size: 0;
    }
    .tm-support-dialog__title {
      margin: 0;
      font-size: var(--text-sm);
      font-weight: 600;
    }
    .tm-support-dialog__row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    .tm-support-dialog__label {
      flex: 1 1 auto;
    }
    /* The dump as sent: read-only LTR monospace, scrolled inside its own box. */
    .tm-support-dialog__json {
      margin: 0;
      max-block-size: 16rem;
      overflow: auto;
      padding: var(--space-2);
      border: var(--border-width, 1px) solid var(--border-default);
      border-radius: var(--radius-sm, 4px);
      background: var(--surface-sunken);
      color: var(--text-body);
      font-family: var(--font-mono);
      font-size: var(--field-hint-font-size);
      white-space: pre;
      unicode-bidi: isolate;
      text-align: left;
    }
    /* The screenshot slot: a fixed 16:9 box, whatever it holds; no content's size can stretch it. */
    .tm-support-dialog__slot {
      position: relative;
      display: grid;
      place-items: center;
      box-sizing: border-box;
      aspect-ratio: 16 / 9;
      inline-size: 100%;
      min-inline-size: 0;
      min-block-size: 0;
      overflow: hidden;
      border: var(--border-width, 1px) dashed var(--border-default);
      border-radius: var(--radius-sm, 4px);
    }
    .tm-support-dialog__slot--filled {
      border-style: solid;
    }
    .tm-support-dialog__preview {
      position: absolute;
      inset: 0;
      inline-size: 100%;
      block-size: 100%;
      object-fit: contain;
    }
    .tm-support-dialog__hint {
      margin: 0;
      padding: var(--space-3);
      color: var(--text-body);
      text-align: center;
    }
    /* The upload's progress, across the slot's foot. */
    .tm-support-dialog__progress {
      position: absolute;
      inset-inline: 0;
      inset-block-end: 0;
    }
    /* One line, held whether or not it has words, so nothing beneath moves. */
    .tm-support-dialog__note {
      margin: 0;
      min-block-size: 1lh;
      color: var(--text-secondary);
      font-size: var(--field-hint-font-size);
    }
    .tm-support-dialog__note--error {
      color: var(--error);
    }
    .tm-support-dialog__file {
      display: none;
    }
    .tm-support-dialog__status {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .tm-support-dialog__start {
      margin-inline-end: auto;
    }
  `,
  template: `
    <!-- The polite announcements of the screenshot's progress. -->
    <div class="tm-support-dialog__status" role="status">{{ announcement() }}</div>

    @switch (state()) {
      @case ('loading') {
        <!-- The placeholder, busy until the dump is built. -->
        <div class="tm-support-dialog__placeholder" aria-busy="true">
          <tm-skeleton [lines]="2" />
          <tm-skeleton shape="table" [lines]="6" [columns]="4" />
        </div>
      }
      @case ('sent') {
        <!-- Sent: the request's number, who was alerted, and the reference to quote. -->
        @if (receipt() !== null) {
          <tm-alert class="tm-support-dialog__alert tm-support-dialog__sent" kind="success" live="polite" [heading]="sentHeading()">
            <p class="tm-support-dialog__text">{{ notified() }}</p>
          </tm-alert>
          <tm-reference class="tm-support-dialog__request" [label]="text.dialog.request()" [value]="reference()" />
        }
        <div tmModalFooter>
          <button #closeButton tmButton type="button" variant="primary" (click)="close()">{{ text.dialog.close() }}</button>
        </div>
      }
      @default {
        <!-- The last send's failure, with its reference: in Download only too, as a dropped connection lands there. -->
        @if (failure(); as shown) {
          <tm-alert class="tm-support-dialog__alert tm-support-dialog__failure" kind="error" live="assertive" [heading]="shown.heading()">
            <div class="tm-support-dialog__text">
              @if (shown.list) {
                <ul>
                  @for (line of shown.lines; track $index) {
                    <li>{{ line() }}</li>
                  }
                </ul>
              } @else {
                @for (line of shown.lines; track $index) {
                  <p>{{ line() }}</p>
                }
              }
            </div>
            @if (shown.traceId) {
              <tm-reference class="tm-support-dialog__reference" [value]="shown.traceId" />
            }
          </tm-alert>
        }
        @if (state() === 'download-only') {
          <!-- Download only: why sending is out, and what to do instead. -->
          <tm-alert class="tm-support-dialog__alert tm-support-dialog__download-only" kind="info" [heading]="reason()">
            <p class="tm-support-dialog__text">{{ text.dialog.downloadOnly() }}</p>
          </tm-alert>
        } @else {
          <!-- The message: optional, at most 2,000 characters, its counter from 1,800. -->
          <tm-form-field [label]="text.dialog.message()" [hint]="counter()">
            <textarea
              #message
              tmInput
              rows="4"
              [attr.maxlength]="messageMax"
              [readonly]="locked()"
              [(value)]="messageText"
            ></textarea>
          </tm-form-field>
        }

        <!-- What's included: the diagnostic information and the screenshot. -->
        <section class="tm-support-dialog__section" [attr.aria-labelledby]="ids.included">
          <h3 class="tm-support-dialog__title" [id]="ids.included">{{ text.dialog.included() }}</h3>
          <div class="tm-support-dialog__row">
            <span class="tm-support-dialog__label">{{ text.dialog.diagnostics() }}</span>
            <button tmButton type="button" variant="ghost" size="sm" [attr.aria-expanded]="viewing()" [attr.aria-controls]="ids.json" (click)="toggleView()">
              {{ viewing() ? text.dialog.hide() : text.dialog.view() }}
            </button>
            <button tmButton type="button" variant="ghost" size="sm" (click)="downloadDump()">{{ text.dialog.download() }}</button>
          </div>
          @if (viewing()) {
            <!-- The dump as sent, focusable so a keyboard can scroll it. -->
            <pre class="tm-support-dialog__json" dir="ltr" tabindex="0" role="region" [id]="ids.json" [attr.aria-label]="text.dialog.json()">{{ json() }}</pre>
          }

          <!-- The screenshot slot: Take screenshot and Attach image, or the preview. -->
          <div class="tm-support-dialog__slot" [attr.aria-label]="text.dialog.screenshot()" role="group" [class.tm-support-dialog__slot--filled]="shot() !== null">
            @if (shot(); as held) {
              <img class="tm-support-dialog__preview" [src]="held.url" [alt]="text.dialog.screenshot()" />
            } @else {
              <p class="tm-support-dialog__hint">{{ text.dialog.attachHint() }}</p>
            }
            @if (uploading()) {
              <tm-progress-bar class="tm-support-dialog__progress" [value]="progress()" [label]="text.dialog.uploading()" />
            }
          </div>
          <div class="tm-support-dialog__row tm-support-dialog__shot-actions">
            @if (shot() === null) {
              @if (captureSupported) {
                <button tmButton type="button" size="sm" [disabled]="locked() || capturing()" (click)="take()">{{ text.dialog.take() }}</button>
              }
              <button tmButton type="button" size="sm" [disabled]="locked() || capturing()" (click)="attach()">{{ text.dialog.attach() }}</button>
            } @else {
              <button tmButton type="button" size="sm" [disabled]="locked() || capturing()" (click)="remove()">{{ text.dialog.remove() }}</button>
              <button tmButton type="button" size="sm" [disabled]="locked() || capturing()" (click)="captureSupported ? take() : attach()">
                {{ text.dialog.retake() }}
              </button>
              <button tmButton type="button" size="sm" (click)="downloadShot()">{{ text.dialog.download() }}</button>
            }
            <input
              #file
              class="tm-support-dialog__file"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              tabindex="-1"
              aria-hidden="true"
              (change)="attached($event)"
            />
          </div>
          <!-- The screenshot's note: why it failed, or that it may show other windows. -->
          <p class="tm-support-dialog__note" [class.tm-support-dialog__note--error]="shotError() !== null">{{ note() }}</p>
        </section>

        @if (state() !== 'download-only') {
          <!-- The page-data box, its notice, and the warning. -->
          <tm-checkbox class="tm-support-dialog__page-data" [checked]="boxChecked()" [disabled]="dropped() || locked()" (checkedChange)="includeData.set($event)">
            {{ text.dialog.pageData() }}
          </tm-checkbox>
          @if (notice(); as words) {
            <tm-alert class="tm-support-dialog__notice" kind="info" live="polite"><span class="tm-support-dialog__text">{{ words }}</span></tm-alert>
          }
          <tm-alert class="tm-support-dialog__warning" kind="warning" role="note"><span class="tm-support-dialog__text">{{ warning() }}</span></tm-alert>
        }

        <div tmModalFooter>
          @if (state() === 'download-only') {
            <button tmButton type="button" variant="primary" (click)="close()">{{ text.dialog.close() }}</button>
          } @else {
            <button class="tm-support-dialog__start" tmButton type="button" variant="ghost" (click)="downloadInstead()">
              {{ text.dialog.downloadInstead() }}
            </button>
            <button tmButton type="button" variant="secondary" [disabled]="submitting()" (click)="cancel()">{{ text.dialog.cancel() }}</button>
            <button tmButton type="button" variant="primary" [pending]="locked()" (click)="send()">
              {{ state() === 'failed' ? text.dialog.retry() : text.dialog.send() }}
            </button>
          }
        </div>
      }
    }
  `,
})
export class TmSupportDialog {
  readonly #injector = inject(Injector);
  readonly #ref = inject(TmModalRef);
  readonly #l10n = inject(TmLocalization);
  readonly #api = inject(TmApi);
  readonly #support = inject(TmSupport);
  readonly #launch = inject(TmLaunchCache);
  readonly #serverText = inject(TmServerText);
  readonly #telemetry = inject(TmTelemetry);
  readonly #capture = inject(TmScreenCapture);
  readonly #document = inject(DOCUMENT);
  readonly #now = inject(TM_NOW);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The snapshot the support facade took in the press. */
  readonly snapshot = input.required<ɵTmSupportSnapshot<TmPageContextSnapshot>>();

  /** The error the dialog opened from, such as the 5xx dialog's: its trace id heads the request's. */
  readonly error = input<TmApiError | undefined>(undefined);

  /** The labels. */
  protected readonly text: TmSupportText = tmSupportText(this.#l10n);

  /** The elements' ids. */
  protected readonly ids = { included: `tm-support-dialog-${nextId}-included`, json: `tm-support-dialog-${nextId++}-json` };

  /** The message's limit, in characters. */
  protected readonly messageMax = MESSAGE_MAX;

  /** Whether this browser can capture the screen; else Attach image alone. */
  protected readonly captureSupported = this.#capture.supported;

  /** The message as typed. */
  protected readonly messageText = signal('');

  /** Whether the user wants page data included: ticked on every open, never remembered. */
  protected readonly includeData = signal(true);

  /** Whether the size cap dropped page data from the ticked box's dump, which disables the box. */
  protected readonly dropped = signal(false);

  /** The dump held for the box's state; `null` until the first is built. */
  readonly #dump = signal<TmSupportDump | null>(null);

  /** Where the send stands. */
  readonly #phase = signal<TmSendPhase>('compose');

  /** Whether the submit call is in flight, which nothing may abort. */
  protected readonly submitting = signal(false);

  /** Whether the screenshot is uploading. */
  protected readonly uploading = signal(false);

  /** The upload's progress, 0 to 100. */
  protected readonly progress = signal<number | null>(null);

  /** The last send's failure, shown above the form. */
  protected readonly failure = signal<TmSendFailure | null>(null);

  /** The receipt of the request sent. */
  protected readonly receipt = signal<TmSupportReceipt | null>(null);

  /** The screenshot held. */
  protected readonly shot = signal<TmHeldShot | null>(null);

  /** Whether a capture is under way, the dialog hidden. */
  protected readonly capturing = signal(false);

  /** Why the last screenshot did not come: a capture or an attachment that failed. */
  protected readonly shotError = signal<'capture' | 'attach' | null>(null);

  /** The polite announcement of the screenshot's progress. */
  protected readonly announcement = signal('');

  /** Whether View shows the dump. */
  protected readonly viewing = signal(false);

  /** The message's text area, while the form shows it. */
  private readonly messageArea = viewChild<ElementRef<HTMLTextAreaElement>>('message');

  /** The hidden file input behind Attach image. */
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('file');

  /** Sent's Close, which takes focus once the request is sent. */
  private readonly closeButton = viewChild<ElementRef<HTMLButtonElement>>('closeButton');

  /** The latest dump build, and whether it includes page data; `null` before the first. */
  #current: { readonly includeData: boolean; readonly dump: Promise<TmSupportDump> } | null = null;

  /** The screenshot staged by the last upload, which a retry reuses. */
  #staged: { readonly shot: TmScreenshot; readonly id: number } | null = null;

  /** Aborts the upload in flight. */
  #upload: AbortController | null = null;

  /** Whether the dialog is gone. */
  #closed = false;

  /** Whether the user cannot send now, so the dialog offers Download only. */
  readonly #downloadOnly: Signal<boolean> = computed(() => {
    const phase = this.#phase();
    return (phase === 'compose' || phase === 'failed') && !this.#support.canSend();
  });

  /** Whether the dump includes page data: never in Download only. */
  readonly #wanted: Signal<boolean> = computed(() => !this.#downloadOnly() && this.includeData());

  /** The dialog's state, which the host element names for tests and styles. */
  protected readonly state: Signal<'loading' | 'compose' | 'download-only' | 'sending' | 'sent' | 'failed'> = computed(() => {
    const phase = this.#phase();
    if (phase === 'sent' || phase === 'sending') {
      return phase;
    }
    if (this.#dump() === null) {
      return 'loading';
    }
    return this.#downloadOnly() ? 'download-only' : phase;
  });

  /** Whether the form is locked while the request is sent. */
  protected readonly locked: Signal<boolean> = computed(() => this.#phase() === 'sending');

  /** Whether the box shows ticked: the user's choice, unless the size cap dropped the page data. */
  protected readonly boxChecked: Signal<boolean> = computed(() => this.includeData() && !this.dropped());

  /** The message's counter, from 1,800 characters, in the locale's digits and grouping; empty below. */
  protected readonly counter: Signal<string> = computed(() => {
    const count = this.messageText().length;
    if (count < COUNTER_FROM) {
      return '';
    }
    const number = new Intl.NumberFormat(this.#l10n.locale());
    return this.#l10n.ɵtext('tm.support.dialog.counter', { count: number.format(count), max: number.format(MESSAGE_MAX) })();
  });

  /** The dump held, as View shows it: indented JSON. */
  protected readonly json: Signal<string> = computed(() => JSON.stringify(this.#dump(), null, 2));

  /** Why the user cannot send, when one of the reasons applies. */
  protected readonly reason: Signal<string | undefined> = computed(() => {
    if (!this.#api.online()) {
      return this.text.dialog.offline();
    }
    const state = this.#launch.docs.tenant()?.state;
    if (state === 'ReadOnly') {
      // The tenant's name in the content language, else its first.
      const names = this.#launch.docs.settings()?.names ?? [];
      const tenant = names[this.#l10n.contentSlot() - 1] || names[0] || '';
      return this.#l10n.ɵtext('tm.support.dialog.readOnly', { tenant })();
    }
    return state === 'Frozen' ? this.text.dialog.frozen() : undefined;
  });

  /** The page-data notice, when the size cap cut page data from the ticked box's dump. */
  protected readonly notice: Signal<string | null> = computed(() => {
    const truncated = this.includeData() ? (this.#dump()?.truncated ?? []) : [];
    if (truncated.includes('pageData')) {
      return this.text.dialog.dataLeftOut();
    }
    return truncated.includes('visibleRows') ? this.text.dialog.rowsLeftOut() : null;
  });

  /** Whether the provider's support team reads requests. */
  readonly #providerAccess: Signal<boolean> = computed(() => this.#launch.distribution()?.support.providerAccess === true);

  /** The warning: who will see the request, and what to leave out. */
  protected readonly warning: Signal<string> = computed(() => {
    const who = this.#providerAccess() ? 'provider' : 'admins';
    const what = this.boxChecked() ? 'WithData' : 'WithoutData';
    return this.#l10n.ɵtext(`tm.support.dialog.warning.${who}${what}`, { displayName: this.#l10n.displayName() })();
  });

  /** The screenshot's note: its failure, else the other-windows check for a window or a screen. */
  protected readonly note: Signal<string> = computed(() => {
    const error = this.shotError();
    if (error !== null) {
      return error === 'capture' ? this.text.dialog.captureFailed() : this.text.dialog.attachFailed();
    }
    const surface = this.shot()?.shot.surface;
    return surface === 'window' || surface === 'monitor' ? this.text.dialog.otherWindows() : '';
  });

  /** Sent's heading: the request's number. */
  protected readonly sentHeading: Signal<string> = computed(() =>
    // The number as the server gave it: a request number reads without grouping.
    this.#l10n.ɵtext('tm.support.dialog.sentNumber', { id: String(this.receipt()?.id ?? '') })(),
  );

  /** Who was alerted of the request sent. */
  protected readonly notified: Signal<string> = computed(() => {
    const admins = this.receipt()?.administratorsNotified === true;
    const provider = this.#providerAccess();
    const key = admins ? (provider ? 'notifiedBoth' : 'notifiedAdmins') : provider ? 'notifiedProvider' : 'notifiedNone';
    return this.#l10n.ɵtext(`tm.support.dialog.${key}`, { displayName: this.#l10n.displayName() })();
  });

  /** The reference that names the request sent, to quote to support. */
  protected readonly reference: Signal<string> = computed(() =>
    this.#l10n.ɵtext('tm.support.dialog.requestReference', {
      displayName: this.#l10n.displayName(),
      // Latin digits, as a reference is quoted.
      id: String(this.receipt()?.id ?? ''),
      tenant: String(this.#dump()?.session.tenantId ?? ''),
    })(),
  );

  /** Builds the dump for the box's state, guards dismissal while a submit is in flight, and focuses the message. */
  constructor() {
    // --- The dump for the box's state, rebuilt whenever that state changes ---
    effect(() => {
      const includeData = this.#wanted();
      this.snapshot();
      untracked(() => {
        // A send between the change and this effect may have started the build already.
        const build = this.#current?.includeData === includeData ? this.#current.dump : this.#build(includeData);
        build.then(
          (dump) => {
            // Only the latest build shows: an older one that lands late is dropped.
            if (this.#current?.dump === build) {
              this.#dump.set(dump);
            }
          },
          () => undefined,
        );
      });
    });

    // --- What a reload would lose: a message or a screenshot not sent yet ---
    this.#ref.unsaved = () => untracked(this.#phase) !== 'sent' && (untracked(this.messageText) !== '' || untracked(this.shot) !== null);

    // --- Escape and the X abort an upload in flight; a submit sent is awaited ---
    this.#ref.ɵsetCanDismiss(() => {
      if (untracked(this.submitting)) {
        return false;
      }
      this.#upload?.abort();
      return true;
    });

    // --- Focus starts in the message, once the form replaces the placeholder ---
    let focused = false;
    effect(() => {
      const message = this.messageArea();
      if (message !== undefined && !focused) {
        focused = true;
        afterNextRender(() => message.nativeElement.focus(), { injector: this.#injector });
      }
    });

    // --- Leaving aborts the upload and frees the preview ---
    inject(DestroyRef).onDestroy(() => {
      this.#closed = true;
      this.#upload?.abort();
      const held = untracked(this.shot);
      if (held !== null) {
        URL.revokeObjectURL(held.url);
      }
    });
  }

  /**
   * Ctrl+Enter (or Cmd+Enter) sends from anywhere in the form.
   *
   * @param event - The key press.
   */
  protected keydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      const state = untracked(this.state);
      if (state === 'compose' || state === 'failed') {
        event.preventDefault();
        void this.send();
      }
    }
  }

  /** View or Hide: the dump as it is sent. */
  protected toggleView(): void {
    this.viewing.update((viewing) => !viewing);
  }

  /** Download: the dump held for the box's state. */
  protected async downloadDump(): Promise<void> {
    tmDownloadSupportDump(await this.#held(), this.#injector);
  }

  /** Download instead: the dump held for the box's state, and the screenshot if there is one. */
  protected async downloadInstead(): Promise<void> {
    tmDownloadSupportDump(await this.#held(), this.#injector);
    this.downloadShot();
  }

  /** The screenshot's Download: `<slug>-screenshot-<stamp>.<ext>`. */
  protected downloadShot(): void {
    const held = untracked(this.shot);
    if (held === null) {
      return;
    }
    const slug = this.#injector.get(ɵTmClientMetadataStore).peek()?.distribution.slug || 'tellma';
    tmSaveBlob(this.#document, held.shot.blob, `${slug}-screenshot-${tmFileStamp(held.at)}.${extensionOf(held.shot)}`);
  }

  /**
   * Take screenshot, and Retake where the browser can capture: hides the
   * dialog and asks the browser, inside this click's gesture.
   */
  protected take(): void {
    if (untracked(this.locked) || untracked(this.capturing)) {
      return;
    }
    // --- Before any await: capturing, the dialog hidden, and the browser's prompt ---
    this.capturing.set(true);
    this.shotError.set(null);
    // The app's announcer, outside the dialog: the dialog's own region is about to be hidden.
    this.announcement.set('');
    void this.#announcer.announce(untracked(this.text.dialog.capturing), 'polite');
    this.#ref.ɵsetHidden(true);
    const taken = this.#capture.capture();
    void taken
      .then(
        (shot) => {
          if (shot === null || this.#closed) {
            // Declined, or the dialog went meanwhile: nothing to hold.
            return;
          }
          this.#hold(shot);
          this.announcement.set(untracked(this.text.dialog.taken));
        },
        () => {
          this.shotError.set('capture');
          this.announcement.set(untracked(this.text.dialog.captureFailed));
        },
      )
      .finally(() => {
        if (this.#closed) {
          // The dialog went meanwhile: nothing to show again, or to focus.
          return;
        }
        this.#ref.ɵsetHidden(false);
        this.capturing.set(false);
        this.#refocus();
      });
  }

  /** Attach image, and Retake where the browser cannot capture: the file picker. */
  protected attach(): void {
    if (!untracked(this.locked)) {
      this.fileInput()?.nativeElement.click();
    }
  }

  /**
   * Takes the file the user picked.
   *
   * @param event - The file input's change.
   */
  protected async attached(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared, so picking the same file again is a change.
    input.value = '';
    if (file === undefined) {
      return;
    }
    this.shotError.set(null);
    try {
      const shot = await this.#capture.fromFile(file);
      if (this.#closed) {
        // The dialog went while the file was read: nothing to hold.
        return;
      }
      this.#hold(shot);
      this.announcement.set(untracked(this.text.dialog.taken));
    } catch {
      if (this.#closed) {
        return;
      }
      this.shotError.set('attach');
      this.announcement.set(untracked(this.text.dialog.attachFailed));
    }
    this.#refocus();
  }

  /** Remove: drops the screenshot. */
  protected remove(): void {
    this.#hold(null);
    this.shotError.set(null);
    this.announcement.set(untracked(this.text.dialog.removed));
    this.#refocus();
  }

  /** Cancel: aborts an upload in flight and closes. */
  protected cancel(): void {
    if (!untracked(this.submitting)) {
      this.#upload?.abort();
      this.#ref.close();
    }
  }

  /** Close, in Download only and once sent. */
  protected close(): void {
    this.#ref.close();
  }

  /**
   * Send, and Try again: uploads the screenshot unless it is staged, then
   * submits the request with the dump held for the box's state.
   */
  protected async send(): Promise<void> {
    const state = untracked(this.state);
    if (state !== 'compose' && state !== 'failed') {
      return;
    }
    this.#phase.set('sending');
    this.failure.set(null);
    const held = untracked(this.shot);
    const shot = held?.shot ?? null;
    let stage: 'upload' | 'submit' = 'upload';
    let pageData = false;
    try {
      const dump = await this.#held();
      pageData = dump.includesPageData;
      // --- Step 2: the screenshot, staged once ---
      if (shot !== null && this.#staged?.shot !== shot) {
        this.#staged = null;
        const upload = (this.#upload = new AbortController());
        this.uploading.set(true);
        this.progress.set(0);
        const staged = await this.#api.upload('support-screenshot', shot.blob, {
          fileName: `screenshot.${extensionOf(shot)}`,
          signal: upload.signal,
          onProgress: (fraction) => this.progress.set(Math.round(fraction * 100)),
        });
        this.#staged = { shot, id: staged.id };
      }
      // --- Step 3: the request, with the dump inline ---
      stage = 'submit';
      this.#upload = null;
      this.uploading.set(false);
      this.submitting.set(true);
      const message = untracked(this.messageText).trim();
      const receipt = await this.#api.write<TmSupportReceipt>('support-requests/submit', {
        message: message === '' ? null : message,
        uiVersion: dump.versions.ui,
        routeTemplate: dump.page.routeTemplate === '' ? null : dump.page.routeTemplate,
        pageUrl: dump.page.url,
        traceIds: ɵtmSupportTraceIds(dump, untracked(this.error)?.traceId),
        includesPageData: dump.includesPageData,
        dump,
        screenshotId: shot === null ? null : this.#staged!.id,
      });
      this.#telemetry.event('tm.support.sent', { screenshot: shot !== null, pageData });
      this.failure.set(null);
      this.receipt.set(receipt);
      this.#phase.set('sent');
      afterNextRender(() => this.closeButton()?.nativeElement.focus(), { injector: this.#injector });
    } catch (error) {
      if (this.#closed) {
        // Closed mid-send: the upload was aborted, and nothing is left to show.
        return;
      }
      if (stage === 'submit' && refusedScreenshot(error)) {
        // The staged screenshot is no longer attachable: a retry uploads it again.
        this.#staged = null;
      }
      const kind = error instanceof TmApiError ? error.kind : 'unknown';
      this.#telemetry.event('tm.support.send-failed', { screenshot: shot !== null, pageData, stage, kind });
      if (!(error instanceof TmApiError)) {
        this.#telemetry.error(error, { where: 'tm.support.send' });
      }
      this.failure.set(this.#failure(error, stage));
      this.#phase.set('failed');
    } finally {
      this.#upload = null;
      this.uploading.set(false);
      this.progress.set(null);
      this.submitting.set(false);
    }
  }

  /**
   * Builds the dump for a state of the box, as the latest.
   *
   * @param includeData - Whether it includes page data.
   * @returns The dump.
   */
  #build(includeData: boolean): Promise<TmSupportDump> {
    const dump = tmBuildSupportDump(untracked(this.snapshot), { includeData, injector: this.#injector });
    this.#current = { includeData, dump };
    dump.then(
      (built) => {
        if (includeData && built.truncated.includes('pageData')) {
          this.dropped.set(true);
        }
      },
      (error: unknown) => this.#telemetry.error(error, { where: 'tm.support.dump' }),
    );
    return dump;
  }

  /**
   * The latest dump for the box's state now, awaiting its build when one is
   * in flight, and building it when the state changed since.
   *
   * @returns The dump.
   */
  #held(): Promise<TmSupportDump> {
    const includeData = untracked(this.#wanted);
    return this.#current?.includeData === includeData ? this.#current.dump : this.#build(includeData);
  }

  /**
   * Holds a screenshot, or none, freeing the previous preview.
   *
   * @param shot - The screenshot, or `null` to drop it.
   */
  #hold(shot: TmScreenshot | null): void {
    const previous = untracked(this.shot);
    if (previous !== null) {
      URL.revokeObjectURL(previous.url);
    }
    this.shot.set(shot === null ? null : { shot, url: URL.createObjectURL(shot.blob), at: this.#now() });
  }

  /** Returns focus to the screenshot's first action once the slot has rendered, as the button pressed may be gone. */
  #refocus(): void {
    afterNextRender(
      () => {
        const active = this.#document.activeElement;
        if (active === null || active === this.#document.body || !this.#element.contains(active)) {
          this.#element.querySelector<HTMLButtonElement>('.tm-support-dialog__shot-actions button:not([disabled])')?.focus();
        }
      },
      { injector: this.#injector },
    );
  }

  /**
   * A failed send, as the alert words it: the problem's errors, else its
   * title and detail; a dropped connection in its own words.
   *
   * @param error - The failure.
   * @param stage - The step that failed.
   * @returns The alert's content.
   */
  #failure(error: unknown, stage: 'upload' | 'submit'): TmSendFailure {
    const api = error instanceof TmApiError ? error : null;
    const traceId = api?.traceId ?? '';
    if (api?.kind === 'offline') {
      // A submit whose answer never came may have gone through; anything else
      // (an upload, or a submit that never left) certainly did not. Both are
      // worded in the past, as the connection may be back by the time it reads.
      return stage === 'submit' && api.code === 'outcome-unknown'
        ? { heading: this.text.dialog.unconfirmed.title, lines: [this.text.dialog.unconfirmed.message], list: false, traceId }
        : { heading: this.text.dialog.failed, lines: [this.text.dialog.dropped], list: false, traceId };
    }
    const problem = api?.problem ?? null;
    const errors = problem?.['errors'];
    if (Array.isArray(errors) && errors.length > 0) {
      const lines = (errors as readonly TmProblemError[]).map((item) => this.#serverText.error(item));
      return { heading: this.text.dialog.failed, lines, list: true, traceId };
    }
    if (problem === null) {
      return { heading: this.text.dialog.failed, lines: [], list: false, traceId };
    }
    const words = this.#serverText.problem(problem);
    const title = computed(() => words().title);
    const detail = computed(() => words().detail);
    // A commit the server could not tell: the request may have gone through, so its heading never says it was not sent.
    if (problem.code === 'commit-unknown') {
      return { heading: this.text.dialog.unconfirmed.title, lines: [detail], list: false, traceId };
    }
    return { heading: this.text.dialog.failed, lines: untracked(detail) === '' ? [title] : [title, detail], list: false, traceId };
  }
}
