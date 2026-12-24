// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { NgComponentOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  Directive,
  DOCUMENT,
  effect,
  inject,
  Injector,
  input,
  type InputSignal,
  type OnInit,
  signal,
  type Signal,
  type Type,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import {
  TmEntities,
  TmLaunchCache,
  TmLocalization,
  TmPageContexts,
  TmTitleStrategy,
  TmUrls,
  ɵTM_ROUTE_ERROR_VIEWS,
  ɵTM_STATE_PARTS,
  ɵTmPageFocus,
  ɵTmPageSkeleton,
  ɵTmRouteError,
  ɵtmWithStrings,
} from '@tellma/core';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import type { TmIconNode, TmIconSource } from '@tellma/core-ui/icon';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmDetailsPage } from '@tellma/core/details';
import Globe from 'lucide/dist/esm/icons/globe.mjs';
import IdCard from 'lucide/dist/esm/icons/id-card.mjs';
import SunMoon from 'lucide/dist/esm/icons/sun-moon.mjs';
import UserRound from 'lucide/dist/esm/icons/user-round.mjs';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { TmAdminChunkError } from '../tm-admin-chunk-error';
import { type TmSectionLink, TmSectionNav } from '../hub/tm-section-nav';
import { TmMeDisplay } from './tm-me-display';
import { TmMeProfileLayout } from './tm-me-profile-layout';
import { TmMeRegion } from './tm-me-region';
import { tmMeSource } from './tm-me-source';
import { tmRegisterMeStrings } from './tm-me-strings';
import { tmMeTenant } from './tm-me-tenant';

// My settings (spec 0032 §8.1): the hub the `me` route loads, a nav of the
// sections beside the section shown. Each section is a child route with
// its own URL, so the hub stays while they change: from md up the nav is a
// 220 px column at the inline start, a list of links whose current one is
// `aria-current="page"`; below md a full-width button above the section
// opens a menu of the same links. Account opens the identity server's page
// in a new tab while the distribution document names it. The hub draws each
// section's heading, which navigation focus moves to, and names the section
// in the document title, except Profile, a source page whose own header
// draws both. Notifications' save status stands at the end of the heading's
// row, where it takes no room over the cards and stays in view as they
// scroll. A tenant-scoped section says it applies in this tenant only to
// a member of several, and a frozen tenant's notice stands over every
// section that writes to it. Profile renders from the stored documents
// once the entities' metadata it renders over is in memory; the other
// sections' bodies load in chunks of their own, Notifications' from the
// attention pages' entry point, as each one first shows.

/**
 * Lucide's `bell`, as `lucide/dist/esm/icons/bell.mjs` draws it. The data is
 * written here rather than imported from that module: the app bar's bell in
 * the first frame imports the module, and a lazy chunk importing it too has
 * the app's build split it out of the first frame's chunk into a file of
 * its own, which every first frame would then load.
 */
const BELL: TmIconNode = [
  ['path', { d: 'M10.268 21a2 2 0 0 0 3.464 0' }],
  ['path', { d: 'M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326' }],
];

/** A section of the hub, as its child route names it. */
type TmMeSection = 'profile' | 'region' | 'display' | 'notifications';

/** The hub's sections, in the nav's order, each with its icon. */
const SECTIONS: readonly { readonly id: TmMeSection; readonly icon: TmIconSource }[] = [
  { id: 'profile', icon: IdCard },
  { id: 'region', icon: Globe },
  { id: 'display', icon: SunMoon },
  { id: 'notifications', icon: BELL },
];

/** Account's icon. */
const ACCOUNT_ICON: TmIconSource = UserRound;

/** What the hub reads of the attention pages' entry point. */
interface TmAttentionPagesModule {
  /** The Notifications section's page. */
  readonly TmNotificationSettingsPage: Type<unknown>;
}

/** The Notifications section's save status, as its page gives it to the header. */
interface TmMeSaveStatus {
  /** What the header says; empty before the first change. */
  readonly text: string;
  /** Whether the last save failed, so the header offers to try again. */
  readonly failed: boolean;
  /** The label of the button that tries again. */
  readonly retryText: string;
  /** Sends the failed save again. */
  readonly retry: () => void;
}

/** What the hub reads of the Notifications section's page. */
interface TmMeNotificationsPage {
  /** Its save status; `null` until its body loads. */
  readonly ɵsave: Signal<TmMeSaveStatus | null>;
}

/** The Notifications section's page, once its entry point loads, so a later visit renders it at once. */
let notificationsPage: Type<unknown> | null = null;

/** A section's link in the nav. */
interface TmMeLink extends TmSectionLink {
  /** The section. */
  readonly id: TmMeSection;
}

/**
 * Publishes the page context of a section whose body has no source of its
 * own: kind `settings`, its category, always in edit mode, and dirty only
 * while a choice of Language & region that the server refused, or that never
 * reached it, waits for Try again, since every change saves itself.
 * Internal: the hub puts it on the Language & region and Display sections.
 */
@Directive({ selector: '[tmMeSectionContext]' })
export class ɵTmMeSectionContext implements OnInit {
  readonly #contexts = inject(TmPageContexts);
  readonly #destroyRef = inject(DestroyRef);
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);
  readonly #parts = inject(ɵTM_STATE_PARTS);

  /** The section's category, as its route names it. */
  readonly category: InputSignal<'region' | 'display'> = input.required<'region' | 'display'>({ alias: 'tmMeSectionContext' });

  /** The section's title. */
  readonly tmMeSectionTitle: InputSignal<Signal<string>> = input.required<Signal<string>>();

  /** Registers the context, until the section leaves. */
  ngOnInit(): void {
    const category = this.category();
    this.#contexts.register(
      {
        kind: 'settings',
        routeTemplate: `/:t/me/${category}`,
        title: this.tmMeSectionTitle(),
        status: signal('ready' as const).asReadonly(),
        state: computed(() => {
          // Reading the localization's state first follows the locale write's arrival, as the section itself does.
          const failed = category === 'region' && this.#l10n.localeSave() === 'failed';
          return { category, mode: 'edit', dirty: failed && this.#parts.localeWrite?.stateOf(this.#urls.tenantId()!) === 'failed' };
        }),
        errors: signal([]).asReadonly(),
        actions: signal([]).asReadonly(),
      },
      this.#destroyRef,
    );
  }
}

/**
 * The My settings hub, the core feature's `me` route: the nav of the
 * user's personal settings and the section the URL names, Profile on the
 * bare route.
 */
@Component({
  selector: 'tm-me-hub',
  imports: [
    NgComponentOutlet,
    TmAdminChunkError,
    TmAlert,
    TmButton,
    TmDetailsPage,
    TmMeDisplay,
    TmMeRegion,
    ɵTmMeSectionContext,
    TmPageHeader,
    TmSectionNav,
    ɵTmPageSkeleton,
    ɵTmRouteError,
    TmSkeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The frame (the nav's column beside the section, or the menu's bar over it) is the global stylesheet's
  // tm-me-frame, which the route host's skeleton draws too.
  host: { class: 'tm-me-hub tm-me-frame' },
  styles: `
    /* The section: its header, then a band that fills the rest and scrolls on its own, as on a details page. */
    .tm-me-hub__section {
      display: flex;
      flex-direction: column;
      min-inline-size: 0;
      min-block-size: 0;
    }

    .tm-me-hub__header-band {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .tm-me-hub__scope {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--page-header-back-font-size);
    }

    /* The save status, at the end of the heading's row. */
    .tm-me-hub__status-line {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }

    .tm-me-hub__status {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--page-header-back-font-size);
    }

    .tm-me-hub__status--failed {
      color: var(--error);
    }

    .tm-me-hub__band {
      container: tm-me-band / inline-size;
      /* The containing block of what the fields hide from sight, such as an error's live region: without it those
         boxes escape the band's scrolling and lengthen the document. */
      position: relative;
      flex: 1 1 auto;
      min-block-size: 0;
      padding: var(--page-header-padding-x);
      overflow: auto;
      border-block-start: var(--border-width) solid var(--border-subtle);
      background: var(--surface-subtle);
      scrollbar-gutter: stable;
    }

    /* The band's cards: from sm, as much room inside as a details card gives its fields, so every section's cards
       match Profile's. */
    .tm-me-hub__cards {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    @container tm-me-band (width >= 576px) {
      .tm-me-hub__cards {
        --card-body-padding: var(--space-6) var(--space-8);
      }
    }

    /* Narrower than sm: the narrow padding. */
    @media (width < 576px) {
      .tm-me-hub__band {
        padding: var(--page-header-padding-narrow);
      }
    }
  `,
  template: `
    <!-- The sections' links, and Account in a new tab -->
    <tm-section-nav [caption]="hubTitle()" [links]="navLinks()" />

    <div class="tm-me-hub__section">
      @if (section() === 'profile') {
        <!-- Profile: a source page, whose header draws the heading; it renders over the entities' metadata -->
        @if (entitiesLoaded()) {
          <tm-details-page [source]="source" [layout]="layout" />
        } @else if (entitiesFailed()) {
          <tm-route-error [view]="views.offline" (retry)="loadEntities()" />
        } @else {
          <tm-page-skeleton kind="details" />
        }
      } @else {
        <!-- Every other section: its heading, which navigation focus moves to, then its scope and the tenant's state -->
        <tm-page-header>
          <h1 tmPageTitle tabindex="-1">{{ current().label }}</h1>
          @if (section() === 'notifications') {
            <!-- Notifications' save status; Try again sits outside the live region -->
            <div tmPageHeaderEnd class="tm-me-hub__status-line">
              <p class="tm-me-hub__status" role="status" [class.tm-me-hub__status--failed]="save()?.failed">{{ save()?.text }}</p>
              @if (save(); as save) {
                @if (save.failed) {
                  <button tmButton type="button" variant="ghost" size="sm" (click)="save.retry()">{{ save.retryText }}</button>
                }
              }
            </div>
          }
          @if (headerBand()) {
            <div tmPageHeaderBand class="tm-me-hub__header-band">
              @if (tenant.scoped() && section() !== 'display') {
                <p class="tm-me-hub__scope">{{ tenant.scope() }}</p>
              }
              @if (tenant.frozen()) {
                <tm-alert kind="info">{{ tenant.frozenText() }}</tm-alert>
              }
            </div>
          }
        </tm-page-header>

        <!-- The section's body, in a chunk of its own -->
        <div class="tm-me-hub__band">
          <div class="tm-me-hub__cards">
            @switch (section()) {
              @case ('region') {
                <ng-container tmMeSectionContext="region" [tmMeSectionTitle]="sectionTitle" />
                @defer (on immediate) {
                  <tm-me-region />
                } @placeholder {
                  <tm-skeleton [lines]="6" />
                } @error {
                  <tm-admin-chunk-error where="tm-me-region" />
                }
              }
              @case ('display') {
                <ng-container tmMeSectionContext="display" [tmMeSectionTitle]="sectionTitle" />
                @defer (on immediate) {
                  <tm-me-display />
                } @placeholder {
                  <tm-skeleton [lines]="3" />
                } @error {
                  <tm-admin-chunk-error where="tm-me-display" />
                }
              }
              @case ('notifications') {
                @if (notifications(); as page) {
                  <ng-container *ngComponentOutlet="page" />
                } @else if (notificationsFailed()) {
                  <tm-admin-chunk-error where="tm-me-notifications" />
                } @else {
                  <tm-skeleton [lines]="6" />
                }
              }
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class TmMeHub {
  readonly #l10n = inject(TmLocalization);
  readonly #entities = inject(TmEntities);
  readonly #urls = inject(TmUrls);
  readonly #launch = inject(TmLaunchCache);
  readonly #router = inject(Router);
  readonly #document = inject(DOCUMENT);

  /** The routed tenant's facts. */
  protected readonly tenant = tmMeTenant();

  /** The section the URL names: its child route's path, Profile on the bare route. */
  protected readonly section = signal<TmMeSection>('profile');

  /** Profile's source: the stored `me` document, saved through `users/me/save`. */
  protected readonly source = tmMeSource();

  /** Profile's layout. */
  protected readonly layout = TmMeProfileLayout;

  /** Whether the entities' metadata is loaded: Profile renders over core.User's descriptor. */
  protected readonly entitiesLoaded = this.#entities.loaded;

  /** Whether the entities' metadata failed to load. */
  protected readonly entitiesFailed = signal(false);

  /** The route's error views. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** The Notifications section's page, once its entry point has loaded. */
  protected readonly notifications = signal<Type<unknown> | null>(notificationsPage);

  /** Whether the Notifications section's entry point failed to load. */
  protected readonly notificationsFailed = signal(false);

  /** Where the Notifications section's page renders. */
  protected readonly outlet = viewChild(NgComponentOutlet);

  /** The Notifications section's save status; `null` until its page renders and its body loads. */
  protected readonly save = computed(() => (this.outlet()?.componentInstance as TmMeNotificationsPage | null | undefined)?.ɵsave() ?? null);

  /** The hub's title, "My settings": the nav's caption and the menu's name. */
  protected readonly hubTitle = this.#l10n.ɵtext('tm.admin.me.title');

  /** The sections' links. */
  protected readonly links = computed<readonly TmMeLink[]>(() => {
    const section = this.section();
    return SECTIONS.map(({ id, icon }) => ({
      id,
      icon,
      label: this.text(id),
      href: this.#urls.page(`me/${id}`),
      current: id === section,
    }));
  });

  /** The section shown, as its link. */
  protected readonly current = computed(() => this.links().find((link) => link.current)!);

  /** The shown section's title, which its page context names. */
  protected readonly sectionTitle: Signal<string> = computed(() => this.current().label);

  /**
   * Account's URL: the identity server's account page, returning to this
   * page in the active language; `null` while the distribution document
   * names none.
   */
  protected readonly accountHref = computed(() => {
    // Spec 0027 §10.1: the account page takes `return_url` and `ui_locales`.
    this.section();
    const accountUrl = this.#launch.distribution()?.identity?.accountUrl;
    return accountUrl === undefined
      ? null
      : `${accountUrl}&return_url=${encodeURIComponent(this.#document.location.href)}&ui_locales=${encodeURIComponent(this.#l10n.language())}`;
  });

  /** The nav's links: the sections', then Account's, which opens in a new tab. */
  protected readonly navLinks = computed<readonly TmSectionLink[]>(() => {
    const href = this.accountHref();
    return [
      ...this.links(),
      ...(href === null ? [] : [{ id: 'account', label: this.text('account'), icon: ACCOUNT_ICON, href, newTab: this.text('newTab') }]),
    ];
  });

  /** Whether the section's header has a line under its title: the scope or the frozen tenant's notice. */
  protected readonly headerBand = computed(() => (this.tenant.scoped() && this.section() !== 'display') || this.tenant.frozen());

  /** Registers the strings, follows the URL's section, and titles the document. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    tmRegisterMeStrings(this.#l10n);
    const injector = inject(Injector);

    // --- The section: the child route's path, read again after each navigation ---
    const route = inject(ActivatedRoute);
    const read = (): TmMeSection => (route.snapshot.firstChild?.routeConfig?.path || 'profile') as TmMeSection;
    this.section.set(read());
    const subscription = this.#router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.section.set(read());
      }
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());

    // --- Profile's metadata, which a warm app holds already; focus waits for Profile's header meanwhile ---
    if (this.section() === 'profile' && !this.#entities.loaded()) {
      const release = inject(ɵTmPageFocus).ɵhold();
      inject(DestroyRef).onDestroy(release);
      effect(() => {
        if (this.entitiesLoaded() || this.entitiesFailed()) {
          afterNextRender({ read: release }, { injector });
        }
      });
    }
    this.loadEntities();

    // --- The document title: "{section} · My settings", set again as the section changes, since Profile's own takes it back on leaving ---
    const titles = inject(TmTitleStrategy);
    const title = computed(() => `${this.sectionTitle()} · ${this.hubTitle()}`);
    effect(() => {
      this.section();
      untracked(() => titles.ɵsetPageTitle(this, title));
    });
    inject(DestroyRef).onDestroy(() => titles.ɵsetPageTitle(this, null));

    // --- Notifications' entry point, as the section first shows ---
    effect(() => {
      if (this.section() === 'notifications') {
        untracked(() => this.#loadNotifications());
      }
    });
  }

  /**
   * A string of the hub's words.
   *
   * @param key - The key under `tm.admin.me`.
   * @returns The text.
   */
  protected text(key: string): string {
    return this.#l10n.ɵtext(`tm.admin.me.${key}`)();
  }

  /** Loads the entities' metadata, which a warm app holds already, or again after a failed load. */
  protected loadEntities(): void {
    this.entitiesFailed.set(false);
    this.#entities.load().catch(() => this.entitiesFailed.set(true));
  }

  /**
   * Loads the attention pages' entry point for the Notifications section,
   * once; the import graph reaches it through `import()` only.
   */
  #loadNotifications(): void {
    if (this.notifications() !== null) {
      return;
    }
    this.notificationsFailed.set(false);
    ɵtmWithStrings(() => import('@tellma/core/attention-pages') as Promise<TmAttentionPagesModule>, 'attention').then(
      (module) => {
        notificationsPage = module.TmNotificationSettingsPage;
        this.notifications.set(notificationsPage);
      },
      () => this.notificationsFailed.set(true),
    );
  }
}
