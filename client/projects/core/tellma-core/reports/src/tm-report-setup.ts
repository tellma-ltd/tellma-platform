// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { inject } from '@angular/core';
import { TmLocalization } from '@tellma/core';
import { TmIconRegistry, type TmIconSource } from '@tellma/core-ui/icon';
import CircleAlert from 'lucide/dist/esm/icons/circle-alert.mjs';
import CirclePause from 'lucide/dist/esm/icons/circle-pause.mjs';
import FilePlus from 'lucide/dist/esm/icons/file-plus.mjs';
import Inbox from 'lucide/dist/esm/icons/inbox.mjs';
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs';
import Wrench from 'lucide/dist/esm/icons/wrench.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

import { TM_REPORT_STRINGS_EN } from './tm-report-strings';

/** The glyphs the report host's states, footer and notice strip draw, by name. */
const ICONS: Readonly<Record<string, TmIconSource>> = {
  'circle-alert': CircleAlert,
  'circle-pause': CirclePause,
  'file-plus': FilePlus,
  inbox: Inbox,
  'sliders-horizontal': SlidersHorizontal,
  wrench: Wrench,
  x: X,
};

/**
 * Registers what the entry point's components read from the app: its
 * English strings under `tm.report`, and the glyphs it draws that the app
 * has not registered. Each component that renders either calls it from its
 * constructor; only the first call registers the strings.
 */
export function tmPrepareReports(): void {
  inject(TmLocalization).ɵregisterStrings('report', TM_REPORT_STRINGS_EN);
  const registry = inject(TmIconRegistry);
  const missing = Object.entries(ICONS).filter(([name]) => registry.get(name) === undefined);
  if (missing.length > 0) {
    registry.register(Object.fromEntries(missing));
  }
}
