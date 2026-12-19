// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';
import { TmShortcuts } from '@tellma/core';
import { TmToasts } from '@tellma/core-ui/toast';

// The toasts' shortcut (spec 0027 Appendix A, spec 0023 §5.1): a toast never
// takes focus by itself, so Alt+Shift+J is how a keyboard or screen-reader
// user reaches its action before it leaves. Both shells register it for
// their life, from a field and over a modal alike; with no toast open the
// key goes on as if no shortcut had matched. Its label is the overlays'
// string: only the keyboard shortcuts dialog, in the overlays' chunk, reads
// it.

/**
 * Registers the shortcut that moves focus to the newest toast, for the life
 * of the calling shell. Call it in the shell's injection context. Internal.
 */
export function tmRegisterToastsShortcut(): void {
  const toasts = inject(TmToasts);
  inject(TmShortcuts).register({
    id: 'tm.toasts.focus',
    keys: 'Alt+Shift+J',
    labelKey: 'tm.shellOverlays.shortcuts.toasts',
    scope: 'global',
    inFields: true,
    overModals: true,
    run: () => (toasts.focus() ? undefined : false),
  });
}
