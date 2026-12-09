// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization, TmStringTree } from '@tellma/core';

// The English strings of the outgoing email page's layout and its body
// viewer (spec 0032 §10), under `tm.admin.emails`, beside the attention
// filter's label, which the primary carries for the search page. The
// layout's chunk registers them, so the admin entry point, which every
// admin page loads, carries none of them. A language's table that holds a
// key wins over them.

/** The outgoing email page's strings, under `tm.admin.emails`. */
export const TM_EMAIL_STRINGS_EN = {
  // The cards' titles.
  message: 'Message',
  delivery: 'Delivery',
  body: 'Body',
  attachments: 'Attachments',
  // The record the email is about, a field of the Message card.
  regarding: 'Regarding',
  // The body viewer: the segmented control's name and its two choices, the frame's name, and the line below it.
  format: 'Body format',
  html: 'HTML',
  text: 'Text',
  frame: 'Email body',
  remote: "Remote images and links to them aren't loaded.",
} as const satisfies TmStringTree;

/**
 * Registers the outgoing email page's English strings, once: the scope's
 * dotted name places them beside the other `tm.admin` keys, the attention
 * filter's included, which a flat merge leaves in place.
 *
 * @param l10n - The localization service.
 */
export function tmRegisterEmailStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin.emails', TM_EMAIL_STRINGS_EN);
}
