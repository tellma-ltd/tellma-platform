// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { untracked } from '@angular/core';
import type { TmBlobKindPolicy, TmLocalization } from '@tellma/core';

// Client blob-kind policies (spec 0029 §16): a file is checked against its
// kind's policy before it uploads, so a refusal is immediate and the upload
// never starts. The server stays the authority on type: a file the browser
// cannot type passes here and is judged there.

/** What a file check found: the file passes, or is too large, or is of a type the kind does not accept. */
export type TmBlobFileCheck = 'ok' | 'size' | 'type';

/**
 * Whether a content type matches one entry of a policy's `accept` list:
 * the same type, ignoring case, or any subtype of a `type/*` entry.
 *
 * @param type - The file's content type, such as `image/png`.
 * @param accept - The entry, such as `image/*`.
 * @returns Whether it matches.
 */
function accepts(type: string, accept: string): boolean {
  const entry = accept.trim().toLowerCase();
  return entry.endsWith('/*') ? type.startsWith(entry.slice(0, -1)) : type === entry;
}

/**
 * Checks a file against its blob kind's policy before it uploads: `size`
 * when it is larger than the policy allows, `type` when the browser types
 * it and the type is not among those the kind accepts, `ok` otherwise. A
 * file the browser cannot type passes, and the server judges it.
 *
 * @param policy - The blob kind's policy.
 * @param file - The file.
 * @returns The check's finding.
 *
 * @example
 * ```ts
 * if (tmCheckBlobFile(property.blob, file) === 'size') {
 *   // "This file is too large."
 * }
 * ```
 */
export function tmCheckBlobFile(policy: TmBlobKindPolicy, file: File): TmBlobFileCheck {
  if (file.size > policy.maxSize) {
    return 'size';
  }
  const type = file.type.toLowerCase();
  return type === '' || policy.accept.length === 0 || policy.accept.some((entry) => accepts(type, entry)) ? 'ok' : 'type';
}

/** The byte-size formats, by locale and unit, built once each. */
const BYTE_FORMATS = new Map<string, Intl.NumberFormat>();

/** The units a size is written in, each 1024 times the one before. */
const BYTE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

/**
 * A file's size as a person reads it, in the largest unit it fills:
 * `512 bytes`, `1.5 kB`, `10 MB`, with one fraction digit at most. The
 * units are binary (a kilobyte is 1024 bytes), as file pickers show them.
 * Internal: the file views and the editors' size limits share it.
 *
 * @param bytes - The size, in bytes; a `long` as its decimal text too.
 * @param locale - The locale to write it in.
 * @returns The text; empty when the size is not a number.
 */
export function ɵtmByteSize(bytes: number | string, locale: string): string {
  let size = Number(bytes);
  if (!Number.isFinite(size) || size < 0) {
    return '';
  }
  let unit = 0;
  while (size >= 1024 && unit < BYTE_UNITS.length - 1) {
    size /= 1024;
    unit++;
  }
  const key = `${locale}|${unit}`;
  let format = BYTE_FORMATS.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, { style: 'unit', unit: BYTE_UNITS[unit], unitDisplay: 'short', maximumFractionDigits: unit === 0 ? 0 : 1 });
    BYTE_FORMATS.set(key, format);
  }
  return format.format(size);
}

/**
 * What a control says of a file larger than its kind's policy allows, with
 * the limit, in the active language. Internal: every control that picks a
 * file says it in these words.
 *
 * @param localization - The app's localization.
 * @param maxSize - The policy's largest file, in bytes.
 * @returns The message; reading it tracks nothing.
 */
export function ɵtmFileTooLarge(localization: TmLocalization, maxSize: number): string {
  return untracked(() => localization.ɵtext('tm.value.fileTooLarge', { max: ɵtmByteSize(maxSize, localization.locale()) })());
}
