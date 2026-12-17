// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// The .NET quarantine summary: one row per quarantined test in the TRX files
// under a folder, with its assembly, its outcome and its error's first line,
// and a GitHub warning for each test that failed.

/** The Angular workspace, whose scripts/ folder holds the summary script. */
const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The script under test. */
const script = join(clientDir, 'scripts', 'dotnet-quarantine-summary.mjs');

/** A scratch folder for the TRX files. */
let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'tm-dotnet-quarantine-summary-'));
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** One test's result, as a TRX file records it. */
interface TmTestTrxResult {
  /** The test's id, which ties its result to its definition. */
  readonly id: string;
  /** Its name, as xUnit reports it. */
  readonly name: string;
  /** Its TRX outcome, such as `Passed`. */
  readonly outcome: string;
  /** Its error message, when it failed. */
  readonly message?: string;
}

/**
 * A TRX file's text for one test assembly.
 *
 * @param assembly - The assembly's path, as the TRX stores it.
 * @param tests - The tests' results.
 * @returns The XML.
 */
function trx(assembly: string, tests: readonly TmTestTrxResult[]): string {
  const definitions = tests.map((test) => `<UnitTest name="${test.name}" storage="${assembly}" id="${test.id}"><TestMethod name="M" /></UnitTest>`);
  const results = tests.map((test) =>
    test.message === undefined
      ? `<UnitTestResult testId="${test.id}" testName="${test.name}" outcome="${test.outcome}" />`
      : `<UnitTestResult testId="${test.id}" testName="${test.name}" outcome="${test.outcome}"><Output><ErrorInfo><Message>${test.message}</Message></ErrorInfo></Output></UnitTestResult>`,
  );
  return `<?xml version="1.0" encoding="utf-8"?><TestRun><Results>${results.join('')}</Results><TestDefinitions>${definitions.join('')}</TestDefinitions></TestRun>`;
}

/**
 * Runs the summary script on a folder.
 *
 * @param folder - The folder it reads.
 * @returns Its standard output.
 */
function summarise(folder: string): string {
  const env = { ...process.env };
  delete env['GITHUB_STEP_SUMMARY'];
  return execFileSync(process.execPath, [script, folder], { cwd: clientDir, env }).toString();
}

/**
 * The table rows of a summary.
 *
 * @param output - The script's output.
 * @returns Each row's cells.
 */
function rows(output: string): readonly string[][] {
  return output
    .split(/\r?\n/)
    .filter((line) => line.startsWith('| ') && !line.startsWith('| Suite |'))
    .map((line) =>
      line
        .slice(2, -2)
        .split(' | ')
        .map((cellText) => cellText.trim()),
    );
}

describe('the .NET quarantine summary', () => {
  it('lists every quarantined test under the folder by assembly and name, and warns of each failure', () => {
    mkdirSync(join(scratch, 'windows'));
    writeFileSync(
      join(scratch, 'a.trx'),
      trx('C:\\a\\Tellma.Core.Tests.dll', [
        { id: '1', name: 'Tellma.Core.Tests.CacheTests.Evicts', outcome: 'Passed' },
        { id: '2', name: 'Tellma.Core.Tests.ClockTests.Ticks', outcome: 'Failed', message: 'Assert.Equal() Failure &amp; more&#xA;Expected: 1' },
      ]),
    );
    writeFileSync(
      join(scratch, 'windows', 'b.trx'),
      trx('/w/Tellma.Distro.Acme.IntegrationTests.dll', [{ id: '3', name: 'Acme.TenantTests.Opens', outcome: 'NotExecuted' }]),
    );

    const output = summarise(scratch);

    // Suite, test, outcome, verdict, first error.
    expect(rows(output)).toEqual([
      ['Tellma.Core.Tests', 'Tellma.Core.Tests.CacheTests.Evicts', 'Passed', 'passed', ''],
      ['Tellma.Core.Tests', 'Tellma.Core.Tests.ClockTests.Ticks', 'Failed', 'failed', 'Assert.Equal() Failure & more'],
      ['Tellma.Distro.Acme.IntegrationTests', 'Acme.TenantTests.Opens', 'NotExecuted', 'not run', ''],
    ]);
    expect(output).toContain('3 quarantined test(s) ran once each; 1 failed.');
    expect(output.split(/\r?\n/).filter((line) => line.startsWith('::warning'))).toEqual([
      '::warning title=Quarantined .NET test failed::Tellma.Core.Tests Tellma.Core.Tests.ClockTests.Ticks: Assert.Equal() Failure & more',
    ]);
  });

  it('says so when no TRX file was written, or when the files hold no test, and warns of nothing', () => {
    const missing = summarise(join(scratch, 'missing'));
    expect(missing).toContain('No TRX file under');
    expect(missing).not.toContain('::warning');

    writeFileSync(join(scratch, 'empty.trx'), trx('/a/Tellma.Core.Tests.dll', []));
    const empty = summarise(scratch);
    expect(empty).toContain('No test is quarantined.');
    expect(empty).not.toContain('::warning');
  });
});
