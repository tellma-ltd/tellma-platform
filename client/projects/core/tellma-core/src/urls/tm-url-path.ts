// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The path of an app URL or an API route: what is left without its query and
 * fragment.
 *
 * @param url - The URL, such as `/17/centers?x=1#top`.
 * @returns The path, such as `/17/centers`.
 */
export function tmUrlPath(url: string): string {
  return url.split(/[?#]/, 1)[0]!;
}
