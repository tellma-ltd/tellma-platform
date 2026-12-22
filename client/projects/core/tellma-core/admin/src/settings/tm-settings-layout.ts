// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, Directive, effect, ElementRef, inject, input, type InputSignal, type OnInit, type Signal, signal, type Type, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TmLaunchCache, TmLocalization, TmUrls } from '@tellma/core';
import { ɵTM_DETAILS_RECORD, ɵTM_DETAILS_SCOPE, TmDetailsKit, type ɵTmDetailsRecordState, ɵTmDetailsScope } from '@tellma/core/details';

import { TmScopeLine } from '../hub/tm-scope-line';
import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { TM_SETTINGS_GENERAL } from './tm-settings-access';
import { injectTmSettings, ɵTmSettingsPageState } from './tm-settings-context';
import type { TmSettingsModel } from './tm-settings-diff';
import { TmSettingsCategory } from './tm-settings-category';
import { TmSettingsGeneral } from './tm-settings-general';
import { tmSettingCategoryLabel } from './tm-settings-keys';
import { ɵtmAttachSettingsRecord } from './tm-settings-source';

// The settings page's layout (spec 0032 §7.5): the cards of the category
// the page's nav shows, straight on the band, under the line that says whom
// they reach. General has its own body, every other category renders
// generically from its keys, and a feature's `settingsTabs` declaration
// replaces a category's body with its own component, loaded on first use; a
// body whose chunk fails to load leaves the generic one in its place. Each
// body renders on its category's first visit and stays, hidden, so an edit
// that spans categories keeps what each one holds; a failed save renders
// them all, so an error in a category not visited yet finds its field. A
// category the user may not read, or that does not exist, shows a message
// and a link to the first one instead.

/** What a category renders: a feature's body, loading or loaded, or the generic one. */
interface TmSettingsBody {
  /** Whether a feature's body replaces the generic one. */
  readonly custom: boolean;
  /** The feature's component once it loads. */
  readonly component: Signal<Type<unknown> | null>;
}

/** The component of a category with no body of a feature's own. */
const NONE: Signal<Type<unknown> | null> = signal(null);

/**
 * One category's place in the layout: the scope its cards report their
 * errors to, which the nav's link shows, and which shows the category when
 * a field in it is focused, such as from a failed save's summary. Internal:
 * the settings layout renders one per visited category.
 */
@Directive({
  selector: '[tmSettingsSection]',
  providers: [{ provide: ɵTM_DETAILS_SCOPE, useFactory: () => inject(ɵTmSettingsSection).scope }],
})
export class ɵTmSettingsSection implements OnInit {
  readonly #state = inject(ɵTmSettingsPageState);
  readonly #destroyRef = inject(DestroyRef);

  /** The category's name. */
  readonly tmSettingsSection: InputSignal<string> = input.required<string>();

  /** What the category holds: its fields' errors, and how a focused field shows it. */
  readonly scope: ɵTmDetailsScope = new ɵTmDetailsScope(null, () => this.#state.category.set(this.tmSettingsSection()), this.#destroyRef);

  /** Reports the category's errors to the page, whose nav shows them. */
  ngOnInit(): void {
    this.#state.hold(this.tmSettingsSection(), this.scope.invalid, this.#destroyRef);
  }
}

/**
 * The settings page's layout: the shown category's cards, from General's
 * body, a feature's own or the generic one.
 */
@Component({
  selector: 'tm-settings-layout',
  imports: [NgComponentOutlet, RouterLink, TmDetailsKit, TmScopeLine, TmSettingsCategory, TmSettingsGeneral, ɵTmSettingsSection],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* A category's cards stack with the band's gap between them; one not shown keeps its state out of sight. */
    .tm-settings-layout__section {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-inline-size: 0;
    }

    .tm-settings-layout__section[hidden] {
      display: none;
    }

    .tm-settings-layout__unknown {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-2);
      margin: 0;
      color: var(--text-body);
    }
  `,
  template: `
    @if (known()) {
      <!-- Whom the settings reach, in the room the band keeps over its first card. -->
      <tm-scope-line>{{ scope() }}</tm-scope-line>
    }
    <!-- Each visited category's cards, the shown one's in sight; a body renders on its first visit and stays. -->
    @for (name of rendered(); track name) {
      <div class="tm-settings-layout__section" [tmSettingsSection]="name" [hidden]="name !== settings.category()" [attr.data-tm-settings-section]="name">
        @let body = bodyOf(name);
        @if (body.custom) {
          <!-- A feature's own body, once it loads. -->
          @if (body.component(); as component) {
            <ng-container *ngComponentOutlet="component" />
          }
        } @else if (name === general) {
          <tm-settings-general />
        } @else {
          <tm-settings-category [category]="name" />
        }
      </div>
    }
    @if (!known()) {
      <!-- A category the user may not read, or none at all: say so, and link to the first one. -->
      <tm-details-card>
        <div class="tm-settings-layout__unknown" role="status">
          <p>{{ unknownText() }}</p>
          @if (first(); as link) {
            <a [routerLink]="link.url" replaceUrl>{{ link.text }}</a>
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
  readonly #tenant = inject(TmLaunchCache).docs;

  /** The settings context. */
  protected readonly settings = injectTmSettings();

  /** The General category's name, which has a body of its own. */
  protected readonly general = TM_SETTINGS_GENERAL;

  /** Whether the shown category is one the user may read. */
  protected readonly known = this.#state.known;

  /** The categories visited so far. */
  readonly #visited = signal<ReadonlySet<string>>(new Set());

  /** The categories whose bodies render, in the nav's order: the shown one and each visited before. */
  protected readonly rendered = computed(() => {
    const shown = this.settings.category();
    const visited = this.#visited();
    return this.settings
      .categories()
      .map((category) => category.name)
      .filter((name) => name === shown || visited.has(name));
  });

  /** "Applies to everyone in {tenant}.", the tenant by its name in the content language. */
  protected readonly scope = computed(() => {
    const names = this.#tenant.settings()?.names ?? [];
    return this.#l10n.ɵtext('tm.admin.settingsPage.scope', { tenant: names[this.#l10n.contentSlot() - 1] ?? names[0] ?? '' })();
  });

  /** The unknown category's message. */
  protected readonly unknownText = computed(() => this.#l10n.ɵtext('tm.admin.settingsPage.unknown')());

  /** The first category's link and text, or `null` when none is readable. */
  protected readonly first = computed(() => {
    const first = this.settings.categories()[0];
    if (first === undefined) {
      return null;
    }
    const category = tmSettingCategoryLabel(this.#l10n, first);
    return { url: this.#urls.page(`settings/${first.name}`), text: this.#l10n.ɵtext('tm.admin.settingsPage.firstTab', { category })() };
  });

  /**
   * Registers the strings, hands the source the record so its step-up
   * notice follows the working copy, lets a failed save render every
   * category, and starts each category at its top.
   */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    const source = this.settings.details.source;
    const record = inject(ɵTM_DETAILS_RECORD) as ɵTmDetailsRecordState<TmSettingsModel>;
    const destroyRef = inject(DestroyRef);
    ɵtmAttachSettingsRecord(source, record);
    destroyRef.onDestroy(() => ɵtmAttachSettingsRecord(source, null));

    // --- A failed save's errors in a category not visited yet: every body renders, so their fields register ---
    record.registerTabs(
      'settings',
      { instantiate: () => this.#visited.set(new Set(untracked(this.settings.categories).map((category) => category.name))), show: () => false },
      destroyRef,
    );

    // --- A category shown is one visited, and one the user turns to starts at its top, as a page does ---
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let previous: string | null = null;
    effect(() => {
      const shown = this.settings.category();
      untracked(() => this.#visited.update((visited) => (visited.has(shown) ? visited : new Set(visited).add(shown))));
      if (previous !== null && previous !== shown) {
        element.closest('.tm-details__band')?.scrollTo({ top: 0 });
      }
      previous = shown;
    });
  }

  /**
   * What a category renders: a feature's body while it loads or once it has, else the generic one.
   *
   * @param category - The category's name.
   * @returns The body.
   */
  protected bodyOf(category: string): TmSettingsBody {
    const load = this.#state.load(category);
    return load === null || load.failed() ? { custom: false, component: NONE } : { custom: true, component: load.component };
  }
}
