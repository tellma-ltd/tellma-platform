// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import type { TmIconRegistry } from '@tellma/core-ui/icon';
import Inbox from 'lucide/dist/esm/icons/inbox.mjs';

// The one icon this entry point draws by name off the first frame: the
// tray's empty state and the assignment toasts. A lazy registration adds
// only a name the registry does not hold (spec 0024 §2.2), so a feature's or
// a distribution's own `inbox` stays.

/**
 * Registers the `inbox` icon, unless the app has one.
 *
 * @param icons - The app's icon registry.
 */
export function tmRegisterInboxIcon(icons: TmIconRegistry): void {
  if (icons.get('inbox') === undefined) {
    icons.register({ inbox: Inbox });
  }
}
