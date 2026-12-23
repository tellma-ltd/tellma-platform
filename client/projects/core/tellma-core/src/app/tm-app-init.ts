// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  DestroyRef,
  DOCUMENT,
  type EnvironmentProviders,
  inject,
  InjectionToken,
  Injector,
  provideAppInitializer,
  provideEnvironmentInitializer,
  type Type,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';

import { TmApi } from '../api/tm-api';
import { TM_UPDATES_LOAD } from '../api/tm-api-seams';
import { TmHttpApi } from '../api/tm-http-api';
import { TM_BOOT_RESULT } from '../boot/tm-boot-result';
import { tmRecoveryAllowed } from '../boot/tm-script-recovery';
import { TmPageContexts } from '../context/tm-page-contexts';
import { TmDeviceZone } from '../l10n/tm-device-zone';
import { TmLocalization } from '../l10n/tm-localization';
import { tmRoutedTenant } from '../launch/tm-routed-tenant';
import { TmClientMetadataStore } from '../metadata/tm-client-metadata';
import { TmPageVisits } from '../observe/tm-page-visits';
import { TmTelemetry, TmTelemetryFront } from '../observe/tm-telemetry';
import { TmAppRequestLog, TmRequestLog } from '../requests/tm-request-log';
import { TmPageFocus } from '../routes/tm-page-focus';
import { TmLaunchTimer } from '../routes/tm-route-host';
import { TmSession } from '../session/tm-session';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmSessionPaths } from '../session/tm-session-paths';
import { TmPreferences } from '../state/prefs/tm-preferences';
import { TmClientStore } from '../state/store/tm-client-store';
import { TmSupport } from '../support/tm-support';
import { TmUrls } from '../urls/tm-urls';
import type { TmAppConfig } from './tm-app-config';
import { tmIsChunkError } from './tm-chunk-error';
import { tmLoadRetry, type TmLoadRetry } from './tm-load-retry';
import { tmReimport } from './tm-reimport';

// The startup sequence's initializers (spec 0024 §4.3), in parallel: the
// Core chunk; the boot language's string pack and client tables, and
// English's; the session's cookie parse; and the client store's boot step,
// which the Core chunk's load never waits for. Once the store's launch
// documents are in, the language and calendar they resolve to load too, so
// the first frame shows them and never another first. None awaits the API,
// so a warm launch has no network wait. A chunk or boot-language load that
// fails shows the boot page `load-failed`, and the app never starts; one lost
// as a module, on a page a worker serves, first loads the document again
// once, the recovery reload (boot/tm-script-recovery.ts). Beside
// them, the router wiring: the routed tenant's `lastTenantId`, focus after
// navigation and the launch's timing; the session's cross-tab paths; after
// the first page's render, the entry points of the recent pages, the leader
// election and the worker's updates; and at idle the Contracts chunk, so the
// first API call does not wait for it, the telemetry pipeline (spec 0026
// §3), the load's paint metrics (§5.2), the device-zone check (spec 0024
// §7.8) and the support host (spec 0026 §12.1). The page visits are timed
// from the first navigation on (spec 0026 §5.1), and Copy diagnostics'
// shortcut works from then (§8.3).

/** The recent pages' entry point, as far as the startup reads it. Internal. */
export interface TmRecentsModule {
  /** The service that counts visits once created. */
  readonly TmRecents: Type<unknown>;
}

/**
 * Loads the recent pages' entry point. Internal: the startup's seam, which a
 * test replaces. The specifier is cast so that the package build does not
 * report the import back as a cycle, as with the shell.
 */
export const TM_RECENTS_LOAD = new InjectionToken<() => Promise<TmRecentsModule>>('TM_RECENTS_LOAD', {
  providedIn: 'root',
  factory: () => tmReimport(() => import('@tellma/core/recents' as string) as Promise<TmRecentsModule>, 'TmRecents'),
});

/** The leader election's entry point, as far as the startup reads it. Internal. */
export interface TmLeaderModule {
  /** The service that runs the election once created. */
  readonly ɵTmLeaderElection: Type<unknown>;
}

/**
 * Loads the leader election's entry point, or nothing, as in a test app,
 * which has no other tabs and no hub. Internal: the startup's seam, which
 * the state testing providers replace. The specifier is cast as the recent
 * pages' is.
 */
export const TM_LEADER_LOAD = new InjectionToken<() => Promise<TmLeaderModule | null>>('TM_LEADER_LOAD', {
  providedIn: 'root',
  factory: () => tmReimport(() => import('@tellma/core/leader' as string) as Promise<TmLeaderModule>, 'ɵTmLeaderElection'),
});

/** A promise that never settles: the app does not start under the boot page. */
const NEVER = new Promise<never>(() => undefined);

/**
 * The app's startup initializers and router wiring.
 *
 * @param config - The distribution's app configuration.
 * @returns The providers.
 */
export function tmStartup(config: TmAppConfig): EnvironmentProviders[] {
  return [
    provideAppInitializer(() => {
      const document = inject(DOCUMENT);
      const boot = inject(TM_BOOT_RESULT);
      const telemetry = inject(TmTelemetry);
      const metadata = inject(TmClientMetadataStore);
      const l10n = inject(TmLocalization);
      const host = inject(TM_SESSION_HOST);
      // Set once a loss has reloaded the document: the current document stays until the new one
      // commits, so a second loss, such as a string pack lost with the Core chunk, draws nothing over it.
      let reloading = false;
      const failed =
        (chunk: string) =>
        (error: unknown): Promise<never> => {
          telemetry.event('tm.boot.load-failed', { chunk });
          if (boot === null) {
            throw error;
          }
          if (reloading) {
            return NEVER;
          }
          // A module the worker answered may be lost to a Chromium bug, which
          // a new document escapes: the recovery reload runs once, in the
          // scope and under the guard of the boot side's tmRecoverLostScript
          // (boot/tm-script-recovery.ts), online with a controlling worker;
          // otherwise the boot page shows. That function is not reused: it
          // returns nothing, and an answer would grow the boot script past
          // its budget. So the condition below is its copy: a change to the
          // scope there changes it here too.
          const nav = host.navigator;
          if (tmIsChunkError(error) && nav.onLine && nav.serviceWorker?.controller && tmRecoveryAllowed(host.sessionStorage, 'main', Date.now())) {
            reloading = true;
            host.location.reload();
          } else {
            boot.showPage('load-failed', () => document.location.reload());
          }
          return NEVER;
        };

      // --- The canonical form: no trailing slash, before the first navigation reads the address ---
      const { pathname, search, hash } = document.location;
      if (pathname.length > 1 && pathname.endsWith('/')) {
        document.defaultView?.history.replaceState(document.defaultView.history.state, '', pathname.replace(/\/+$/, '') + search + hash);
      }

      // --- The Core chunk and the string packs of the active language and English ---
      const core = config.metadata.core().then((chunk) => metadata.set(chunk), failed('core'));
      // The boot language is the one the boot script set on <html>, or the default when it is not offered.
      const lang = document.documentElement.lang;
      const language = config.languages.some((offered) => offered.code === lang) ? lang : (config.languages[0]?.code ?? 'en');
      const strings = Promise.all([...new Set([language, 'en'])].map((code) => l10n.ɵloadLanguage(code))).then(
        () => undefined,
        failed('strings'),
      );

      // --- The session, and the store's boot step, which never rejects ---
      inject(TmSession);
      const started = inject(TmClientStore).ɵstart(tmRoutedTenant(document.location.pathname));
      // --- Then what the launch documents resolve to: the user's language and calendar ---
      return Promise.all([core, strings, started]).then(() => l10n.ɵready());
    }),
    provideEnvironmentInitializer(() => {
      const router = inject(Router);
      const store = inject(TmClientStore);
      const injector = inject(Injector);
      const window = inject(DOCUMENT).defaultView;
      const telemetry = inject(TmTelemetry);
      // Created now, so the routed tenant is known before the first page's links,
      // and the preferences hear the other tabs' choices from the start.
      const urls = inject(TmUrls);
      inject(TmPreferences);
      const requests = inject(TmRequestLog);
      // Each telemetry call records what it sees where it is made, so a call
      // held until the pipeline loads keeps its tenant, page and requests.
      if (telemetry instanceof TmTelemetryFront) {
        const contexts = inject(TmPageContexts);
        telemetry.context = () => ({ tenantId: urls.tenantId(), page: contexts.current(), requests: requests.recent() });
      }
      const loadRecents = inject(TM_RECENTS_LOAD);
      const loadLeader = inject(TM_LEADER_LOAD);
      const loadUpdates = inject(TM_UPDATES_LOAD);
      // The other tabs' session messages are heard from the start.
      inject(TmSessionPaths).ɵstart();
      inject(TmPageFocus).ɵstart();
      inject(TmLaunchTimer).ɵstart();
      // Copy diagnostics' shortcut, before the first page.
      if (requests instanceof TmAppRequestLog) {
        requests.ɵstart();
      }
      // After the first page's render: the recent pages' visit count, the
      // leader election and the worker's updates; at idle, the sweep of the
      // user's other sessions, the Contracts chunk, which the HTTP layer
      // keeps, the telemetry pipeline, the paint metrics, the device-zone
      // check and the support host.
      // An app torn down before either moment starts nothing.
      let alive = true;
      // The entry points' loads, each tried again until it succeeds; the end of a navigation cuts a wait short.
      let entryPoints: readonly TmLoadRetry[] = [];
      inject(DestroyRef).onDestroy(() => {
        alive = false;
        entryPoints.forEach((entryPoint) => entryPoint.stop());
      });
      // The page visits know when a navigation has ended for good and its
      // page has rendered, which is the first page's render: not the app's
      // frame before the router has placed a page, nor a redirect's, nor a
      // page still loading its chunk (spec 0024 §14: no server request
      // before it). The work below runs then, once.
      inject(TmPageVisits).ɵstart(() => {
        // Recent pages count visits from the first page on (spec 0025 §13),
        // and the election revalidates a warm launch and connects the hub
        // (§7.2), neither of which the first frame waits for. Their entry
        // points load now, off the first frame. A failed load (a deploy
        // that removed the chunk, a network blip) is tried again after a wait
        // that grows, when the server becomes reachable, and at the end of
        // the next navigation (§7.2), each failure reported; a service that
        // fails to start is reported and not retried. The worker registers
        // once the app settles (spec 0024 §5.4), and the update banner shows
        // from then on; an update check loads the entry point itself.
        const start = <M>(load: () => Promise<M | null>, type: (loaded: M) => Type<unknown>, where: string): TmLoadRetry =>
          tmLoadRetry(injector, where, load, (loaded) => alive && loaded !== null && injector.get(type(loaded)));
        entryPoints = [
          start(loadRecents, (recents) => recents.TmRecents, 'tm-recents'),
          start(loadLeader, (leader) => leader.ɵTmLeaderElection, 'tm-leader'),
          start(loadUpdates, (updates) => updates.TmUpdates, 'tm-updates'),
        ];
        const load = (): void => {
          // An app torn down before its idle moment starts none of these.
          if (!alive) {
            return;
          }
          // The sweep of the user's other sessions writes, so it waits for
          // this moment: a warm launch renders its chrome after the boot
          // step's one readonly read alone (spec 0025 §2.6, §15).
          store.ɵsweepOthers();
          const api = injector.get(TmApi);
          if (api instanceof TmHttpApi) {
            api.ɵprefetchContracts();
          }
          // The telemetry pipeline, which sends what the launch recorded.
          if (telemetry instanceof TmTelemetryFront) {
            telemetry.start(injector);
          }
          // The load's paint metrics, observed with what the load buffered;
          // a chunk that fails to load sends no metrics.
          void import('../observe/tm-load-metrics').then(({ tmStartLoadMetrics }) => alive && tmStartLoadMetrics(injector), () => undefined);
          // The device-zone check's chunk, which checks now and then on
          // each tenant entry and whenever the tab comes into view.
          injector.get(TmDeviceZone).ɵstart();
          // The support host's chunk and the page snapshot, so the first
          // Report a problem opens its dialog in the press's frame.
          injector.get(TmSupport).ɵstart();
        };
        if (window?.requestIdleCallback) {
          window.requestIdleCallback(load);
        } else {
          setTimeout(load);
        }
      });
      // Entering a tenant route records it as the last tenant, for the next
      // warm launch at `/`; each navigation's end also tries the entry points
      // that failed to load again.
      router.events.subscribe((event) => {
        const ended = event instanceof NavigationEnd;
        if (ended) {
          entryPoints.forEach((entryPoint) => entryPoint.nudge());
        }
        const tenantId = ended ? tmRoutedTenant(event.urlAfterRedirects) : null;
        if (tenantId !== null && store.boot.read().lastTenantId !== tenantId) {
          store.boot.patch({ lastTenantId: tenantId });
        }
      });
    }),
  ];
}
