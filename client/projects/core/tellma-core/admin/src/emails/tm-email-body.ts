// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  input,
  type InputSignal,
  model,
  type ModelSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TmLocalization, TmTelemetry, TmUrls } from '@tellma/core';
import { TM_BLOB_FETCHER, type TmBlobFetcher } from '@tellma/core-ui/blob-fetcher';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmSpinner } from '@tellma/core-ui/spinner';

import { tmRegisterEmailStrings } from './tm-email-strings';

// The outgoing email page's body viewer (spec 0032 §10.2): the email's HTML
// in a sandboxed frame, or its plain text, and nothing remote ever loads.
//
// - Inline images. Each `cid:` reference with a matching attachment is
//   fetched through TM_BLOB_FETCHER and written into the HTML as a `data:`
//   URL; an image over 2 MiB, or a part that is not an image, stays
//   unresolved. The fetches abort when the viewer goes or its email changes.
//   The view shows busy while they run, for 5 seconds at most: then the
//   document is built with what resolved, and the rest stay unresolved.
// - The document. The HTML string is prefixed with a Content-Security-Policy
//   meta tag, which lets the frame load only `data:` images and fonts and
//   inline styles, whatever policy a `blob:` document inherits in a given
//   engine; a meta tag that turns DNS prefetching off; and
//   `<base target="_blank">`, so links open a new tab. The prefix goes after
//   the email's own doctype when the HTML opens with one, past the byte order
//   mark, white space, comments and bogus comments (an XML declaration is
//   one) the parser lets precede it, so the email keeps its rendering mode;
//   anywhere else, the tags would end the doctype's chance and the email
//   would render in quirks mode. The string is scanned the way the HTML
//   tokenizer reads those tokens, never parsed: `DOMParser` is a Trusted
//   Types sink.
// - The frame. The document becomes a UTF-8 `text/html` Blob whose object
//   URL is the frame's `src` (`srcdoc` is a Trusted Types sink; `src` is
//   not). The viewer sets `src` on the element itself: a `[src]` binding
//   needs the URL marked trusted through `DomSanitizer`, and Angular hands a
//   trusted resource URL through a Trusted Types policy of its own,
//   `angular#unsafe-bypass`, whose creation the app's `trusted-types`
//   allowlist refuses, with a violation report. The Blob's bytes are UTF-8
//   whatever the email declares, and an opaque-origin frame inherits no
//   encoding, so the type names the charset.
//   The frame is sandboxed with popups alone: no scripts, an opaque origin,
//   and links that open a new tab outside the sandbox. The URL is revoked
//   when it is replaced and when the viewer goes.
// - Navigation. A link the email aims at its own frame (`target="_self"`)
//   overrides the base, and does nothing: the app's Content-Security-Policy
//   refuses the navigation, so nothing remote is requested. The frame reports
//   each load, the refusal's too, and any load after the document's own means
//   it left the document, so the viewer shows the document again, replacing
//   the frame's history entry rather than adding one, so Back still leaves
//   the page. Loads are counted per frame element: the HTML / Text switch
//   makes a new one, whose first load is the document's own.
// - Geometry. The frame and the text share one fixed height, 480 px (320 px
//   below sm), and scroll inside; an HTML / Text control sits above when the
//   email has HTML, and the line on remote content always sits below. Until
//   the email lands, a placeholder holds the control's row and the frame's
//   height, and nothing is reported.

/** An attachment as the viewer reads it, to resolve an inline image. */
export interface ɵTmEmailAttachment {
  /** The part's Content-ID, with or without its angle brackets; `null` for an attachment shown in no body. */
  readonly contentId: string | null;
  /** The stored file's id; `null` when the file is gone. */
  readonly fileId: number | null;
}

/** The largest inline image resolved, in bytes: 2 MiB. */
export const ɵTM_EMAIL_INLINE_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

/** The blob kind of an email's attachments. */
const ATTACHMENT_KIND = 'email-attachment';

/**
 * The tags that prefix an email's HTML: the policy that lets the frame load
 * only `data:` images and fonts and inline styles, the switch that turns DNS
 * prefetching off, and the base that opens links in a new tab. Internal:
 * exported for the specs.
 */
export const ɵTM_EMAIL_DOCUMENT_PREFIX =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">` +
  `<meta http-equiv="x-dns-prefetch-control" content="off">` +
  `<base target="_blank">`;

/** How long the view waits for its inline images before it shows the document without those still to come, in milliseconds. Internal: exported for the specs. */
export const ɵTM_EMAIL_INLINE_IMAGE_WAIT_MS = 5_000;

/** The white space the parser passes over before a doctype: tab, line feed, form feed, carriage return and space. */
const WHITE_SPACE = /[\t\n\f\r ]/;

/** The type of the frame's document: HTML, its bytes UTF-8 whatever the email declares. */
const DOCUMENT_TYPE = 'text/html;charset=utf-8';

/** A `cid:` reference in an HTML string: the scheme, case-insensitive, and the id up to a quote, a space, a bracket or a parenthesis. */
const CID_REFERENCE = /\bcid:([^\s"'()<>]+)/gi;

/**
 * Where the prefix goes in an HTML string: just after the doctype it opens
 * with, past what the parser lets precede one without leaving its rendering
 * mode (a byte order mark, then white space, comments and bogus comments),
 * each ended where the HTML tokenizer ends it; at the start when anything
 * else comes first, or no doctype does.
 *
 * @param html - The email's HTML.
 * @returns The offset.
 */
function prefixAt(html: string): number {
  let at = html.startsWith('\uFEFF') ? 1 : 0;
  for (;;) {
    while (WHITE_SPACE.test(html.charAt(at))) {
      at += 1;
    }
    const head = html.slice(at, at + 9).toLowerCase();
    let end: number;
    if (head === '<!doctype') {
      // A doctype ends at its first ">", even inside a quoted identifier.
      end = html.indexOf('>', at);
      return end < 0 ? 0 : end + 1;
    }
    if (head.startsWith('<!--')) {
      // A comment ends at its first "-->", whose dashes may be the opener's own ("<!-->", "<!--->"),
      // or at its first "--!>" after the opener, whichever ends first.
      const close = html.indexOf('-->', at + 2);
      const bang = html.indexOf('--!>', at + 4);
      end = close < 0 ? (bang < 0 ? -1 : bang + 4) : bang < 0 ? close + 3 : Math.min(close + 3, bang + 4);
    } else if (head.startsWith('<?') || head.startsWith('<!')) {
      // A bogus comment, which "<?" opens, and "<!" that opens neither a doctype nor a comment: it ends at its first ">".
      end = html.indexOf('>', at + 2);
      end = end < 0 ? -1 : end + 1;
    } else {
      return 0;
    }
    // A comment the HTML never ends runs to its end, so no doctype follows.
    if (end < 0) {
      return 0;
    }
    at = end;
  }
}

/**
 * An email's frame document: its HTML behind the prefix's tags, which go
 * after the doctype the HTML opens with, past the comments and white space
 * before it, and first otherwise; the string is scanned, never parsed.
 * Internal: exported for the specs.
 *
 * @param html - The email's HTML.
 * @returns The document's text.
 */
export function ɵtmEmailDocument(html: string): string {
  const at = prefixAt(html);
  return html.slice(0, at) + ɵTM_EMAIL_DOCUMENT_PREFIX + html.slice(at);
}

/**
 * A Content-ID as a `cid:` URL's id compares with it: without its angle
 * brackets, percent-decoded, in lower case.
 *
 * @param id - The id, from a header or a URL.
 * @returns The comparable id.
 */
function contentIdKey(id: string): string {
  const bare = id.trim().replace(/^<(.*)>$/, '$1');
  let decoded = bare;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    // A malformed escape compares as written.
  }
  return decoded.toLowerCase();
}

/**
 * The inline images an HTML string references that an attachment holds:
 * each referenced Content-ID with the attachment's file, once. Internal:
 * exported for the specs.
 *
 * @param html - The email's HTML.
 * @param attachments - The email's attachments.
 * @returns The files to fetch, by the comparable Content-ID.
 */
export function ɵtmEmailInlineFiles(html: string, attachments: readonly ɵTmEmailAttachment[]): ReadonlyMap<string, number> {
  const files = new Map<string, number>();
  for (const attachment of attachments) {
    if (attachment.contentId !== null && attachment.contentId.trim() !== '' && attachment.fileId !== null) {
      files.set(contentIdKey(attachment.contentId), attachment.fileId);
    }
  }
  const referenced = new Map<string, number>();
  for (const [, id] of html.matchAll(CID_REFERENCE)) {
    const key = contentIdKey(id!);
    const fileId = files.get(key);
    if (fileId !== undefined) {
      referenced.set(key, fileId);
    }
  }
  return referenced;
}

/**
 * Writes the resolved inline images into an HTML string: each `cid:`
 * reference whose Content-ID resolved becomes its `data:` URL; any other
 * stays as it is, which the frame's policy keeps from loading. Internal:
 * exported for the specs.
 *
 * @param html - The email's HTML.
 * @param resolved - The `data:` URLs, by the comparable Content-ID.
 * @returns The HTML.
 */
export function ɵtmEmailResolveInline(html: string, resolved: ReadonlyMap<string, string>): string {
  return resolved.size === 0 ? html : html.replace(CID_REFERENCE, (reference, id: string) => resolved.get(contentIdKey(id)) ?? reference);
}

/**
 * Reads a blob as a `data:` URL.
 *
 * @param blob - The blob.
 * @returns The URL.
 */
function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('The inline image could not be read.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Fetches an email's inline images as `data:` URLs: each one an image no
 * larger than 2 MiB; one that fails, is too large or is not an image stays
 * out, and so does one still to come when the wait ends, whose fetch is
 * then aborted. Internal: exported for the specs.
 *
 * @param files - The files, by the comparable Content-ID.
 * @param fetchBlob - The blob fetcher.
 * @param urlOf - A file's URL.
 * @param signal - Aborts every fetch.
 * @param waitMs - How long to wait for them, in milliseconds.
 * @returns The `data:` URLs that resolved in time, by the comparable Content-ID.
 */
export async function ɵtmEmailFetchInline(
  files: ReadonlyMap<string, number>,
  fetchBlob: TmBlobFetcher,
  urlOf: (fileId: number) => string,
  signal: AbortSignal,
  waitMs: number,
): Promise<ReadonlyMap<string, string>> {
  const resolved = new Map<string, string>();
  // The wait ends when every fetch settles, when the wait runs out, or when the caller aborts, whichever comes first.
  const late = new AbortController();
  let finish: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => (finish = resolve));
  const timer = setTimeout(finish, waitMs);
  signal.addEventListener('abort', finish, { once: true });
  const fetched = Promise.all(
    [...files].map(async ([key, fileId]) => {
      try {
        const { status, blob } = await fetchBlob(urlOf(fileId), { signal: AbortSignal.any([signal, late.signal]) });
        if (status === 200 && blob !== null && blob.size <= ɵTM_EMAIL_INLINE_IMAGE_MAX_BYTES && blob.type.startsWith('image/')) {
          resolved.set(key, await dataUrlOf(blob));
        }
      } catch {
        // A failed or aborted fetch leaves the image unresolved; an abort's caller drops the whole result.
      }
    }),
  );
  await Promise.race([fetched, stopped]);
  clearTimeout(timer);
  signal.removeEventListener('abort', finish);
  // What is still fetching comes too late: it stops, and what resolved so far is the result.
  late.abort();
  return new Map(resolved);
}

/** The view the viewer shows. */
export type ɵTmEmailBodyMode = 'html' | 'text';

/**
 * The outgoing email page's body viewer: the email's HTML in a sandboxed
 * frame that loads nothing remote, or its plain text. Internal: the
 * outgoing email page's layout renders it.
 */
@Component({
  selector: 'tm-email-body',
  imports: [TmSegment, TmSegmented, TmSpinner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-email-body' },
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      grid-column: 1 / -1;
      min-inline-size: 0;
    }

    /* The frame and the text: one fixed height, scrolling inside. */
    .tm-email-body__view {
      box-sizing: border-box;
      inline-size: 100%;
      block-size: 480px;
      margin: 0;
      border: var(--border-width) solid var(--border-subtle);
      border-radius: var(--radius-md);
      background: var(--surface-card);
    }

    @media (width < 576px) {
      .tm-email-body__view {
        block-size: 320px;
      }
    }

    /* Email HTML is designed on white: the paper token, light in every theme. */
    .tm-email-body__frame {
      display: block;
      background: var(--surface-paper);
    }

    .tm-email-body__text {
      overflow: auto;
      padding: var(--space-3);
      font-family: var(--font-ui);
      font-size: var(--text-sm);
      line-height: var(--leading-ui);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    /* The document's place while its inline images resolve: a spinner in its middle. */
    .tm-email-body__busy {
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-secondary);
    }

    /* The control's row, held while the email lands. */
    .tm-email-body__control-space {
      block-size: var(--field-height-sm);
    }

    .tm-email-body__note {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }
  `,
  template: `
    @if (!ready()) {
      <!-- The control's row and the frame's place, until the email lands. -->
      <div class="tm-email-body__control-space" aria-hidden="true"></div>
      <div class="tm-email-body__view tm-email-body__frame" data-tm-email-pending></div>
    } @else {
      @if (hasHtml()) {
        <!-- HTML or Text, when the email has both. -->
        <tm-segmented [ariaLabel]="words.format()" [value]="shown()" (valueChange)="choose($event)" size="sm">
          <tm-segment value="html" [label]="words.html()" />
          <tm-segment value="text" [label]="words.text()" />
        </tm-segmented>
      }
      @if (shown() === 'html') {
        @if (frameUrl() !== null) {
          <!-- The document from its object URL, sandboxed: no scripts, an opaque origin, links in a new tab. -->
          <iframe
            class="tm-email-body__view tm-email-body__frame"
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerpolicy="no-referrer"
            [title]="words.frame()"
            (load)="loaded($event)"
            #frame
          ></iframe>
        } @else {
          <!-- The document's place, busy while its inline images resolve. -->
          <div class="tm-email-body__view tm-email-body__frame tm-email-body__busy" data-tm-email-pending aria-busy="true">
            <tm-spinner />
          </div>
        }
      } @else {
        <!-- The plain text, wrapping, in its own direction. -->
        <pre class="tm-email-body__view tm-email-body__text" dir="auto">{{ text() }}</pre>
      }
    }
    <p class="tm-email-body__note">{{ words.remote() }}</p>
  `,
})
export class ɵTmEmailBody {
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);
  readonly #fetchBlob = inject(TM_BLOB_FETCHER);
  readonly #telemetry = inject(TmTelemetry);

  /** Whether the email has landed; until then a placeholder holds the view's place, and nothing is built or reported. */
  readonly ready: InputSignal<boolean> = input(true);

  /** The email's HTML body; `null` for a plain-text email. */
  readonly html: InputSignal<string | null> = input<string | null>(null);

  /** The email's plain-text body. */
  readonly text: InputSignal<string> = input('');

  /** The email's attachments, whose Content-IDs resolve the HTML's inline images. */
  readonly attachments: InputSignal<readonly ɵTmEmailAttachment[]> = input<readonly ɵTmEmailAttachment[]>([]);

  /** The view: the HTML, the default when the email has it, or the text. */
  readonly mode: ModelSignal<ɵTmEmailBodyMode> = model<ɵTmEmailBodyMode>('html');

  /** The viewer's words. */
  protected readonly words = {
    format: this.#l10n.ɵtext('tm.admin.emails.format'),
    html: this.#l10n.ɵtext('tm.admin.emails.html'),
    text: this.#l10n.ɵtext('tm.admin.emails.text'),
    frame: this.#l10n.ɵtext('tm.admin.emails.frame'),
    remote: this.#l10n.ɵtext('tm.admin.emails.remote'),
  };

  /** Whether the email has an HTML body. */
  protected readonly hasHtml = computed(() => (this.html() ?? '') !== '');

  /** The view shown: the text whenever the email has no HTML. */
  protected readonly shown = computed<ɵTmEmailBodyMode>(() => (this.hasHtml() ? this.mode() : 'text'));

  /** The inline images to fetch, kept while a re-read holds the same ones, so the frame does not reload. */
  readonly #inline = computed(() => ɵtmEmailInlineFiles(this.html() ?? '', this.attachments()), {
    equal: (a, b) => a.size === b.size && [...a].every(([key, fileId]) => b.get(key) === fileId),
  });

  /** The frame's object URL, once the document is built; `null` before and for a plain-text email. */
  protected readonly frameUrl = signal<string | null>(null);

  /** The frame element, while the HTML view shows the document. */
  private readonly frameRef = viewChild<ElementRef<HTMLIFrameElement>>('frame');

  /** The object URL the frame shows, revoked when it is replaced and when the viewer goes. */
  #objectUrl: string | null = null;

  /** The frame element whose loads are counted: the HTML / Text switch makes a new one. */
  #frame: HTMLIFrameElement | null = null;

  /** The loads the counted frame reported of the current object URL: the document's own, then any navigation away from it. */
  #loads = 0;

  /** The resolved inline images of the shown document, which the telemetry counts. */
  #inlineImages = 0;

  /** Whether the first view shown was reported. */
  #reported = false;

  /** Builds the frame's document whenever the HTML or its inline images change, aborting what the last build still fetched, and points the frame at it. */
  constructor() {
    tmRegisterEmailStrings(this.#l10n);
    effect((onCleanup) => {
      // Before the email lands, nothing is built, and its first view is still to report.
      if (!this.ready()) {
        untracked(() => {
          this.#show(null, 0);
          this.#reported = false;
        });
        return;
      }
      const html = this.html() ?? '';
      const files = this.#inline();
      if (html === '') {
        untracked(() => {
          this.#show(null, 0);
          // A plain-text email's first view is its text.
          if (!this.#reported) {
            this.#report('text');
          }
        });
        return;
      }
      const abort = new AbortController();
      onCleanup(() => abort.abort());
      const urlOf = (fileId: number): string => this.#urls.blob(ATTACHMENT_KIND, fileId);
      void ɵtmEmailFetchInline(files, this.#fetchBlob, urlOf, abort.signal, ɵTM_EMAIL_INLINE_IMAGE_WAIT_MS).then((resolved) => {
        if (!abort.signal.aborted) {
          this.#show(ɵtmEmailDocument(ɵtmEmailResolveInline(html, resolved)), resolved.size);
        }
      });
    });
    // Points the frame at the document's object URL once it renders, and again when the document changes. A `[src]`
    // binding would go through Angular's own Trusted Types policy, which the app's allowlist refuses; `src` itself is
    // not a Trusted Types sink. Only a changed URL is set, since setting the same one would reload the frame.
    afterRenderEffect({
      write: () => {
        const frame = this.frameRef()?.nativeElement;
        const url = this.frameUrl();
        if (frame !== undefined && url !== null && frame.getAttribute('src') !== url) {
          frame.src = url;
        }
      },
    });
    inject(DestroyRef).onDestroy(() => this.#revoke());
  }

  /**
   * Shows the view the user picked.
   *
   * @param mode - The view.
   */
  protected choose(mode: ɵTmEmailBodyMode | null): void {
    if (mode !== null && mode !== this.mode()) {
      this.mode.set(mode);
      this.#report(mode);
    }
  }

  /**
   * Counts a load of the frame, and shows the document again when the frame
   * left it: a link aimed at the frame itself, or any other navigation,
   * would otherwise show a remote page in its place.
   *
   * @param event - The frame's load.
   */
  protected loaded(event: Event): void {
    const frame = event.target as HTMLIFrameElement;
    // A load before the frame's URL is set (the initial empty document some engines report) is not the document's.
    if (this.#objectUrl === null || frame.getAttribute('src') !== this.#objectUrl) {
      return;
    }
    // A new frame element, made by the view switch, starts the count: its first load is the document's own.
    if (frame !== this.#frame) {
      this.#frame = frame;
      this.#loads = 0;
    }
    this.#loads += 1;
    if (this.#loads > 1) {
      // The same object URL, replacing the frame's history entry: a new `src` would add one, which Back would then
      // go to instead of leaving the page. The load this causes is the document's own again.
      this.#loads = 0;
      frame.contentWindow?.location.replace(this.#objectUrl);
    }
  }

  /**
   * Shows a document in the frame, revoking the one it replaces.
   *
   * @param document - The document's text, or `null` for none.
   * @param inlineImages - How many inline images it resolved.
   */
  #show(document: string | null, inlineImages: number): void {
    this.#revoke();
    this.#loads = 0;
    this.#inlineImages = inlineImages;
    if (document === null) {
      this.frameUrl.set(null);
      return;
    }
    this.#objectUrl = URL.createObjectURL(new Blob([document], { type: DOCUMENT_TYPE }));
    // The URL is an object URL of a document the viewer built, shown in a sandboxed frame.
    this.frameUrl.set(this.#objectUrl);
    // The first view of an email with HTML is its document, once built.
    if (!this.#reported && this.shown() === 'html') {
      this.#report('html');
    }
  }

  /** Revokes the object URL the frame shows, if any. */
  #revoke(): void {
    if (this.#objectUrl !== null) {
      URL.revokeObjectURL(this.#objectUrl);
      this.#objectUrl = null;
    }
  }

  /**
   * Reports a view shown.
   *
   * @param mode - The view.
   */
  #report(mode: ɵTmEmailBodyMode): void {
    this.#reported = true;
    const count = this.#inlineImages;
    this.#telemetry.event('tm.admin.email.body', { mode, inlineImages: count === 0 ? '0' : count === 1 ? '1' : '2+' });
  }
}
