// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, effect, inject, Injector, input, type InputSignal, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import {
  TmApi,
  TmApiError,
  TmEntities,
  TmLaunchCache,
  type TmLazyComponent,
  TmLocalization,
  TmPageActions,
  TmPermissions,
  ɵTM_ROUTE_ERROR_VIEWS,
  ɵTmPageSkeleton,
  ɵTmRouteError,
  ɵtmChunkFailure,
  ɵtmRetryInPlace,
  TM_TOAST_FEEDBACK_MS,
  TmUrls,
} from '@tellma/core';
import { TmToasts } from '@tellma/core-ui/toast';
import { TmDetailsPage } from '@tellma/core/details';

import { type TmSectionLink, TmSectionNav } from '../hub/tm-section-nav';
import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { TM_SETTINGS_GENERAL_RESOURCE } from './tm-settings-access';
import { ɵTmSettingsPageState } from './tm-settings-context';
import { tmSettingCategoryLabel } from './tm-settings-keys';
import { tmSettingsSource } from './tm-settings-source';

// The settings page (spec 0032 §7.1, §7.7): the frame and the nav My
// settings has, a link per readable category, beside one details page over
// the settings source, whose layout shows the category's cards. The URL
// names the category: the bare route shows the first without rewriting the
// URL, and a link names its own on the same route, so the host, its mode
// and its working copy stay. A category shown without a link, such as the
// one of an error the user goes to, takes the URL's place in the history. A
// user who may read no category sees the route's forbidden view. The
// page's menu offers Refresh caches to whoever may save the General
// category on a tenant that admits writes. The page loads the entities'
// metadata it renders over itself, showing the route's skeleton meanwhile,
// so the route table and its host carry nothing for it; its layout and
// General's body load beside the record's first read. A failed load shows
// the offline view, whose Try again follows the route host's rule: the
// document again after the metadata's module failed, else the metadata
// again in place.

/**
 * The settings page: the tenant's settings, one section per category the
 * user may read, in one edit mode. The core feature's settings route loads it.
 */
@Component({
  selector: 'tm-settings-page',
  imports: [TmDetailsPage, ɵTmPageSkeleton, ɵTmRouteError, TmSectionNav],
  providers: [ɵTmSettingsPageState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The frame (the nav's column beside the category, or the menu's bar over it) is the global stylesheet's
  // tm-me-frame, which the route host's skeleton draws too.
  host: { '[class.tm-me-frame]': 'readable()' },
  styles: `
    /* The page fills its container, as the details page does; the frame's own display wins while it has one. */
    :host:not(.tm-me-frame) {
      display: block;
      block-size: 100%;
    }

    /* The shown category: a details page, which fills the rest and scrolls on its own. */
    .tm-settings-page__section {
      min-inline-size: 0;
      min-block-size: 0;
    }
  `,
  template: `
    @if (!readable()) {
      <!-- No category the user may read: the route's forbidden view, naming General's Read. -->
      <tm-route-error [view]="views.forbidden" [params]="permission()" />
    } @else {
      <!-- A link per readable category. -->
      <tm-section-nav [caption]="title()" [links]="links()" />
      <div class="tm-settings-page__section">
        @if (entitiesLoaded()) {
          <tm-details-page [source]="source" [layout]="layout" />
        } @else if (entitiesFailed()) {
          <!-- The entities' metadata failed to load: the offline view, whose Try again reloads the document after a
               module, else loads the metadata again. -->
          <tm-route-error [view]="views.offline" (retry)="retry()" />
        } @else {
          <!-- The section's skeleton, until the entities' metadata the page renders over has loaded. -->
          <tm-page-skeleton kind="details" />
        }
      </div>
    }
  `,
})
export class TmSettingsPage {
  readonly #state = inject(ɵTmSettingsPageState);
  readonly #permissions = inject(TmPermissions);
  readonly #l10n = inject(TmLocalization);
  readonly #api = inject(TmApi);
  readonly #injector = inject(Injector);
  readonly #entities = inject(TmEntities);
  readonly #urls = inject(TmUrls);

  /** The category the URL names, the route's parameter; the first readable one when omitted. */
  readonly category: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** Where the page reads and writes the settings, following the shown category. */
  protected readonly source = tmSettingsSource(this.#state.category);

  /** The layout, loaded beside the record's first read. */
  protected readonly layout: TmLazyComponent = () => import('./tm-settings-layout').then((module) => module.TmSettingsLayout);

  /** Whether the entities' metadata is loaded: the page renders over core.Settings's descriptor. */
  protected readonly entitiesLoaded = this.#entities.loaded;

  /** Whether the entities' metadata failed to load. */
  protected readonly entitiesFailed = signal(false);

  /** What the entities' metadata failed to load with, which decides what Try again does. */
  #entitiesError: unknown = null;

  /** The route's error views. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Whether the user may read any category. */
  protected readonly readable = computed(() => this.#state.access.readable().length > 0);

  /** The page's title, "Settings", which captions the nav. */
  protected readonly title = this.#l10n.ɵtext('tm.admin.settings.title');

  /** The nav's links: the readable categories, the shown one current, one that holds an error marked. */
  protected readonly links = computed<readonly TmSectionLink[]>(() =>
    this.#state.access.readable().map((category) => ({
      id: category.name,
      label: tmSettingCategoryLabel(this.#l10n, category),
      href: this.#urls.page(`settings/${category.name}`),
      current: category.name === this.#state.category(),
      invalid: this.#state.invalid(category.name),
    })),
  );

  /** The forbidden view's permission: General's Read. */
  protected readonly permission = computed(() => ({ permission: this.#permissions.label(TM_SETTINGS_GENERAL_RESOURCE, 'Read')() }));

  /** Follows the URL's category, names one shown without a link in the URL, and registers Refresh caches. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    this.loadEntities();
    this.#state.follow(this.category);
    const router = inject(Router);

    // --- A category shown without a link, as an error's field shows its own, is named in the URL, replacing the entry; focus
    // stays on that field ---
    effect(() => {
      const selected = this.#state.category();
      const routed = this.category() ?? this.#state.access.readable()[0]?.name;
      if (selected !== '' && selected !== routed) {
        untracked(() => void router.navigateByUrl(this.#urls.page(`settings/${selected}`), { replaceUrl: true, state: { tmPageFocus: false } }));
      }
    });

    // --- Refresh caches, in the page's menu ---
    const writable = this.#state.access.writable;
    const granted = this.#permissions.can(TM_SETTINGS_GENERAL_RESOURCE, 'Save');
    const tenant = inject(TmLaunchCache).docs;
    inject(TmPageActions).register({
      id: 'settings.refresh-caches',
      labelKey: 'tm.admin.settingsPage.refresh',
      group: 'menu',
      enabled: computed(() => granted() && writable()),
      disabledReason: computed(() => {
        if (!writable()) {
          // The tenant's state wins, as it does for the record's own actions.
          const names = tenant.settings()?.names ?? [];
          const name = names[this.#l10n.contentSlot() - 1] ?? names[0] ?? '';
          return this.#l10n.ɵtext(tenant.tenant()?.state === 'Frozen' ? 'tm.entity.tenantFrozen' : 'tm.entity.tenantReadOnly', { tenant: name })();
        }
        return granted()
          ? null
          : this.#l10n.ɵtext('tm.entity.permissionNeeded', { permission: this.#permissions.label(TM_SETTINGS_GENERAL_RESOURCE, 'Save')() })();
      }),
      invoke: () => this.#refreshCaches(),
    });
  }

  /** Loads the entities' metadata, which a warm app holds already, or again after a failed load. */
  protected loadEntities(): void {
    this.entitiesFailed.set(false);
    this.#entities.load().catch((error: unknown) => {
      this.#entitiesError = error;
      this.entitiesFailed.set(true);
      // With no update to blame, the recovery reload, a workaround for a Chromium bug (@tellma/core's boot/tm-script-recovery.ts).
      void ɵtmChunkFailure(this.#injector, error);
    });
  }

  /** The offline view's Try again: the document again after the metadata's module failed, else the metadata again. */
  protected retry(): void {
    if (ɵtmRetryInPlace(this.#injector, this.#entitiesError)) {
      this.loadEntities();
    }
  }

  /**
   * Refresh caches: confirms, moves every cached copy's tag on the server,
   * and says so. A refusal is presented as any failed write is.
   *
   * @returns How it ended.
   */
  async #refreshCaches(): Promise<{ readonly outcome: 'done' } | { readonly outcome: 'cancelled' } | { readonly outcome: 'failed'; readonly error: unknown }> {
    const text = (key: string, params?: Readonly<Record<string, unknown>>): string => untracked(this.#l10n.ɵtext(`tm.admin.settingsPage.${key}`, params));
    const { TmConfirm } = await import('@tellma/core-ui/confirm');
    const confirmed = await this.#injector.get(TmConfirm).confirm({
      title: text('refreshTitle'),
      message: text('refreshMessage', { displayName: untracked(this.#l10n.displayName) }),
      confirmLabel: text('refresh'),
    });
    if (!confirmed) {
      return { outcome: 'cancelled' };
    }
    try {
      await this.#api.write('settings/refresh-caches', {});
    } catch (error) {
      if (error instanceof TmApiError) {
        const { TmErrorPresenter } = await import('@tellma/core/errors');
        await this.#injector.get(TmErrorPresenter).present(error, { kind: 'action' });
      }
      return { outcome: 'failed', error };
    }
    this.#injector.get(TmToasts).show({ tone: 'success', title: text('refreshed'), duration: TM_TOAST_FEEDBACK_MS });
    return { outcome: 'done' };
  }
}
