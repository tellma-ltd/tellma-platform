// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { BrowserContext, FrameLocator, Locator, Page } from '@playwright/test';

// The outgoing email page's routed email, which the email flows share (spec
// 0032 §10, §13, §14). No sample email carries an HTML body with an inline
// image and remote content, so the flows answer the email's read
// themselves: a held answer the flow releases, which every read gets, of an
// email whose body sets each trap the viewer must defuse (an Arabic line
// with no declared charset, a `cid:` image, a `data:` font face, a remote
// image and style sheet, a script, a refresh to a remote page, a link with
// no target and a link aimed at the frame itself), with the inline image's
// file answered too.
// Every request to the remote host is counted and answered: an image with a
// real PNG, so a refused image is told from one that failed to decode, and
// anything else with a page of its own, so a load the viewer lets through
// shows up both in the count and in the frame.

/** The routed email's id, which no sample email has. */
export const EMAIL_ID = 990_001;

/** The routed email's inline image's stored file id. */
const LOGO_FILE_ID = 990_001;

/** The remote host the email's traps point at, which never resolves. */
export const REMOTE_HOST = 'remote.invalid';

/** A 1 × 1 PNG, the inline image's file. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** The Arabic line the email opens with, which reads right only when the frame decodes the body as UTF-8. */
export const EMAIL_GREETING = 'مرحبا بكم في أكمي';

/** The Latin line that follows it, in the email's own (left-to-right) direction. */
export const EMAIL_LATIN = 'Your invoice is attached.';

/** The data the email's script would post to the page, had it run. */
export const SCRIPT_RAN = 'acme-email-script-ran';

/** A small real font, the platform's own, which the email carries as a `data:` font. */
const FONT = readFileSync(
  fileURLToPath(
    new URL(
      '../../../../../client/projects/core/tellma-core-ui/fonts/noto-sans-mono-latin-400-normal.woff2',
      import.meta.url,
    ),
  ),
);

/** The family of the email's `data:` font, which its Latin line uses. */
export const EMAIL_FONT = 'acme-probe';

/** The email's HTML: a standards-mode document with no charset of its own, setting every trap. */
const EMAIL_HTML = [
  '<!DOCTYPE html><html><head>',
  `<meta http-equiv="refresh" content="0;url=https://${REMOTE_HOST}/refresh">`,
  `<link rel="stylesheet" href="https://${REMOTE_HOST}/sheet.css">`,
  `<script>parent.postMessage('${SCRIPT_RAN}', '*')</script>`,
  `<style>@font-face { font-family: ${EMAIL_FONT}; src: url(data:font/woff2;base64,${FONT.toString('base64')}); }`,
  `#latin { font-family: ${EMAIL_FONT}; }</style>`,
  '</head><body>',
  `<p id="greeting" dir="rtl">${EMAIL_GREETING}</p>`,
  `<p id="latin">${EMAIL_LATIN}</p>`,
  '<img id="inline" src="cid:logo@acme" alt="Acme">',
  `<img id="remote" src="https://${REMOTE_HOST}/pixel.png" alt="">`,
  `<a id="plain" href="https://${REMOTE_HOST}/plain">Open</a>`,
  `<a id="self" target="_self" href="https://${REMOTE_HOST}/self">Open here</a>`,
  '</body></html>',
].join('');

/** The email's HTML without its traps: its two lines and its inline image, which the app's policy admits too. */
const PLAIN_EMAIL_HTML = [
  '<!DOCTYPE html><html><head></head><body>',
  `<p id="greeting" dir="rtl">${EMAIL_GREETING}</p>`,
  `<p id="latin">${EMAIL_LATIN}</p>`,
  '<img id="inline" src="cid:logo@acme" alt="Acme">',
  '</body></html>',
].join('');

/**
 * The routed email, as `outgoing-emails/get` answers it: the wire leaves null members out.
 *
 * @param htmlBody - The email's HTML.
 * @returns The answer.
 */
function emailAnswer(htmlBody: string): object {
  return {
    entities: [
      {
        id: EMAIL_ID,
        state: 'Sent',
        audience: 'External',
        from: 'Acme <billing@acme.example>',
        to: 'buyer@example.com',
        subject: 'Your invoice',
        textBody: `${EMAIL_GREETING}\n${EMAIL_LATIN}`,
        htmlBody,
        attemptCount: 1,
        sentAt: '2026-12-09T08:00:00.000Z',
        providerMessageId: 'acme-e2e-1',
        deliveryStatus: 'Delivered',
        deliveryAt: '2026-12-09T08:01:00.000Z',
        deliveryRecipient: 'buyer@example.com',
        outgoingEmailAttachments: [
          { id: 1, outgoingEmailId: EMAIL_ID, contentId: 'logo@acme', fileId: LOGO_FILE_ID },
        ],
        createdAt: '2026-12-09T07:59:00.000Z',
        createdById: 1,
        modifiedAt: '2026-12-09T08:01:00.000Z',
        modifiedById: 1,
      },
    ],
    related: {
      'core.Blob': [
        {
          id: LOGO_FILE_ID,
          kind: 'email-attachment',
          contentType: 'image/png',
          fileName: 'logo.png',
          size: PNG.length,
        },
      ],
    },
    extras: { permissions: [] },
  };
}

/** The routed email's read, held until the flow lets it land. */
export interface HeldEmail {
  /** Lets every read held so far, and every later one, land. */
  release(): void;
  /** How many reads the page sent. */
  reads(): number;
}

/**
 * Answers tenant 1's `outgoing-emails/get` with the routed email, holding
 * each answer until the flow releases it, and the inline image's file with
 * the PNG. Install it before the page opens the email.
 *
 * @param context - The context whose page reads the email.
 * @param traps - Whether the email's HTML sets its traps; without them it holds its two lines
 *   and its inline image alone.
 * @returns The held read.
 */
export async function routeEmail(context: BrowserContext, traps = true): Promise<HeldEmail> {
  const answer = emailAnswer(traps ? EMAIL_HTML : PLAIN_EMAIL_HTML);
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  await context.route(
    (url) => url.pathname === '/1/api/web/outgoing-emails/get',
    async (route) => {
      if (route.request().method() !== 'POST') {
        return route.fallback();
      }
      reads += 1;
      await released;
      return route.fulfill({ json: answer });
    },
  );
  await context.route(
    (url) => url.pathname.endsWith(`/blobs/email-attachment/${String(LOGO_FILE_ID)}`),
    (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }),
  );
  return { release: () => release(), reads: () => reads };
}

/**
 * Counts every request to the remote host, answering an image with the PNG,
 * so an image the viewer lets through decodes, and anything else with a
 * page of its own, so a navigation the viewer lets through shows that page.
 *
 * @param context - The context.
 * @returns The URLs requested so far, oldest first.
 */
export async function countRemote(context: BrowserContext): Promise<() => readonly string[]> {
  const hits: string[] = [];
  await context.route(
    (url) => url.hostname === REMOTE_HOST,
    (route) => {
      hits.push(route.request().url());
      if (new URL(route.request().url()).pathname.endsWith('.png')) {
        return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
      }
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<p id="remote-page">A remote page</p>',
      });
    },
  );
  return () => [...hits];
}

/**
 * Collects, in every document the page opens from now on, the messages its
 * window receives, which a script in the email's frame would post.
 *
 * @param page - The page.
 */
export async function listenForMessages(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // The top document only: the email's frame, if a script ran there at all, is what posts.
    if (window !== window.top) {
      return;
    }
    const heard: string[] = [];
    (window as { acmeEmailMessages?: string[] }).acmeEmailMessages = heard;
    window.addEventListener('message', (event) => heard.push(String(event.data)));
  });
}

/**
 * The messages the page's window received since {@link listenForMessages}.
 *
 * @param page - The page.
 * @returns The messages' data.
 */
export function messages(page: Page): Promise<readonly string[]> {
  return page.evaluate(
    () => (window as { acmeEmailMessages?: string[] }).acmeEmailMessages ?? ['(not listening)'],
  );
}

/**
 * The email body's frame element.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function emailFrame(page: Page): Locator {
  return page.locator('tm-email-body iframe');
}

/**
 * The document inside the email body's frame.
 *
 * @param page - The page.
 * @returns Its frame locator.
 */
export function emailDocument(page: Page): FrameLocator {
  return emailFrame(page).contentFrame();
}
