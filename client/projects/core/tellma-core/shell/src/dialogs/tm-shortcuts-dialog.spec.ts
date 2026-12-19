// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TmLocalization, type TmShortcut } from '@tellma/core';
import { TmSearchFieldHarness } from '@tellma/core-ui-testing';
import { TM_GRID_KEYS } from '@tellma/core-ui/contracts';

import { tmAppRig, tmSettle } from '../../../src/routes/tm-app.testing.util';
import { tmRegisterShellOverlaysStrings } from '../session/tm-shell-overlays-strings';
import { TmShortcutsDialog } from './tm-shortcuts-dialog';

// The Shortcuts dialog in the test app: its sections from the registrations
// it opened with (General, and This page only when the page has some), the
// grid's keys with shared labels in one row, the launcher's keys, the
// tables' headers, and the filter through the search's text folding.

/** A registration. */
function shortcut(id: string, keys: string, labelKey: string, scope: TmShortcut['scope']): TmShortcut {
  return { id, keys, labelKey, scope, run: () => undefined } as TmShortcut;
}

describe('the Shortcuts dialog', () => {
  let fixture: ComponentFixture<TmShortcutsDialog>;

  afterEach(() => TestBed.resetTestingModule());

  /** Renders the dialog with the registrations it opened with. */
  async function open(registered: readonly TmShortcut[], strings: Readonly<Record<string, string>> = {}): Promise<HTMLElement> {
    await tmAppRig({ strings: { en: strings } });
    // The overlays' chunk, which opens the dialog, registers the label of its key.
    tmRegisterShellOverlaysStrings(TestBed.inject(TmLocalization));
    fixture = TestBed.createComponent(TmShortcutsDialog);
    fixture.componentRef.setInput('registered', registered);
    await tmSettle();
    return fixture.nativeElement as HTMLElement;
  }

  /** Each section's heading and its rows' labels. */
  const sections = (element: HTMLElement): [string, string[]][] =>
    Array.from(element.querySelectorAll('section')).map((section) => [
      section.querySelector('h3')?.textContent?.trim() ?? '',
      Array.from(section.querySelectorAll('tbody tr td:first-child')).map((cell) => cell.textContent?.trim() ?? ''),
    ]);

  it('lists the general and page registrations, the grid keys and the launcher keys, each a table with headers', async () => {
    const element = await open(
      [
        shortcut('tm.shortcuts.open', 'Mod+/', 'tm.shellOverlays.dialogs.shortcuts', 'global'),
        shortcut('acme.approve', 'Alt+A', 'Acme_Approve', 'page'),
      ],
      { Acme_Approve: 'Approve' },
    );
    const shown = sections(element);
    expect(shown.map(([title]) => title)).toEqual(['General', 'This page', 'Lists and grids', 'Launcher']);
    expect(shown[0][1]).toEqual(['Keyboard shortcuts']);
    expect(shown[1][1]).toEqual(['Approve']);
    expect(shown[2][1]).toHaveLength(new Set(TM_GRID_KEYS.map((entry) => entry.labelKey)).size);
    expect(shown[3][1]).toEqual(['Move between results', 'Open the result', 'Open the result in a new tab', 'Close the launcher']);
    const headers = Array.from(element.querySelectorAll('section:first-of-type th')).map((th) => [th.textContent?.trim(), th.getAttribute('scope')]);
    expect(headers).toEqual([
      ['Action', 'col'],
      ['Keys', 'col'],
    ]);
    // A label shared by several grid keys lists them all in its row.
    const rows = Array.from(element.querySelectorAll('section:nth-of-type(3) tbody tr'));
    expect(rows.some((row) => row.querySelectorAll('tm-kbd').length > 1)).toBe(true);
    expect(element.querySelector('section:nth-of-type(4) tbody tr:nth-child(3)')?.querySelectorAll('tm-kbd')).toHaveLength(2);
  });

  it('focuses its filter as it renders, so typing narrows the rows at once', async () => {
    const element = await open([shortcut('tm.shortcuts.open', 'Mod+/', 'tm.shellOverlays.dialogs.shortcuts', 'global')]);
    expect(document.activeElement).toBe(element.querySelector('tm-search-field input'));
  });

  it('lines up the cells of each row, and splits every table half and half between actions and keys', async () => {
    const element = await open([shortcut('tm.shortcuts.open', 'Mod+/', 'tm.shellOverlays.dialogs.shortcuts', 'global')]);
    element.style.inlineSize = '30rem';
    await tmSettle();
    for (const table of Array.from(element.querySelectorAll('table'))) {
      // The headers, and so the columns, are half the table each.
      const [action, keys] = Array.from(table.querySelectorAll('th')).map((th) => th.getBoundingClientRect().width);
      expect(Math.abs(action - keys)).toBeLessThan(1);
      // A row's cells share its top and its bottom, however its label or keys wrap.
      for (const row of Array.from(table.querySelectorAll('tbody tr'))) {
        const [label, keyCell] = Array.from(row.querySelectorAll('td')).map((cell) => cell.getBoundingClientRect());
        expect(keyCell.top).toBeCloseTo(label.top, 0);
        expect(keyCell.bottom).toBeCloseTo(label.bottom, 0);
      }
    }
  });

  it('hides This page while the page has no registration', async () => {
    const element = await open([shortcut('tm.shortcuts.open', 'Mod+/', 'tm.shellOverlays.dialogs.shortcuts', 'global')]);
    expect(sections(element).map(([title]) => title)).toEqual(['General', 'Lists and grids', 'Launcher']);
  });

  it('filters every section through the folded text, and says when nothing matches', async () => {
    const element = await open([shortcut('tm.shortcuts.open', 'Mod+/', 'tm.shellOverlays.dialogs.shortcuts', 'global')]);
    const filter = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmSearchFieldHarness);
    await filter.setValue('  LAUNCHER ');
    await tmSettle();
    expect(sections(element)).toEqual([['Launcher', ['Close the launcher']]]);
    await filter.setValue('zzz');
    await tmSettle();
    expect(sections(element)).toEqual([]);
    expect(element.querySelector('[role="status"]')?.textContent?.trim()).toBe('No shortcut matches.');
  });

  it('keeps the rows the filter leaves, rather than refilling them, so Angular warns of no rebuilt list', async () => {
    const element = await open([shortcut('tm.shortcuts.open', 'Mod+/', 'tm.shellOverlays.dialogs.shortcuts', 'global')]);
    const warn = vi.spyOn(console, 'warn');
    const kept = Array.from(element.querySelectorAll('tbody tr')).find((row) => row.textContent?.includes('Close the launcher'));
    const filter = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmSearchFieldHarness);
    for (const text of ['e', 'cl', 'close', '']) {
      await filter.setValue(text);
      await tmSettle();
    }
    expect(warn.mock.calls.filter((call) => String(call[0]).includes('NG0956'))).toEqual([]);
    // The row the filter kept throughout is the same element.
    expect(Array.from(element.querySelectorAll('tbody tr')).find((row) => row.textContent?.includes('Close the launcher'))).toBe(kept);
    warn.mockRestore();
  });
});
