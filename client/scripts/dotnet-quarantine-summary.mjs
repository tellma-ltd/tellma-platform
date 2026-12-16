// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Summarises the quarantined (`[Trait("Category", "Quarantine")]`) .NET
 * tests a nightly job ran, from the TRX files `dotnet test --logger trx`
 * wrote under a folder: one row per test, with its suite (the test
 * assembly), its outcome and the first line of its error. Each test that did
 * not pass is also announced as a GitHub warning, so a failure shows on the
 * run as well as in the job's summary.
 *
 * The table goes to the GitHub step summary when `GITHUB_STEP_SUMMARY` is
 * set, and to stdout always. The script reports; it never decides the job's
 * outcome. A folder with no TRX file is reported as such: no quarantined test
 * matched, or the test steps did not get as far as writing one, which their
 * own logs show.
 *
 * Usage: node scripts/dotnet-quarantine-summary.mjs <folder>
 */
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Longest error excerpt kept per test, in characters. */
const ERROR_EXCERPT_LENGTH = 300;

/** TRX outcomes that mean the test did not run, rather than that it failed. */
const NOT_RUN = new Set(['NotExecuted', 'NotRunnable', 'Inconclusive', 'Pending']);

/**
 * Every TRX file under a folder, at any depth, in name order.
 *
 * @param {string} folder The folder.
 * @returns {string[]} The files' paths.
 */
function trxFiles(folder) {
  const found = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      found.push(...trxFiles(path));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.trx')) {
      found.push(path);
    }
  }
  return found.sort();
}

/**
 * Decodes the XML entities of an attribute value or a text node.
 *
 * @param {string} text The raw text.
 * @returns {string} The text.
 */
function decode(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, entity) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default:
        return String.fromCodePoint(
          entity[1] === 'x' ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10),
        );
    }
  });
}

/**
 * An element's attributes, decoded.
 *
 * @param {string} source The text between the element's name and its closing `>`.
 * @returns {Map<string, string>} Each attribute's value by its name.
 */
function attributes(source) {
  const found = new Map();
  for (const [, name, value] of source.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) {
    found.set(name, decode(value));
  }
  return found;
}

/**
 * The first line of an error message, without surrounding space, cut to a
 * readable length.
 *
 * @param {string | undefined} message The message.
 * @returns {string | undefined} The excerpt.
 */
function excerpt(message) {
  const line = message
    ?.split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part !== '');
  if (line === undefined) {
    return undefined;
  }
  return line.length > ERROR_EXCERPT_LENGTH ? `${line.slice(0, ERROR_EXCERPT_LENGTH)}…` : line;
}

/**
 * The test results a TRX file records: each one's suite (its test assembly's
 * name), its name as xUnit reports it, its outcome and its error.
 *
 * @param {string} xml The TRX file's text.
 * @returns {Array<{ suite: string, name: string, outcome: string, error?: string }>} The results.
 */
function results(xml) {
  // The test definitions name each test's assembly; the results refer to them by id.
  const suites = new Map();
  for (const [, source] of xml.matchAll(/<UnitTest\b([^>]*)>/g)) {
    const attrs = attributes(source);
    const storage = attrs.get('storage') ?? '';
    suites.set(attrs.get('id'), basename(storage.replaceAll('\\', '/')).replace(/\.dll$/i, ''));
  }
  const found = [];
  for (const [, source, body] of xml.matchAll(/<UnitTestResult\b([^>]*?)(?:\/>|>([\s\S]*?)<\/UnitTestResult>)/g)) {
    const attrs = attributes(source);
    const message = body?.match(/<Message>([\s\S]*?)<\/Message>/)?.[1];
    found.push({
      suite: suites.get(attrs.get('testId')) ?? '',
      name: attrs.get('testName') ?? '(unnamed)',
      outcome: attrs.get('outcome') ?? 'Unknown',
      error: excerpt(message === undefined ? undefined : decode(message)),
    });
  }
  return found;
}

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

// --- Read the TRX files --------------------------------------------------------

const folder = process.argv[2];
const files = folder !== undefined && existsSync(folder) ? trxFiles(folder) : [];
const rows = files
  .flatMap((file) => results(readFileSync(file, 'utf8')))
  .sort((a, b) => a.suite.localeCompare(b.suite) || a.name.localeCompare(b.name));

// --- Render ------------------------------------------------------------------

/** A row's verdict, from its TRX outcome. */
function verdict(row) {
  if (row.outcome === 'Passed') {
    return 'passed';
  }
  return NOT_RUN.has(row.outcome) ? 'not run' : 'failed';
}

const lines = ['## Quarantined .NET tests', ''];
if (files.length === 0) {
  lines.push(`No TRX file under \`${folder ?? '(none given)'}\`: no quarantined test ran.`);
} else if (rows.length === 0) {
  lines.push('No test is quarantined.');
} else {
  const failed = rows.filter((row) => verdict(row) === 'failed').length;
  lines.push(
    `${rows.length} quarantined test(s) ran once each; ${failed} failed.`,
    '',
    '| Suite | Test | Outcome | Verdict | First error |',
    '|---|---|---|---|---|',
  );
  for (const row of rows) {
    lines.push(`| ${cell(row.suite)} | ${cell(row.name)} | ${cell(row.outcome)} | ${verdict(row)} | ${cell(row.error ?? '')} |`);
  }
}
emit(lines.join('\n'));

// One warning per failed test, which GitHub shows on the run's page beside the job.
for (const row of rows.filter((candidate) => verdict(candidate) === 'failed')) {
  console.log(`::warning title=Quarantined .NET test failed::${commandMessage(`${row.suite} ${row.name}: ${row.error ?? row.outcome}`)}`);
}
