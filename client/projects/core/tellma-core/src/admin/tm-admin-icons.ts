// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import type { TmIconRegistry, TmIconSource } from '@tellma/core-ui/icon';
import KeyRound from 'lucide/dist/esm/icons/key-round.mjs';
import Play from 'lucide/dist/esm/icons/play.mjs';
import RotateCw from 'lucide/dist/esm/icons/rotate-cw.mjs';
import Send from 'lucide/dist/esm/icons/send.mjs';
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs';
import UserCheck from 'lucide/dist/esm/icons/user-check.mjs';

// The icons of the stock entities' promoted actions (spec 0032 §3), which a
// search page's toolbar and a details page's actions draw. No surface of the
// first frame draws them, so they load in a chunk of their own that the core
// feature registers once the app has started, rather than with the
// platform's first-frame names. A name the app already registered keeps its
// own glyph. The launcher's entry icons load with the launcher's.

/** The stock actions' icons, by name. */
const ICONS: Readonly<Record<string, TmIconSource>> = {
  'key-round': KeyRound,
  play: Play,
  'rotate-cw': RotateCw,
  send: { node: Send, mirrorInRtl: true },
  'sliders-horizontal': SlidersHorizontal,
  'user-check': UserCheck,
};

/**
 * Registers the stock actions' icon names that the app has not registered.
 *
 * @param registry - The app's icon registry.
 */
export function tmRegisterAdminIcons(registry: TmIconRegistry): void {
  registry.register(Object.fromEntries(Object.entries(ICONS).filter(([name]) => registry.get(name) === undefined)));
}
