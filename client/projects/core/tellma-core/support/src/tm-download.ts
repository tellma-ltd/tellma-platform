// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The support tools' downloads (spec 0026 §10.4, §11.2): a file saved
// through a temporary `<a download>` over an object URL that is revoked once
// any browser has started the download, and the files' local timestamps.

/** How long a file's object URL outlives the click, in milliseconds: long enough for any browser to start the download. */
const REVOKE_MS = 40_000;

/**
 * Saves a blob as a file, through a temporary `<a download>`.
 *
 * @param document - The document the link is added to.
 * @param blob - The file's content.
 * @param fileName - The file's name.
 */
export function tmSaveBlob(document: Document, blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS);
}

/**
 * An instant as a file name's stamp: the device's local date and time with
 * Latin digits, such as `20261020-140312`.
 *
 * @param at - The instant, in epoch milliseconds.
 * @returns The stamp.
 */
export function tmFileStamp(at: number): string {
  const date = new Date(at);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}
