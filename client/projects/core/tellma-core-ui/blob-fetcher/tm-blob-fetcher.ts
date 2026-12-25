// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, InjectionToken, Injector, isDevMode } from '@angular/core';

/** One fetched blob response, as {@link TmBlobFetcher} reports it. */
export interface TmBlobFetchResult {
  /** The HTTP status (`304` for a not-modified revalidation). */
  readonly status: number;
  /** The response body; `null` on `304`. */
  readonly blob: Blob | null;
  /** The response's `ETag` header, when present. */
  readonly etag: string | null;
}

/** Options of a {@link TmBlobFetcher} call. */
export interface TmBlobFetchOptions {
  /** Sends `If-None-Match` for a conditional (revalidation) request. */
  readonly ifNoneMatch?: string;
  /**
   * Aborts the request. A fetcher stops the request on abort and rejects
   * with `signal.reason`, at once if the signal is already aborted. A
   * fetcher that ignores it still works, without cancellation.
   */
  readonly signal?: AbortSignal;
}

/**
 * Fetches a binary resource. `tm-image` (and the blob cache behind it)
 * performs ALL its network access through this seam.
 */
export type TmBlobFetcher = (url: string, options?: TmBlobFetchOptions) => Promise<TmBlobFetchResult>;

/**
 * Loads the default fetcher over the app's `HttpClient`. In development a
 * failure (a chunk gone after a deploy, or a client whose providers throw)
 * is logged, because `tm-image` turns a rejected fetch into its error
 * placeholder silently.
 *
 * @param injector - The root injector, which holds the app's `HttpClient`.
 * @returns The fetcher.
 */
async function loadHttpFetcher(injector: Injector): Promise<TmBlobFetcher> {
  try {
    // A chunk of its own, for the apps that override this token: the bundler
    // cannot tell that the factory never runs. The chunk imports by name what
    // it uses of '@angular/common/http', so the rest of that module is
    // dropped. An import() of the module itself would keep all of it in the
    // eager bundle: @angular/platform-browser imports the module too, and the
    // bundler keeps every export of a module that the eager bundle reaches
    // and an import() names.
    const { ɵtmHttpBlobFetcher } = await import('./internal/tm-http-blob-fetcher');
    return ɵtmHttpBlobFetcher(injector);
  } catch (error) {
    if (isDevMode()) {
      console.error(
        "tm-image's default TM_BLOB_FETCHER could not load HttpClient, so every image shows its error placeholder; fix the app's HttpClient providers, or provide TM_BLOB_FETCHER.",
        error,
      );
    }
    throw error;
  }
}

/**
 * The blob-fetching seam of `tm-image`. The default implementation rides
 * `HttpClient`, so the app's interceptors apply — auth headers (and later
 * BFF cookies) reach image requests without any component knowledge — and
 * an abort unsubscribes, which cancels the request in flight. It loads
 * the code over `HttpClient` at its first fetch, so an app that provides its
 * own fetcher never ships it eagerly. `HttpClient` is provided at the root;
 * `provideHttpClient()` configures it, with the app's interceptors.
 * Provide a custom implementation to swap the transport wholesale; one over
 * `fetch` passes the signal straight through.
 */
export const TM_BLOB_FETCHER = new InjectionToken<TmBlobFetcher>('TM_BLOB_FETCHER', {
  providedIn: 'root',
  factory: (): TmBlobFetcher => {
    const injector = inject(Injector);
    return async (url, options) => {
      const signal = options?.signal;
      signal?.throwIfAborted();
      const fetchBlob = await loadHttpFetcher(injector);
      // An abort while the code loaded rejects with its reason, unsent.
      signal?.throwIfAborted();
      return fetchBlob(url, options);
    };
  },
});
