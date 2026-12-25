// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ɵTM_RENAME_RETRY_MS,
  ɵtmNavigationEnded,
  ɵtmReplaceFile,
  type ɵTmReplaceFileIo,
  tmCallsRoute,
  type TmDroppedMail,
  tmIsServerPath,
  tmMailIsFor,
  tmProblemResponse,
  tmSignInCode,
} from './tm-e2e-wire';

describe('the e2e helpers wire rules', () => {
  // --- Which requests are the server's ---
  it('treats the APIs, the BFF, the hub, blobs and MCP as the server, under a tenant or not', () => {
    for (const path of [
      '/api/distribution-info',
      '/bff/user',
      '/mcp',
      '/17/api/web/client/sync',
      '/1/hub',
      '/2/blobs/a/b',
      '/3/mcp',
    ]) {
      expect(tmIsServerPath(path), path).toBe(true);
    }
  });

  it('lets pages, static files, health probes and the identity engine pass', () => {
    for (const path of [
      '/',
      '/1',
      '/1/customers',
      '/tenants',
      '/main-ABC.js',
      '/ngsw.json',
      '/health/live',
      '/id/connect/token',
      '/01/api/x',
      '/api2/x',
    ]) {
      expect(tmIsServerPath(path), path).toBe(false);
    }
  });

  // --- Which route a request calls ---
  it('matches a route after /api/ under any tenant, without the query string', () => {
    expect(tmCallsRoute('/17/api/web/client/sync', 'web/client/sync')).toBe(true);
    expect(tmCallsRoute('/api/web/client/sync', 'web/client/sync')).toBe(true);
    expect(tmCallsRoute('/17/api/web/client/sync', 'web/client/sync/')).toBe(true);
    expect(tmCallsRoute('/17/api/web/client/sync/more', 'web/client/sync')).toBe(false);
    expect(tmCallsRoute('/17/hub/web/client/sync', 'web/client/sync')).toBe(false);
  });

  it('matches a whole path exactly when the route starts with a slash', () => {
    expect(tmCallsRoute('/bff/user', '/bff/user')).toBe(true);
    expect(tmCallsRoute('/bff/user/x', '/bff/user')).toBe(false);
    expect(tmCallsRoute('/1/api/bff/user', '/bff/user')).toBe(false);
  });

  // --- The faked problem ---
  it('answers a problem in the server shape, with its headers and extensions', () => {
    const response = tmProblemResponse({
      status: 403,
      code: 'forbidden',
      headers: { 'Tellma-Build': 'b2' },
      extensions: { reason: 'permission', permission: 'Customers.Read' },
    });

    expect(response.status).toBe(403);
    expect(response.headers).toEqual({
      'content-type': 'application/problem+json',
      'Tellma-Build': 'b2',
    });
    expect(JSON.parse(response.body)).toEqual({
      type: 'https://tellma.com/problems/forbidden',
      title: 'The request was refused.',
      status: 403,
      code: 'forbidden',
      errors: [],
      errorDetails: null,
      reason: 'permission',
      permission: 'Customers.Read',
    });
  });

  it('keeps a given title', () => {
    expect(
      JSON.parse(tmProblemResponse({ status: 404, code: 'not-found', title: 'Gone' }).body).title,
    ).toBe('Gone');
  });

  // --- Sign-in codes in dropped mail ---
  it('reads the eight-digit sign-in code from a message, and nothing else', () => {
    expect(tmSignInCode('Your sign-in code is 01234567. It expires in 10 minutes.')).toBe(
      '01234567',
    );
    expect(tmSignInCode('Call 123456789 or 1234567.')).toBeNull();
    expect(tmSignInCode('No code here.')).toBeNull();
  });

  it('matches a primary recipient without regard to case', () => {
    const mail: TmDroppedMail = {
      version: 1,
      sentAt: '2026-11-23T10:00:00Z',
      channel: 'live',
      audience: 'internal',
      to: [{ address: 'Admin@Localhost', displayName: null }],
      cc: [{ address: 'sales@localhost', displayName: null }],
      bcc: [],
      subject: 'Your sign-in code',
      textBody: '12345678',
      htmlBody: null,
    };

    expect(tmMailIsFor(mail, 'admin@localhost')).toBe(true);
    expect(tmMailIsFor(mail, 'sales@localhost')).toBe(false);
  });

  // --- A read of a page that a navigation ended ---
  it('tells a read a navigation ended from any other failure', () => {
    // Playwright's words, as a page's evaluation throws them in each engine.
    expect(
      ɵtmNavigationEnded(
        new Error(
          'page.evaluate: Execution context was destroyed, most likely because of a navigation',
        ),
      ),
    ).toBe(true);
    expect(
      ɵtmNavigationEnded(
        new Error('Execution context was destroyed, most likely because of a navigation.'),
      ),
    ).toBe(true);
    // A closed page, a detached frame, a script's own error and anything not an Error end a poll.
    expect(
      ɵtmNavigationEnded(
        new Error('page.evaluate: Target page, context or browser has been closed'),
      ),
    ).toBe(false);
    expect(ɵtmNavigationEnded(new Error('page.evaluate: Frame was detached'))).toBe(false);
    expect(ɵtmNavigationEnded(new Error('page.evaluate: TypeError: boot is undefined'))).toBe(
      false,
    );
    expect(ɵtmNavigationEnded('Execution context was destroyed')).toBe(false);
    expect(ɵtmNavigationEnded(null)).toBe(false);
  });

  // --- A kept sign-in renamed into place ---
  describe('the rename of a kept sign-in', () => {
    /** A fake file system on a clock of its own, whose renames fail with the given codes first. */
    function fakeIo(platform: string, failures: readonly string[]) {
      const pending = [...failures];
      let time = 0;
      const calls: string[] = [];
      const io: ɵTmReplaceFileIo = {
        platform,
        rename: async (from, to) => {
          calls.push(`rename ${from} ${to}`);
          const code = pending.shift();
          if (code !== undefined) {
            throw Object.assign(new Error(code), { code });
          }
        },
        remove: async (path) => {
          calls.push(`remove ${path}`);
        },
        now: () => time,
        sleep: async (ms) => {
          calls.push(`sleep ${ms}`);
          time += ms;
        },
      };
      return { io, calls, elapsed: () => time };
    }

    it('on Windows tries a rename refused for a held file again, after growing pauses', async () => {
      for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
        const { io, calls } = fakeIo('win32', [code, code, code]);
        await ɵtmReplaceFile('a.partial', 'a.json', io);
        expect(calls, code).toEqual([
          'rename a.partial a.json',
          'sleep 10',
          'rename a.partial a.json',
          'sleep 20',
          'rename a.partial a.json',
          'sleep 40',
          'rename a.partial a.json',
        ]);
      }
    });

    it('on Windows gives up at the deadline, removes the temporary file, and throws the last refusal', async () => {
      const { io, calls, elapsed } = fakeIo(
        'win32',
        Array.from({ length: 200 }, () => 'EPERM'),
      );
      await expect(ɵtmReplaceFile('a.partial', 'a.json', io)).rejects.toMatchObject({
        code: 'EPERM',
      });
      expect(elapsed()).toBeGreaterThanOrEqual(ɵTM_RENAME_RETRY_MS);
      expect(elapsed()).toBeLessThan(ɵTM_RENAME_RETRY_MS + 250);
      expect(calls.at(-1)).toBe('remove a.partial');
      // The pauses grow to a quarter of a second, and stay there.
      expect(calls.filter((call) => call.startsWith('sleep')).slice(0, 7)).toEqual([
        'sleep 10',
        'sleep 20',
        'sleep 40',
        'sleep 80',
        'sleep 160',
        'sleep 250',
        'sleep 250',
      ]);
    });

    it('makes any other refusal final at once, on Windows too', async () => {
      for (const code of ['ENOENT', 'EEXIST', 'EXDEV']) {
        const { io, calls } = fakeIo('win32', [code]);
        await expect(ɵtmReplaceFile('a.partial', 'a.json', io), code).rejects.toMatchObject({
          code,
        });
        expect(calls, code).toEqual(['rename a.partial a.json', 'remove a.partial']);
      }
    });

    it('elsewhere makes the first refusal final, held file or not', async () => {
      for (const platform of ['linux', 'darwin']) {
        const { io, calls } = fakeIo(platform, ['EPERM']);
        await expect(ɵtmReplaceFile('a.partial', 'a.json', io), platform).rejects.toMatchObject({
          code: 'EPERM',
        });
        expect(calls, platform).toEqual(['rename a.partial a.json', 'remove a.partial']);
      }
    });

    it('renames once when nothing holds the file', async () => {
      const { io, calls } = fakeIo('linux', []);
      await ɵtmReplaceFile('a.partial', 'a.json', io);
      expect(calls).toEqual(['rename a.partial a.json']);
    });
  });
});
