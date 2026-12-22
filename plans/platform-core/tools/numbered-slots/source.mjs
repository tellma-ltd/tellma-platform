// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * What the numbered-slots scripts share: the repository's files, child
 * processes on Windows and Linux, and a small lexer that tells code from
 * string content and comments in C# and TypeScript.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** This folder. */
export const here = dirname(fileURLToPath(import.meta.url));

/** The repository's root. */
export const root = resolve(here, '..', '..', '..', '..');

/** The kinds {@link lex} gives a character. */
export const CODE = 0;
/** Text inside a string, character or regular expression literal, quotes included. */
export const STRING = 1;
/** Text inside a comment, or on a C# preprocessor line. */
export const COMMENT = 2;

// --- Files ---

/**
 * The tracked and the new, unignored files under the given pathspecs.
 *
 * @param pathspecs - Git pathspecs, relative to the root.
 * @returns Repository paths with forward slashes, sorted.
 */
export function files(...pathspecs) {
  const result = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...pathspecs], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (result.status !== 0) {
    throw new Error(`git ls-files failed: ${result.stderr}`);
  }
  // A deleted file stays in the index until it is staged, so only the ones on disk count.
  return [...new Set(result.stdout.split('\0').filter((path) => path && existsSync(join(root, path))))].sort();
}

/**
 * Reads a repository file.
 *
 * @param path - The path from the root.
 * @returns Its text.
 */
export function read(path) {
  return readFileSync(join(root, path), 'utf8');
}

/**
 * Writes a repository file, with line feeds and no byte-order mark.
 *
 * @param path - The path from the root.
 * @param text - The text.
 */
export function write(path, text) {
  writeFileSync(join(root, path), normalize(text), 'utf8');
}

/**
 * Text as the repository stores it.
 *
 * @param text - The text.
 * @returns It without a byte-order mark or carriage returns.
 */
export function normalize(text) {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

// --- Processes ---

/**
 * Runs a command from a folder of the repository. pnpm is a command script on
 * Windows, which only a shell starts, so arguments are quoted by hand there.
 *
 * @param command - `dotnet`, `git`, `node` or `pnpm`.
 * @param args - Its arguments.
 * @param options - `cwd`, from the root; `env`, added to this process's; `capture`, to return the output.
 * @returns The exit code, and the output when it was captured.
 */
export function run(command, args, { cwd = '.', env = {}, capture = false } = {}) {
  console.log(`> ${command} ${args.join(' ')}${cwd === '.' ? '' : `   (in ${cwd})`}`);
  const shell = process.platform === 'win32' && command === 'pnpm';
  const result = spawnSync(command, shell ? args.map((arg) => (/[\s;&|<>()^]/.test(arg) ? `"${arg}"` : arg)) : args, {
    cwd: join(root, cwd),
    env: { ...process.env, DOTNET_CLI_UI_LANGUAGE: 'en', NO_COLOR: '1', ...env },
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    shell,
  });
  if (result.error) {
    throw result.error;
  }
  return { code: result.status ?? 1, output: capture ? `${result.stdout}\n${result.stderr}` : '' };
}

// --- The lexer ---

/**
 * Tells code from string content and comments, character by character. The
 * expressions inside an interpolated string or a template literal are code.
 *
 * @param text - A file's text.
 * @param language - `cs` or `ts`.
 * @returns One kind per UTF-16 unit.
 */
export function lex(text, language) {
  const kinds = new Uint8Array(text.length);
  const cs = language === 'cs';

  // Marks a run and returns its end, so callers can assign their position from it.
  const mark = (from, to, kind) => {
    const end = Math.min(to, text.length);
    kinds.fill(kind, from, end);
    return end;
  };

  /** Lexes code from a position until an unmatched closing brace, or the end. */
  const code = (start, nested) => {
    let at = start;
    let depth = 0;
    let previous = '';
    while (at < text.length) {
      const c = text[at];
      const two = text.slice(at, at + 2);
      if (two === '//') {
        const end = text.indexOf('\n', at);
        at = mark(at, end < 0 ? text.length : end, COMMENT);
        continue;
      }
      if (two === '/*') {
        const end = text.indexOf('*/', at + 2);
        at = mark(at, end < 0 ? text.length : end + 2, COMMENT);
        continue;
      }
      // A preprocessor line may hold an apostrophe, which would open a literal.
      if (cs && c === '#' && text.slice(text.lastIndexOf('\n', at - 1) + 1, at).trim() === '') {
        const end = text.indexOf('\n', at);
        at = mark(at, end < 0 ? text.length : end, COMMENT);
        continue;
      }
      if (cs && c === '"') {
        at = csString(at);
        previous = '"';
        continue;
      }
      if (c === "'" || (!cs && c === '"')) {
        at = quoted(at, c);
        previous = c;
        continue;
      }
      if (!cs && c === '`') {
        at = template(at);
        previous = '`';
        continue;
      }
      // A slash where a value cannot end starts a regular expression.
      if (!cs && c === '/' && (previous === '' || '(,=:[!&|?{};+-*%~^<>'.includes(previous))) {
        at = regex(at);
        previous = '/';
        continue;
      }
      if (c === '{') {
        depth++;
      } else if (c === '}') {
        if (nested && depth === 0) {
          return at;
        }
        depth--;
      }
      if (!/\s/.test(c)) {
        previous = c;
      }
      at++;
    }
    return at;
  };

  /** A literal on one line that escapes with a backslash. */
  const quoted = (start, quote) => {
    let at = start + 1;
    while (at < text.length && text[at] !== quote && text[at] !== '\n') {
      at += text[at] === '\\' ? 2 : 1;
    }
    return mark(start, at + 1, STRING);
  };

  /** A regular expression literal, whose classes may hold a slash. */
  const regex = (start) => {
    let at = start + 1;
    let inClass = false;
    while (at < text.length && text[at] !== '\n' && (inClass || text[at] !== '/')) {
      if (text[at] === '\\') {
        at++;
      } else if (text[at] === '[') {
        inClass = true;
      } else if (text[at] === ']') {
        inClass = false;
      }
      at++;
    }
    return mark(start, at + 1, STRING);
  };

  /** A template literal, its substitutions lexed as code. */
  const template = (start) => {
    let at = mark(start, start + 1, STRING);
    while (at < text.length && text[at] !== '`') {
      if (text[at] === '\\') {
        at = mark(at, at + 2, STRING);
      } else if (text.startsWith('${', at)) {
        at = code(mark(at, at + 2, STRING), true);
        at = mark(at, at + 1, STRING);
      } else {
        at = mark(at, at + 1, STRING);
      }
    }
    return mark(at, at + 1, STRING);
  };

  /** A C# string of any form, its interpolation holes lexed as code. */
  const csString = (start) => {
    const prefix = /[$@]*$/.exec(text.slice(Math.max(0, start - 8), start))[0];
    const dollars = prefix.replaceAll('@', '').length;
    const verbatim = prefix.includes('@');
    let quotes = 1;
    while (text[start + quotes] === '"') {
      quotes++;
    }
    const raw = !verbatim && quotes >= 3;
    if (!raw && !verbatim && quotes === 2) {
      return mark(start, start + 2, STRING);
    }

    const close = raw ? '"'.repeat(quotes) : '"';
    const open = '{'.repeat(Math.max(1, raw ? dollars : 1));
    let at = mark(start, start + (raw ? quotes : 1), STRING);
    while (at < text.length) {
      if (text.startsWith(close, at)) {
        // A doubled quote is content in a verbatim string; a longer run ends a raw one at its last quotes.
        if (verbatim && text[at + 1] === '"') {
          at = mark(at, at + 2, STRING);
          continue;
        }
        let end = at + close.length;
        while (raw && text[end] === '"') {
          end++;
        }
        return mark(at, end, STRING);
      }
      if (!raw && !verbatim && text[at] === '\n') {
        return at;
      }
      if (!raw && !verbatim && text[at] === '\\') {
        at = mark(at, at + 2, STRING);
        continue;
      }
      if (dollars > 0 && text[at] === '{') {
        let braces = 1;
        while (text[at + braces] === '{') {
          braces++;
        }
        // An escaped pair is content; a raw string's hole is its innermost braces.
        const holes = raw ? braces >= open.length : braces % 2 === 1;
        at = mark(at, at + braces, STRING);
        if (holes) {
          at = code(at, true);
          at = mark(at, at + open.length, STRING);
        }
        continue;
      }
      at = mark(at, at + 1, STRING);
    }
    return at;
  };

  code(0, false);
  return kinds;
}

/**
 * A file's text with everything but its code blanked out, so a pattern over it
 * matches code alone and positions stay the file's own.
 *
 * @param text - The file's text.
 * @param kinds - Its characters' kinds.
 * @returns Text of the same length and lines.
 */
export function codeOnly(text, kinds) {
  let masked = '';
  for (let at = 0; at < text.length; at++) {
    masked += kinds[at] === CODE || text[at] === '\n' ? text[at] : ' ';
  }
  return masked;
}

/**
 * The offset of a line and column.
 *
 * @param text - The file's text.
 * @param line - The line, from 1.
 * @param column - The column, from 1.
 * @returns The offset, or -1 past the end.
 */
export function offsetOf(text, line, column) {
  let at = 0;
  for (let current = 1; current < line; current++) {
    at = text.indexOf('\n', at) + 1;
    if (at === 0) {
      return -1;
    }
  }
  return at + column - 1 <= text.length ? at + column - 1 : -1;
}
