// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, inject, Injectable, type Signal } from '@angular/core';
import { ɵTmClientMetadataStore, TmLocalization, TmPermissions, type TmSecurableMetadata } from '@tellma/core';

// The securables on the client (spec 0032 §5.2): the metadata's securables
// section, which is fixed per deployment, read as the permissions editor's
// pickers need it, so they render at once, even offline. Resources group by
// their feature, "All resources" first; a resource's actions follow the
// registry's order, then "All actions"; the wildcard resource offers every
// action name. A pair's filter root is its securable's; for every action of
// a resource it is the one root the resource's filterable securables share
// (spec 0014 §3.7 rule 2), and the wildcard resource has none. A pair is
// sensitive when its securable is, or when its wildcard covers one that is.
// The registry compares names without case, as the server does.

/** The wildcard, in a permission's resource or action: every one. */
export const TM_PERMISSION_WILDCARD = '*';

/** One resource the Resource picker offers. */
export interface TmResourceChoice {
  /** The resource, such as `acme.Customer`, or the wildcard. */
  readonly value: string;
  /** Its label, such as "Customers" or "Settings: General". */
  readonly label: string;
  /** Its raw name, the option's description; empty for the wildcard. */
  readonly description: string;
  /** Whether one of its actions is sensitive. */
  readonly sensitive: boolean;
}

/** The resources of one feature, an option group of the Resource picker. */
export interface TmResourceGroup {
  /** The feature's key, such as `gl`; empty for the wildcard's own group. */
  readonly feature: string;
  /** The feature's label; empty for the wildcard's group, which shows no heading. */
  readonly label: string;
  /** The group's resources, by label. */
  readonly resources: readonly TmResourceChoice[];
}

/** One action the Action picker offers for a resource. */
export interface TmActionChoice {
  /** The action, such as `Read`, or the wildcard. */
  readonly value: string;
  /** Its label, such as "Create and edit". */
  readonly label: string;
  /** Whether the pair needs identity confirmation. */
  readonly sensitive: boolean;
}

/**
 * Folds a name for the registry's comparisons, which ignore case.
 *
 * @param name - The name.
 * @returns The folded name.
 */
function fold(name: string): string {
  return name.toLowerCase();
}

/**
 * The securables of a resource, in the registry's order.
 *
 * @param securables - The securables section.
 * @param resource - The resource.
 * @returns Its securables.
 */
function ofResource(securables: readonly TmSecurableMetadata[], resource: string): readonly TmSecurableMetadata[] {
  const folded = fold(resource);
  return securables.filter((securable) => fold(securable.resource) === folded);
}

/**
 * The entity a permission's filter reads: the pair's securable's filter
 * root; for every action of a resource, the one root that the resource's
 * filterable securables share, none when they share none or name two; and
 * none for the wildcard resource or a pair the section does not list.
 *
 * @param securables - The securables section.
 * @param resource - The permission's resource.
 * @param action - The permission's action.
 * @returns The root, such as `acme.Customer`, or `null` when the permission takes no filter.
 */
export function tmPermissionFilterRoot(securables: readonly TmSecurableMetadata[], resource: string, action: string): string | null {
  if (resource === TM_PERMISSION_WILDCARD) {
    return null;
  }
  const own = ofResource(securables, resource);
  if (action !== TM_PERMISSION_WILDCARD) {
    const folded = fold(action);
    return own.find((securable) => fold(securable.action) === folded)?.filterRoot ?? null;
  }
  // --- Every action: the one root the filterable securables share; two roots refuse to choose ---
  let shared: string | null = null;
  for (const securable of own) {
    const root = securable.filterRoot;
    if (root === undefined) {
      continue;
    }
    if (shared === null) {
      shared = root;
    } else if (fold(shared) !== fold(root)) {
      return null;
    }
  }
  return shared;
}

/**
 * Whether a permission needs identity confirmation when used: its pair is
 * sensitive, or its wildcard covers a sensitive pair.
 *
 * @param securables - The securables section.
 * @param resource - The permission's resource.
 * @param action - The permission's action.
 * @returns Whether it is sensitive.
 */
export function tmPermissionSensitive(securables: readonly TmSecurableMetadata[], resource: string, action: string): boolean {
  const anyResource = resource === TM_PERMISSION_WILDCARD;
  const anyAction = action === TM_PERMISSION_WILDCARD;
  const resourceFolded = fold(resource);
  const actionFolded = fold(action);
  return securables.some(
    (securable) =>
      securable.isSensitive &&
      (anyResource || fold(securable.resource) === resourceFolded) &&
      (anyAction || fold(securable.action) === actionFolded),
  );
}

/**
 * The actions a resource offers, in the registry's order, without the
 * wildcard: the resource's own, or every action name for the wildcard
 * resource, each once.
 *
 * @param securables - The securables section.
 * @param resource - The resource.
 * @returns The actions' securables, the first of each name.
 */
export function tmResourceActions(securables: readonly TmSecurableMetadata[], resource: string): readonly TmSecurableMetadata[] {
  const source = resource === TM_PERMISSION_WILDCARD ? securables : ofResource(securables, resource);
  const seen = new Set<string>();
  return source.filter((securable) => {
    const folded = fold(securable.action);
    if (seen.has(folded)) {
      return false;
    }
    seen.add(folded);
    return true;
  });
}

/**
 * Whether a resource names an action: the wildcard action always, else an
 * action the resource offers.
 *
 * @param securables - The securables section.
 * @param resource - The resource.
 * @param action - The action.
 * @returns Whether the pair exists.
 */
export function tmResourceHasAction(securables: readonly TmSecurableMetadata[], resource: string, action: string): boolean {
  if (action === TM_PERMISSION_WILDCARD) {
    return true;
  }
  const folded = fold(action);
  return tmResourceActions(securables, resource).some((securable) => fold(securable.action) === folded);
}

/**
 * The securables as the permissions editor reads them: the pickers'
 * choices, each pair's filter root and sensitivity, and the cells' labels,
 * in the active language. Internal to the role page.
 */
@Injectable({ providedIn: 'root' })
export class ɵTmRoleSecurables {
  readonly #l10n = inject(TmLocalization);
  readonly #permissions = inject(TmPermissions);

  /** The securables section, fixed per deployment. */
  readonly list: readonly TmSecurableMetadata[] = inject(ɵTmClientMetadataStore).peek()?.securables ?? [];

  /**
   * The Resource picker's groups: "All resources" alone first, then each
   * feature's resources by label, the features by label too.
   */
  readonly groups: Signal<readonly TmResourceGroup[]> = computed(() => {
    const collator = new Intl.Collator(this.#l10n.locale());
    const features = new Map<string, { label: string; resources: Map<string, TmResourceChoice> }>();
    for (const securable of this.list) {
      let feature = features.get(securable.feature);
      if (feature === undefined) {
        feature = { label: this.#text(securable.featureLabelKey, securable.featureLabelFallback ?? securable.feature), resources: new Map() };
        features.set(securable.feature, feature);
      }
      const folded = fold(securable.resource);
      const known = feature.resources.get(folded);
      if (known === undefined) {
        feature.resources.set(folded, {
          value: securable.resource,
          label: this.#permissions.label(securable.resource)(),
          description: securable.resource,
          sensitive: securable.isSensitive,
        });
      } else if (securable.isSensitive && !known.sensitive) {
        feature.resources.set(folded, { ...known, sensitive: true });
      }
    }
    const byLabel = (a: { readonly label: string }, b: { readonly label: string }): number => collator.compare(a.label, b.label);
    const all: TmResourceGroup = {
      feature: '',
      label: '',
      resources: [
        {
          value: TM_PERMISSION_WILDCARD,
          label: this.#text('tm.admin.roles.allResources'),
          description: '',
          sensitive: this.list.some((securable) => securable.isSensitive),
        },
      ],
    };
    return [
      all,
      ...[...features.entries()]
        .map(([key, feature]) => ({ feature: key, label: feature.label, resources: [...feature.resources.values()].sort(byLabel) }))
        .sort(byLabel),
    ];
  });

  /**
   * A resource's actions as the Action picker offers them: the registry's
   * order, then "All actions".
   *
   * @param resource - The resource; `null` before one is chosen, which offers every action name.
   * @returns The choices.
   */
  actions(resource: string | null): readonly TmActionChoice[] {
    const named = resource ?? TM_PERMISSION_WILDCARD;
    return [
      ...tmResourceActions(this.list, named).map((securable) => ({
        value: securable.action,
        label: this.#text(securable.actionLabelKey, securable.actionLabelFallback ?? securable.action),
        sensitive: tmPermissionSensitive(this.list, named, securable.action),
      })),
      { value: TM_PERMISSION_WILDCARD, label: this.#text('tm.admin.roles.allActions'), sensitive: tmPermissionSensitive(this.list, named, TM_PERMISSION_WILDCARD) },
    ];
  }

  /**
   * A resource's label, as its cell shows it: the wildcard's words, the
   * securables' label, else the raw name of a resource that no longer exists.
   *
   * @param resource - The resource.
   * @returns The label.
   */
  resourceLabel(resource: string): string {
    return resource === TM_PERMISSION_WILDCARD ? this.#text('tm.admin.roles.allResources') : this.#permissions.label(resource)();
  }

  /**
   * An action's label for a resource, as its cell shows it: the wildcard's
   * words, the pair's label, else the raw name of an action that no longer exists.
   *
   * @param resource - The resource.
   * @param action - The action.
   * @returns The label.
   */
  actionLabel(resource: string, action: string): string {
    if (action === TM_PERMISSION_WILDCARD) {
      return this.#text('tm.admin.roles.allActions');
    }
    const folded = fold(action);
    const listed = tmResourceActions(this.list, resource).find((securable) => fold(securable.action) === folded);
    return listed === undefined ? action : this.#text(listed.actionLabelKey, listed.actionLabelFallback ?? listed.action);
  }

  /**
   * The entity a permission's filter reads, or `null` when it takes none.
   *
   * @param resource - The resource.
   * @param action - The action.
   * @returns The root.
   */
  filterRoot(resource: string, action: string): string | null {
    return tmPermissionFilterRoot(this.list, resource, action);
  }

  /**
   * Whether a permission needs identity confirmation, its wildcards covering every pair they name.
   *
   * @param resource - The resource.
   * @param action - The action.
   * @returns Whether it is sensitive.
   */
  sensitive(resource: string, action: string): boolean {
    return tmPermissionSensitive(this.list, resource, action);
  }

  /**
   * Whether a resource names an action.
   *
   * @param resource - The resource.
   * @param action - The action.
   * @returns Whether the pair exists.
   */
  hasAction(resource: string, action: string): boolean {
    return tmResourceHasAction(this.list, resource, action);
  }

  /**
   * A string in the active language.
   *
   * @param key - The key.
   * @param fallback - The English the emit wrote when no resource declares the key.
   * @returns The text.
   */
  #text(key: string, fallback?: string): string {
    return this.#l10n.ɵtext(key, undefined, fallback)();
  }
}
