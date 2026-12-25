// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { inject, Injectable, signal, type WritableSignal } from '@angular/core';

import { TmModal, type TmModalRef } from '@tellma/core-ui/modal';

import {
  type ɵTmErrorDialogData,
  type ɵTmErrorDialogOutcome,
  type ɵTmErrorDialogState,
  ɵTmErrorDialogContent,
} from './internal/tm-error-dialog-content';

/** A button inside an error dialog's Details disclosure. */
export interface TmErrorDialogAction {
  /** The button's text. */
  readonly label: string;
  /** The name of a registered icon shown before the text. */
  readonly icon?: string;
  /** What the button does. The dialog stays open unless `closes` is set. */
  readonly run: () => void;
  /** Whether the dialog closes (resolving `'close'`) after `run`. Default `false`. */
  readonly closes?: boolean;
}

/** A footer button the caller adds to an error dialog. */
export interface TmErrorDialogButton {
  /** The button's text. */
  readonly label: string;
  /** The button's accessible name while `run` is pending. Default: `label`. */
  readonly pendingLabel?: string;
  /**
   * What the button does before the dialog closes. While the promise is
   * pending the button shows a spinner; `true` closes the dialog and
   * resolves the button's key, `false` keeps it open. Without `run`, a
   * click closes the dialog at once.
   */
  readonly run?: () => Promise<boolean>;
}

/** The failure {@link TmErrorDialog.show} reports. */
export interface TmErrorDialogOptions {
  /** The dialog's title, which is also its accessible name. */
  readonly title: string;
  /** What went wrong, which is also the dialog's description. */
  readonly message: string;
  /** Things the failure concerns, listed under the message: the first 10, then "and N more". */
  readonly items?: readonly string[];
  /** A trace id, shown in a reference row the user can copy. */
  readonly reference?: string;
  /**
   * Labelled facts, listed inside the Details disclosure. The caller
   * localizes the labels. A `code` value, such as an identifier support
   * reads, shows in mono and left to right, isolated from the text around it.
   */
  readonly details?: readonly { readonly label: string; readonly value: string; readonly code?: boolean }[];
  /** Buttons inside the Details disclosure, after the details. */
  readonly actions?: readonly TmErrorDialogAction[];
  /** The first footer button, styled primary; Close then becomes secondary. */
  readonly primary?: TmErrorDialogButton;
  /** A footer button after `primary`. */
  readonly secondary?: TmErrorDialogButton;
}

/** How an error dialog's {@link TmErrorDialog.show} promise settles. */
export type TmErrorDialogResult = 'primary' | 'secondary' | 'close' | 'replaced';

/** The dialog on screen, and the promise of the latest `show` it answers. */
interface ActiveDialog {
  /** The open modal. */
  readonly ref: TmModalRef<ɵTmErrorDialogOutcome>;
  /** What the dialog shows; replaced in place by a later `show`. */
  readonly state: WritableSignal<ɵTmErrorDialogState>;
  /** Settles the latest `show`'s promise. */
  resolve: (result: TmErrorDialogResult) => void;
}

let nextMessageId = 0;

/**
 * Shows a failure the user must acknowledge, in an alert dialog: the
 * message, any affected items, a reference to quote to support, and a
 * Details disclosure, with a Close button and up to two caller buttons in
 * the footer. Focus starts on the primary button (Close, when no
 * `primary` is given).
 *
 * One error dialog shows at a time: a `show` while one is open replaces
 * its content in place, keeping focus on the same footer position, and
 * the earlier promise resolves `'replaced'`. The new title and message are
 * announced assertively, since focus does not move to tell a screen reader
 * the failure changed.
 *
 * ```ts
 * const answer = await errorDialog.show({
 *   title: 'Something went wrong',
 *   message: 'The server could not complete the request.',
 *   reference: traceId,
 *   primary: { label: 'Reload', pendingLabel: 'Reloading', run: () => app.reload() },
 *   details: [{ label: 'Status', value: '500' }],
 * }); // 'primary', 'close' or 'replaced'
 * ```
 *
 * @tmGroup overlay
 * @tmA11yNotes An alert dialog named by its title and described by its
 *   message. Focus is trapped and starts on the primary button; Tab cycles
 *   and Escape dismisses. A replaced failure is announced assertively,
 *   because focus does not move.
 */
@Injectable({ providedIn: 'root' })
export class TmErrorDialog {
  private readonly modal = inject(TmModal);
  private readonly announcer = inject(LiveAnnouncer);

  /** The dialog on screen, if any. */
  private active: ActiveDialog | null = null;

  /**
   * Shows the failure, or replaces the one on screen. Resolves to the
   * footer button that closed the dialog (`'primary'`, `'secondary'`,
   * or `'close'` for Close, Escape, the close button and a closing
   * action), or `'replaced'` when a later `show` took the dialog over.
   */
  show(options: TmErrorDialogOptions): Promise<TmErrorDialogResult> {
    return new Promise((resolve) => {
      const active = this.active;
      if (active !== null) {
        // Replace in place: the earlier caller learns it was superseded,
        // and a run still pending from it is ignored (the generation moves).
        active.resolve('replaced');
        active.resolve = resolve;
        active.ref.ɵsetTitle(options.title);
        active.state.update((state) => ({ options, generation: state.generation + 1 }));
        // Focus stays put, so nothing else tells a screen reader that the
        // failure on screen changed.
        void this.announcer.announce(announcement(options), 'assertive');
        return;
      }
      const messageId = `tm-error-dialog-message-${nextMessageId++}`;
      const state = signal<ɵTmErrorDialogState>({ options, generation: 0 });
      const data: ɵTmErrorDialogData = {
        state: state.asReadonly(),
        messageId,
        // A footer button closes: the dialog stops taking replacements at
        // once, so a show in the same frame opens a new dialog.
        close: (outcome) => {
          if (this.active === entry) {
            this.active = null;
          }
          ref.close(outcome);
        },
      };
      const ref = this.modal.open<ɵTmErrorDialogOutcome>(ɵTmErrorDialogContent, {
        size: 'sm',
        role: 'alertdialog',
        describedBy: messageId,
        title: options.title,
        // Acknowledged on purpose: Escape and the close button answer,
        // a stray click outside does not.
        backdropDismiss: false,
        data,
        unsaved: () => false,
      });
      const entry: ActiveDialog = { ref, state, resolve };
      this.active = entry;
      void ref.closed.then((result) => {
        if (this.active === entry) {
          this.active = null;
        }
        entry.resolve(result.via === 'api' ? (result.value ?? 'close') : 'close');
      });
    });
  }
}

/**
 * What a replacement announces: the title, then the message, as two
 * sentences (a full stop is added after a title that has no closing
 * punctuation of its own).
 */
function announcement(options: TmErrorDialogOptions): string {
  const title = options.title.trim();
  // Latin, Arabic (U+061F) and CJK (U+3002) sentence ends.
  const separator = /[.!?؟。]$/u.test(title) ? ' ' : '. ';
  return `${title}${separator}${options.message}`;
}
