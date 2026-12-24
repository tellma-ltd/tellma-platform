// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Gathers the figures a nightly job's performance probes measured, from the
 * `*.probe.json` files they wrote under a folder (`TELLMA_FIGURES_DIR`; the
 * writers are e2e/support/performance-figures.ts and, for the .NET suites,
 * Tellma.Testing.Support's PerformanceFigures), so that one night can be
 * compared with another:
 *
 * - `figures.json` in the same folder, which the job uploads: every sample,
 *   with the machine, the commit and the run they were measured on;
 * - a table, one row per figure, with the machine above it. It goes to the
 *   GitHub step summary when `GITHUB_STEP_SUMMARY` is set, and to stdout
 *   always;
 * - a GitHub warning for each figure whose limit only warns and that has a
 *   sample over it.
 *
 * No time decides the script's outcome. A folder with no probe's file, or a
 * file it cannot read as one, does: the probes measured nothing, or their
 * figures were lost, and neither may pass for a good night.
 *
 * Usage: node scripts/performance-figures-summary.mjs <folder>
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { arch, cpus, release, totalmem, type } from 'node:os';
import { join } from 'node:path';

/** The version of the probes' files this script reads, and of the file it writes. */
const FORMAT_VERSION = 1;

/** What each rule of a limit says in the table. */
const RULES = { enforced: 'enforced', warning: 'warns', target: 'target' };

/** Escapes a value for a cell of a Markdown table. */
function cell(text) {
  return String(text).replaceAll('|', '\\|').replace(/\r?\n/g, ' ');
}

/** Escapes a value for a GitHub workflow command's message. */
function commandMessage(text) {
  return String(text).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

/** Writes the summary to stdout and, on GitHub Actions, the step summary. */
function emit(markdown) {
  console.log(markdown);
  const summaryFile = process.env['GITHUB_STEP_SUMMARY'];
  if (summaryFile) {
    appendFileSync(summaryFile, `${markdown}\n`);
  }
}

/** Reports why there are no figures to show, and fails. */
function fail(reason) {
  emit(`## Performance figures\n\n${reason}`);
  process.exit(1);
}

/**
 * Checks that a parsed file is a probe's, whole and with something measured.
 *
 * @param {unknown} probe The parsed file.
 * @returns {string | undefined} What is wrong with it, or undefined.
 */
function problemOf(probe) {
  if (probe?.formatVersion !== FORMAT_VERSION) {
    return `its format version is ${probe?.formatVersion}, not ${FORMAT_VERSION}`;
  }
  if (typeof probe.probe !== 'string' || typeof probe.conditions !== 'object' || probe.conditions === null) {
    return 'it names no probe or no conditions';
  }
  if (!Array.isArray(probe.figures) || probe.figures.length === 0) {
    return 'it holds no figures';
  }
  for (const figure of probe.figures) {
    if (typeof figure.name !== 'string' || typeof figure.unit !== 'string') {
      return 'a figure has no name or no unit';
    }
    if (!Array.isArray(figure.samples) || !figure.samples.every((sample) => Number.isFinite(sample))) {
      return `the samples of '${figure.name}' are not numbers`;
    }
    if (figure.samples.length === 0 && typeof figure.none !== 'string') {
      return `'${figure.name}' has no samples: the probe measured nothing`;
    }
    if (figure.limit !== undefined && !(Number.isFinite(figure.limit.value) && figure.limit.rule in RULES)) {
      return `the limit of '${figure.name}' has no value or an unknown rule`;
    }
  }
  return undefined;
}

/**
 * The sample a share of the samples does not exceed: the nearest rank, so
 * always one that was measured.
 *
 * @param {number[]} sorted The samples, ascending; at least one.
 * @param {number} share The share, from 0 to 1.
 * @returns {number} The sample.
 */
function percentile(sorted, share) {
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)];
}

/** The middle sample, or the mean of the middle two. */
function median(sorted) {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// --- Read the probes' files ----------------------------------------------------

const folder = process.argv[2];
const files =
  folder !== undefined && existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith('.probe.json'))
        .sort()
    : [];
if (files.length === 0) {
  fail(`No probe wrote its figures to \`${folder ?? '(none given)'}\`: nothing was measured.`);
}

const probes = files.map((name) => {
  let probe;
  try {
    probe = JSON.parse(readFileSync(join(folder, name), 'utf8'));
  } catch (error) {
    fail(`\`${name}\` is not readable JSON: ${error.message}`);
  }
  const problem = problemOf(probe);
  if (problem !== undefined) {
    fail(`\`${name}\` is not a probe's figures: ${problem}.`);
  }
  return { probe: probe.probe, conditions: probe.conditions, figures: probe.figures };
});

// --- The machine the job ran on ------------------------------------------------
// The probes ran on this machine a step ago, so its facts are stated once, here. A GitHub-hosted
// runner names its image and the image's version in its environment; hosted runners of one label
// have different processors from night to night, so the model matters as much as the count.

const processors = cpus();
const runner = {
  os: `${type()} ${release()} (${arch()})`,
  processors: processors.length,
  processorModel: processors[0]?.model.trim() ?? 'unknown',
  memoryGb: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
  image: [process.env['ImageOS'], process.env['ImageVersion']].filter(Boolean).join(' ') || null,
};
const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: run } = process.env;
const recorded = {
  formatVersion: FORMAT_VERSION,
  recordedAt: new Date().toISOString(),
  commit: process.env['GITHUB_SHA'] ?? null,
  run: server && repository && run ? `${server}/${repository}/actions/runs/${run}` : null,
  runner,
  probes: probes.map((probe) => ({
    ...probe,
    figures: probe.figures.map((figure) => {
      const sorted = [...figure.samples].sort((a, b) => a - b);
      return sorted.length === 0
        ? figure
        : { ...figure, median: median(sorted), p95: percentile(sorted, 0.95), highest: sorted.at(-1) };
    }),
  })),
};
writeFileSync(join(folder, 'figures.json'), `${JSON.stringify(recorded, null, 2)}\n`);

// --- Render ------------------------------------------------------------------

const number = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const lines = [
  '## Performance figures',
  '',
  `Measured on ${runner.os}${runner.image === null ? '' : `, runner image ${runner.image}`}, with ${runner.processors} processors (${runner.processorModel}) and ${runner.memoryGb} GB of memory. Every sample is in the job's artifact.`,
  '',
  '| Probe | Figure | Unit | Samples | Median | 95th percentile | Highest | Limit |',
  '|---|---|---|---:|---:|---:|---:|---|',
];
for (const { probe, figures } of recorded.probes) {
  for (const { name, unit, samples, limit, none, median: middle, p95, highest } of figures) {
    const measures =
      samples.length === 0
        ? [cell(none), '', '']
        : [middle, p95, highest].map((measure) => number.format(measure));
    const line = limit === undefined ? '' : `${whole.format(limit.value)}, ${RULES[limit.rule]}`;
    lines.push(
      `| ${cell(probe)} | ${cell(name)} | ${cell(unit)} | ${samples.length} | ${measures.join(' | ')} | ${line} |`,
    );
  }
}
lines.push('', 'The conditions of each probe:', '');
for (const { probe, conditions } of recorded.probes) {
  const stated = Object.entries(conditions).map(([name, value]) => `${name} ${value}`);
  lines.push(`- ${probe}: ${stated.join('; ')}`);
}
emit(lines.join('\n'));

// One warning per figure over a limit that only warns, which GitHub shows on the run's page.
for (const { probe, figures } of recorded.probes) {
  for (const { name, unit, limit, highest } of figures) {
    if (limit?.rule === 'warning' && highest > limit.value) {
      const measure = `${probe}: ${name} reached ${number.format(highest)} ${unit}, over the ${whole.format(limit.value)} ${unit} line it is watched against.`;
      console.log(`::warning title=Performance figure over its line::${commandMessage(measure)}`);
    }
  }
}
