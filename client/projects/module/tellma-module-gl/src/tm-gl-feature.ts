// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { type TmEntityDeclaration, type TmFeature, tmEntity, tmFeature } from '@tellma/core';
import Network from 'lucide/dist/esm/icons/network.mjs';
import Scale from 'lucide/dist/esm/icons/scale.mjs';

// The GL pack's eager declarations (spec 0032 §6): the centers, under the
// launcher's Administration section, and the Financials section, which
// stays empty, and is dropped, until a distribution fills it. The layout
// loads with the first center's page; the search page's columns and order
// and the picker's description are the centers' lazy part, in
// tm-gl-center-part.ts, which loads with the entity metadata. The search
// page opens as a tree, since the metadata gives the entity a parent, with
// Delete with descendants beside Delete.

/**
 * The centers' declaration: the launcher's entry under Administration and
 * the details layout, which loads with the first center's page; the search
 * page's columns and order and the picker's description load with the
 * entity metadata, as its lazy part. A distribution's override patches it
 * member by member, its eager members over the lazy part's.
 *
 * @example
 * ```ts
 * export const centersOverride = tmEntity('gl.Center', {
 *   columns: ['Name', 'Code', 'CenterType', 'Manager', 'IsActive'],
 *   details: () => import('./my-center-details'),
 * });
 * ```
 */
export const tmGlCenters: TmEntityDeclaration = tmEntity('gl.Center', {
  section: 'administration',
  order: 30,
  icon: 'network',
  details: () => import('@tellma/module-gl/centers').then((m) => m.TmGlCenterDetails),
  lazy: () => import('./tm-gl-center-part'),
});

/**
 * The GL pack's client feature, under the server feature's name: the
 * launcher's Financials section, the centers, and the icons they draw. A
 * distribution that composes the GL module lists it in `provideTellma`,
 * before its own feature.
 *
 * @example
 * ```ts
 * provideTellma({ metadata, languages: [tmEnglish()], features: [tmGlFeature(), acmeFeature] });
 * ```
 *
 * @returns The feature.
 */
export function tmGlFeature(): TmFeature {
  return tmFeature({
    key: 'gl',
    // --- The launcher's Financials section, which a distribution's pages and reports fill ---
    sections: [{ id: 'financials', labelKey: 'Gl_Nav_Financials', icon: 'scale', order: 10 }],
    entities: [tmGlCenters],
    // --- The icons of the section and the centers' entry, which no platform surface registers ---
    icons: { network: Network, scale: Scale },
  });
}
