// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import type { TmIconSource } from '@tellma/core-ui/icon';
import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs';
import ArrowRight from 'lucide/dist/esm/icons/arrow-right.mjs';
import Check from 'lucide/dist/esm/icons/check.mjs';
import CheckCheck from 'lucide/dist/esm/icons/check-check.mjs';
import LogOut from 'lucide/dist/esm/icons/log-out.mjs';
import WifiOff from 'lucide/dist/esm/icons/wifi-off.mjs';

// The icon names the first frame draws (spec 0024 §2.2), and no others: these
// load before anything shows. A surface off the first frame registers the
// names it draws from its own chunk, before it renders, and only those the
// registry does not hold. The directional glyphs (spec 0023 §3.1) take the
// object form with `mirrorInRtl`, so they point the reading direction's way in
// Arabic. The icon's development error for an unknown name is the check.

/** The platform's first-frame icons by name. */
export const TM_PLATFORM_ICONS: Readonly<Record<string, TmIconSource>> = {
  'arrow-left': { node: ArrowLeft, mirrorInRtl: true },
  'arrow-right': { node: ArrowRight, mirrorInRtl: true },
  // The Notifications page's Mark all as read and Mark as read, drawn in the page's first frame.
  check: Check,
  'check-check': CheckCheck,
  'log-out': { node: LogOut, mirrorInRtl: true },
  'wifi-off': WifiOff,
};
