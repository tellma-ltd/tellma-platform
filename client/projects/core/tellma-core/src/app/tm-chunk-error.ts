// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// Whether an error is a module that failed to load (spec 0024 §4.4): the
// root's navigation failure and the route host both ask, and only such an
// error needs a new document to recover, since Chromium today keeps a module
// that failed to load as failed until its document goes.

/** What a module that failed to load throws, in each engine and bundler. */
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i;

/**
 * Whether an error is a module that failed to load, by its message.
 *
 * @param error - What was thrown or rejected.
 * @returns True for a chunk that did not load.
 */
export function tmIsChunkError(error: unknown): boolean {
  return CHUNK_ERROR.test(String((error as { message?: unknown } | null)?.message ?? error));
}
