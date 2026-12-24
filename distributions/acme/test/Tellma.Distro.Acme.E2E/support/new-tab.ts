// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';

import { expect } from './acme';

// A tab the browser opens from a click, followed without Playwright's `page`
// event, which can stay away for good. Playwright announces a tab once it has
// heard of its first navigation: the document it finds as it attaches, or the
// `Page.frameNavigated` event after that. The app and the identity server send
// `Cross-Origin-Opener-Policy: same-origin`, for which Chromium gives the tab's
// first document a new process, and when that document commits just as
// Playwright attaches, Chromium sends no such event. The tab runs as it
// should; Playwright waits for the event with no limit, and never announces
// the tab. It takes a machine short of cores and one tab in some fifty or a
// hundred, whether the service worker or the network answers the document.
//
// So a flow whose tab opens a document of either reads the tab through the
// browser's own DevTools session, which lists every tab. A tab a flow opens
// with `newPage`, or on a blank page or one without that header, is not
// concerned.

/** A tab a page opened, as the browser reports it. */
export interface OpenedTab {
  /**
   * Reads the tab's address.
   *
   * @returns The address, empty while the tab opens.
   */
  url(): Promise<string>;
  /**
   * Reads whether an element of the tab's document is on show.
   *
   * @param selector - A CSS selector.
   * @returns Whether the first element it matches is rendered and visible.
   */
  shows(selector: string): Promise<boolean>;
  /**
   * Closes the tab.
   *
   * @returns A promise that settles once the browser has the order.
   */
  close(): Promise<void>;
}

/** An answer of the tab's DevTools session, as the browser's session passes it on. */
interface TabAnswer {
  /** The id of the call it answers; absent on an event. */
  readonly id?: number;
  /** What the evaluated expression gave. */
  readonly result?: { readonly result?: { readonly value?: unknown } };
}

/**
 * Does what opens a new tab, and follows the one tab the browser then has more
 * in the page's context. Chromium only.
 *
 * @param page - The page that opens the tab.
 * @param open - What opens it, such as a click with Ctrl.
 * @returns The tab.
 */
export async function openedBy(page: Page, open: () => Promise<void>): Promise<OpenedTab> {
  const context = page.context();
  const browser = await context.browser()!.newBrowserCDPSession();

  // --- The context's tabs, by the browser's own id of the context ---
  const own = await context.newCDPSession(page);
  const { targetInfo } = await own.send('Target.getTargetInfo');
  await own.detach();
  const tabs = async (): Promise<{ readonly targetId: string; readonly url: string }[]> =>
    (await browser.send('Target.getTargets')).targetInfos.filter(
      (target) => target.type === 'page' && target.browserContextId === targetInfo.browserContextId,
    );

  // --- The one tab the click adds ---
  const before = new Set((await tabs()).map((tab) => tab.targetId));
  const added = async (): Promise<string[]> =>
    (await tabs()).map((tab) => tab.targetId).filter((id) => !before.has(id));
  await open();
  await expect.poll(added, { message: 'one new tab' }).toHaveLength(1);
  const targetId = (await added())[0]!;

  // --- A session of the tab, whose calls and answers the browser's session carries ---
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: false });
  let calls = 0;
  const evaluate = async (expression: string): Promise<unknown> => {
    const id = ++calls;
    const answered = new Promise<unknown>((resolve) => {
      const hear = (event: { readonly sessionId: string; readonly message: string }): void => {
        const answer = JSON.parse(event.message) as TabAnswer;
        if (event.sessionId === sessionId && answer.id === id) {
          browser.off('Target.receivedMessageFromTarget', hear);
          resolve(answer.result?.result?.value);
        }
      };
      browser.on('Target.receivedMessageFromTarget', hear);
    });
    const message = JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, returnByValue: true },
    });
    await browser.send('Target.sendMessageToTarget', { sessionId, message });
    return answered;
  };

  return {
    url: async () => (await tabs()).find((tab) => tab.targetId === targetId)?.url ?? '',
    shows: async (selector) =>
      (await evaluate(
        `document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true }) ?? false`,
      )) === true,
    close: async () => {
      await browser.send('Target.closeTarget', { targetId });
      await browser.detach();
    },
  };
}
