// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LocationStrategy } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DOCUMENT, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { TmApi, type TmId, type TmJson, type TmJsonObject, TmLocalization, TmUrls } from '@tellma/core';
import { injectTmDetails, TmDetailsKit } from '@tellma/core/details';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmButton } from '@tellma/core-ui/button';
import { TmReference } from '@tellma/core-ui/copy';

import { tmSaveBlob } from './tm-download';
import { tmParseSupportDump, TmSupportDumpSummary, type TmSupportScreenshotFile } from './tm-support-dump-summary';
import { tmRegisterSupportRequestStrings } from './tm-support-request-strings';

// The support request details page's body (spec 0026 §12.5), in TmDetailsKit
// markup, view mode only (the stack has no save):
// - the header card: Number, Sent, From, Page (an in-app link to where the
//   request was sent from), the UI and server versions with a "Differs"
//   badge when they are not the same build, Includes page data and Expires;
// - the message card: the message in a `dir="auto"` paragraph, the trace
//   ids as reference chips, and the downloads of the stored diagnostic file
//   and of the screenshot;
// - the diagnostic file's summary (TmSupportDumpSummary).
// Versions, routes and trace ids sit in `dir="ltr"` isolates.

/** The blob kind of a support request's screenshot. */
const SCREENSHOT_KIND = 'support-screenshot';

/**
 * A string member of the record, else empty.
 *
 * @param record - The record, or `undefined` before it loads.
 * @param member - The member's wire name.
 * @returns The member's text, or an empty string.
 */
function textOf(record: TmJsonObject | undefined, member: string): string {
  const value = record?.[member];
  return typeof value === 'string' ? value : '';
}

/**
 * The support request details page's body: the request's fields, its
 * message, trace ids and downloads, and its diagnostic file's summary.
 * Internal: the support request layout creates it in the record's context.
 */
@Component({
  selector: 'tm-support-request-details-body',
  imports: [TmDetailsKit, TmBadge, TmButton, TmReference, TmSupportDumpSummary],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The request: who sent it, when, from where, and with which builds -->
    <tm-details-card>
      <tm-field path="Id" labelKey="tm.supportRequest.number" />
      <tm-field path="CreatedAt" labelKey="tm.supportRequest.sent" />
      <tm-field path="CreatedBy" labelKey="tm.supportRequest.from" />
      <tm-field path="RouteTemplate">
        <ng-template tmFieldView>
          @if (page(); as target) {
            @if (target.href !== null) {
              <a class="tm-support-request__page" dir="ltr" [attr.href]="target.href" (click)="openPage($event, target.url)">{{ target.text }}</a>
            } @else {
              <span class="tm-support-request__page" dir="ltr">{{ target.text }}</span>
            }
          }
        </ng-template>
      </tm-field>
      <tm-field path="UiVersion">
        <ng-template tmFieldView><span dir="ltr">{{ uiVersion() }}</span></ng-template>
      </tm-field>
      <tm-field path="ServerVersion">
        <ng-template tmFieldView>
          <span class="tm-support-request__version">
            <span dir="ltr">{{ serverVersion() }}</span>
            @if (differs()) {
              <tm-badge tone="warning">{{ differsLabel() }}</tm-badge>
            }
          </span>
        </ng-template>
      </tm-field>
      <tm-field path="IncludesPageData" />
      <tm-field path="ExpiresAt" />
    </tm-details-card>

    <!-- The message, the trace ids and the downloads -->
    <tm-details-card titleKey="Core_SupportRequest_Message" [columns]="1">
      @if (message() !== '') {
        <p class="tm-support-request__message" dir="auto">{{ message() }}</p>
      } @else {
        <p class="tm-support-request__none">{{ noMessage() }}</p>
      }
      @if (traceIds().length > 0) {
        <div class="tm-support-request__traces" role="group" [attr.aria-label]="traceIdsLabel()">
          <span class="tm-support-request__label">{{ traceIdsLabel() }}</span>
          @for (trace of traceIds(); track trace) {
            <tm-reference [value]="trace" />
          }
        </div>
      }
      <div class="tm-support-request__downloads">
        <button tmButton type="button" (click)="downloadDump()">{{ downloadDumpLabel() }}</button>
        @if (screenshot(); as shot) {
          <button tmButton type="button" [pending]="downloading()" (click)="downloadScreenshot(shot)">{{ downloadScreenshotLabel() }}</button>
        }
      </div>
      <!-- A download that failed says so; the line is reserved, so its arrival moves nothing -->
      <p class="tm-support-request__failed" role="status">{{ failed() ? downloadFailed() : '' }}</p>
    </tm-details-card>

    <!-- The diagnostic file, summarised -->
    <tm-details-card titleKey="tm.supportRequest.summary" [columns]="1">
      <tm-support-dump-summary [dumpJson]="dumpJson()" [screenshot]="screenshot()" />
    </tm-details-card>
  `,
  styles: `
    :host {
      display: contents;
    }

    .tm-support-request__page {
      overflow-wrap: anywhere;
    }

    .tm-support-request__version {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }

    /* The message keeps the sender's line breaks. */
    .tm-support-request__message {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    .tm-support-request__none,
    .tm-support-request__label {
      margin: 0;
      color: var(--text-secondary);
    }

    .tm-support-request__traces,
    .tm-support-request__downloads {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }

    .tm-support-request__downloads {
      margin-block-start: var(--space-2);
    }

    .tm-support-request__failed {
      margin: 0;
      min-block-size: 1lh;
      color: var(--error);
    }
  `,
})
export class TmSupportRequestDetailsBody {
  /** The record's context. */
  readonly #details = injectTmDetails<TmJsonObject>();

  /** The app's localization. */
  readonly #l10n = inject(TmLocalization);

  /** The API, which reads the screenshot for its download. */
  readonly #api = inject(TmApi);

  /** The tenant's URLs, which name the screenshot's blob. */
  readonly #urls = inject(TmUrls);

  /** The router, which the page link navigates with. */
  readonly #router = inject(Router);

  /** Writes an app URL as the address bar shows it. */
  readonly #location = inject(LocationStrategy);

  /** The document the downloads' links are added to. */
  readonly #document = inject(DOCUMENT);

  /** The request. */
  readonly #request = computed(() => this.#details.entity());

  // --- Labels ---

  /** "Differs". */
  protected readonly differsLabel = this.#l10n.ɵtext('tm.supportRequest.differs');

  /** "No message." */
  protected readonly noMessage = this.#l10n.ɵtext('tm.supportRequest.noMessage');

  /** The trace ids' label, Core's. */
  protected readonly traceIdsLabel = this.#l10n.ɵtext('Core_SupportRequest_TraceIds');

  /** "Download diagnostic file". */
  protected readonly downloadDumpLabel = this.#l10n.ɵtext('tm.supportRequest.downloadDump');

  /** "Download screenshot". */
  protected readonly downloadScreenshotLabel = this.#l10n.ɵtext('tm.supportRequest.downloadScreenshot');

  /** "Couldn't download the file." */
  protected readonly downloadFailed = this.#l10n.ɵtext('tm.supportRequest.downloadFailed');

  // --- The request's members ---

  /** The UI's build when the request was sent. */
  protected readonly uiVersion = computed(() => textOf(this.#request(), 'uiVersion'));

  /** The server's build when the request was sent. */
  protected readonly serverVersion = computed(() => textOf(this.#request(), 'serverVersion'));

  /** Whether the two builds differ: both known, and not the same text. */
  protected readonly differs = computed(() => {
    const ui = this.uiVersion();
    const server = this.serverVersion();
    return ui !== '' && server !== '' && ui !== server;
  });

  /** The sender's message, as sent. */
  protected readonly message = computed(() => textOf(this.#request(), 'message'));

  /** The trace ids, as the request stored them, comma-separated. */
  protected readonly traceIds = computed(() =>
    textOf(this.#request(), 'traceIds')
      .split(',')
      .map((trace) => trace.trim())
      .filter((trace) => trace !== ''),
  );

  /** The stored dump. */
  protected readonly dumpJson = computed<TmJson | undefined>(() => this.#request()?.['dumpJson']);

  /**
   * Where the request was sent from: the page's URL, linked when it is an
   * app path, else its route template as text; `null` without either.
   */
  protected readonly page = computed(() => {
    const url = textOf(this.#request(), 'pageUrl');
    const template = textOf(this.#request(), 'routeTemplate');
    // Only an app path links: a value the client sent is never followed off the app. The path is
    // rebuilt by the router, whose serializer escapes what a browser would read as a slash or
    // drop (a backslash, a tab, a line break), and the address it resolves to must still be this
    // app's origin.
    const internal = url.startsWith('/') && !url.startsWith('//') ? this.#router.serializeUrl(this.#router.parseUrl(url)) : '';
    const href = internal === '' ? '' : this.#location.prepareExternalUrl(internal);
    if (href !== '' && this.#sameOrigin(href)) {
      return { url: internal, text: url, href };
    }
    return template === '' && url === '' ? null : { url: '', text: template || url, href: null };
  });

  /** The screenshot's file, from the blob the read related; `null` without one. */
  protected readonly screenshot = computed<TmSupportScreenshotFile | null>(() => {
    const id = this.#request()?.['screenshotId'];
    if (typeof id !== 'number') {
      return null;
    }
    const blob = this.#details.related.get('core.Blob', id as TmId);
    const size = blob?.['size'];
    const variants = typeof blob?.['variants'] === 'string' ? blob['variants'].split(',').map((variant) => variant.trim()) : [];
    return {
      id,
      name: typeof blob?.['fileName'] === 'string' && blob['fileName'] !== '' ? blob['fileName'] : `screenshot-${id}.png`,
      type: typeof blob?.['contentType'] === 'string' ? blob['contentType'] : '',
      size: size === undefined || size === null || !Number.isFinite(Number(size)) ? null : Number(size),
      thumbnail: variants.includes('thumb'),
    };
  });

  // --- The downloads ---

  /** Whether the screenshot's download is reading the file. */
  protected readonly downloading = signal(false);

  /** Whether the last download failed. */
  protected readonly failed = signal(false);

  /** Creates the body, whose strings ship in its own chunk. */
  constructor() {
    tmRegisterSupportRequestStrings(this.#l10n);
  }

  /**
   * Whether an address resolves to this app's origin, from the document's base.
   *
   * @param href - The address.
   * @returns True when it stays on the app's origin.
   */
  #sameOrigin(href: string): boolean {
    try {
      return new URL(href, this.#document.baseURI).origin === this.#document.location.origin;
    } catch {
      return false;
    }
  }

  /**
   * The page link: a plain click navigates in the app; a modified click
   * opens the address, as the browser does.
   *
   * @param event - The click.
   * @param url - The app URL.
   */
  protected openPage(event: MouseEvent, url: string): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    void this.#router.navigateByUrl(url);
  }

  /**
   * Saves the stored diagnostic file as it was sent, named by the
   * distribution's slug and the request's number.
   */
  protected downloadDump(): void {
    const stored = untracked(this.dumpJson);
    const id = untracked(this.#details.id);
    const text = typeof stored === 'string' ? stored : JSON.stringify(stored ?? null, null, 2);
    const distribution = tmParseSupportDump(stored)?.['distribution'];
    const slug = typeof distribution === 'object' && distribution !== null && 'slug' in distribution && typeof distribution.slug === 'string' ? distribution.slug : '';
    this.failed.set(false);
    tmSaveBlob(this.#document, new Blob([text], { type: 'application/json' }), `${slug || 'tellma'}-support-request-${String(id)}.json`);
  }

  /**
   * Reads the screenshot through the blob GET and saves it under its stored
   * name; one read at a time.
   *
   * @param shot - The screenshot.
   */
  protected async downloadScreenshot(shot: TmSupportScreenshotFile): Promise<void> {
    if (untracked(this.downloading)) {
      return;
    }
    this.downloading.set(true);
    this.failed.set(false);
    try {
      const { blob } = await this.#api.fetchBlob(this.#urls.blob(SCREENSHOT_KIND, shot.id));
      if (blob === null) {
        throw new Error(`The screenshot ${shot.id} came back empty.`);
      }
      tmSaveBlob(this.#document, blob, shot.name);
    } catch {
      // Offline, gone, or refused: the line under the buttons says so; the page stays as it is.
      this.failed.set(true);
    } finally {
      this.downloading.set(false);
    }
  }
}
