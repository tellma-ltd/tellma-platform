// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Lists every bare `Name`, `Title`, `Description` or `Label` the compiler cannot check
 * (SQL, query strings, reflection by name, JSON, templates) that nobody has
 * reviewed. ledger.json, beside this script, keeps each review by file and line
 * text, so moving a line keeps it, and a line another branch adds or changes
 * shows up as unreviewed. words.mjs says which spellings it finds.
 *
 *   node plans/platform-core/tools/numbered-slots/sweep.mjs [path...] [options]
 *
 *   path...                Only files whose path starts with one of these.
 *   --summary              Counts by file instead of lines.
 *   --all                  List the reviewed lines too.
 *   --record=<verdict>     Record the listed, unreviewed lines: slot-1, logical or unrelated.
 *   --match=<regex>        With --record or a listing: only lines whose text matches.
 *   --note=<text>          With --record: why.
 *   --fix                  Give the words of every slot-1 line their 1, or write the line its entry holds in "to".
 *                          A line where code completes a name, such as `Name{slot}`, or with an unquoted key, is never
 *                          changed without a "to".
 *   --skipped              List the wire's names in a spelling the sweep does not judge.
 *   --prune                Drop entries whose line is gone, slot-1 ones excepted.
 *
 * The verdicts:
 *   slot-1     The word names slot 1's column or member, so the line must change. The entry
 *              stays once it has, and brings the line back if a merge does.
 *   logical    The word names the group, and stays.
 *   unrelated  The word is something else, and stays.
 *
 * A rule in ledger.json gives whole files one verdict, for test models with
 * entities of their own. Generated files are regenerate.mjs's work and are not
 * read. It exits 1 while a line is unreviewed or still to change. "Settled" is
 * said of the spellings it judges only; the last line counts the others.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { matchesGlob, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { files, here, read, write } from './source.mjs';
import { wordsOf } from './words.mjs';

const VERDICTS = ['slot-1', 'logical', 'unrelated'];

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    summary: { type: 'boolean', default: false },
    all: { type: 'boolean', default: false },
    record: { type: 'string' },
    match: { type: 'string' },
    note: { type: 'string' },
    fix: { type: 'boolean', default: false },
    skipped: { type: 'boolean', default: false },
    prune: { type: 'boolean', default: false },
  },
});
if (options.record !== undefined && !VERDICTS.includes(options.record)) {
  throw new Error(`--record takes one of ${VERDICTS.join(', ')}.`);
}

const ledgerPath = resolve(here, 'ledger.json');
const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'));
const keyOf = (file, text) => `${file}\n${text}`;
const entries = new Map(ledger.lines.map((entry) => [keyOf(entry.file, entry.text), entry]));

// --- The lines ---

const wanted = options.match === undefined ? null : new RegExp(options.match);
const seen = new Set();
const lines = [];
const skipped = [];
for (const path of files('*.cs', '*.ts', '*.mts', '*.mjs', '*.json', '*.sql', '*.html')) {
  if (ledger.generated.some((glob) => matchesGlob(path, glob)) || (positionals.length > 0 && !positionals.some((prefix) => path.startsWith(prefix)))) {
    continue;
  }
  const text = read(path);
  const { words, skipped: unjudged } = wordsOf(text, path.slice(path.lastIndexOf('.') + 1));
  const rule = ledger.rules.find((candidate) => matchesGlob(path, candidate.files));
  const byLine = new Map();
  for (const word of words) {
    const start = text.lastIndexOf('\n', word.index - 1) + 1;
    const line = byLine.get(start) ?? { path, start, words: [] };
    line.words.push(word);
    byLine.set(start, line);
  }
  for (const line of byLine.values()) {
    const end = text.indexOf('\n', line.start);
    line.text = text.slice(line.start, end < 0 ? text.length : end).trim();
    line.number = text.slice(0, line.start).split('\n').length;
    // A reviewed line speaks for itself, before the rule of its file.
    line.verdict = entries.get(keyOf(path, line.text))?.verdict ?? rule?.verdict ?? null;
    seen.add(keyOf(path, line.text));
    lines.push(line);
  }

  // A line the sweep lists for another word is read whole when it is reviewed, and a rule's file was read by its rule.
  if (rule === undefined) {
    for (const at of new Set(unjudged.map((index) => text.lastIndexOf('\n', index - 1) + 1))) {
      if (!byLine.has(at)) {
        const end = text.indexOf('\n', at);
        skipped.push({ path, number: text.slice(0, at).split('\n').length, text: text.slice(at, end < 0 ? text.length : end).trim() });
      }
    }
  }
}

// --- Recording and fixing ---

let changed = false;
if (options.record !== undefined) {
  let count = 0;
  for (const line of lines) {
    if (line.verdict === null && (wanted === null || wanted.test(line.text))) {
      line.verdict = options.record;
      entries.set(keyOf(line.path, line.text), { file: line.path, text: line.text, verdict: options.record, ...(options.note ? { note: options.note } : {}) });
      count++;
    }
  }
  changed = count > 0;
  console.log(`${count} lines recorded as ${options.record}.`);
}

if (options.fix) {
  const byFile = Map.groupBy(
    lines.filter((line) => line.verdict === 'slot-1'),
    (line) => line.path,
  );
  for (const [path, all] of byFile) {
    // A name that code completes is left for a person: a 1 after it would give slot 2 the name `Name12`.
    const list = all.filter((line) => entries.get(keyOf(path, line.text))?.to !== undefined || line.words.every((word) => word.kind === 'word'));
    if (list.length === 0) {
      continue;
    }
    let text = read(path);
    // The last line first, so the offsets before it hold.
    for (const line of list.toSorted((a, b) => b.start - a.start)) {
      const to = entries.get(keyOf(path, line.text))?.to;
      if (to !== undefined) {
        const at = text.indexOf(line.text, line.start);
        text = text.slice(0, at) + to + text.slice(at + line.text.length);
        continue;
      }
      for (const word of line.words.toReversed()) {
        const end = word.index + word.length;
        text = `${text.slice(0, end)}1${text.slice(end)}`;
      }
    }
    write(path, text);
    list.forEach((line) => (line.verdict = 'fixed'));
    console.log(`${path}: ${list.length} lines changed.`);
  }
}

if (options.prune && positionals.length === 0) {
  for (const [key, entry] of entries) {
    if (!seen.has(key) && entry.verdict !== 'slot-1') {
      entries.delete(key);
      changed = true;
    }
  }
}

if (changed) {
  // One entry a line, sorted, so two branches' reviews merge as text.
  const sorted = [...entries.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  const list = (items) => (items.length === 0 ? '[]' : `[\n${items.map((item) => `    ${JSON.stringify(item)}`).join(',\n')}\n  ]`);
  writeFileSync(
    ledgerPath,
    `{\n  "about": ${JSON.stringify(ledger.about)},\n  "generated": ${list(ledger.generated)},\n  "rules": ${list(ledger.rules)},\n  "lines": ${list(sorted)}\n}\n`,
    'utf8',
  );
}

// --- The report ---

const open = lines.filter((line) => line.verdict === null);
const pending = lines.filter((line) => line.verdict === 'slot-1');
const byHand = pending.filter((line) => line.words.some((word) => word.kind !== 'word') && entries.get(keyOf(line.path, line.text))?.to === undefined);
const listed = (options.skipped ? skipped : options.all ? lines : [...open, ...pending]).filter((line) => wanted === null || wanted.test(line.text));
if (options.summary) {
  for (const [path, list] of Map.groupBy(listed, (line) => line.path)) {
    console.log(`${String(list.length).padStart(5)}  ${path}`);
  }
} else {
  for (const line of listed) {
    console.log(`${line.path}:${line.number}: [${options.skipped ? 'not judged' : `${line.verdict ?? 'unreviewed'}${byHand.includes(line) ? ', by hand' : ''}`}] ${line.text}`);
  }
}
console.log(`${lines.length} lines hold a bare name: ${open.length} unreviewed, ${pending.length} to change (${byHand.length} by hand), ${lines.length - open.length - pending.length} settled.`);
console.log(`${skipped.length} more lines in ${new Set(skipped.map((line) => line.path)).size} files hold one in a spelling the sweep does not judge; --skipped lists them.`);
process.exitCode = open.length + pending.length > 0 ? 1 : 0;
