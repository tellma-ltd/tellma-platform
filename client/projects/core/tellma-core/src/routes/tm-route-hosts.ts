// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { InjectionToken, type Type } from '@angular/core';

import type { TmLazyComponent } from '../declarations/tm-declaration-types';

// The components the route table loads from other entry points: the shells,
// and the hosts of the page families (spec 0024 §9.2, §4.4): the home page's
// is @tellma/core/dashboards (spec 0035 §15.1), the search family's
// @tellma/core/search, the details family's @tellma/core/details (spec 0031
// §1), the coded reports' @tellma/core/reports (spec 0034 §10.2), and the
// settings page's and the My settings hub's @tellma/core/admin (spec 0032
// §7.1, §8.1).

/**
 * The components the primary entry point loads from `@tellma/core/shell`,
 * by name, each through its loader. Internal: the shell's `ɵTM_SHELL`
 * satisfies it, so a component either side renames or drops fails the
 * build. A loader lets the shell keep a component in a chunk of its own,
 * such as the tenantless pages, which no tenant route's first frame needs.
 */
export interface TmShellComponents {
  /** The tenant shell, the tenant route's component. */
  readonly TmTenantShell: () => Promise<Type<unknown>>;
  /** The tenant picker at `/tenants`. */
  readonly TmTenantPicker: () => Promise<Type<unknown>>;
  /** The page at `/signed-out`. */
  readonly TmSignedOutPage: () => Promise<Type<unknown>>;
}

/** The shell entry point's module, as far as the primary reads it. */
interface TmShellModule {
  /** The shell's components' loaders, by name. */
  readonly ɵTM_SHELL: TmShellComponents;
  /**
   * The tenant shell, the module's own export. The shell's build does not
   * check this member, as it checks {@link TmShellComponents}; the tenant
   * route's unit test fails without it.
   */
  readonly TmTenantShell: Type<unknown>;
}

/**
 * The shell's components that have loaded, by name: each is kept once its
 * own loader settles, since a loader may load a chunk of its own, and the
 * tenant shell, which is in the module, as soon as the module arrives.
 */
const loaded: { -readonly [Name in keyof TmShellComponents]?: Type<unknown> } = {};

/**
 * Loads a component of `@tellma/core/shell`, and with it the tenant shell,
 * which is in the shell's module.
 *
 * The specifier is cast so that TypeScript does not resolve it: the shell
 * imports this entry point, and the package build would report the dynamic
 * import back as a cycle between the two. The emitted code keeps the literal
 * `import('@tellma/core/shell')`, which the app's build splits into the
 * shell's chunk. The names are {@link TmShellComponents}', which the shell's
 * own build checks.
 *
 * @param name - The component's name.
 * @returns The lazy component.
 */
export function tmShellComponent(name: keyof TmShellComponents): TmLazyComponent {
  return () =>
    (import('@tellma/core/shell' as string) as Promise<TmShellModule>)
      .then((shell) => {
        // Whichever component brings the module in also settles the tenant
        // shell, which is in the module itself. The picker comes through this
        // module, so by its first frame the tenant route returns the shell
        // itself, and the first entry into a tenant paints its skeleton in the
        // click's frame (spec 0024 §4.4), with no preload to race the click.
        loaded.TmTenantShell = shell.TmTenantShell;
        return shell.ɵTM_SHELL[name]().then((component) => (loaded[name] = component));
      });
}

/**
 * A route's `loadComponent` for a component of `@tellma/core/shell`: the
 * component itself once its load has settled, else its load. Internal: the
 * route table's shell routes use it.
 *
 * @param name - The component's name.
 * @returns The loader.
 */
export function tmShellRoute(name: keyof TmShellComponents): () => Type<unknown> | ReturnType<TmLazyComponent> {
  // A later entry into a route whose component is already in memory
  // activates within the click's task, so its first frame shows the route
  // (spec 0024 §4.4); a promise would wait a task, and miss that frame.
  return () => loaded[name] ?? tmShellComponent(name)();
}

// Spec 0024 §4.4: a route whose page's code is in memory creates its page in the route's first frame.
/**
 * The component each lazy loader settled with, by loader, in one app: what
 * a route needs to create its page with no wait. Internal: the route host
 * reads it, and loads through {@link tmResolveComponent} as the route
 * preload does.
 */
export const TM_SETTLED_COMPONENTS = new InjectionToken<WeakMap<TmLazyComponent, Type<unknown>>>('TM_SETTLED_COMPONENTS', {
  providedIn: 'root',
  factory: () => new WeakMap(),
});

/**
 * Loads a lazy component, and keeps it once it has settled, so a later
 * route creates its page in the render it starts in.
 *
 * @param load - The lazy component.
 * @param settled - The app's settled components, which keep it.
 * @returns The component.
 */
export function tmResolveComponent(load: TmLazyComponent, settled: WeakMap<TmLazyComponent, Type<unknown>>): Promise<Type<unknown>> {
  return load().then((loaded) => {
    const component = typeof loaded === 'function' ? loaded : loaded.default;
    settled.set(load, component);
    return component;
  });
}

/** What `@tellma/core/search` holds for the route table. */
interface TmSearchModule {
  /** The search host. */
  readonly TmSearchHost: Type<unknown>;
}

/** What `@tellma/core/dashboards` holds for the route table. */
interface TmDashboardsModule {
  /** The home page's host. */
  readonly TmHomeHost: Type<unknown>;
}

/** The details entry point's module, as far as the primary reads it. */
interface TmDetailsModule {
  /** The routed details host. */
  readonly TmDetailsHost: Type<unknown>;
}

/** What `@tellma/core/reports` holds for the route table. */
interface TmReportsModule {
  /** The coded report page. */
  readonly TmCodedReportPage: Type<unknown>;
}

/** What `@tellma/core/admin` holds for the route table. */
interface TmAdminModule {
  /** The settings page. */
  readonly TmSettingsPage: Type<unknown>;
  /** The My settings hub. */
  readonly TmMeHub: Type<unknown>;
}

/** The host of each route family whose component the route data does not name. */
export const TM_ROUTE_HOSTS = {
  // Each entry point's specifier is cast for the reason tmShellComponent
  // gives: the entry point imports this one. Each loader is written in
  // place, so the bundle holds no binding of its own for it.
  /** The tenant home's host, from `@tellma/core/dashboards`, which picks the `home` hatch or the default home. */
  home: () => (import('@tellma/core/dashboards' as string) as Promise<TmDashboardsModule>).then((module) => module.TmHomeHost),
  /**
   * The search host, from `@tellma/core/search`: an entity's search page and
   * a drill-through list, which hosts the entity's `search` hatch.
   */
  search: () => (import('@tellma/core/search' as string) as Promise<TmSearchModule>).then((module) => module.TmSearchHost),
  /** The details host, from `@tellma/core/details`, which hosts an entity's `details` page, for create and view. */
  details: () => (import('@tellma/core/details' as string) as Promise<TmDetailsModule>).then((module) => module.TmDetailsHost),
  /** The coded report page, from `@tellma/core/reports`: a coded report by its key, under its own header. */
  report: () => (import('@tellma/core/reports' as string) as Promise<TmReportsModule>).then((module) => module.TmCodedReportPage),
  /** The settings page, from `@tellma/core/admin`. */
  settings: () => (import('@tellma/core/admin' as string) as Promise<TmAdminModule>).then((module) => module.TmSettingsPage),
  /** The My settings hub, from `@tellma/core/admin`. */
  me: () => (import('@tellma/core/admin' as string) as Promise<TmAdminModule>).then((module) => module.TmMeHub),
} as const satisfies Readonly<Record<string, TmLazyComponent>>;
