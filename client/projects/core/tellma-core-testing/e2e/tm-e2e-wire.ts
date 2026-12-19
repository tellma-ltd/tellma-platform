// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The plain rules behind the e2e helpers, free of Playwright and of Node, so
// the unit suite pins them: which requests are the server's, which API route
// a request names, the problem body a faked refusal answers with, the
// sign-in code in a message, when a held rename of a kept sign-in is tried
// again (the file system and the clock are handed in), and which failed read
// of a page a navigation ended.

/** One message the e2e host's development mail drop wrote. */
export interface TmDroppedMail {
  /** The file format's version: 1. */
  readonly version: number;
  /** When the message was dropped, as an ISO 8601 instant. */
  readonly sentAt: string;
  /** The channel the message took: `live` or `sandbox`. */
  readonly channel: string;
  /** Whose inbox the message targeted: `internal` or `external`. */
  readonly audience: string;
  /** The primary recipients. */
  readonly to: readonly TmDroppedAddress[];
  /** The carbon-copy recipients. */
  readonly cc: readonly TmDroppedAddress[];
  /** The blind-carbon-copy recipients. */
  readonly bcc: readonly TmDroppedAddress[];
  /** The subject. */
  readonly subject: string;
  /** The plain-text body. */
  readonly textBody: string;
  /** The HTML body, or `null`. */
  readonly htmlBody: string | null;
}

/** One address of a dropped message. */
export interface TmDroppedAddress {
  /** The address. */
  readonly address: string;
  /** The display name, or `null`. */
  readonly displayName: string | null;
}

/** A problem a faked route answers with: the status, the code and any further members of the body. */
export interface TmFakeProblem {
  /** The HTTP status. */
  readonly status: number;
  /** The problem's code, such as `forbidden` or `tenant-not-found`. */
  readonly code: string;
  /** The problem's title; a generic one when omitted. */
  readonly title?: string;
  /** Response headers beside the content type, such as `Tellma-Build` or `WWW-Authenticate`. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Further members of the problem body, such as `reason` or `permission`. */
  readonly extensions?: Readonly<Record<string, unknown>>;
}

/** The first segments of the server's tenantless surfaces whose requests the helpers treat as the server's. */
const SERVER_FIRST = new Set(['api', 'bff', 'mcp']);

/** The second segments of the server's tenant surfaces under `/{tenantId}`. */
const SERVER_TENANT = new Set(['api', 'hub', 'blobs', 'mcp']);

/** A tenant id: a positive integer without leading zeros. */
const TENANT_ID = /^[1-9]\d*$/;

/** The identity engine's sign-in codes: eight digits. */
const SIGN_IN_CODE = /\b\d{8}\b/;

/**
 * Whether a path names one of the server's data surfaces: an API, the BFF,
 * the hub, blobs or MCP, under a tenant or not. Pages, static files, the
 * health probes and the identity engine's pages are not.
 *
 * @param pathname - The request's path, such as `/17/api/web/client/sync`.
 * @returns True for a request the app makes to the server for data.
 */
export function tmIsServerPath(pathname: string): boolean {
  const [first, second] = pathname.split('/').filter((segment) => segment.length > 0);
  if (first === undefined) {
    return false;
  }
  return (
    SERVER_FIRST.has(first) ||
    (TENANT_ID.test(first) && second !== undefined && SERVER_TENANT.has(second))
  );
}

/**
 * Whether a path calls an API route. A route without a leading `/` names the
 * route after `/api/`, under a tenant or not: `web/client/sync` matches
 * `/17/api/web/client/sync`. A route with a leading `/` is a whole path, such
 * as `/bff/user`. The query string is never part of the match.
 *
 * @param pathname - The request's path.
 * @param route - The route.
 * @returns True when the path calls the route.
 */
export function tmCallsRoute(pathname: string, route: string): boolean {
  if (route.startsWith('/')) {
    return pathname === route;
  }
  const segments = pathname.split('/').filter((segment) => segment.length > 0);
  const api =
    TENANT_ID.test(segments[0] ?? '') && segments[1] === 'api' ? 2 : segments[0] === 'api' ? 1 : -1;
  return api > 0 && segments.slice(api).join('/') === route.replace(/^\/+|\/+$/g, '');
}

/**
 * The response a faked problem answers with: its status, its headers and the
 * problem body in the server's shape.
 *
 * @param problem - The problem.
 * @returns What Playwright's `route.fulfill` takes.
 */
export function tmProblemResponse(problem: TmFakeProblem): {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
} {
  const body = {
    type: `https://tellma.com/problems/${problem.code}`,
    title: problem.title ?? 'The request was refused.',
    status: problem.status,
    code: problem.code,
    errors: [],
    errorDetails: null,
    ...problem.extensions,
  };
  return {
    status: problem.status,
    headers: { 'content-type': 'application/problem+json', ...problem.headers },
    body: JSON.stringify(body),
  };
}

/**
 * The sign-in code in a message's text.
 *
 * @param text - The message's plain-text body.
 * @returns The eight-digit code, or `null` when the text carries none.
 */
export function tmSignInCode(text: string): string | null {
  return SIGN_IN_CODE.exec(text)?.[0] ?? null;
}

/**
 * Whether a dropped message went to an address, which is matched without
 * regard to case, as mail addresses are.
 *
 * @param mail - The message.
 * @param email - The address.
 * @returns True when the address is among the message's primary recipients.
 */
export function tmMailIsFor(mail: TmDroppedMail, email: string): boolean {
  const wanted = email.toLowerCase();
  return mail.to.some((address) => address.address.toLowerCase() === wanted);
}

/** What Playwright says, in every engine, when a navigation destroyed the document a read ran in. */
const NAVIGATION_ENDED = 'Execution context was destroyed';

/**
 * Whether a read of a page failed because a navigation destroyed the
 * document it ran in, such as a page that reloads or a tab that restarts
 * while the read is on its way, rather than for any other reason, a closed
 * page among them. Internal: the polled boot facts' read.
 *
 * @param error - What the read threw.
 * @returns True when a navigation ended the read.
 */
export function ɵtmNavigationEnded(error: unknown): boolean {
  return error instanceof Error && error.message.includes(NAVIGATION_ENDED);
}

/** How long, on Windows, a rename onto a file that another process holds open is tried again. */
export const ɵTM_RENAME_RETRY_MS = 10_000;

/** The codes Windows gives a rename onto a file that another process holds open. */
const RENAME_HELD: ReadonlySet<string> = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** What {@link ɵtmReplaceFile} renames, removes and waits with. Internal. */
export interface ɵTmReplaceFileIo {
  /** The platform, as Node's `process.platform` names it. */
  readonly platform: string;
  /** Renames a file onto another, replacing it. */
  rename(from: string, to: string): Promise<void>;
  /** Removes a file, if it is there. */
  remove(path: string): Promise<void>;
  /** The time, in ms. */
  now(): number;
  /** Waits a while. */
  sleep(ms: number): Promise<void>;
}

/**
 * Renames a file onto another, which it replaces. Windows refuses to replace
 * a file that another process holds open, with `EPERM`, `EACCES` or `EBUSY`:
 * another worker reads the kept sign-in without the lock, and a virus
 * scanner may open either file. Such a hold lasts moments, so on Windows the
 * rename is tried again, after pauses growing from 10 ms to 250 ms, until
 * {@link ɵTM_RENAME_RETRY_MS} has passed. Elsewhere a rename never waits on
 * a reader, and its first failure is final, as is any other error. A failed
 * rename removes the temporary file. Internal: the sign-in helper's.
 *
 * @param from - The temporary file.
 * @param to - The file it replaces.
 * @param io - The file system, the platform and the clock.
 * @returns A promise that settles once the file is in place.
 * @throws Error the rename's own error, once it is final.
 */
export async function ɵtmReplaceFile(
  from: string,
  to: string,
  io: ɵTmReplaceFileIo,
): Promise<void> {
  const deadline = io.now() + ɵTM_RENAME_RETRY_MS;
  for (let pause = 10; ; pause = Math.min(2 * pause, 250)) {
    try {
      await io.rename(from, to);
      return;
    } catch (error) {
      const code = (error as { readonly code?: unknown } | null)?.code;
      const held = typeof code === 'string' && RENAME_HELD.has(code);
      if (io.platform !== 'win32' || !held || io.now() >= deadline) {
        await io.remove(from);
        throw error;
      }
      // Another process still holds the file: a short, growing pause before the next try.
      await io.sleep(pause);
    }
  }
}
