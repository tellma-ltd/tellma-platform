// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Signal } from '@angular/core';
import type { TmLocalization, TmStringTree } from '@tellma/core';

// The support entry point's English strings (spec 0026 §8.4, §11, §12.2),
// merged under `tm.support` when the Diagnostics panel or the support
// dialog is first created. A language pack carries the same tree; the Arabic
// one is in @tellma/locale-ar. The support dialog's words follow the spec's
// own: its warning's four variants (with and without the provider's support
// team, the page-data box ticked or not) and its Sent text's four.

/** The support entry point's English strings, under `tm.support`; a language pack carries the same tree. */
export const TM_SUPPORT_STRINGS_EN = {
  header: {
    label: 'This app',
    ui: 'UI version',
    server: 'Server version',
    worker: 'Offline version',
    tenant: 'Tenant',
    tab: 'Tab',
    connection: 'Connection',
    leader: 'Leader',
    hub: 'Live updates',
  },
  value: {
    unknown: 'Unknown',
    none: 'None',
    online: 'Online',
    offline: 'Offline',
    thisTab: 'This tab',
    otherTab: 'Another tab',
  },
  hub: {
    connecting: 'Connecting',
    connected: 'Connected',
    reconnecting: 'Reconnecting',
    offline: 'Offline',
    disabled: 'Off',
  },
  requests: {
    label: 'Recent requests',
    slowFailed: 'Slow and failed only',
    time: 'Time',
    duration: 'Duration',
    outcome: 'Outcome',
    request: 'Request',
    reference: 'Reference',
    empty: 'No requests yet.',
    emptyFiltered: 'No slow or failed requests.',
    copied: 'Request copied.',
    copyFailed: "Couldn't copy the request.",
  },
  outcome: {
    pending: 'Pending',
    ok: 'OK',
    slow: 'Slow',
    cancelled: 'Cancelled',
    error: 'Failed',
  },
  seconds: '{value} s',
  copy: 'Copy diagnostics',
  download: 'Download diagnostic file',
  report: 'Report a problem',
  dialog: {
    message: 'What happened?',
    counter: '{count} / {max}',
    included: "What's included",
    diagnostics: 'Diagnostic information',
    view: 'View',
    hide: 'Hide',
    download: 'Download',
    json: 'Diagnostic information, as sent',
    screenshot: 'Screenshot',
    take: 'Take screenshot',
    attach: 'Attach image',
    attachHint: "Use your device's screenshot keys to capture the whole screen.",
    remove: 'Remove',
    retake: 'Retake',
    otherWindows: 'Check the screenshot. It may show other windows.',
    capturing: 'Taking a screenshot',
    taken: 'Screenshot added.',
    removed: 'Screenshot removed.',
    captureFailed: "Couldn't take a screenshot. You can attach one instead.",
    attachFailed: "Couldn't attach that image. Choose a PNG, JPEG or WebP image.",
    pageData: 'Include the data shown on the page',
    rowsLeftOut: "The rows shown on the page are too large to send, so they're left out.",
    dataLeftOut: "The data shown on the page is too large to send, so it's left out.",
    warning: {
      providerWithData:
        "Your administrators and the {displayName} support team will see what you send, including the data shown on the page and any screenshot. If the page shows something you may not share, untick “Include the data shown on the page” or don't send.",
      providerWithoutData:
        "Your administrators and the {displayName} support team will see what you send, including any screenshot. If the screenshot shows something you may not share, remove it or don't send.",
      adminsWithData:
        "Your administrators will see what you send, including the data shown on the page and any screenshot. If the page shows something you may not share, untick “Include the data shown on the page” or don't send.",
      adminsWithoutData:
        "Your administrators will see what you send, including any screenshot. If the screenshot shows something you may not share, remove it or don't send.",
    },
    downloadOnly: 'Download the diagnostic file and screenshot, then send them to your support contact.',
    offline: "You're offline.",
    readOnly: '{tenant} is read-only.',
    frozen: 'This tenant is under maintenance.',
    uploading: 'Uploading the screenshot',
    sentNumber: 'Your request number is {id}.',
    notifiedBoth: 'Your administrators and the {displayName} support team have been notified.',
    notifiedAdmins: 'Your administrators have been notified.',
    notifiedProvider: 'The {displayName} support team has been notified.',
    notifiedNone: 'Quote it when you talk to support.',
    request: 'Request',
    requestReference: '{displayName} support request {id}, tenant {tenant}',
    failed: "Couldn't send the request",
    unconfirmed: {
      title: "We couldn't confirm the request was sent",
      message: 'The connection dropped before the answer came, so it may have gone through.',
    },
    dropped: 'The connection dropped before the request was sent.',
    downloadInstead: 'Download instead',
    cancel: 'Cancel',
    send: 'Send',
    retry: 'Try again',
    close: 'Close',
  },
} as const satisfies TmStringTree;

/** The support tools' labels: the English strings' shape, each string a signal in the active language. */
export type TmSupportText = TmTextTree<typeof TM_SUPPORT_STRINGS_EN>;

/** A string tree with each string replaced by its signal. */
type TmTextTree<T> = { readonly [K in keyof T]: T[K] extends string ? Signal<string> : TmTextTree<T[K]> };

/**
 * Registers the support tools' strings, and gives each one as a signal in
 * the active language, without arguments.
 *
 * @param l10n - The localization service.
 * @returns The labels, shaped as the English strings.
 */
export function tmSupportText(l10n: TmLocalization): TmSupportText {
  l10n.ɵregisterStrings('support', TM_SUPPORT_STRINGS_EN);
  const of = (prefix: string, tree: object): object =>
    Object.fromEntries(
      Object.entries(tree).map(([key, value]) => [key, typeof value === 'string' ? l10n.ɵtext(`${prefix}.${key}`) : of(`${prefix}.${key}`, value as object)]),
    );
  return of('tm.support', TM_SUPPORT_STRINGS_EN) as TmSupportText;
}
