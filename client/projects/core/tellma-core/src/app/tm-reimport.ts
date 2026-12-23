// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmLoadOnce } from './tm-load-once';

// A browser keeps a module that failed to load as failed for the life of its
// document, by its address, so importing it again answers at once with no
// request. The same file under another address is another module to the
// browser, so a retry adds a fragment, which no request carries: the server,
// the HTTP cache and the service worker all see the file's own address. What
// that cannot recover is a lost file the module itself imports: the module
// names it by its one address, which has failed, so only a new document helps.

/** The address in a loader's source, which the app's build wrote: `() => import('./chunk-ABC.js')`. */
const ADDRESS = /import\((["'`])(.+?)\1/;

/**
 * Wraps the import of an entry point so that a later call can recover it:
 * when the browser answers that the module failed, the call imports the file
 * again under an address it has not failed at. Calls share an attempt and,
 * once one succeeds, its module, so the module runs once.
 *
 * @param load - The import and nothing else, whose address is read from its source.
 * @param name - A name the entry point exports, which tells its module from any other.
 * @returns The shared load, which rejects while the module cannot be recovered.
 */
export function tmReimport<T extends object>(load: () => Promise<T>, name: string & keyof T): () => Promise<T> {
  let tries = 0;
  return tmLoadOnce(() =>
    // The plain import first: should a browser fetch a failed module again, it stays the one module.
    load().catch(async (error: unknown) => {
      const address = ADDRESS.exec(String(load))?.[2];
      // Resolved against this file, which the app's build puts beside the entry point's.
      const loaded = address && ((await import(/* @vite-ignore */ `${address}#${++tries}`)) as T);
      if (loaded && name in loaded) {
        return loaded;
      }
      throw error;
    }),
  );
}
