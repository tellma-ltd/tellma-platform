// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recordFigures, type PerformanceProbe } from '../../e2e/support/performance-figures';

// The figures the nightly's performance probes hand over: the browser suites'
// writer, and the script that gathers a job's files into its summary's table,
// its artifact and its warnings. No time fails either; measuring nothing
// fails both.

/** The Angular workspace, whose scripts/ folder holds the summary script. */
const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The script under test. */
const script = join(clientDir, 'scripts', 'performance-figures-summary.mjs');

/** A scratch folder for the probes' files. */
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'tm-performance-figures-'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

/** A browser probe's figures: one with a target, and one that a good run has none of. */
const SCROLL: PerformanceProbe = {
  probe: 'Flat grid, scroll',
  conditions: { browser: 'Chromium 143.0', build: 'production' },
  figures: [
    { name: 'Frame interval', unit: 'ms', samples: [16.7, 33.3, 16.7, 50] },
    {
      name: 'Long tasks',
      unit: 'ms',
      samples: [],
      limit: { value: 50, rule: 'target' },
      none: 'no task over 50 ms',
    },
  ],
};

/** A .NET probe's file, as Tellma.Testing.Support writes it. */
const REPORT = {
  formatVersion: 1,
  probe: 'Report pivot',
  conditions: { 'SQL Server': '16.0' },
  figures: [
    { name: 'Cold run', unit: 'ms', samples: [2500.04], limit: { value: 2400, rule: 'warning' } },
    { name: 'Warm runs', unit: 'ms', samples: [900, 2100, 950], limit: { value: 2000, rule: 'enforced' } },
  ],
};

/** What a run of the summary script gave. */
interface TmTestSummaryRun {
  /** Its exit code. */
  readonly status: number | null;
  /** Its standard output. */
  readonly output: string;
}

/**
 * Runs the summary script on a folder.
 *
 * @param target - The folder it reads.
 * @param extra - Environment variables of the job's.
 * @returns The run.
 */
function summarise(target: string, extra: Readonly<Record<string, string>> = {}): TmTestSummaryRun {
  // Windows reads a variable's name in any case, and a copy of the environment may spell one otherwise
  // than the caller does: of two spellings the child would get the first, so the copy's is left out.
  const given = new Set(['GITHUB_STEP_SUMMARY', ...Object.keys(extra).map((name) => name.toUpperCase())]);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !given.has(name.toUpperCase())));
  const { status, stdout } = spawnSync(process.execPath, [script, target], {
    cwd: clientDir,
    env: { ...env, ...extra },
    encoding: 'utf8',
  });
  return { status, output: stdout };
}

/**
 * Writes a probe's file as its writer would.
 *
 * @param name - The file's name, without its extension.
 * @param content - The file's content.
 */
function writeProbe(name: string, content: unknown): void {
  writeFileSync(join(folder, `${name}.probe.json`), JSON.stringify(content));
}

describe('recordFigures', () => {
  it('annotates the test and writes the file the summary reads', () => {
    vi.stubEnv('TELLMA_FIGURES_DIR', join(folder, 'nested'));
    const info = { annotations: [] as { type: string; description?: string }[] };

    recordFigures(info, SCROLL);

    expect(info.annotations).toEqual([
      { type: 'Frame interval (ms)', description: '16.7, 33.3, 16.7, 50.0' },
      { type: 'Long tasks (ms)', description: 'no task over 50 ms' },
    ]);
    const file = join(folder, 'nested', 'flat-grid-scroll.probe.json');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ formatVersion: 1, ...SCROLL });
    expect(summarise(join(folder, 'nested')).status).toBe(0);
  });

  it('writes no file when no folder is named', () => {
    vi.stubEnv('TELLMA_FIGURES_DIR', '');
    const info = { annotations: [] as { type: string; description?: string }[] };

    recordFigures(info, SCROLL);

    expect(info.annotations).toHaveLength(2);
    expect(readdirSync(folder)).toEqual([]);
  });

  it.each([
    ['no figures', []],
    ['no samples', [{ name: 'Frame interval', unit: 'ms', samples: [] }]],
    ['a sample that is no number', [{ name: 'Frame interval', unit: 'ms', samples: [Number.NaN] }]],
    ['a negative sample', [{ name: 'Frame interval', unit: 'ms', samples: [-1] }]],
  ] as const)('refuses a probe with %s, which measured nothing', (_, figures) => {
    vi.stubEnv('TELLMA_FIGURES_DIR', folder);

    expect(() => recordFigures({ annotations: [] }, { ...SCROLL, figures })).toThrow(/Flat grid, scroll/);
    expect(readdirSync(folder)).toEqual([]);
  });
});

describe('the summary of a job’s figures', () => {
  it('shows every figure’s spread and limit, and each probe’s conditions', () => {
    writeProbe('scroll', { formatVersion: 1, ...SCROLL });
    writeProbe('report', REPORT);
    const summary = join(folder, 'summary.md');

    const { status, output } = summarise(folder, { GITHUB_STEP_SUMMARY: summary, ImageOS: 'ubuntu24', ImageVersion: '20261201.1' });

    expect(status).toBe(0);
    const text = readFileSync(summary, 'utf8');
    expect(output).toContain(text.trim());
    expect(text).toContain('| Report pivot | Cold run | ms | 1 | 2,500.0 | 2,500.0 | 2,500.0 | 2,400, warns |');
    expect(text).toContain('| Report pivot | Warm runs | ms | 3 | 950.0 | 2,100.0 | 2,100.0 | 2,000, enforced |');
    expect(text).toContain('| Flat grid, scroll | Frame interval | ms | 4 | 25.0 | 50.0 | 50.0 |  |');
    expect(text).toContain('| Flat grid, scroll | Long tasks | ms | 0 | no task over 50 ms |  |  | 50, target |');
    expect(text).toContain('- Flat grid, scroll: browser Chromium 143.0; build production');
    expect(text).toMatch(/runner image ubuntu24 20261201\.1, with \d+ processors \(.+\) and [\d.]+ GB of memory/);
  });

  it('keeps every sample, the machine and the run in figures.json', () => {
    writeProbe('report', REPORT);

    summarise(folder, {
      GITHUB_SHA: 'abc123',
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_REPOSITORY: 'owner/repository',
      GITHUB_RUN_ID: '42',
    });

    const recorded = JSON.parse(readFileSync(join(folder, 'figures.json'), 'utf8'));
    expect(recorded).toMatchObject({
      formatVersion: 1,
      commit: 'abc123',
      run: 'https://github.com/owner/repository/actions/runs/42',
      probes: [
        {
          probe: 'Report pivot',
          conditions: { 'SQL Server': '16.0' },
          figures: [
            { name: 'Cold run', samples: [2500.04], median: 2500.04 },
            { name: 'Warm runs', samples: [900, 2100, 950], median: 950, p95: 2100, highest: 2100 },
          ],
        },
      ],
    });
    expect(recorded.runner.processors).toBeGreaterThan(0);
    expect(recorded.runner.memoryGb).toBeGreaterThan(0);
    expect(recorded.runner.os).not.toBe('');
  });

  it('tells the 95th percentile from the highest sample', () => {
    // 1 to 20 in no order: 19 of the 20 samples do not exceed 19.
    const samples = [7, 20, 3, 12, 19, 1, 16, 5, 10, 14, 2, 18, 9, 4, 13, 6, 17, 8, 15, 11];
    writeProbe('scroll', {
      ...REPORT,
      figures: [{ name: 'Wheel to painted frame', unit: 'ms', samples }],
    });

    const { output } = summarise(folder);

    const recorded = JSON.parse(readFileSync(join(folder, 'figures.json'), 'utf8'));
    expect(recorded.probes[0].figures[0]).toMatchObject({ samples, median: 10.5, p95: 19, highest: 20 });
    expect(output).toContain('| Wheel to painted frame | ms | 20 | 10.5 | 19.0 | 20.0 |  |');
  });

  it('warns of a figure over a line that only warns, and of no other, without failing', () => {
    writeProbe('report', REPORT);

    const { status, output } = summarise(folder);

    expect(status).toBe(0);
    expect(output.match(/^::warning .*$/gm)).toEqual([
      '::warning title=Performance figure over its line::Report pivot: Cold run reached 2,500.0 ms, over the 2,400 ms line it is watched against.',
    ]);
  });

  it('warns of nothing while a cold run stays within its line', () => {
    const [cold, warm] = REPORT.figures;
    writeProbe('report', { ...REPORT, figures: [{ ...cold, samples: [2400] }, warm] });

    expect(summarise(folder).output).not.toContain('::warning');
  });

  it.each([
    ['is of another version', { ...REPORT, formatVersion: 2 }],
    ['has no figures', { ...REPORT, figures: [] }],
    ['has a figure with no samples', { ...REPORT, figures: [{ name: 'Cold run', unit: 'ms', samples: [] }] }],
    ['has a limit of an unknown rule', { ...REPORT, figures: [{ ...REPORT.figures[0], limit: { value: 1, rule: 'hopes' } }] }],
  ])('fails when a probe’s file %s', (_, content) => {
    writeProbe('report', content);

    const { status, output } = summarise(folder);

    expect(status).toBe(1);
    expect(output).toContain('`report.probe.json` is not a probe');
    expect(existsSync(join(folder, 'figures.json'))).toBe(false);
  });

  it('fails when no probe wrote a file', () => {
    expect(summarise(folder)).toMatchObject({ status: 1, output: expect.stringContaining('nothing was measured') });
    expect(summarise(join(folder, 'missing')).status).toBe(1);
  });
});
