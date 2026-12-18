// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Signal } from '@angular/core';
import type { TmKeys } from '@tellma/core-ui/keys';

import type { TmActionConfirmation } from '../entity/tm-entity-declaration';
import type { TmJson, TmJsonObject, TmJsonSchema } from '../json/tm-json';

// The page action's contracts (spec 0026 §9.4). A page action is a command a
// page exposes; the toolbar, the Actions menu, a shortcut and a future
// assistant are views of it, and every one of them invokes it through the
// one dispatcher, `TmPageActions.invoke`.

/** Who invoked an action: a view the user clicked, a shortcut, the launcher or the assistant. */
export type TmActionOrigin = 'user' | 'shortcut' | 'launcher' | 'assistant';

/**
 * How an invocation ended: `done`, with the action's data if any;
 * `cancelled` when the user declined its confirmation or its warnings;
 * `refused` without running, because no context offers the action or the
 * action does not accept the arguments (`not-found`), it is disabled
 * (`disabled`, with its reason as `message`) or it is already running
 * (`busy`); or `failed` when it threw.
 */
export type TmActionResult =
  | { readonly outcome: 'done'; readonly data?: TmJson }
  | { readonly outcome: 'cancelled' }
  | { readonly outcome: 'refused'; readonly reason: 'not-found' | 'disabled' | 'busy'; readonly message?: string }
  | { readonly outcome: 'failed'; readonly error: unknown };

/**
 * A command a page or a dialog exposes. Views read it and call
 * `TmPageActions.invoke(action.id, {}, 'user')`, never `invoke` directly, so
 * the permission, double-submit and confirmation rules hold in one place.
 */
export interface TmPageAction {
  /**
   * The action's id: `details.save` for a framework's, `gl.center.activate`
   * for an entity's, `acme.credit-review.suggest-limits` for a
   * distribution's. It matches `^[a-z][a-z0-9]*(\.[a-z0-9][a-z0-9-]*){1,4}$`.
   */
  readonly id: string;
  /** The string key of the action's label. */
  readonly labelKey: string;
  /** The string key of what the action does, for the assistant. */
  readonly descriptionKey?: string;
  /** A registered icon name. */
  readonly icon?: string;
  /** Where views show it: the toolbar (`primary`), or the Actions menu and the overflow (`menu`). */
  readonly group: 'primary' | 'menu';
  /** Its place within its group; default 100. */
  readonly order?: number;
  /**
   * Whether it only holds the place of an action that registers later under
   * its id in the same context, such as one in a layout whose code is still
   * loading: it shows until then, and that action takes its place, so the
   * views do not move when it arrives. Absent on an action of its own.
   */
  readonly placeholder?: boolean;
  /** Whether it may run now; permissions included. */
  readonly enabled: Signal<boolean>;
  /** Whether running it destroys something, so it asks for `confirm` first. */
  readonly destructive: boolean;
  /**
   * Why it is disabled, localized, while a permission or a record rule
   * disables it; `null` while it is enabled or disabled for a transient
   * cause, such as loading.
   */
  readonly disabledReason: Signal<string | null>;
  /**
   * Whether a toggle action is on now, such as a chart's Show as table; a
   * view marks its button pressed. Absent on an action that is no toggle.
   */
  readonly pressed?: Signal<boolean>;
  /**
   * The confirmation it asks for; required when `destructive`. Its
   * arguments may also be a function of the invocation's, so the texts can
   * follow what is being confirmed, and it may name its cancel button.
   */
  readonly confirm?: Omit<TmActionConfirmation, 'args'> & {
    /**
     * The arguments of the title, the message and the confirm label. A
     * function receives the invocation's arguments as given, unchecked.
     */
    readonly args?: Signal<TmJsonObject> | ((args: TmJson) => TmJsonObject);
    /** The string key of the cancel button's label; "Cancel" without one. */
    readonly cancelKey?: string;
  };
  /**
   * Whether the invocation's arguments name something the action can act on
   * now, such as a row that is still there. One it does not accept is
   * refused as `not-found` before any confirmation; without it, every
   * invocation is accepted.
   *
   * @param args - The arguments, as given.
   * @returns Whether to go on.
   */
  accepts?(args: TmJson): boolean;
  /** Its shortcut, live while its context is on top. An action whose `params` require members takes none. */
  readonly shortcut?: TmKeys;
  /** The JSON Schema (2020-12) object schema of its arguments. */
  readonly params?: TmJsonSchema;
  /**
   * Runs the action. Called only by the dispatcher.
   *
   * @param args - The arguments, as `params` describes them; `{}` from a view or a shortcut.
   * @param origin - Who invoked it.
   * @returns How it ended: `done`, or `cancelled` when the user declined its warnings.
   */
  invoke(args: TmJson, origin: TmActionOrigin): Promise<TmActionResult>;
}

/**
 * A page action as `TmPageActions.register` takes it: `group` defaults to
 * `menu`, `enabled` to always, `destructive` to `false` and
 * `disabledReason` to `null`.
 */
export type TmPageActionInput = Omit<TmPageAction, 'group' | 'enabled' | 'destructive' | 'disabledReason'> &
  Partial<Pick<TmPageAction, 'group' | 'enabled' | 'destructive' | 'disabledReason'>>;
