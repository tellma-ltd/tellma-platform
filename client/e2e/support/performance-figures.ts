// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// How a performance probe hands over what it measured. Every probe of the
// nightly tier, whatever suite it belongs to, writes one JSON file in one
// shape, and scripts/performance-figures-summary.mjs gathers a job's files
// into the table of its summary and the artifact it uploads. The Acme
// browser suite imports this file, and the .NET suites write the same shape
// through their own writer (Tellma.Testing.Support), so a change here is a
// change there and in the script, which refuses any other version.
//
// The file imports nothing of Playwright's: each suite has its own copy of
// it, and a second copy in one run is refused.

/** The version of the file's shape, which the summary script checks. */
export const FIGURES_FORMAT_VERSION = 1;

/** The environment variable naming the folder the files go to; without it none is written. */
export const FIGURES_FOLDER_VARIABLE = 'TELLMA_FIGURES_DIR';

/** The line a figure is read against. */
export interface FigureLimit {
  /** The line, in the figure's unit. */
  readonly value: number;
  /**
   * What crossing it means: `enforced`, the test that measured it fails;
   * `warning`, the summary script raises a GitHub warning; `target`, nothing
   * yet, since the figure is only reported.
   */
  readonly rule: 'enforced' | 'warning' | 'target';
}

/** One thing a probe measured, with every sample it took. */
export interface PerformanceFigure {
  /** What was measured, such as `Frame interval`. */
  readonly name: string;
  /** The samples' unit: `ms`, `MB`, or `x` for a ratio. */
  readonly unit: 'ms' | 'MB' | 'x';
  /** The samples, in the order they were taken. */
  readonly samples: readonly number[];
  /** The line the figure is read against, when it has one. */
  readonly limit?: FigureLimit;
  /**
   * What it means that there are no samples, for a figure that counts events
   * a good run has none of. Without it an empty figure is refused.
   */
  readonly none?: string;
}

/** What one probe measured, and the conditions only the probe knows. */
export interface PerformanceProbe {
  /** The probe's name, unique within its job: the table's first column and the file's name. */
  readonly probe: string;
  /** The conditions of the measurement, by name, such as the browser's version. */
  readonly conditions: Readonly<Record<string, string>>;
  /** The figures. */
  readonly figures: readonly PerformanceFigure[];
}

/** The part of Playwright's `TestInfo` a probe's figures are noted on. */
export interface FiguresTestInfo {
  /** The test's annotations, which its report shows. */
  readonly annotations: { type: string; description?: string }[];
}

/**
 * Hands over a probe's figures: each one is annotated on the test, and, when
 * `TELLMA_FIGURES_DIR` names a folder, the probe's JSON file is written
 * there. A second run of the probe replaces the first one's file.
 *
 * A figure without a sample measured nothing, and must never pass for a good
 * one: unless the figure says what having none means, it is refused, which
 * fails the test.
 *
 * @param info - The running test.
 * @param probe - What the probe measured.
 * @throws When the probe has no figures, or a figure has no samples or a
 *   sample that is not a finite number of zero or more.
 */
export function recordFigures(info: FiguresTestInfo, probe: PerformanceProbe): void {
  // --- Nothing measured is a broken probe, not a good figure ---
  if (probe.figures.length === 0) {
    throw new Error(`The probe '${probe.probe}' has no figures: it measured nothing.`);
  }
  for (const figure of probe.figures) {
    if (figure.samples.length === 0 && figure.none === undefined) {
      throw new Error(
        `The probe '${probe.probe}' has no samples of '${figure.name}': it measured nothing.`,
      );
    }
    const wrong = figure.samples.find((sample) => !Number.isFinite(sample) || sample < 0);
    if (wrong !== undefined) {
      throw new Error(
        `The probe '${probe.probe}' has a sample of '${figure.name}' that is no measure: ${wrong}.`,
      );
    }
  }

  // --- On the test, for a local run and the uploaded report ---
  for (const figure of probe.figures) {
    info.annotations.push({
      type: `${figure.name} (${figure.unit})`,
      description:
        figure.samples.length === 0
          ? figure.none!
          : figure.samples.map((sample) => sample.toFixed(1)).join(', '),
    });
  }

  // --- And in the job's folder, for its summary and its artifact ---
  const folder = process.env[FIGURES_FOLDER_VARIABLE];
  if (folder) {
    const name = probe.probe
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, `${name}.probe.json`),
      `${JSON.stringify({ formatVersion: FIGURES_FORMAT_VERSION, ...probe }, null, 2)}\n`,
    );
  }
}
