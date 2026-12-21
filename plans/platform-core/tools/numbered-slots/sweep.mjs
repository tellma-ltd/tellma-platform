// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Lists every bare `Name`, `Title`, `Description` or `Label` the compiler cannot check
 * (SQL, query strings, reflection by name, JSON, templates) that nobody has
 * reviewed. ledger.json, beside this script, keeps each review by file and line
 * text, so moving a line keeps it, and a line another branch adds or changes
 * shows up as unreviewed.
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
 * read. It exits 1 while a line is unreviewed or still to change.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { matchesGlob, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { STRING, files, here, lex, read, write } from './source.mjs';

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

// --- The words of a file ---

/** A bare group name, as C# and SQL spell it. One that a slot's number is written after, as in `Name{slot}`, is not bare. */
const WORD = /(?<!\w)(?:Name|Title|Description|Label)(?!\w|\$?\{)/g;

/** The same, and the wire's spelling, as a quoted key. */
const KEY = /(?<!\w)(?:Name|Title|Description|Label)(?!\w|\$?\{)|(?<=["'])(?:name|title|description|label)(?=["'])/g;

/**
 * The words of one file that a compiler does not check.
 *
 * @param path - The file.
 * @returns The file's text and the words' offsets.
 */
function wordsOf(path) {
  const text = read(path);
  const extension = path.slice(path.lastIndexOf('.') + 1);
  switch (extension) {
    // A string's content; the expressions inside an interpolated one are code.
    case 'cs':
      return { text, words: within(text, WORD, 'cs') };
    case 'ts':
    case 'mts':
    case 'mjs':
      return { text, words: within(text, KEY, 'ts') };
    case 'json':
      return { text, words: [...text.matchAll(KEY)] };
    case 'sql':
      return { text, words: [...text.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, blank).matchAll(WORD)] };
    case 'html':
      return { text, words: [...text.replace(/<!--[\s\S]*?-->/g, blank).matchAll(WORD)] };
    default:
      throw new Error(`No reading of ${path}.`);
  }
}

/** The matches of a pattern inside a file's strings. */
function within(text, pattern, language) {
  if (!/Name|Title|Description|Label|['"](?:name|title|description|label)['"]/.test(text)) {
    return [];
  }
  const kinds = lex(text, language);
  return [...text.matchAll(pattern)].filter((match) => kinds[match.index] === STRING);
}

/** Spaces in place of a match, its line breaks kept. */
function blank(match) {
  return match.replace(/[^\n]/g, ' ');
}

// --- The lines ---

const wanted = options.match === undefined ? null : new RegExp(options.match);
const seen = new Set();
const lines = [];
for (const path of files('*.cs', '*.ts', '*.mts', '*.mjs', '*.json', '*.sql', '*.html')) {
  if (ledger.generated.some((glob) => matchesGlob(path, glob)) || (positionals.length > 0 && !positionals.some((prefix) => path.startsWith(prefix)))) {
    continue;
  }
  const { text, words } = wordsOf(path);
  const byLine = new Map();
  for (const word of words) {
    const start = text.lastIndexOf('\n', word.index - 1) + 1;
    const line = byLine.get(start) ?? { path, start, words: [] };
    line.words.push(word);
    byLine.set(start, line);
  }
  if (byLine.size === 0) {
    continue;
  }
  const rule = ledger.rules.find((candidate) => matchesGlob(path, candidate.files));
  for (const line of byLine.values()) {
    const end = text.indexOf('\n', line.start);
    line.text = text.slice(line.start, end < 0 ? text.length : end).trim();
    line.number = text.slice(0, line.start).split('\n').length;
    // A reviewed line speaks for itself, before the rule of its file.
    line.verdict = entries.get(keyOf(path, line.text))?.verdict ?? rule?.verdict ?? null;
    seen.add(keyOf(path, line.text));
    lines.push(line);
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
  for (const [path, list] of byFile) {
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
        const end = word.index + word[0].length;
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
const listed = (options.all ? lines : [...open, ...pending]).filter((line) => wanted === null || wanted.test(line.text));
if (options.summary) {
  for (const [path, list] of Map.groupBy(listed, (line) => line.path)) {
    console.log(`${String(list.length).padStart(5)}  ${path}`);
  }
} else {
  for (const line of listed) {
    console.log(`${line.path}:${line.number}: [${line.verdict ?? 'unreviewed'}] ${line.text}`);
  }
}
console.log(`${lines.length} lines hold a bare name: ${open.length} unreviewed, ${pending.length} to change, ${lines.length - open.length - pending.length} settled.`);
process.exitCode = open.length + pending.length > 0 ? 1 : 0;
