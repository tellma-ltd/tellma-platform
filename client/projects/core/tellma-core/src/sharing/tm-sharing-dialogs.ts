// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import type { TmLazyComponent } from '../declarations/tm-declaration-types';
import { ɵtmWithStrings } from '../l10n/tm-with-strings';

// The loaders of the sharing dialogs (spec 0034 §2.3, §10.3, §10.4): a
// shareable entity's declaration names them as its `share` and `transfer`
// actions' dialogs, and @tellma/core/sharing loads the first time one opens.
// The specifier is cast so that TypeScript does not resolve it: the sharing
// entry point imports this one, and the package build would report the
// dynamic import back as a cycle. The emitted code keeps the literal
// `import('@tellma/core/sharing')`, which the app's build splits into its
// own chunk.

/** What `@tellma/core/sharing` holds for the loaders. */
interface TmSharingModule {
  /** The share dialog. */
  readonly TmShareDialog: Type<unknown>;
  /** The Change owner dialog. */
  readonly TmTransferDialog: Type<unknown>;
}

/**
 * The share dialog, as a shareable entity's `share` action declares it: it
 * reads the row and its audience through the entity's own API segment,
 * stages user grants, role grants and the Everyone grant, and saves them
 * as at most one `share` and one `publish`.
 *
 * @returns The dialog's loader.
 *
 * @example
 * ```ts
 * actions: [{ name: 'share', visible: () => false, bulk: false, dialog: tmShareDialog() }]
 * ```
 */
export function tmShareDialog(): TmLazyComponent {
  return () => ɵtmWithStrings(() => (import('@tellma/core/sharing' as string) as Promise<TmSharingModule>).then((module) => module.TmShareDialog), 'reports');
}

/**
 * The Change owner dialog, as a shareable entity's `transfer` action
 * declares it: one new owner of the active individual members.
 *
 * @returns The dialog's loader.
 *
 * @example
 * ```ts
 * actions: [{ name: 'transfer', dialog: tmTransferDialog() }]
 * ```
 */
export function tmTransferDialog(): TmLazyComponent {
  return () => ɵtmWithStrings(() => (import('@tellma/core/sharing' as string) as Promise<TmSharingModule>).then((module) => module.TmTransferDialog), 'reports');
}
