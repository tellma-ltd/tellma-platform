// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// The quarantine summary's rows: one per test and browser project, with every
// repetition of that test counted in its row. A test declared in a loop, one
// per theme say, shares its location with its siblings, so the row must be
// told apart by its describe path as well as by its location and project.

/** The Angular workspace, whose scripts/ folder holds the summary script. */
const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The script under test. */
const script = join(clientDir, 'scripts', 'e2e-quarantine-summary.mjs');

/** A scratch folder for the report. */
let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'tm-quarantine-summary-'));
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/**
 * One run of a test in a project, as Playwright's JSON reporter writes it.
 *
 * @param projectName - The browser project.
 * @param status - The run's outcome.
 * @returns The run.
 */
function run(projectName: string, status: string): object {
  return {
    projectName,
    status,
    results: [{ status: status === 'expected' ? 'passed' : 'failed' }],
  };
}

/**
 * Runs the summary script on a report and returns its table's rows.
 *
 * @param report - The Playwright JSON report.
 * @returns Each row's cells.
 */
function summaryRows(report: object): readonly string[][] {
  const path = join(scratch, 'report.json');
  writeFileSync(path, JSON.stringify(report));
  const env = { ...process.env };
  delete env['GITHUB_STEP_SUMMARY'];
  const output = execFileSync(process.execPath, [script, path], { cwd: clientDir, env }).toString();
  return output
    .split('\n')
    .filter((line) => line.startsWith('| ') && !line.startsWith('| Test |'))
    .map((line) =>
      line
        .slice(2, -2)
        .split(' | ')
        .map((cellText) => cellText.trim()),
    );
}

describe('the quarantine summary', () => {
  it('gives tests declared in one loop their own rows, each project apart, counting every repetition', () => {
    // Two describe suites at one location (a light and a dark theme), each
    // with one spec run in two projects, twice each.
    const spec = (status: string): object => ({
      title: 'at a phone width @quarantine',
      file: 'shell-axe.spec.ts',
      line: 169,
      column: 7,
      tests: [
        run('chromium', 'expected'),
        run('chromium', status),
        run('chromium-ar', 'expected'),
        run('chromium-ar', 'expected'),
      ],
    });
    const rows = summaryRows({
      suites: [
        {
          title: 'shell-axe.spec.ts',
          file: 'shell-axe.spec.ts',
          suites: [
            {
              title: 'the shell under axe',
              file: 'shell-axe.spec.ts',
              suites: [
                { title: 'light', file: 'shell-axe.spec.ts', line: 160, specs: [spec('flaky')] },
                { title: 'dark', file: 'shell-axe.spec.ts', line: 160, specs: [spec('expected')] },
              ],
            },
          ],
        },
      ],
    });

    // Name, location, project, passed, flaky, failed, verdict.
    expect(rows.map((row) => row.slice(0, 7))).toEqual([
      [
        'the shell under axe › dark › at a phone width @quarantine',
        'shell-axe.spec.ts:169',
        'chromium',
        '2',
        '0',
        '0',
        'passed every run',
      ],
      [
        'the shell under axe › dark › at a phone width @quarantine',
        'shell-axe.spec.ts:169',
        'chromium-ar',
        '2',
        '0',
        '0',
        'passed every run',
      ],
      [
        'the shell under axe › light › at a phone width @quarantine',
        'shell-axe.spec.ts:169',
        'chromium',
        '1',
        '1',
        '0',
        'flaky',
      ],
      [
        'the shell under axe › light › at a phone width @quarantine',
        'shell-axe.spec.ts:169',
        'chromium-ar',
        '2',
        '0',
        '0',
        'passed every run',
      ],
    ]);
  });
});
