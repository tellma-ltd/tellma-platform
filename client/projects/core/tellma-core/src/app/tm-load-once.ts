// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Wraps a load so that it runs at most once while it succeeds: every call
 * shares the first call's promise, and a failed load is tried again on the
 * next call.
 *
 * @param load - The load to share.
 * @returns The shared load.
 */
export function tmLoadOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    pending ??= load().catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}
