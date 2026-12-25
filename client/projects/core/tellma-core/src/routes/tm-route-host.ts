// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  createEnvironmentInjector,
  DestroyRef,
  effect,
  EnvironmentInjector,
  inject,
  Injectable,
  Injector,
  reflectComponentType,
  signal,
  type Signal,
  type Type,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, type ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';

import { tmRetryInPlace } from '../app/tm-chunk-error';
import { tmChunkFailure, TmChunkRecovery } from '../app/tm-chunk-recovery';
import type { TmRouteData, TmRouteSkeleton } from '../app/tm-route-data';
import { TM_BOOT_RESULT } from '../boot/tm-boot-result';
import type { TmContextError } from '../context/tm-page-context';
import { TmPageContexts } from '../context/tm-page-contexts';
import { provideTmPageScope } from '../context/tm-page-scope';
import { TmEntities } from '../entity/tm-entities';
import { TmPermissions } from '../entity/tm-permissions';
import { TmLocalization } from '../l10n/tm-localization';
import { TmTelemetry } from '../observe/tm-telemetry';
import { TmLaunchRedirect } from '../launch/tm-launch-redirect';
import { tmTenantSegment } from '../launch/tm-routed-tenant';
import { TmLaunchCache } from '../state/launch/tm-launch-cache';
import { TmLeaveChecks } from './tm-leave-checks';
import { TmPageFocus } from './tm-page-focus';
import { TmPageSkeleton } from './tm-page-skeleton';
import { TM_ROUTE_ERROR_VIEWS, TmRouteError, type TmRouteErrorKind } from './tm-route-error';
import { tmResolveComponent, TM_ROUTE_HOSTS, TM_SETTLED_COMPONENTS } from './tm-route-hosts';
import { TmRouteRules } from './tm-route-rules';
import { TmTitleStrategy } from './tm-title-strategy';
import type { TmRouteDataInternal } from './tm-routes';

// The route host (spec 0024 §4.4): the component of every page route. It
// draws the page's skeleton in the click's frame, then loads the page's
// component (and, on an entity route, the Entities chunk) while a cold
// tenant entry runs its refresh, and creates the page only once the launch
// documents are current and the tenant's language and calendar have loaded.
// When all of these are in memory already, as after a preload or on a
// return, it creates the page at once, so the route's first frame shows the
// page itself rather than its skeleton.
// A `tmPage` whose permission the user lacks renders the forbidden view in
// place. A chunk that fails to load asks the service worker for an update: a
// newer version shows `client-outdated`; otherwise the document reloads once
// when the recovery's guards allow (a workaround for a Chromium bug,
// boot/tm-script-recovery.ts), and anything else shows `offline`. After a
// chunk, Try again loads the document again: Chromium today keeps a module
// that failed to load as failed until its document goes, so importing it
// again in place fails again without a request. After any other failure,
// such as the Entities chunk's fetch, it loads in place. Each page gets a
// page scope and a leave-check registry, and a default page context,
// which the page or its family's host replaces with its own. A load holds the
// focus move until its view renders; a load superseded, or a host destroyed
// while it waits, gives its hold back.

/** Where the host stands: the skeleton, the page, or an error view in its place. */
type TmHostState =
  | { readonly view: 'loading' }
  | { readonly view: 'page'; readonly component: Type<unknown> }
  | { readonly view: 'error'; readonly error: TmRouteErrorKind; readonly cause: unknown };

// A stored report and a dashboard route as details pages, yet draw the
// compact header's skeletons (spec 0024 §4.4).
/** The skeletons of the entities whose details page is not a record's form. */
const ENTITY_SKELETONS: Readonly<Record<string, TmRouteSkeleton>> = { 'core.Report': 'report', 'core.Dashboard': 'dashboard' };

/**
 * The component a router state renders deepest: the nearest component at
 * or above its deepest route, since a My settings section has none.
 */
function routedComponent(root: ActivatedRouteSnapshot): unknown {
  let route = root;
  while (route.firstChild) {
    route = route.firstChild;
  }
  for (let at: ActivatedRouteSnapshot | null = route; at; at = at.parent) {
    if (at.component) {
      return at.component;
    }
  }
  return null;
}

/**
 * Times the document's launch into a tenant page: from navigation start to
 * the first render of the page the launch lands on. A launch is warm when
 * the boot script found the same user and the page's tenant entry found its
 * launch documents current. A launch that lands elsewhere, such as on the
 * picker, is not timed, so no later page counts the time spent there.
 */
@Injectable({ providedIn: 'root' })
export class TmLaunchTimer {
  readonly #telemetry = inject(TmTelemetry);
  readonly #router = inject(Router);
  readonly #cold = inject(TM_BOOT_RESULT)?.cold ?? true;

  /** Whether the launch was timed, or ended untimed. */
  #timed = false;

  /**
   * The page being shown: when its route host started loading it, by
   * `performance.now()`, and whether its tenant entry was cold. Internal: a
   * page's own render timing reads it.
   */
  ɵpage = { at: 0, cold: true };

  /**
   * Starts following the launch's navigations: one that ends outside a page
   * route ends the launch untimed. The launch page at `/` only passes the
   * launch on to where it leads. Internal: the boot sequence starts it.
   */
  ɵstart(): void {
    const watch = this.#router.events.subscribe((event) => {
      if (this.#timed) {
        watch.unsubscribe();
        return;
      }
      if (event instanceof NavigationEnd) {
        const component = routedComponent(this.#router.routerState.snapshot.root);
        if (component !== TmRouteHost && component !== TmLaunchRedirect) {
          this.#timed = true;
          watch.unsubscribe();
        }
      }
    });
  }

  /**
   * Emits the launch's timing at the first page rendered, unless the launch
   * already ended.
   *
   * @param routeKind - The page's family.
   * @param cold - Whether the page's tenant entry was cold: it ran a cold sync, or the sync failed.
   */
  rendered(routeKind: string, cold: boolean): void {
    if (!this.#timed) {
      this.#timed = true;
      this.#telemetry.timing(this.#cold || cold ? 'tm.launch.cold' : 'tm.launch.warm', performance.now(), { routeKind });
    }
  }
}

/** The component of every page route: skeleton, then the page, in one page scope. */
@Component({
  selector: 'tm-route-host',
  imports: [NgComponentOutlet, TmPageSkeleton, TmRouteError],
  providers: [provideTmPageScope(), TmLeaveChecks],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (state().view) {
      @case ('page') {
        <!-- The page, behind its permission gate; without the permission, the forbidden view naming it. -->
        @if (allowed()) {
          <ng-container *ngComponentOutlet="component(); inputs: inputs()" />
        } @else {
          <tm-route-error [view]="views.forbidden" [params]="permission()" />
        }
      }
      @case ('error') {
        <!-- The page failed to load; Try again reloads the document after a chunk, else loads in place. -->
        <tm-route-error [view]="views[error()]" (retry)="retry()" />
      }
      @default {
        <!-- The page's skeleton, from the click's frame until the page renders. -->
        <tm-page-skeleton [kind]="skeleton()" />
      }
    }
  `,
  // The host fills `main`, so a page that scrolls inside itself, such as
  // the search page's grid, can take the rest of its height; a taller page
  // overflows it, and `main` scrolls as before.
  styles: `
    /* The page fills the shell's main, so a page whose body scrolls on its own can size it. */
    :host {
      display: block;
      block-size: 100%;
    }
  `,
  host: { '[attr.aria-busy]': "state().view === 'loading' ? 'true' : null" },
})
export class TmRouteHost {
  readonly #injector = inject(Injector);
  readonly #rules = inject(TmRouteRules);
  readonly #entities = inject(TmEntities);
  readonly #launch = inject(TmLaunchCache);
  readonly #l10n = inject(TmLocalization);
  readonly #permissions = inject(TmPermissions);
  readonly #focus = inject(TmPageFocus);
  readonly #timer = inject(TmLaunchTimer);
  readonly #leave = inject(TmLeaveChecks);
  readonly #contexts = inject(TmPageContexts);
  readonly #titles = inject(TmTitleStrategy);
  readonly #route = inject(ActivatedRoute);
  readonly #settled = inject(TM_SETTLED_COMPONENTS);

  /** The route's data. */
  protected readonly data: Signal<TmRouteData & TmRouteDataInternal>;

  /** The route's parameters, the tenant's included. */
  readonly #params: Signal<Readonly<Record<string, string>>>;

  /** The route's query parameters. */
  readonly #query: Signal<Readonly<Record<string, string>>>;

  /** Where the host stands. */
  readonly #state = signal<TmHostState>({ view: 'loading' });

  /** Where the host stands. */
  protected readonly state: Signal<TmHostState> = this.#state.asReadonly();

  /** The page's component, once loaded. */
  protected readonly component = computed(() => {
    const state = this.#state();
    return state.view === 'page' ? state.component : null;
  });

  /** The forbidden view's placeholder: the permission the page needs, in the Access tab's words. */
  protected readonly permission = computed(() => {
    const securable = this.data().securable;
    return { permission: securable ? this.#permissions.label(securable[0], securable[1])() : '' };
  });

  /** The route's error views. */
  protected readonly views = TM_ROUTE_ERROR_VIEWS;

  /** The error view in the page's place. */
  protected readonly error = computed<TmRouteErrorKind>(() => {
    const state = this.#state();
    return state.view === 'error' ? state.error : 'offline';
  });

  /** The routed entity's name, on an entity route. */
  readonly #entity = computed(() => {
    const data = this.data();
    const segment = this.#params()['segment'];
    if (data.ɵentity === undefined || segment === undefined) {
      return undefined;
    }
    return (data.ɵentity === 'list' ? this.#rules.list(segment) : this.#rules.stack(segment))?.name;
  });

  /** The skeleton the host draws: the route's, unless the routed entity's details page has its own. */
  protected readonly skeleton = computed<TmRouteSkeleton>(() => {
    const data = this.data();
    const entity = this.#entity();
    return (data.ɵentity === 'details' && entity !== undefined && ENTITY_SKELETONS[entity]) || data.skeleton;
  });

  /** The page's component loader: the route's own, else its family's host. */
  readonly #loader = computed(() => {
    const data = this.data();
    return data.load ?? (data.ɵentity === 'details' || data.ɵentity === 'create' ? TM_ROUTE_HOSTS.details : TM_ROUTE_HOSTS.search);
  });

  /** Whether the user may open the page: always, unless the route names a securable. */
  protected readonly allowed = computed(() => {
    const securable = this.data().securable;
    return securable === undefined || this.#permissions.can(securable[0], securable[1])();
  });

  /**
   * The page's inputs: the route's parameters and query parameters, and the
   * entity on an entity route, each only when the page declares it.
   */
  protected readonly inputs = computed(() => {
    const component = this.component();
    const declared = new Set((component && reflectComponentType(component)?.inputs.map((input) => input.templateName)) ?? []);
    const entity = this.#entity();
    const values: Record<string, unknown> = { ...this.#query(), ...this.#params(), ...(entity && { entity }) };
    return Object.fromEntries(Object.entries(values).filter(([name]) => declared.has(name)));
  });

  /** The current load, so a superseded one stops; a destroyed host has none. */
  #run = 0;

  /** The focus holds of the loads not rendered yet, released when a load supersedes them or the host goes. */
  readonly #holds = new Set<() => void>();

  /** Whether the host is destroyed. */
  #destroyed = false;

  /** Whether the current load's view has rendered. */
  readonly #painted = signal(false);

  /** The default context's route template and the lifetime of its registration, once registered. */
  #registered: { readonly template: string; readonly lifetime: EnvironmentInjector } | null = null;

  /** The default context's data state: `loading` until the view renders, then `ready`, or `error` for an error view. */
  readonly #status = computed<'loading' | 'ready' | 'error'>(() => {
    if (!this.#painted()) {
      return 'loading';
    }
    return this.#errors().length > 0 ? 'error' : 'ready';
  });

  /** The default context's errors: the error view the host renders, if any. */
  readonly #errors = computed<readonly TmContextError[]>(() => {
    const state = this.#state();
    const view = state.view === 'error' ? state.error : state.view === 'page' && !this.allowed() ? 'forbidden' : null;
    return view === null ? [] : [{ source: 'client', code: view, message: this.#l10n.ɵtext(TM_ROUTE_ERROR_VIEWS[view].title)() }];
  });

  /** Creates the host, which loads its page now and again whenever the routed page changes in place. */
  constructor() {
    const route = this.#route;
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      this.#run++;
      // A load that never renders, such as one waiting on a failed cold entry, holds focus no longer.
      this.#release();
      this.#registered?.lifetime.destroy();
    });
    this.data = toSignal(route.data, { requireSync: true }) as Signal<TmRouteData & TmRouteDataInternal>;
    this.#params = toSignal(route.params, { requireSync: true });
    this.#query = toSignal(route.queryParams, { requireSync: true });
    // A reused route, such as another entity's search page, loads its page anew.
    effect(() => {
      this.#loader();
      this.#entity();
      untracked(() => void this.load());
    });
  }

  /**
   * Whether the page may be left: the leave checks its page registered.
   * Internal: the page route's `canDeactivate` asks it.
   *
   * @returns Whether the navigation may go on.
   */
  ɵleave(): boolean | Promise<boolean> {
    return this.#leave.run();
  }

  /**
   * Loads the page: its component and, on an entity route, the Entities
   * chunk, beside a cold tenant entry's refresh, then shows the page.
   *
   * @returns A promise that settles once the page or an error view shows.
   */
  protected async load(): Promise<void> {
    const run = ++this.#run;
    const started = performance.now();
    // A superseded load renders nothing: this load's hold, taken first, takes over from its hold.
    const hold = this.#focus.ɵhold();
    this.#release();
    const release = (): void => {
      this.#holds.delete(release);
      hold();
    };
    this.#holds.add(release);
    const current = (): boolean => run === this.#run;
    const painted = (): void => {
      if (current()) {
        this.#painted.set(true);
      }
    };
    this.#painted.set(false);
    this.#publish();

    // --- The cold entry's refresh, the page's chunk and the Entities chunk, in parallel ---
    // The entry settles with whether it was cold; a failed one was cold too.
    const tenantId = tmTenantSegment(this.#params()['t']);
    const entered =
      tenantId === null
        ? Promise.resolve({ ok: true, cold: false })
        : this.#launch.ɵenter(tenantId).then(
            (cold) => ({ ok: true, cold }),
            () => ({ ok: false, cold: true }),
          );
    const loader = this.#loader();
    // The report studio reads a stored report on a declared page's route: without the metadata its read would ask for no
    // extras, and so never learn that the user may not edit the report.
    const entity = this.#entity() !== undefined || this.data().kind === 'studio';

    // --- All in memory: the page in its skeleton's render, with no task between (spec 0024 §4.4) ---
    // The page's component has loaded, the Entities chunk too on a route that
    // reads an entity, the tenant's launch documents are in memory and its language
    // and calendar are loaded: nothing is left to wait for, so the page is
    // created before the host first renders. A reused host showing a page,
    // such as another entity's search page, takes the skeleton's path, so its
    // page is created anew rather than kept with new inputs.
    const known = this.#state().view !== 'page' && this.#settled.get(loader);
    if (known && (!entity || this.#entities.loaded()) && (tenantId === null || this.#launch.ɵwarmIn(tenantId)) && !this.#l10n.ɵready()) {
      this.#show(known, started, false, release, painted);
      return;
    }

    this.#state.set({ view: 'loading' });
    let component: Type<unknown>;
    try {
      [component] = await Promise.all([tmResolveComponent(loader, this.#settled), entity ? this.#entities.load() : null]);
    } catch (error: unknown) {
      // A chunk that fails to load: a newer version is the likely cause, else
      // the recovery reload, a workaround for a Chromium bug
      // (boot/tm-script-recovery.ts). What it rejected with decides what Try again does.
      const view = await tmChunkFailure(this.#injector, error, 'route');
      if (current()) {
        this.#state.set({ view: 'error', error: view, cause: error });
      }
      this.#rendered(release, painted);
      return;
    }

    // --- A failed refresh keeps the skeleton until the documents arrive: the shell shows the failure ---
    const entry = await entered;
    if (!entry.ok && current()) {
      await this.#warm();
    }
    // --- The tenant's language and calendar load before the page: its first frame and read use them ---
    // A load that fails keeps the previous ones, as at startup.
    if (current()) {
      await this.#l10n.ɵready();
    }
    if (!current()) {
      this.#rendered(release);
      return;
    }
    this.#show(component, started, entry.cold, release, painted);
  }

  /**
   * Shows the loaded page, and once it has rendered times the launch and
   * lets the recovery report a reload that started this document.
   *
   * @param component - The page's component.
   * @param started - When the load started, by `performance.now()`.
   * @param cold - Whether the tenant entry was cold.
   * @param release - Gives the load's focus hold back.
   * @param painted - Marks the load's view rendered.
   */
  #show(component: Type<unknown>, started: number, cold: boolean, release: () => void, painted: () => void): void {
    // The page's own timing reads where its route started and whether the entry was cold.
    this.#timer.ɵpage = { at: started, cold };
    this.#state.set({ view: 'page', component });
    // The launch is timed once the page has rendered, and a recovery reload that started this document has landed.
    const routeKind = this.data().kind;
    this.#rendered(release, () => {
      painted();
      this.#timer.rendered(routeKind, cold);
      this.#injector.get(TmChunkRecovery).ɵlanded();
    });
  }

  /**
   * Registers the page's default context, or registers it anew when a reused
   * route now shows another entity: its kind, its route template with the
   * entity's segment in place, the title the document takes, and the host's
   * status and errors. The page, or its family's host, replaces it by
   * registering a context of its own in the same page scope.
   */
  #publish(): void {
    // The drill-through list keeps its own template, which names it apart from the entity's search page.
    const { kind, ɵtemplate, ɵentity } = this.data();
    const segment = this.#params()['segment'];
    const template =
      ɵtemplate !== undefined && segment !== undefined && ɵentity !== 'list' ? ɵtemplate.replace(':segment', segment) : ɵtemplate;
    if (template === undefined || template === this.#registered?.template) {
      return;
    }
    this.#registered?.lifetime.destroy();
    const lifetime = createEnvironmentInjector([], this.#injector.get(EnvironmentInjector));
    this.#registered = { template, lifetime };
    this.#contexts.register(
      {
        kind,
        routeTemplate: template,
        title: this.#titles.ɵtitleOf(this.#route.snapshot) ?? signal('').asReadonly(),
        status: this.#status,
        state: signal({}),
        errors: this.#errors,
        actions: signal([]),
      },
      lifetime.get(DestroyRef),
    );
  }

  /**
   * Runs the failed load again. After a module that failed to load, it loads
   * the document again at its address, since a new document fetches the
   * module anew where importing it again in this one fails at once; while
   * the browser is offline the view stays, as a reload would land on the
   * browser's own offline page. After any other failure, it loads in place.
   */
  protected retry(): void {
    const state = this.#state();
    if (state.view !== 'error') {
      return;
    }
    if (tmRetryInPlace(this.#injector, state.cause)) {
      void this.load();
    }
  }

  /** Releases every focus hold still taken. */
  #release(): void {
    for (const release of [...this.#holds]) {
      release();
    }
  }

  /**
   * Releases the focus hold once the host's new view has rendered, or at
   * once when the host is gone, after what else waits for the render.
   */
  #rendered(release: () => void, rendered?: () => void): void {
    if (this.#destroyed) {
      release();
    } else {
      afterNextRender(
        {
          read: () => {
            rendered?.();
            release();
          },
        },
        { injector: this.#injector },
      );
    }
  }

  /** Resolves once the routed tenant's launch documents are current. */
  #warm(): Promise<void> {
    return new Promise((resolve) => {
      const watch = effect(
        () => {
          if (this.#launch.warm()) {
            watch.destroy();
            resolve();
          }
        },
        { injector: this.#injector },
      );
    });
  }
}
