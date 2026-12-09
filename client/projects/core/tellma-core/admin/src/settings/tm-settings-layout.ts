// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, type Signal, signal, type Type } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TmLocalization, TmUrls } from '@tellma/core';
import { ɵTM_DETAILS_RECORD, TmDetailsKit, type ɵTmDetailsRecordState } from '@tellma/core/details';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { injectTmSettings, ɵTmSettingsPageState } from './tm-settings-context';
import type { TmSettingsModel } from './tm-settings-diff';
import { TmSettingsCategory } from './tm-settings-category';
import { TmSettingsGeneral } from './tm-settings-general';
import { tmHumanizeName } from './tm-settings-keys';
import { ɵtmAttachSettingsRecord } from './tm-settings-source';

// The settings page's layout (spec 0032 §7.5): one tab per readable
// category in a flush card, the selected one the URL names. General has its
// own body, every other category renders generically from its keys, and a
// feature's `settingsTabs` declaration replaces a tab's body with its own
// component, loaded on first use; a body whose chunk fails to load leaves
// the generic one in its place. A category the user may not read, or that
// does not exist, shows a message and a link to the first tab instead.

/** What a tab renders: a feature's body, loading or loaded, or the generic one. */
interface TmSettingsTabBody {
  /** Whether a feature's body replaces the generic one. */
  readonly custom: boolean;
  /** The feature's component once it loads. */
  readonly component: Signal<Type<unknown> | null>;
}

/** The component of a tab with no body of a feature's own. */
const NONE: Signal<Type<unknown> | null> = signal(null);

/**
 * The settings page's layout: the readable categories as tabs, each with
 * General's body, a feature's own or the generic one.
 */
@Component({
  selector: 'tm-settings-layout',
  imports: [NgComponentOutlet, RouterLink, TmDetailsKit, TmSettingsCategory, TmSettingsGeneral],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .tm-settings-layout__unknown {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-2);
      margin: 0;
      color: var(--text-default);
    }
  `,
  template: `
    @if (known()) {
      <!-- The tabs, the selected one in the URL; each body renders on its first visit and stays. -->
      <tm-details-card flush>
        <div tmDetailsCardSection>
          <tm-details-tabs id="settings" [selected]="settings.category()" (selectedChange)="select($event)">
            @for (category of settings.categories(); track category.name) {
              <tm-details-tab [id]="category.name" [labelKey]="category.labelKey" [labelFallback]="humanize(category.name)">
                <ng-template tmDetailsTabContent>
                  @let body = bodyOf(category.name);
                  @if (body.custom) {
                    <!-- A feature's own body, once it loads. -->
                    @if (body.component(); as component) {
                      <ng-container *ngComponentOutlet="component" />
                    }
                  } @else if (category.name === 'general') {
                    <tm-settings-general />
                  } @else {
                    <tm-settings-category [category]="category.name" />
                  }
                </ng-template>
              </tm-details-tab>
            }
          </tm-details-tabs>
        </div>
      </tm-details-card>
    } @else {
      <!-- A category the user may not read, or none at all: say so, and link to the first tab. -->
      <tm-details-card>
        <div class="tm-settings-layout__unknown" tmDetailsCardSection role="status">
          <p>{{ unknownText() }}</p>
          @if (firstTab(); as first) {
            <a [routerLink]="first.url" replaceUrl>{{ first.text }}</a>
          }
        </div>
      </tm-details-card>
    }
  `,
})
export class TmSettingsLayout {
  readonly #state = inject(ɵTmSettingsPageState);
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);

  /** The settings context. */
  protected readonly settings = injectTmSettings();

  /** Whether the selected category is one the user may read. */
  protected readonly known = this.#state.known;

  /** The unknown category's message. */
  protected readonly unknownText = computed(() => this.#l10n.ɵtext('tm.admin.settingsPage.unknown')());

  /** The first tab's link and text, or `null` when no category is readable. */
  protected readonly firstTab = computed(() => {
    const first = this.settings.categories()[0];
    if (first === undefined) {
      return null;
    }
    const category = this.#l10n.ɵtext(first.labelKey, undefined, tmHumanizeName(first.name))();
    return { url: this.#urls.page(`settings/${first.name}`), text: this.#l10n.ɵtext('tm.admin.settingsPage.firstTab', { category })() };
  });

  /** Registers the strings, and hands the source the record so its step-up notice follows the working copy. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    const source = this.settings.details.source;
    ɵtmAttachSettingsRecord(source, inject(ɵTM_DETAILS_RECORD) as ɵTmDetailsRecordState<TmSettingsModel>);
    inject(DestroyRef).onDestroy(() => ɵtmAttachSettingsRecord(source, null));
  }

  /**
   * A category's name humanized, the tab's label when no strings hold its key.
   *
   * @param name - The category's name.
   * @returns The words.
   */
  protected humanize(name: string): string {
    return tmHumanizeName(name);
  }

  /**
   * Selects a tab, which names it in the URL.
   *
   * @param category - The tab's category.
   */
  protected select(category: string | undefined): void {
    if (category !== undefined) {
      this.settings.category.set(category);
    }
  }

  /**
   * What a tab renders: a feature's body while it loads or once it has, else the generic one.
   *
   * @param category - The tab's category.
   * @returns The body.
   */
  protected bodyOf(category: string): TmSettingsTabBody {
    const load = this.#state.load(category);
    return load === null || load.failed() ? { custom: false, component: NONE } : { custom: true, component: load.component };
  }
}
