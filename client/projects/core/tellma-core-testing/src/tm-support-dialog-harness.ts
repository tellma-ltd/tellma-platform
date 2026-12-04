// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness, HarnessPredicate, TestKey } from '@angular/cdk/testing';
import {
  TmAlertHarness,
  TmButtonHarness,
  TmCheckboxHarness,
  TmFormFieldHarness,
  TmInputHarness,
  TmProgressBarHarness,
  TmReferenceHarness,
} from '@tellma/core-ui-testing';

// The support dialog of @tellma/core/support as a test reads and drives it:
// its state, the message and its counter, the diagnostic information's View
// and Download, the screenshot slot and its note, the page-data box, its
// notice and the warning, Download only's reason, the failure and the
// receipt, and the footer's buttons. Attaching a file is the test's own
// step, as a harness cannot pick files.

/** The support dialog's states, as its host element names them. */
export type TmSupportDialogState = 'loading' | 'compose' | 'download-only' | 'sending' | 'sent' | 'failed';

/** An alert the dialog shows: its heading, its text, and the reference it carries. */
export interface TmSupportDialogAlert {
  /** The heading, or `null` for none. */
  readonly heading: string | null;
  /** The text after the heading, its whitespace collapsed. */
  readonly text: string;
  /** The reference's value, or `null` for none. */
  readonly reference: string | null;
}

/**
 * Text with its whitespace collapsed.
 *
 * @param text - The text.
 * @returns The text, each run of whitespace one space, trimmed.
 */
function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Harness for `tm-support-dialog`, the support dialog's content.
 *
 * @example
 * ```ts
 * const dialog = await TestbedHarnessEnvironment.documentRootLoader(fixture).getHarness(TmSupportDialogHarness);
 * await dialog.setMessage('Saving a center fails.');
 * await (await dialog.getButton('Send')).click();
 * expect((await dialog.getSent())?.heading).toBe('Your request number is 1042.');
 * ```
 */
export class TmSupportDialogHarness extends ComponentHarness {
  /** The selector of the `tm-support-dialog` element. */
  static hostSelector = 'tm-support-dialog';

  /** The footer's buttons. */
  readonly #footer = this.locatorForAll(new HarnessPredicate(TmButtonHarness, { ancestor: '[tmModalFooter]' }));

  /** Every button of the dialog. */
  readonly #buttons = this.locatorForAll(TmButtonHarness);

  /** The screenshot's buttons. */
  readonly #shotButtons = this.locatorForAll(new HarnessPredicate(TmButtonHarness, { ancestor: '.tm-support-dialog__shot-actions' }));

  /**
   * The dialog's state.
   *
   * @returns The state its host names.
   */
  async getState(): Promise<TmSupportDialogState> {
    return (await (await this.host()).getAttribute('data-tm-state')) as TmSupportDialogState;
  }

  /**
   * The message's text area, while the form shows it.
   *
   * @returns Its harness, or `null` in Download only and once sent.
   */
  getMessage(): Promise<TmInputHarness | null> {
    return this.locatorForOptional(TmInputHarness)();
  }

  /**
   * Types the message, replacing what it held.
   *
   * @param text - The message.
   * @throws Error when the form shows no message.
   */
  async setMessage(text: string): Promise<void> {
    const message = await this.getMessage();
    if (message === null) {
      throw new Error('The support dialog shows no message.');
    }
    await message.setValue(text);
  }

  /**
   * The message's counter.
   *
   * @returns The counter, such as `1,800 / 2,000`, or `null` while it is hidden.
   */
  async getCounter(): Promise<string | null> {
    const field = await this.locatorForOptional(TmFormFieldHarness)();
    const hint = field === null ? null : await field.getHintText();
    return hint === null || hint === '' ? null : hint;
  }

  /** Presses Ctrl+Enter in the message, which sends. */
  async pressSendShortcut(): Promise<void> {
    const message = await this.locatorFor('textarea')();
    await message.sendKeys({ control: true }, TestKey.ENTER);
  }

  /**
   * The dump as View shows it, opening View first when it is closed.
   *
   * @returns The dump, parsed.
   */
  async viewDump(): Promise<unknown> {
    let shown = await this.locatorForOptional('.tm-support-dialog__json')();
    if (shown === null) {
      // View, in any language: the button that controls the JSON.
      await (await this.locatorFor('button[aria-controls]')()).click();
      shown = await this.locatorFor('.tm-support-dialog__json')();
    }
    return JSON.parse(await shown.text()) as unknown;
  }

  /**
   * The page-data box, outside Download only and once sent.
   *
   * @returns Its harness, or `null` when the dialog shows none.
   */
  getPageDataBox(): Promise<TmCheckboxHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmCheckboxHarness, { selector: '.tm-support-dialog__page-data' }))();
  }

  /**
   * The page-data notice, when the size cap left page data out.
   *
   * @returns Its text, or `null` while it is hidden.
   */
  async getNotice(): Promise<string | null> {
    return this.#alertText('.tm-support-dialog__notice');
  }

  /**
   * The warning: who will see the request, and what to leave out.
   *
   * @returns Its text, or `null` where it is not shown.
   */
  async getWarning(): Promise<string | null> {
    return this.#alertText('.tm-support-dialog__warning');
  }

  /**
   * Download only's notice: why sending is out, and what to do instead.
   *
   * @returns The reason as the heading and the instruction as the text, or `null` outside Download only.
   */
  getDownloadOnly(): Promise<TmSupportDialogAlert | null> {
    return this.#alert('.tm-support-dialog__download-only');
  }

  /**
   * The last send's failure.
   *
   * @returns The alert, with the failed call's trace id as its reference, or `null` for none.
   */
  getFailure(): Promise<TmSupportDialogAlert | null> {
    return this.#alert('.tm-support-dialog__failure');
  }

  /**
   * The receipt, once sent.
   *
   * @returns The request's number as the heading, who was alerted as the
   *   text, and the request's reference, or `null` before it is sent.
   */
  async getSent(): Promise<TmSupportDialogAlert | null> {
    const sent = await this.#alert('.tm-support-dialog__sent');
    if (sent === null) {
      return null;
    }
    const reference = await this.locatorForOptional(new HarnessPredicate(TmReferenceHarness, { selector: '.tm-support-dialog__request' }))();
    return { ...sent, reference: reference === null ? null : await reference.getValue() };
  }

  /**
   * The footer's buttons' labels, in order.
   *
   * @returns The labels.
   */
  async getFooterButtons(): Promise<string[]> {
    return Promise.all((await this.#footer()).map(async (button) => collapse(await button.getText())));
  }

  /**
   * The screenshot's buttons' labels, in order.
   *
   * @returns The labels, such as `Take screenshot` and `Attach image`.
   */
  async getScreenshotButtons(): Promise<string[]> {
    return Promise.all((await this.#shotButtons()).map(async (button) => collapse(await button.getText())));
  }

  /**
   * One of the screenshot's buttons, by its label.
   *
   * @param label - The label, such as `Download`.
   * @returns The button's harness.
   * @throws Error when the slot shows no such button.
   */
  async getScreenshotButton(label: string): Promise<TmButtonHarness> {
    for (const button of await this.#shotButtons()) {
      if (collapse(await button.getText()) === label) {
        return button;
      }
    }
    throw new Error(`The support dialog's screenshot shows no "${label}" button.`);
  }

  /**
   * One of the dialog's buttons, by its label: the first, where two share it.
   *
   * @param label - The label.
   * @returns The button's harness.
   * @throws Error when the dialog shows no such button.
   */
  async getButton(label: string): Promise<TmButtonHarness> {
    for (const button of await this.#buttons()) {
      if (collapse(await button.getText()) === label) {
        return button;
      }
    }
    throw new Error(`The support dialog shows no "${label}" button.`);
  }

  /**
   * Whether the slot shows a screenshot's preview.
   *
   * @returns Whether a screenshot is held.
   */
  async hasScreenshot(): Promise<boolean> {
    return (await this.locatorForOptional('.tm-support-dialog__preview')()) !== null;
  }

  /**
   * The screenshot's note: why it failed, or that it may show other windows.
   *
   * @returns The note; empty for none.
   */
  async getScreenshotNote(): Promise<string> {
    return collapse(await (await this.locatorFor('.tm-support-dialog__note')()).text());
  }

  /**
   * The screenshot upload's progress bar, while the screenshot uploads.
   *
   * @returns Its harness, or `null` while nothing uploads.
   */
  getUploadProgress(): Promise<TmProgressBarHarness | null> {
    return this.locatorForOptional(TmProgressBarHarness)();
  }

  /**
   * The last polite announcement of the screenshot's outcome: added, removed
   * or failed. (That a capture is under way goes through the app's announcer,
   * outside the dialog, which is hidden meanwhile.)
   *
   * @returns The announcement; empty for none.
   */
  async getAnnouncement(): Promise<string> {
    return collapse(await (await this.locatorFor('.tm-support-dialog__status')()).text());
  }

  /**
   * One of the dialog's alerts.
   *
   * @param selector - The alert's selector.
   * @returns The alert, or `null` while it is hidden.
   */
  async #alert(selector: string): Promise<TmSupportDialogAlert | null> {
    const alert = await this.locatorForOptional(new HarnessPredicate(TmAlertHarness, { selector }))();
    if (alert === null) {
      return null;
    }
    const [heading, body, reference] = await Promise.all([
      alert.getHeading(),
      this.locatorForOptional(`${selector} .tm-support-dialog__text`)(),
      this.locatorForOptional(new HarnessPredicate(TmReferenceHarness, { ancestor: selector }))(),
    ]);
    return { heading, text: body === null ? '' : collapse(await body.text()), reference: reference === null ? null : await reference.getValue() };
  }

  /**
   * One of the dialog's alerts' text.
   *
   * @param selector - The alert's selector.
   * @returns The text, its whitespace collapsed, or `null` while it is hidden.
   */
  async #alertText(selector: string): Promise<string | null> {
    return (await this.#alert(selector))?.text ?? null;
  }
}
