// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Injectable, signal, type Provider } from '@angular/core';

import { TM_NOW } from '../app/tm-now';
import { TM_BOOT_RESULT } from '../boot/tm-boot-result';
import type { TmBootResult } from '../boot/tm-boot-types';
import { TmTelemetry, type TmTelemetryItem, type TmTelemetryProps } from '../observe/tm-telemetry';
import type { TmBusMessage } from '../state/bus/tm-bus-messages';
import { TM_STORE_HOST } from '../state/store/tm-store-host';
import { tmMemoryStoreHost } from '../state/store/tm-store.testing.util';
import { TmFakeStorage } from '../state/tm-storage.testing.util';
import { tmParseProfileCookie } from './tm-profile';
import { TmSessionFlows } from './tm-session-flows';
import { TM_SESSION_HOST, type TmSessionHost } from './tm-session-host';

// The session's browser, faked for the specs: a cookie jar the spec rewrites,
// an in-memory session storage, and an address bar that records where the
// tab was sent.

/** A faked browser behind the session. */
export class TmFakeSessionHost implements TmSessionHost {
  /** The cookie string the next read returns. */
  cookieJar = '';

  /** The tab's session storage. */
  readonly sessionStorage = new TmFakeStorage();

  /** The URLs `assign` went to. */
  readonly assigned: string[] = [];

  /** The URLs `replace` went to. */
  readonly replaced: string[] = [];

  /** How many times the page reloaded. */
  reloads = 0;

  /** The cookies written, in order. */
  readonly cookieWrites: string[] = [];

  /** The address bar. */
  readonly location = {
    pathname: '/17/centers',
    search: '?x=1',
    hash: '#d=abc',
    assign: (url: string): void => void this.assigned.push(url),
    replace: (url: string): void => void this.replaced.push(url),
    reload: (): void => void this.reloads++,
  };

  /** Whether the browser is online, and the service worker that controls the page: online, with one. */
  readonly navigator: { onLine: boolean; serviceWorker?: { controller: unknown } } = { onLine: true, serviceWorker: { controller: {} } };

  /** The document's language. */
  lang = 'ar';

  /** The cookie string now. */
  cookies(): string {
    return this.cookieJar;
  }

  /** Records a cookie write. */
  writeCookie(cookie: string): void {
    this.cookieWrites.push(cookie);
  }

  /** The document's language now. */
  language(): string {
    return this.lang;
  }
}

/** One recorded telemetry event: its name and properties. */
export interface TmRecordedEvent {
  /** The event's name. */
  readonly name: string;
  /** The event's properties. */
  readonly props: TmTelemetryProps | undefined;
}

/** Telemetry that records its events. */
@Injectable()
export class TmRecordingTelemetry extends TmTelemetry {
  /** The events, in order. */
  readonly events: TmRecordedEvent[] = [];

  /** Nothing is kept for the diagnostics view. */
  override readonly recent = signal<readonly TmTelemetryItem[]>([]).asReadonly();

  /** Records an event. */
  override event(name: string, props?: TmTelemetryProps): void {
    this.events.push({ name, props });
  }

  /** Ignores a timing. */
  override timing(): void {}

  /** Ignores an error. */
  override error(): void {}

  /** The number of events recorded at each flush, in order. */
  readonly flushes: number[] = [];

  /** Records a flush. */
  override flush(): void {
    this.flushes.push(this.events.length);
  }
}

/**
 * The session's flows, recorded: what the session paths hand them. The real
 * flows need the whole app (its localization, dialogs and tab bus); their own
 * specs run them in a whole test app.
 */
@Injectable()
export class TmRecordingSessionFlows implements Pick<
  TmSessionFlows,
  'received' | 'started' | 'expired' | 'changedUser' | 'signedOutElsewhere' | 'signOut'
> {
  /** The calls, in order: a name, followed by the argument as JSON when there is one. */
  readonly calls: string[] = [];

  /** Records another tab's message. */
  received(message: TmBusMessage): void {
    this.#record('received', message);
  }

  /** Records a started session. */
  started(sub: string): void {
    this.#record('started', sub);
  }

  /** Records the expiry path, with what found the expiry. */
  expired(source: 'cookie' | '401'): void {
    this.#record('expired', source);
  }

  /** Records the changed-user path. */
  changedUser(): void {
    this.#record('changedUser');
  }

  /** Records the signed-out-elsewhere path. */
  signedOutElsewhere(): void {
    this.#record('signedOutElsewhere');
  }

  /** Records a sign-out, which resolves at once. */
  signOut(): Promise<void> {
    this.#record('signOut');
    return Promise.resolve();
  }

  /** Records a call. */
  #record(name: string, argument?: unknown): void {
    this.calls.push(argument === undefined ? name : `${name} ${JSON.stringify(argument)}`);
  }
}

/**
 * The faked browser in place of the app's, for a spec beyond the session's
 * that watches only what the page asks of it, such as a reload.
 *
 * @param host - The faked browser.
 * @returns The provider.
 */
export function tmFakeSessionHostProvider(host: TmFakeSessionHost): Provider {
  return { provide: TM_SESSION_HOST, useValue: host };
}

/**
 * The providers of a session spec: the faked browser, a fixed clock, the
 * recording telemetry, the boot script's result, a client store that runs
 * in memory, and the session's flows recorded.
 *
 * @param host - The faked browser.
 * @param boot - The boot script's result, or `null` for none. Without a
 *   `profile`, the boot read the cookie the host holds when the providers are made.
 * @param now - The clock's time.
 * @returns The providers.
 */
export function tmSessionTestingProviders(host: TmFakeSessionHost, boot: Partial<TmBootResult> | null, now: number): Provider[] {
  return [
    { provide: TM_SESSION_HOST, useValue: host },
    { provide: TM_NOW, useValue: () => now },
    { provide: TmTelemetry, useClass: TmRecordingTelemetry },
    { provide: TM_BOOT_RESULT, useValue: boot === null ? null : { profile: tmParseProfileCookie(host.cookieJar), ...boot } },
    { provide: TM_STORE_HOST, useFactory: () => tmMemoryStoreHost() },
    TmRecordingSessionFlows,
    { provide: TmSessionFlows, useExisting: TmRecordingSessionFlows },
  ];
}
