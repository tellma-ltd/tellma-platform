// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { InjectionToken } from '@angular/core';

import type { TmLocaleFailure, TmLocaleSave, TmLocaleStored } from '../l10n/tm-locale-write';

// The parts of the client state's support dump section (spec 0025 §15) that
// the preferences, the drafts and the page state report when they are
// created, so reading the section never creates them. Beside them, the
// flushes a sign-out runs (spec 0024 §8.4, spec 0025 §9.4): the services that
// hold unsaved choices behind a timer each set theirs when they are created,
// so the session's flows reach them without importing them. The first frame
// reaches this file through the preferences and the session's paths; the
// section's builder, TmStateDump, is a file of its own, which only the
// support host's chunk reaches. The locale write also sets the face My
// settings' Language & region section reads (spec 0032 §8.3): its refusals,
// Try again and the choices that stand, so that section never imports the
// write's chunk.

/**
 * What the Language & region section reads of the locale write once it
 * exists: each tenant's refused members, Try again, and the user's stored
 * preferences under the choices that stand. Internal.
 */
export interface TmLocaleWriteFace {
  /**
   * A tenant's refused write. Reads a signal.
   *
   * @param tenantId - The tenant.
   * @returns The refused members and why, or `null` when none stands.
   */
  failure(tenantId: number): TmLocaleFailure | null;
  /**
   * The write's state as one tenant sees it, which another tenant's failure
   * never makes `failed`. Reads signals.
   *
   * @param tenantId - The tenant.
   * @returns The tenant's state.
   */
  stateOf(tenantId: number): TmLocaleSave;
  /** Sends at once every refused write's members, and every write whose offline tries ran out. */
  retry(): void;
  /**
   * A tenant's stored members under the latest choices that stand. Reads signals.
   *
   * @param tenantId - The tenant.
   * @param stored - The tenant's stored members.
   * @returns The members in effect; a member returned to the tenant's default is absent.
   */
  overlay(tenantId: number, stored: TmLocaleStored): TmLocaleStored;
}

/**
 * The parts of the dump the services report once created, each a reader of
 * the service's names. Internal: each service sets its own member when it is
 * created, and a part no service set reads as empty.
 */
export interface TmStateParts {
  /** The preference keys this tab set and has not yet saved. */
  preferences?: () => readonly string[];
  /** This tab's draft keys, without the user part. */
  drafts?: () => readonly string[];
  /** The page-state keys this tab holds. */
  pageState?: () => readonly string[];
  /**
   * The drafts service, which the session's paths count and clear through
   * once it exists: its count of the user's drafts, or 1 when there is none
   * but the page or an open dialog says it holds unsaved work, and its
   * delete of a user's drafts, pending saves included.
   */
  draftsService?: { readonly dirtyCount: () => number; clearAll(sub: string): void };
  /** Sends, at once, every preference key this tab holds unsaved, as writes a sign-out waits for. */
  preferencesFlush?: () => void;
  /** Sends, at once, every queued locale write, as a write a sign-out waits for. */
  localeFlush?: () => void;
  /** The locale write, as My settings' Language & region section reads it. */
  localeWrite?: TmLocaleWriteFace;
}

/** The parts the services report: the dump's readers, the drafts service and the sign-out's flushes. Internal. */
export const TM_STATE_PARTS = new InjectionToken<TmStateParts>('TM_STATE_PARTS', {
  providedIn: 'root',
  factory: () => ({}),
});
