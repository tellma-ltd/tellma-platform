// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Finds the spellings of a multilingual group's slots that no compiler
 * checks, for sweep.mjs. Each is one of two kinds:
 *
 *   word   A bare name, such as `Name` in a query string or `"name"` in JSON. Writing a 1
 *          after it numbers slot 1.
 *   built  A name, or a suffix, that code completes: `Name{slot}`, `` `Title${…}` ``,
 *          `'title' + suffix`, `` `${path}2` `` beside `` `${path}3` ``, or the list `'', '2', '3'`.
 *          Only a person can tell what slot 1 becomes, so sweep.mjs never changes one.
 *   key    An unquoted key in TypeScript, spelled as C# does (`Title: 'Sales'`, which only a request's
 *          or a row's untyped object holds), or beside its slot 2 or 3 (`title: null, title2: null`). The
 *          compiler accepts any key in a TmJsonObject, and beside a spread, so rename.mjs never
 *          hears of it. A person decides. A type's readonly member is rename.mjs's, by the manifest.
 *
 * What a file spells in a way neither covers is returned too, so the sweep
 * can say what it did not judge.
 */
import { CODE, STRING, lex } from './source.mjs';

/** The groups as C#, SQL and a query string spell them. */
const PASCAL = '(?:Name|Title|Description|Label)';

/** The groups as the wire spells them. */
const CAMEL = '(?:name|title|description|label)';

/** What follows a name that code completes: a hole of an interpolated text, or the end of a text that something is added to. */
const COMPLETED = String.raw`(?=\$?\{|\\?["'${'`'}]\s*\+)`;

/** The names a text spells whole. The wire's need more than their letters: quotes, or a path before them. */
const WORDS = [
  new RegExp(String.raw`(?<!\w)${PASCAL}(?!\w)`, 'g'),
  // A quoted key, its quotes escaped or doubled where the text is itself in quotes.
  new RegExp(String.raw`(?<=["'])${CAMEL}(?=\\?["'])`, 'g'),
  // A JSON pointer's or a JSON path's last step, not a closing tag.
  new RegExp(String.raw`(?<=(?<!<)/|\$\.|\]\.)${CAMEL}(?![\w-])`, 'g'),
  // The first part of a name a hole completes.
  new RegExp(String.raw`(?<!\w)${CAMEL}(?=\$?\{)`, 'g'),
];

/** Whether the name just read is one that code completes. */
const IS_COMPLETED = new RegExp(COMPLETED, 'y');

/** The suffixes of slots 2 and 3, written after a hole or added to a value, whichever name they complete. */
const SUFFIXED = [
  { two: /(\$?\{[^{}\n]+\})2(?!\w)/g, three: (value) => `${value}3` },
  { two: /((?<![\w.])[\w.]+\s*\+\s*)(["'])2\2/g, three: (value, quote) => `${value}${quote}3${quote}` },
];

/** The three suffixes as a list. */
const SUFFIX_LIST = /(["'])\1\s*,\s*(["'])2\2\s*,\s*(["'])3\3/g;

/** A `nameof` that a suffix is added to, a variable or `"2"`; the compiler reads the member, and not the suffix. */
const NAMEOF = new RegExp(String.raw`nameof\((?:[\w.]+\.)?(${PASCAL})\)\s*\+(?!\s*\$?"(?![23]"))`, 'g');

/** An unquoted key of an object literal: a name, then a colon. */
const UNQUOTED = new RegExp(String.raw`(?<![\w$.'"\`-]|readonly )(${CAMEL}|${PASCAL})(?=:)`, 'g');

/** How far a slot 3 may stand from its slot 2. */
const BESIDE = 200;

/** A name in the wire's spelling, anywhere. */
const LOOSE = new RegExp(String.raw`(?<![\w-])${CAMEL}(?![\w-])`, 'g');

/** A name in the wire's spelling inside a sentence: a word, or the end of a clause, comes before it. A list's comma does not count. */
const PROSE = /(?:[A-Za-z’']|[.:;]) $/;

/**
 * The spellings in a file that no compiler checks.
 *
 * @param text - The file's text.
 * @param extension - `cs`, `ts`, `mts`, `mjs`, `json`, `sql` or `html`.
 * @returns `words`, each with its `index`, `length` and `kind`, in order; and `skipped`, the
 *   offsets of the names in the wire's spelling that no pattern judges.
 */
export function wordsOf(text, extension) {
  switch (extension) {
    // A string's content; the expressions inside an interpolated one are code.
    case 'cs':
      return within(text, 'cs');
    case 'ts':
    case 'mts':
    case 'mjs':
      return within(text, 'ts');
    case 'json':
      return found(text, () => true, false);
    case 'sql':
      return found(text.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, blank), () => true, true);
    case 'html':
      // A template's bindings are compiled, and an attribute's name is no column's: only the C# spelling counts.
      return { words: [...text.replace(/<!--[\s\S]*?-->/g, blank).matchAll(WORDS[0])].map((match) => ({ index: match.index, length: match[0].length, kind: 'word' })), skipped: [] };
    default:
      throw new Error(`No reading of a .${extension} file.`);
  }
}

/** The spellings in a language's strings. */
function within(text, language) {
  if (!/name|title|description|label|\}2|["']2["']/i.test(text)) {
    return { words: [], skipped: [] };
  }
  const kinds = lex(text, language);
  const { words, skipped } = found(text, (at) => kinds[at] === STRING, true);
  if (language === 'cs') {
    for (const match of text.matchAll(NAMEOF)) {
      if (kinds[match.index] === CODE) {
        words.push({ index: match.index + match[0].indexOf(match[1]), length: match[1].length, kind: 'built' });
      }
    }
  }
  if (language === 'ts') {
    for (const match of text.matchAll(UNQUOTED)) {
      const around = text.slice(Math.max(0, match.index - BESIDE), match.index + BESIDE);
      if (kinds[match.index] === CODE && (/[A-Z]/.test(match[1][0]) || new RegExp(String.raw`(?<![\w$.])${match[1]}[23]:`).test(around))) {
        words.push({ index: match.index, length: match[1].length, kind: 'key' });
      }
    }
  }
  return { words: words.sort((a, b) => a.index - b.index), skipped };
}

/**
 * The spellings at the positions a predicate accepts.
 *
 * @param text - The text.
 * @param accepts - Whether a position is read.
 * @param built - Whether the text can complete a name.
 */
function found(text, accepts, built) {
  const words = new Map();
  for (const pattern of WORDS) {
    for (const match of text.matchAll(pattern)) {
      if (accepts(match.index)) {
        IS_COMPLETED.lastIndex = match.index + match[0].length;
        words.set(match.index, { index: match.index, length: match[0].length, kind: built && IS_COMPLETED.test(text) ? 'built' : 'word' });
      }
    }
  }

  // --- The suffixes, whichever name they complete ---
  if (built) {
    for (const { two, three } of SUFFIXED) {
      for (const match of text.matchAll(two)) {
        const last = match.index + match[0].length - 1;
        const other = three(match[1], match[2]);
        const around = text.slice(Math.max(0, match.index - BESIDE), last + BESIDE);
        if (accepts(last) && around.includes(other)) {
          words.set(match.index, { index: match.index, length: match[0].length, kind: 'built' });
        }
      }
    }
    for (const match of text.matchAll(SUFFIX_LIST)) {
      if (accepts(match.index)) {
        words.set(match.index, { index: match.index, length: match[0].length, kind: 'built' });
      }
    }
  }

  // --- What is left: a name in the wire's spelling that is no part of a sentence ---
  const skipped = [...text.matchAll(LOOSE)]
    .filter((match) => accepts(match.index) && !words.has(match.index) && !PROSE.test(text.slice(Math.max(0, match.index - 24), match.index)))
    .map((match) => match.index);
  return { words: [...words.values()].sort((a, b) => a.index - b.index), skipped };
}

/** Spaces in place of a match, its line breaks kept. */
function blank(match) {
  return match.replace(/[^\n]/g, ' ');
}
