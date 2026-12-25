// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmImportAgain, tmReimport } from './tm-reimport';

// The import of an entry point that recovers from a failure. A browser keeps
// a failed module as failed, which these loaders act out by failing each
// time; the module they name in their source is a real one, so the second
// import is the browser's own. The Acme browser flow covers a real lost file.

/** What a browser throws for a module that failed to load. */
const LOST = new TypeError('Failed to fetch dynamically imported module');

/** The module the loaders name. */
type TmLoadOnceModule = typeof import('./tm-load-once');

describe('tmReimport', () => {
  it('answers with the plain import while it succeeds, and runs it once', async () => {
    const plain = await import('./tm-load-once');
    let calls = 0;
    const load = tmReimport(() => (calls++, import('./tm-load-once')), 'tmLoadOnce');
    const [first, second] = await Promise.all([load(), load()]);
    expect(first).toBe(plain);
    expect(second).toBe(plain);
    await load();
    expect(calls).toBe(1);
  });

  it("imports the loader's own file under another address once the browser keeps it as failed, as one module for every caller", async () => {
    const plain = await import('./tm-load-once');
    let calls = 0;
    const lost = true as boolean;
    const load = tmReimport(() => (calls++, lost ? Promise.reject<TmLoadOnceModule>(LOST) : import('./tm-load-once')), 'tmLoadOnce');
    const [first, second] = await Promise.all([load(), load()]);
    expect(first.tmLoadOnce).toBeTypeOf('function');
    // Another address is another module, which the calls share, now and later.
    expect(first).not.toBe(plain);
    expect(second).toBe(first);
    expect(await load()).toBe(first);
    expect(calls).toBe(1);
  });

  it('rejects with the failure when the file at the address is not the entry point, and tries again on the next call', async () => {
    let calls = 0;
    const lost = true as boolean;
    const load = tmReimport(
      () => (calls++, lost ? Promise.reject<TmLoadOnceModule>(LOST) : import('./tm-load-once')),
      'ɵgone' as 'tmLoadOnce',
    );
    await expect(load()).rejects.toBe(LOST);
    await expect(load()).rejects.toBe(LOST);
    expect(calls).toBe(2);
  });

  it('imports neither file of a loader that names two, since the other may be the lost one', async () => {
    const loader = (source: string): (() => Promise<unknown>) => Object.assign(() => Promise.reject(LOST), { toString: () => source });
    const file = URL.createObjectURL(new Blob(['export const FOUND = true;'], { type: 'text/javascript' }));
    expect(await tmImportAgain(loader(`() => import('${file}')`))).toMatchObject({ FOUND: true });
    expect(await tmImportAgain(loader(`() => Promise.all([import('${file}'), import('${file}')])`))).toBeUndefined();
    URL.revokeObjectURL(file);
  });

  it('rejects with the failure of a loader that names no address', async () => {
    await expect(tmReimport(() => Promise.reject<TmLoadOnceModule>(LOST), 'tmLoadOnce')()).rejects.toBe(LOST);
  });
});
