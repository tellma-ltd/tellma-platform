// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The one loader of the grid's lazy files: the editing code, the deferred
// parts and the recovery. A browser keeps a module's failure for the life of
// its document and answers a repeated import() from it, without a request,
// so a plain import() that failed once can never succeed there.

/** The loads made under a new address in this document, so that no two share one. */
let asked = 0;

/**
 * A loader of a lazy file that can recover from a failure: the load after a
 * failed one asks for the file the browser named, under a new address, whose
 * query the server ignores. Every caller shares the load in flight and the
 * one that succeeded, so the file is evaluated once. Where the browser named
 * no file (WebKit), or named one the lazy file depends on, only a new
 * document can load it, and each load fails as the first did.
 *
 * @param load - The import of the file.
 * @param part - An export of the file, which tells it from another the browser named.
 * @returns The loader.
 */
export function ɵtmReloading<M>(load: () => Promise<M>, part: keyof M & string): () => Promise<M> {
  let loaded: Promise<M> | null = null;
  let failed: string | undefined;
  return () =>
    (loaded ??= (
      failed ? (import(/* @vite-ignore */ `${failed}?retry=${++asked}`) as Promise<M>) : load()
    )
      .then((module) => {
        if (!module[part]) {
          throw new Error(`tm-grid: no ${part}`);
        }
        return module;
      })
      .catch((error: unknown) => {
        loaded = null;
        failed = /http[^\s?]+js/.exec(String(error))?.[0];
        throw error;
      }));
}
