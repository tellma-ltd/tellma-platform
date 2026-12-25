// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// Reading base64url text, which both the profile cookie's value and the URL's
// `#d=` payload are. Plain code with no Angular import: the boot script
// bundles it too, and its size counts.

/**
 * Decodes base64url text, optionally padded with up to two `=`, into the
 * string its UTF-8 bytes hold.
 *
 * @param text - The base64url text.
 * @returns The string, or `null` when the text is not base64url or its bytes are not UTF-8.
 */
export function tmDecodeBase64Url(text: string): string | null {
  try {
    // `atob` checks the rest: padding is optional, but when present it must
    // complete the last group, and a lone character in the last group fails.
    // `fatal` refuses an invalid UTF-8 sequence instead of replacing it.
    // The pattern stands here, and not in a constant, for the boot script's size.
    if (/^[\w-]*={0,2}$/.test(text)) {
      const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
      return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
    }
  } catch {
    // Not base64, or not UTF-8.
  }
  return null;
}
