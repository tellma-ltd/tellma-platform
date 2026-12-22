// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, type DestroyRef, inject, Injectable, linkedSignal, type Signal, signal, type Type, type WritableSignal } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TM_APP_DECLARATIONS, type TmJson, type TmLazyComponent, type TmSettingCategoryMetadata, type TmSettingKeyMetadata } from '@tellma/core';
import { injectTmDetails, type TmDetailsContext } from '@tellma/core/details';

import { type TmSettingsAccess, tmSettingsAccess } from './tm-settings-access';
import type { TmSettingsModel } from './tm-settings-diff';

// What a settings category's body reads (spec 0032 §7.5): the record through its details
// context, the readable categories in the nav's order, the shown one, each
// key's metadata, form node and stored state, whether a category takes
// input, and a distribution's own body for one, loaded on first use. The
// page provides the state; the layout and every body read it through
// `injectTmSettings`.

/** What a settings category's body reads: the record, the categories, and each key's metadata, node and state. */
export interface TmSettingsContext {
  /** The record, over the settings source. */
  readonly details: TmDetailsContext<TmSettingsModel>;
  /** The categories the user may read, in the nav's order. */
  readonly categories: Signal<readonly TmSettingCategoryMetadata[]>;
  /** The shown category; setting it shows another and names it in the URL. */
  readonly category: WritableSignal<string>;
  /**
   * A key's metadata.
   *
   * @param name - The key's name, such as `acme.invoicing.prefix`.
   * @returns The metadata.
   * @throws Error when the metadata lists no such key.
   */
  key(name: string): TmSettingKeyMetadata;
  /**
   * One key's form node, which a category's body binds or reads.
   *
   * @param name - The key's name.
   * @returns The node; `undefined` while the record loads, and for a secret the user has not touched, whose value never travels.
   */
  entry<T = TmJson>(name: string): FieldTree<T> | undefined;
  /**
   * Whether a key has a stored row, as the last read or save said.
   *
   * @param name - The key's name.
   * @returns Whether it has.
   */
  isSet(name: string): Signal<boolean>;
  /**
   * Whether a category's keys take input: edit mode, and the user may save it.
   *
   * @param category - The category's name.
   * @returns Whether they do.
   */
  editable(category: string): Signal<boolean>;
  /**
   * The distribution's own body for a category, once it loads.
   *
   * @param category - The category's name.
   * @returns The loaded component's signal, `null` while it loads; `null` itself when no feature replaces the category's body.
   */
  tab(category: string): Signal<Type<unknown> | null> | null;
}

/** A category's body a feature declares, as it loads. */
interface TmSettingsTabLoad {
  /** The component once it loads. */
  readonly component: WritableSignal<Type<unknown> | null>;
  /** Whether its chunk failed to load, so the category shows its generic body. */
  readonly failed: WritableSignal<boolean>;
}

/**
 * The settings page's state, which the page provides: the routed and the
 * shown category, the categories and keys, the features' own bodies, and
 * which categories hold an error.
 * Internal: the page, its layout and `injectTmSettings` read it.
 */
@Injectable()
export class ɵTmSettingsPageState {
  /** The categories and keys, and the user's grants on them. */
  readonly access: TmSettingsAccess = tmSettingsAccess();

  /** What says whether each category's rendered fields hold an error, by category. */
  readonly #errors = signal<ReadonlyMap<string, Signal<boolean>>>(new Map());

  /** The signal of the category the URL names, which the page hands over. */
  readonly #routed = signal<Signal<string | undefined>>(signal(undefined));

  /** The category the URL names; `undefined` on the bare settings route. */
  readonly routed: Signal<string | undefined> = computed(() => this.#routed()());

  /** The shown category: the routed one, else the first readable one. */
  readonly category: WritableSignal<string> = linkedSignal(() => this.routed() ?? this.access.readable()[0]?.name ?? '');

  /** Whether the shown category is one the user may read. */
  readonly known = computed(() => this.access.readable().some((category) => category.name === this.category()));

  /** The bodies features declare, by category. */
  readonly #declared = new Map<string, TmLazyComponent>(inject(TM_APP_DECLARATIONS).settingsTabs.map((tab) => [tab.category, tab.component]));

  /** The bodies asked for so far, by category. */
  readonly #loads = new Map<string, TmSettingsTabLoad>();

  /**
   * Follows the URL's category.
   *
   * @param category - The route's parameter.
   */
  follow(category: Signal<string | undefined>): void {
    this.#routed.set(category);
  }

  /**
   * Whether a category's rendered fields hold an error, which its link in the nav shows.
   *
   * @param category - The category's name.
   * @returns Whether they do.
   */
  invalid(category: string): boolean {
    return this.#errors().get(category)?.() ?? false;
  }

  /**
   * Takes a rendered category's error state, until `destroyRef` ends.
   *
   * @param category - The category's name.
   * @param invalid - Whether its fields hold an error.
   * @param destroyRef - What ends it.
   */
  hold(category: string, invalid: Signal<boolean>, destroyRef: DestroyRef): void {
    this.#errors.update((errors) => new Map(errors).set(category, invalid));
    destroyRef.onDestroy(() => this.#errors.update((errors) => new Map([...errors].filter(([, held]) => held !== invalid))));
  }

  /**
   * A category's own body, loading it on first use.
   *
   * @param category - The category's name.
   * @returns Its load, or `null` when no feature replaces the category's body.
   */
  load(category: string): TmSettingsTabLoad | null {
    const declared = this.#declared.get(category);
    if (declared === undefined) {
      return null;
    }
    let load = this.#loads.get(category);
    if (load === undefined) {
      const loading: TmSettingsTabLoad = { component: signal(null), failed: signal(false) };
      load = loading;
      this.#loads.set(category, loading);
      declared().then(
        (loaded) => loading.component.set(typeof loaded === 'function' ? loaded : loaded.default),
        // A chunk that fails to load leaves the generic body in its place.
        () => loading.failed.set(true),
      );
    }
    return load;
  }
}

/**
 * The settings page's context, for a category's body and the page's
 * own layout. Call it in an injection context under the settings page.
 *
 * @returns The context.
 * @throws Error outside a settings page.
 *
 * @example
 * ```ts
 * private readonly s = injectTmSettings();
 * protected readonly preview = computed(() => `${this.s.entry<string>('acme.invoicing.prefix')?.().value() ?? ''}42`);
 * ```
 */
export function injectTmSettings(): TmSettingsContext {
  const state = inject(ɵTmSettingsPageState, { optional: true });
  if (state === null) {
    throw new Error('injectTmSettings() reads the settings page: call it in a component the settings page renders.');
  }
  const details = injectTmDetails<TmSettingsModel>();
  const { access } = state;
  const sets = new Map<string, Signal<boolean>>();
  const editables = new Map<string, Signal<boolean>>();
  return {
    details,
    categories: access.readable,
    category: state.category,
    key: (name) => {
      const key = access.keys().get(name);
      if (key === undefined) {
        throw new Error(`No setting key is named '${name}'.`);
      }
      return key;
    },
    // The form holds no entries until the record lands.
    entry: <T>(name: string) => (details.form as unknown as { readonly entries?: Readonly<Record<string, FieldTree<T> | undefined>> }).entries?.[name],
    isSet: (name) => {
      let set = sets.get(name);
      if (set === undefined) {
        set = computed(() => {
          const keys = details.extras()['setKeys'];
          return Array.isArray(keys) && keys.includes(name);
        });
        sets.set(name, set);
      }
      return set;
    },
    editable: (category) => {
      let editable = editables.get(category);
      if (editable === undefined) {
        const savable = access.savable(category);
        editable = computed(() => details.mode() !== 'view' && savable());
        editables.set(category, editable);
      }
      return editable;
    },
    tab: (category) => {
      const load = state.load(category);
      return load === null ? null : load.component.asReadonly();
    },
  };
}
