// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, effect, inject, Injector, input, type InputSignal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import {
  TmApi,
  TmApiError,
  TmLaunchCache,
  TmLocalization,
  TmPageActions,
  TmPermissions,
  ɵTM_ROUTE_ERROR_VIEWS,
  ɵTmRouteError,
  TM_TOAST_FEEDBACK_MS,
  TmUrls,
} from '@tellma/core';
import { TmToasts } from '@tellma/core-ui/toast';
import { TmDetailsPage } from '@tellma/core/details';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { TM_SETTINGS_GENERAL_RESOURCE } from './tm-settings-access';
import { ɵTmSettingsPageState } from './tm-settings-context';
import { TmSettingsLayout } from './tm-settings-layout';
import { tmSettingsSource } from './tm-settings-source';

// The settings page (spec 0032 §7.1, §7.7): one details page over the
// settings source, whose layout shows a tab per readable category. The URL
// names the selected tab: the bare route selects the first without
// rewriting the URL, and a tab click names its category with `replaceUrl`
// on the same route, so the host, its mode and its working copy stay. A
// user who may read no category sees the route's forbidden view. The
// page's menu offers Refresh caches to whoever may save the General
// category on a tenant that admits writes.

/**
 * The settings page: the tenant's settings, one tab per category the user
 * may read, in one edit mode. The core feature's settings route loads it.
 */
@Component({
  selector: 'tm-settings-page',
  imports: [TmDetailsPage, ɵTmRouteError],
  providers: [ɵTmSettingsPageState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The page fills its container, as the details page does. */
    :host {
      display: block;
      block-size: 100%;
    }
  `,
  template: `
    @if (readable()) {
      <tm-details-page [source]="source" [layout]="layout" />
    } @else {
      <!-- No category the user may read: the route's forbidden view, naming General's Read. -->
      <tm-route-error [view]="views.forbidden" [params]="permission()" />
    }
  `,
})
export class TmSettingsPage {
  readonly #state = inject(ɵTmSettingsPageState);
  readonly #permissions = inject(TmPermissions);
  readonly #l10n = inject(TmLocalization);
  readonly #api = inject(TmApi);
  readonly #injector = inject(Injector);

  /** The category the URL names, the route's parameter; the first readable tab when omitted. */
  readonly category: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** Where the page reads and writes the settings, following the selected tab. */
  protected readonly source = tmSettingsSource(this.#state.category);

  /** The layout. */
  protected readonly layout = TmSettingsLayout;

  /** The route's error views. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Whether the user may read any category. */
  protected readonly readable = computed(() => this.#state.access.readable().length > 0);

  /** The forbidden view's permission: General's Read. */
  protected readonly permission = computed(() => ({ permission: this.#permissions.label(TM_SETTINGS_GENERAL_RESOURCE, 'Read')() }));

  /** Follows the URL's category, names a selected tab in the URL, and registers Refresh caches. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    this.#state.follow(this.category);
    const router = inject(Router);
    const urls = inject(TmUrls);

    // --- A tab the user selects is named in the URL, replacing the entry, on the same route ---
    effect(() => {
      const selected = this.#state.category();
      const routed = this.category() ?? this.#state.access.readable()[0]?.name;
      if (selected !== '' && selected !== routed) {
        untracked(() => void router.navigateByUrl(urls.page(`settings/${selected}`), { replaceUrl: true }));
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
        await this.#injector.get(TmErrorPresenter).present(error, { kind: 'save' });
      }
      return { outcome: 'failed', error };
    }
    this.#injector.get(TmToasts).show({ tone: 'success', title: text('refreshed'), duration: TM_TOAST_FEEDBACK_MS });
    return { outcome: 'done' };
  }
}
