// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorker, expect, test } from '../support/acme';
import {
  ENTITY_TEXT,
  type ExpressionEditorParts,
  expressionEditor,
  fillChecked,
  holdUserWrites,
  openColumnEditor,
  openExpressionForm,
  openFilters,
  releaseUserWrites,
  settleSearch,
  treeItem,
} from '../support/entity';
import { shownFrame, watchFrame } from '../support/shell';

// The expression editor on the Customers search page (spec 0029 §10, §18
// instant feedback): its mirror draws a typed token in the frame after the
// key; its status line names the first problem and counts the rest, whose
// list selects each one's span, as F8 does; and a field dragged from the
// column editor's path tree drops into the expression at the caret, is
// spaced where it would run into a name, and takes one native undo step to
// take back, spaces and all. The drop runs in Chromium, Firefox and WebKit,
// since each implements a text drop and its undo itself, but not yet in
// WebKit on Linux, whose drag runs through its own platform layer and has
// not been checked. The column editor is the page that hosts the tree beside
// an editor, the expression form's; its column changes are held from the
// user's stored preferences. The problems flow, quarantined, records what
// could close the Filters popup's editor, which a failure reports first.

/** The token the mirror draws for a number. */
const NUMBER_TOKEN =
  'tm-search-filters-form .tm-expression-editor__mirror .tm-expression-editor__number';

/**
 * Opens the Customers page's Filters popup with its editor focused.
 *
 * @param page - The signed-in page.
 * @returns The Filters editor's parts.
 */
async function filtersEditor(page: Page): Promise<ExpressionEditorParts> {
  await settleSearch(page, 'customers', () => page.goto('/1/customers'));
  const parts = expressionEditor(await openFilters(page));
  await parts.textarea.click();
  return parts;
}

/** The page's record of what happened to the Filters popup's editor, from the document's start. */
interface FiltersProbeWindow {
  /** One line an event, oldest first. */
  tmFiltersProbe?: string[];
  /** Each line's frame and time, and an answer's own end time, for the verdict. */
  tmFiltersEvents?: {
    readonly frame: number;
    readonly at: number;
    readonly line: string;
    readonly end?: number;
  }[];
}

/**
 * Starts recording, in every document the page loads from now on, what
 * could close or re-render the Filters popup's editor, for a failure to
 * report: an editor that shows and then leaves the page before its click is
 * rare and only seen on a CI runner, in Arabic, on a cold boot. Each line
 * carries the frame it ran in (a count of animation frames since the
 * document started) and its time. It records: the editor, its form, the
 * popover's panel and the search host entering and leaving the page; the
 * Filters button's and Advanced's expanded state; the document's language
 * and direction; the address's changes; every API answer, by path and end
 * time; and Escape, presses, and focus leaving the panel, each before the
 * page's own handlers.
 *
 * @param page - The page, before it opens the search page.
 */
async function recordFiltersEditor(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const record = window as FiltersProbeWindow;
    const probe: string[] = [];
    const events: { frame: number; at: number; line: string; end?: number }[] = [];
    record.tmFiltersProbe = probe;
    record.tmFiltersEvents = events;
    // --- The frame count: one more each animation frame, so a line says which render it saw ---
    let frame = 0;
    const tick = (): void => {
      frame++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // An answer's line carries its own end time, which the observer may deliver later.
    const push = (line: string, end?: number): void => {
      const at = performance.now();
      events.push({ frame, at, line, end });
      probe.push(`f${frame} ${at.toFixed(0)}ms ${line}`);
      // The record keeps its last 300 lines; the first failure is seldom earlier.
      if (probe.length > 300) {
        probe.shift();
        events.shift();
      }
    };
    const name = (node: EventTarget | null): string => {
      if (!(node instanceof Element)) {
        return node === null ? 'none' : String(node);
      }
      const id = node.id ? `#${node.id}` : '';
      const kind = node.getAttribute('data-tm-filters') !== null ? '[data-tm-filters]' : '';
      const classes = [...node.classList]
        .slice(0, 2)
        .map((each) => `.${each}`)
        .join('');
      return `${node.tagName.toLowerCase()}${id}${kind}${classes}`;
    };
    const inPanel = (node: EventTarget | null): boolean =>
      node instanceof Element && node.closest('.tm-popover__panel') !== null;
    // The script runs before the document has its root element.
    push(`document ${location.pathname}`);

    // --- The parts entering and leaving the page, and the expanded states and the language ---
    const WATCHED: readonly [string, string][] = [
      ['textarea.tm-expression-editor__input', 'editor'],
      ['tm-search-filters-form', 'form'],
      ['.tm-popover__panel', 'panel'],
      ['tm-search-host', 'search host'],
    ];
    const moved = (nodes: NodeList, verb: string): void => {
      for (const node of nodes) {
        if (!(node instanceof Element)) {
          continue;
        }
        for (const [selector, part] of WATCHED) {
          if (node.matches(selector) || node.querySelector(selector) !== null) {
            push(`${part} ${verb} (with ${name(node)})`);
          }
        }
      }
    };
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        moved(mutation.removedNodes, 'left');
        moved(mutation.addedNodes, 'entered');
      }
    }).observe(document, { childList: true, subtree: true });
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const target = mutation.target as Element;
        const watched =
          target === document.documentElement ||
          target.matches('[data-tm-filters], [data-tm-filters-advanced]');
        if (watched) {
          push(
            `${name(target)} ${mutation.attributeName}=${target.getAttribute(mutation.attributeName!)}`,
          );
        }
      }
    }).observe(document, {
      attributes: true,
      subtree: true,
      attributeFilter: ['lang', 'dir', 'aria-expanded'],
    });

    // --- The address and the API's answers ---
    for (const method of ['pushState', 'replaceState'] as const) {
      const original = history[method].bind(history);
      history[method] = (data: unknown, unused: string, url?: string | URL | null): void => {
        push(`${method} ${url === undefined || url === null ? '-' : String(url).slice(0, 80)}`);
        original(data, unused, url);
      };
    }
    addEventListener('popstate', () => push(`popstate ${location.pathname}`));
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name.includes('/api/')) {
          const end = entry.startTime + entry.duration;
          push(`answered ${new URL(entry.name).pathname} at ${end.toFixed(0)}ms`, end);
        }
      }
    }).observe({ type: 'resource', buffered: true });

    // --- What the user or the page did, before the page's own handlers ---
    addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          push(`Escape on ${name(event.target)}`);
        }
      },
      { capture: true },
    );
    addEventListener(
      'pointerdown',
      (event) =>
        push(
          `press on ${name(event.target)}, ${inPanel(event.target) ? 'inside' : 'outside'} the panel`,
        ),
      { capture: true },
    );
    addEventListener(
      'focusout',
      (event) => {
        if (inPanel(event.target) && !inPanel(event.relatedTarget)) {
          push(`focus left the panel from ${name(event.target)} for ${name(event.relatedTarget)}`);
        }
      },
      { capture: true },
    );
  });
}

/**
 * The record {@link recordFiltersEditor} kept: a verdict on the first line
 * (what left the page, and what came just before it), then one line an
 * event, then the editor's state now.
 *
 * @param page - The page.
 * @returns The record, or what stopped the read.
 */
async function filtersEditorRecord(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const record = window as FiltersProbeWindow;
      const events = record.tmFiltersEvents ?? [];
      const editor = document.querySelector<HTMLElement>(
        'tm-search-filters-form textarea.tm-expression-editor__input',
      );
      // --- Now: the editor in the page, and what its centre shows if it is ---
      let now = 'now: no editor in the page';
      if (editor !== null) {
        const box = editor.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        const covered =
          top === editor || editor.contains(top)
            ? 'on top'
            : `under ${top?.tagName.toLowerCase() ?? 'nothing'}`;
        now = `now: the editor is in the page, ${box.width}x${box.height}, ${covered}`;
      }
      // --- The verdict: the last time the editor left, and what came in the frames before it ---
      const left = events.findLastIndex((event) => event.line.startsWith('editor left'));
      let verdict: string;
      if (record.tmFiltersEvents === undefined) {
        verdict = 'The probe did not run in this document';
      } else if (!events.some((event) => event.line.startsWith('editor entered'))) {
        verdict = 'The editor never entered this document';
      } else if (left < 0) {
        verdict = `The editor did not leave this document (${now.slice(5)})`;
      } else {
        const at = events[left]!;
        // The search's own query, not the editor's queryex/discover, timed from its answer's end.
        const answer = events.findLast(
          (event, index) => index < left && /\/query at /u.test(event.line),
        );
        // An editor that entered again since is a re-render, not a close.
        const back = events.find(
          (event, index) => index > left && event.line.startsWith('editor entered'),
        );
        const before = events
          .slice(0, left)
          .filter((event) => event.frame >= at.frame - 3 && !event.line.startsWith('editor'))
          .map((event) => event.line);
        verdict =
          `The editor left at f${at.frame}${back === undefined ? '' : ` and entered again at f${back.frame}`}, ` +
          `${answer === undefined ? 'with no query answered' : `${(at.at - (answer.end ?? answer.at)).toFixed(0)} ms after the query answered`}` +
          `; just before: ${before.length === 0 ? 'nothing recorded' : before.slice(-4).join(' | ')}`;
      }
      return [
        verdict,
        ...(record.tmFiltersProbe ?? ['no record: the probe did not run']),
        now,
      ].join('\n');
    })
    .catch((error: unknown) => `unreadable: ${String(error)}`);
}

/**
 * The textarea's selected text.
 *
 * @param textarea - The textarea.
 * @returns The selection's text.
 */
function selected(textarea: Locator): Promise<string> {
  return textarea.evaluate((element: HTMLTextAreaElement) =>
    element.value.slice(element.selectionStart, element.selectionEnd),
  );
}

/**
 * The problems flow: the status line names the first problem and counts
 * the rest, the list selects each one's span, F8 and Shift+F8 move between
 * them, and a valid filter clears them.
 *
 * @param page - The signed-in page.
 * @param lang - The project's language.
 */
async function problemsFlow(page: Page, lang: AcmeLanguage): Promise<void> {
  const parts = await filtersEditor(page);
  await fillChecked(page, parts, 'Foo = 1 and Bar = 2', lang);
  await expect(parts.status).toContainText('Foo');
  await expect(parts.more).toHaveText(/\+\s*[1١]/u);
  await expect(parts.textarea).toHaveAttribute('aria-invalid', 'true');

  // --- The list of every problem; the second selects its span ---
  await parts.more.click();
  const items = page.locator('.tm-expression-editor__problem-item');
  await expect(items).toHaveCount(2);
  await items.nth(1).click();
  await expect(parts.textarea).toBeFocused();
  expect(await selected(parts.textarea)).toBe('Bar');

  // --- F8 from there wraps to the first; Shift+F8 goes back ---
  await page.keyboard.press('F8');
  expect(await selected(parts.textarea)).toBe('Foo');
  await page.keyboard.press('Shift+F8');
  expect(await selected(parts.textarea)).toBe('Bar');

  // --- A valid filter clears them ---
  await fillChecked(page, parts, "Code = 'C-001'", lang);
  await expect(parts.status).toHaveText(ENTITY_TEXT[lang].noProblems);
  await expect(parts.more).toHaveCount(0);
}

test.describe('expression editor', () => {
  // A frame probe's timing, which the worker's install on the first page would skew: the editor is
  // not about the worker.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await holdUserWrites(page.context());
  });

  // The page closes while the column writes are held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test('draws a typed number in the frame after its key @perf', async ({ page }) => {
    const parts = await filtersEditor(page);
    await page.keyboard.type('CreditLimit > ');
    await expect(parts.mirror).toContainText('CreditLimit >');

    await watchFrame(page, 'keydown', NUMBER_TOKEN, { key: '7', text: '7' });
    await page.keyboard.press('7');
    expect(await shownFrame(page, 'the number token')).toBeLessThanOrEqual(1);
  });

  // Quarantined: the Filters editor's textarea, once shown, was gone for the click, in chromium-ar.
  // Its cause is unproven, so a failure reports what the page recorded around the editor.
  test.describe('the problems flow', () => {
    // Each action gives up well within the test's own timeout, so a hung click fails in the flow,
    // whose catch still reads the record from the open page, rather than in the timeout, which
    // closes the page first.
    test.use({ actionTimeout: 20_000 });

    test('names the first problem, counts the rest, and selects each from the list and with F8 @quarantine', async ({
      page,
      lang,
    }) => {
      await recordFiltersEditor(page);
      try {
        await problemsFlow(page, lang);
      } catch (error) {
        const record = await filtersEditorRecord(page);
        await test.info().attach('filters-editor', { body: record, contentType: 'text/plain' });
        // The verdict leads, so the nightly quarantine summary's one-line excerpt holds it.
        const failure = error instanceof Error ? error.message : String(error);
        throw new Error(`${record}\n${failure}`, { cause: error });
      }
    });
  });

  test('a field dragged from the path tree drops at the caret, and one undo takes it back @cross-engine', async ({
    page,
    browserName,
  }) => {
    // Checked in WebKit's Windows build only: Linux WebKit drags through its own platform
    // layer, which may cancel or undo the editor's drop otherwise, so it stays skipped there.
    test.fixme(
      browserName === 'webkit' && process.platform === 'linux',
      'not yet checked in WebKit on Linux',
    );
    await settleSearch(page, 'customers', () => page.goto('/1/customers'));
    const editor = await openColumnEditor(page);
    const parts = await openExpressionForm(editor);
    // A first line that ends in a name, so the dropped name needs a space before it.
    const before = 'Code\n= 1';
    await parts.textarea.fill(before);

    // --- The drop lands where the pointer leaves it: the end of the first line ---
    const box = (await parts.textarea.boundingBox())!;
    await treeItem(editor, 'CreditLimit')
      .locator('> .tm-tree__row')
      .dragTo(parts.textarea, { targetPosition: { x: box.width - 8, y: 8 } });
    // The editor places the drop as an insert from the tree would: a space between the names.
    await expect(parts.textarea).toHaveValue('Code CreditLimit\n= 1');
    await expect(parts.mirror.locator('.tm-expression-editor__inserted')).toHaveText('CreditLimit');

    // --- One undo takes the whole drop back, spaces and all ---
    await parts.textarea.focus();
    await page.keyboard.press('ControlOrMeta+Z');
    await expect(parts.textarea).toHaveValue(before);
  });
});
