// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import type { Injector } from '@angular/core';
import { Subscription } from 'rxjs';

import type { TmBlobFetcher, TmBlobFetchResult } from '../tm-blob-fetcher';

/**
 * The default blob fetcher, over the app's `HttpClient`: an abort
 * unsubscribes, which cancels the request in flight. A chunk of its own,
 * the only code of the library that reaches `@angular/common/http`.
 *
 * @param injector - The root injector, which holds the app's `HttpClient`.
 * @returns The fetcher.
 * @internal Loaded by the default of `TM_BLOB_FETCHER`; never use directly.
 */
export function ɵtmHttpBlobFetcher(injector: Injector): TmBlobFetcher {
  const client = injector.get(HttpClient);
  return (url, options) => {
    const signal = options?.signal;
    return new Promise<TmBlobFetchResult>((resolve, reject) => {
      let headers = new HttpHeaders();
      if (options?.ifNoneMatch !== undefined) {
        headers = headers.set('If-None-Match', options.ifNoneMatch);
      }
      // Holds the request; unsubscribing it cancels the request, even one
      // added after the abort (a closed subscription tears down at once).
      const subscription = new Subscription();
      // The abort reason is the rejection.
      const onAbort = (): void => {
        subscription.unsubscribe();
        reject(signal?.reason);
      };
      // Detaches the abort listener once the request has settled.
      const settle = (): void => signal?.removeEventListener('abort', onAbort);
      // Listening first: an interceptor may settle the request synchronously.
      signal?.addEventListener('abort', onAbort, { once: true });
      subscription.add(
        client.get(url, { observe: 'response', responseType: 'blob', headers }).subscribe({
          next: (response) => {
            settle();
            resolve({
              status: response.status,
              blob: response.body,
              etag: response.headers.get('ETag'),
            });
          },
          error: (error: unknown) => {
            settle();
            // A not-modified revalidation surfaces as an HTTP error.
            if (error instanceof HttpErrorResponse && error.status === 304) {
              resolve({ status: 304, blob: null, etag: error.headers.get('ETag') });
            } else {
              reject(error);
            }
          },
        }),
      );
    });
  };
}
