// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Renames slot 1 of every multilingual group from `P` to `P1`, then follows
 * the compiler: it builds, reads each "no such member" error about a renamed
 * type, fixes that exact position, and repeats until nothing is left. It
 * touches only what the compiler proves reads a renamed member, and only the
 * files it scanned: it stops at an error in any other, such as a generated one.
 *
 *   node plans/platform-core/tools/numbered-slots/rename.mjs [options]
 *
 *   --server, --client     One side only; both by default.
 *   --declarations-only    Rename the declarations and stop before the first build.
 *   --dry-run              Print the declarations that would be renamed; write nothing.
 *   --diagnostics=<file>   Apply one saved build output instead of building.
 *   --max-rounds=<n>       Give up after n builds a side (40).
 *
 * Start from a tree that builds. It is safe to run twice, and again after
 * another branch is merged: a renamed declaration is left alone, and only what
 * does not compile is fixed. It exits 1 while an error is left that it may not
 * fix, and lists it.
 *
 * What the compiler cannot see (SQL, query strings, JSON) is sweep.mjs's work.
 */
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { mayEdit } from './scope.mjs';
import { CODE, codeOnly, files, here, lex, normalize, offsetOf, read, root, run, write } from './source.mjs';

const { values: options } = parseArgs({
  options: {
    server: { type: 'boolean', default: false },
    client: { type: 'boolean', default: false },
    'declarations-only': { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    diagnostics: { type: 'string' },
    'max-rounds': { type: 'string', default: '40' },
  },
});
const both = options.server === options.client;
const manifest = JSON.parse(readFileSync(resolve(here, 'manifest.json'), 'utf8'));
const maxRounds = Number(options['max-rounds']);

/** Positions a person must look at, as `path:line reason`. */
const review = new Set();

/** A group's member as a language spells it. */
const spelled = (group, language) => (language === 'cs' ? group : group[0].toLowerCase() + group.slice(1));

// --- Types and their members ---

/**
 * Every type a file declares, with its header, primary parameters and body.
 *
 * @param text - The file's text with only its code.
 * @param language - `cs` or `ts`.
 * @returns One entry a declaration, in order.
 */
function typesOf(text, language) {
  const pattern =
    language === 'cs'
      ? /\b(?:class|record\s+class|record\s+struct|record|struct|interface)\s+(\w+)/g
      : /\b(?:class|interface|type)\s+(\w+)/g;
  const found = [];
  for (const match of text.matchAll(pattern)) {
    let at = match.index + match[0].length;
    if (text[at] === '<') {
      at = closing(text, at, '<', '>') + 1;
    }
    at = skipSpace(text, at);

    // A C# record's primary parameters come before its bases and body.
    let parameters = null;
    if (language === 'cs' && text[at] === '(') {
      const end = closing(text, at, '(', ')');
      parameters = [at + 1, end];
      at = end + 1;
    }
    const bodyAt = text.indexOf('{', at);
    const endAt = text.indexOf(';', at);
    const hasBody = bodyAt >= 0 && (endAt < 0 || bodyAt < endAt);
    const headerEnd = hasBody ? bodyAt : endAt < 0 ? text.length : endAt;
    found.push({
      name: match[1],
      at: match.index,
      header: text.slice(at, headerEnd),
      parameters,
      body: hasBody ? [bodyAt + 1, closing(text, bodyAt, '{', '}')] : null,
    });
  }
  return found;
}

/** The first position at or after one that is not white space. */
function skipSpace(text, at) {
  while (at < text.length && /\s/.test(text[at])) {
    at++;
  }
  return at;
}

/** The position of the bracket that closes the one at a position. */
function closing(text, at, open, close) {
  for (let depth = 0; at < text.length; at++) {
    if (text[at] === open) {
      depth++;
    } else if (text[at] === close && --depth === 0) {
      return at;
    }
  }
  return text.length;
}

/**
 * The declarations of a member directly in a type: a primary parameter or a
 * body member, never one in a nested type, tuple or method.
 *
 * @param text - The file's text with only its code.
 * @param type - The type.
 * @param member - The member's name.
 * @param language - `cs` or `ts`.
 * @returns The offsets of the member's name.
 */
function membersOf(text, type, member, language) {
  const pattern =
    language === 'cs'
      ? new RegExp(`\\bstring\\??\\s+(${member})\\b(?=\\s*(?:[{,)=;]|$))`, 'g')
      : new RegExp(`(?<![\\w.$])(${member})(?=\\??\\s*:)`, 'g');
  const offsets = [];
  for (const span of [type.parameters, type.body]) {
    if (span === null) {
      continue;
    }
    for (const match of text.slice(...span).matchAll(pattern)) {
      const at = span[0] + match.index + match[0].lastIndexOf(match[1]);
      if (depthAt(text, span[0], at) === 0) {
        offsets.push(at);
      }
    }
  }
  return offsets;
}

/** How many brackets are open at a position, counting from another. An attribute's own are closed by then. */
function depthAt(text, from, to) {
  let depth = 0;
  for (let at = from; at < to; at++) {
    if ('({['.includes(text[at])) {
      depth++;
    } else if (')}]'.includes(text[at])) {
      depth--;
    }
  }
  return depth;
}

/** Whether `[Multilingual]` stands between the previous member and a declaration. */
function isAttributed(text, at) {
  const start = Math.max(text.lastIndexOf(';', at), text.lastIndexOf('}', at), text.lastIndexOf('{', at), text.lastIndexOf(',', at));
  return /\[(?:property:\s*)?Multilingual\]/.test(text.slice(start + 1, at));
}

// --- The scan: every type, its bases, and the declarations to rename ---

/**
 * Reads a side's sources.
 *
 * @param language - `cs` or `ts`.
 * @returns The files' declared types, the bases by type name, and the renamed types.
 */
function scan(language) {
  const paths =
    language === 'cs'
      ? files('*.cs').filter((path) => !/\/Migrations\//.test(path))
      : files('client/*.ts', 'client/*.mts', 'distributions/*.ts').filter((path) => !path.endsWith('.d.ts'));
  const declared = new Map();
  const bases = new Map();
  const relate = (name, text) => {
    const set = bases.get(name) ?? new Set();
    for (const word of text.match(/\w+/g) ?? []) {
      set.add(word);
    }
    bases.set(name, set);
  };

  for (const path of paths) {
    const text = read(path);
    const code = codeOnly(text, lex(text, language));
    const types = typesOf(code, language);
    declared.set(path, { types, code });
    for (const type of types) {
      // A TypeScript alias names its bases in what it equals, up to the semicolon.
      relate(type.name, type.header + (language === 'ts' && /^\s*=/.test(type.header) && type.body ? code.slice(type.body[1], code.indexOf(';', type.body[1])) : ''));
    }
    // A type parameter reads the members of its constraint.
    for (const match of code.matchAll(/\bwhere\s+(\w+)\s*:\s*([^{;]*)/g)) {
      relate(match[1], match[2]);
    }
  }
  return { declared, bases };
}

/**
 * Renames the declarations of a side.
 *
 * @param language - `cs` or `ts`.
 * @param sources - The side's {@link scan}.
 * @returns The names of the types each group was renamed on, now or before.
 */
function renameDeclarations(language, sources) {
  const renamed = new Map(manifest.groups.map((group) => [group, new Set()]));
  const edits = new Map();
  const edit = (path, at, group) => edits.set(path, [...(edits.get(path) ?? []), { at, group }]);

  // --- The listed carriers ---
  for (const carrier of manifest[language].carriers) {
    const source = sources.declared.get(carrier.file);
    const type = source?.types.find((candidate) => candidate.name === carrier.type);
    if (!type) {
      throw new Error(`manifest.json is out of date: ${carrier.file} declares no ${carrier.type}.`);
    }
    for (const group of carrier.groups) {
      const old = membersOf(source.code, type, spelled(group, language), language);
      if (old.length === 0 && membersOf(source.code, type, `${spelled(group, language)}1`, language).length === 0) {
        throw new Error(`manifest.json is out of date: ${carrier.type} has neither ${spelled(group, language)} nor ${spelled(group, language)}1.`);
      }
      renamed.get(group).add(carrier.type);
      old.forEach((at) => edit(carrier.file, at, group));
    }
  }

  // --- The attributed members, and a warning for a carrier nobody listed ---
  const known = new Set([...manifest[language].carriers, ...manifest[language].ignored].map((entry) => entry.type));
  for (const [path, { types, code }] of sources.declared) {
    for (const type of types) {
      for (const group of manifest.groups) {
        const member = spelled(group, language);
        const old = membersOf(code, type, member, language);
        if (language === 'cs') {
          if (membersOf(code, type, `${member}1`, language).some((at) => isAttributed(code, at))) {
            renamed.get(group).add(type.name);
          }
          const attributed = old.filter((at) => isAttributed(code, at));
          if (attributed.length > 0) {
            renamed.get(group).add(type.name);
            attributed.forEach((at) => edit(path, at, group));
            continue;
          }
        }
        if (old.length > 0 && !known.has(type.name) && membersOf(code, type, `${member}2`, language).length > 0) {
          console.warn(`warning: ${path} declares ${type.name}.${member} beside ${member}2; add it to manifest.json as a carrier or as ignored.`);
        }
      }
    }
  }

  // --- The edits, with a renamed parameter's documentation ---
  for (const [path, list] of edits) {
    let text = read(path);
    const { types } = sources.declared.get(path);
    const unique = [...new Map(list.map((entry) => [entry.at, entry])).values()].sort((a, b) => b.at - a.at);
    const documented = [];
    for (const { at, group } of unique) {
      const member = spelled(group, language);
      console.log(`${options['dry-run'] ? 'would rename' : 'renamed'} ${path}:${text.slice(0, at).split('\n').length} ${member} -> ${member}1`);
      text = `${text.slice(0, at + member.length)}1${text.slice(at + member.length)}`;
      const owner = types.find((type) => type.parameters && at > type.parameters[0] && at < type.parameters[1]);
      if (owner) {
        documented.push({ owner: owner.name, member });
      }
    }
    // A tag stands before its parameter, so the tags wait until every offset above is spent.
    for (const { owner, member } of documented) {
      text = renameParameterDoc(text, owner, member);
    }
    if (!options['dry-run']) {
      write(path, text);
    }
  }
  return renamed;
}

/** Renames a parameter's tag in the documentation block above a record. */
function renameParameterDoc(text, owner, member) {
  const typeAt = text.search(new RegExp(`\\b(?:record|class|struct)\\s+${owner}\\s*[<(]`));
  const lines = text.slice(0, typeAt).split('\n');
  for (let line = lines.length - 2; line >= 0 && /^\s*(?:\/\/\/|\[)/.test(lines[line]); line--) {
    lines[line] = lines[line].replace(`<param name="${member}">`, `<param name="${member}1">`);
  }
  return lines.join('\n') + text.slice(typeAt);
}

// --- The compiler's errors ---

/** The error and warning codes that say a member is missing. */
const CODES = new Set(['CS1061', 'CS0117', 'CS0115', 'CS1739', 'CS1574', 'CS0103', 'CS1734', 'CS1572', 'TS2339', 'TS2353', 'TS2551', 'TS2561']);

/**
 * Reads the diagnostics of a build's output.
 *
 * @param output - The output of MSBuild, tsc or ng-packagr.
 * @param base - The folder relative paths start from.
 * @returns Every distinct error, and the warnings of {@link CODES}.
 */
function diagnosticsOf(output, base) {
  const found = new Map();
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '');
  const pattern = /^\s*(?:[^\w\s./\\]\s*)*(.+?)(?:\((\d+),(\d+)\)|:(\d+):(\d+))\s*(?::|-)\s*(error|warning)\s+(\w+\d+):\s*(.*?)(?:\s+\[[^\]]*proj\])?\s*$/gm;
  for (const match of plain.matchAll(pattern)) {
    const [, file, line, column, line2, column2, severity, code, message] = match;
    if (severity === 'warning' && !CODES.has(code)) {
      continue;
    }
    const path = relative(root, resolve(root, base, file)).replaceAll('\\', '/');
    const entry = { path, line: Number(line ?? line2), column: Number(column ?? column2), code, message };
    found.set(`${path}:${entry.line}:${entry.column}:${code}`, entry);
  }
  return [...found.values()];
}

/**
 * The type and member a diagnostic is about.
 *
 * @param message - Its message.
 * @returns The type's words (null when the message names none) and the member, or null for another message.
 */
function subjectOf(message) {
  const patterns = [
    // CS1061 and CS0117; CS0115; CS1739; CS1574, whose text is the reference as written; CS0103; CS1734 and CS1572.
    /^'(?<type>[^']+)' does not contain a definition for '(?<member>\w+)'/,
    /^'(?<type>[^']+)\.(?<member>\w+)': no suitable method found to override/,
    /^The best overload for '(?<type>[^']+)' does not have a parameter named '(?<member>\w+)'/,
    /cref attribute '(?:(?<type>[\w.<>{}, ]+)\.)?(?<member>\w+)' that could not be resolved/,
    /^The name '(?<member>\w+)' does not exist in the current context/,
    /has a param(?:ref)? tag for '(?<member>\w+)', but there is no parameter by that name/,
    // TS2339 and TS2551; TS2353 and TS2561.
    /^Property '(?<member>\w+)' does not exist on type '(?<type>.+?)'\.(?: Did you mean|$)/,
    /^Object literal may only specify known properties, (?:and|but) '(?<member>\w+)' does not exist in type '(?<type>.+?)'\./,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(message);
    if (match) {
      return { type: match.groups.type ?? null, member: match.groups.member };
    }
  }
  return null;
}

/**
 * Fixes what one build proves reads a renamed member.
 *
 * @param language - `cs` or `ts`.
 * @param diagnostics - The build's diagnostics.
 * @param renamed - The renamed types by group.
 * @param sources - The side's scan, for bases and the types a file declares.
 * @returns How many positions were fixed, and the diagnostics that were not.
 */
function fix(language, diagnostics, renamed, sources) {
  const left = [];
  const edits = new Map();
  const texts = new Map();
  const textOf = (path) => {
    if (!texts.has(path)) {
      const text = read(path);
      texts.set(path, { text, kinds: /\.(?:cs|m?ts)$/.test(path) ? lex(text, language) : null });
    }
    return texts.get(path);
  };

  for (const diagnostic of diagnostics) {
    const subject = CODES.has(diagnostic.code) ? subjectOf(diagnostic.message) : null;
    const group = subject && manifest.groups.find((name) => spelled(name, language) === subject.member);
    const words = subject?.type?.match(/\w+/g) ?? sources.declared.get(diagnostic.path)?.types.map((type) => type.name) ?? [];
    if (!group || !words.some((word) => derives(word, renamed.get(group), sources.bases))) {
      left.push(diagnostic);
      continue;
    }
    if (!mayEdit(language, diagnostic.path, sources.declared)) {
      throw new Error(`${diagnostic.path}:${diagnostic.line} reads the renamed ${subject.member}, and is no source this script may edit. Nothing of this round is written. ${diagnostic.message}`);
    }

    // --- The position: the member itself, or a documentation tag that holds it ---
    const { text, kinds } = textOf(diagnostic.path);
    const word = new RegExp(`(?<!\\w)${subject.member}(?!\\w)`, 'g');
    word.lastIndex = offsetOf(text, diagnostic.line, diagnostic.column);
    const lineEnd = text.indexOf('\n', word.lastIndex);
    const match = word.exec(text);
    const inTag = diagnostic.code === 'CS1574' || diagnostic.code === 'CS1734' || diagnostic.code === 'CS1572';
    const position = offsetOf(text, diagnostic.line, diagnostic.column);
    // After a `?.` the compiler points at the dot.
    const start = text[position] === '.' ? position + 1 : position;
    if (!match || (inTag ? match.index > lineEnd : match.index !== start)) {
      left.push(diagnostic);
      continue;
    }
    edits.set(diagnostic.path, [...(edits.get(diagnostic.path) ?? []), replacement(diagnostic, text, kinds, match.index, subject.member, language)]);
  }

  // --- The edits, last first so positions hold ---
  let count = 0;
  for (const [path, list] of edits) {
    let { text } = textOf(path);
    const unique = [...new Map(list.map((entry) => [entry.from, entry])).values()].sort((a, b) => b.from - a.from);
    for (const { from, to, text: inserted } of unique) {
      text = text.slice(0, from) + inserted + text.slice(to);
      count++;
    }
    write(path, text);
  }
  return { count, left };
}

/** Whether a type is one of a set, or derives from one. */
function derives(name, targets, bases, seen = new Set()) {
  if (targets.has(name)) {
    return true;
  }
  if (seen.has(name)) {
    return false;
  }
  seen.add(name);
  return [...(bases.get(name) ?? [])].some((base) => derives(base, targets, bases, seen));
}

/**
 * What a position becomes. Mostly the member with its `1`; the exceptions name
 * the group, or keep a name the surrounding code reads.
 */
function replacement(diagnostic, text, kinds, at, member, language) {
  const end = at + member.length;
  const where = `${diagnostic.path}:${diagnostic.line}`;
  if (language === 'cs') {
    // --- nameof: the display name's source and a copied group are named by the group ---
    const before = text.slice(text.lastIndexOf('\n', at) + 1, at);
    const nameOf = /nameof\(\s*(?:[\w.]+\.)?$/.exec(before);
    if (nameOf) {
      const close = text.indexOf(')', end) + 1;
      if (/DisplayNameSource\((?:[^()]*,\s*)?$/.test(before.slice(0, nameOf.index)) || /LocalizedText\.Names\([^()]*,\s*$/.test(before.slice(0, nameOf.index))) {
        return { from: at - nameOf[0].length, to: close, text: `"${member}"` };
      }
      review.add(`${where} nameof now names slot 1; use the group's name if the group is meant`);
    } else if (/\bnew\s*(?:\(\s*\))?\s*\{[^{}=]*$/.test(before) && /^\s*[,}]/.test(text.slice(end))) {
      review.add(`${where} an anonymous object's member takes its name from this one`);
    }
    return { from: at, to: end, text: `${member}1` };
  }

  // --- A shorthand property or a destructured name keeps its local name ---
  if (kinds && kinds[at] === CODE) {
    const previous = text.slice(0, at).trimEnd().at(-1);
    const next = text.slice(end).trimStart()[0];
    if ((previous === '{' || previous === ',') && (next === ',' || next === '}' || next === '=')) {
      return { from: at, to: end, text: `${member}1: ${member}` };
    }
  }
  return { from: at, to: end, text: `${member}1` };
}

// --- The loop ---

/** The distribution's folder. */
const ACME = 'distributions/acme';

/** The builds of a side, in order; a later one runs only once the earlier ones are clean. */
const BUILDS = {
  cs: [
    // Warnings stay warnings while members are missing, so a project that depends on a fixed one builds in the same round.
    { command: 'dotnet', args: ['build', 'Tellma.slnx', '--nologo', '-v:q', '-clp:NoSummary', '-p:TreatWarningsAsErrors=false', '-p:RunAnalyzers=false'], cwd: '.' },
    // The strict build compiles everything again, since the one above left output that is up to date but unchecked.
    { command: 'dotnet', args: ['build', 'Tellma.slnx', '--nologo', '-v:q', '-clp:NoSummary', '--no-incremental'], cwd: '.' },
  ],
  ts: [
    { command: 'pnpm', args: ['run', 'typecheck'], cwd: 'client' },
    // Templates are checked only by the library builds.
    { command: 'pnpm', args: ['run', 'build'], cwd: 'client' },
    // The distribution, which the workspace compiles nothing of: its entity types, which the server emits again, its
    // client over them, with its templates and specs, then its end-to-end project.
    { command: 'pnpm', args: ['exec', 'tellma-client', 'emit'], cwd: `${ACME}/src/Tellma.Distro.Acme.Client` },
    { command: 'pnpm', args: ['exec', 'ngc', '-p', 'tsconfig.json', '--noEmit'], cwd: `${ACME}/src/Tellma.Distro.Acme.Client` },
    { command: 'pnpm', args: ['run', 'typecheck'], cwd: `${ACME}/test/Tellma.Distro.Acme.E2E` },
  ],
};

/**
 * Renames one side.
 *
 * @param language - `cs` or `ts`.
 * @returns Whether nothing is left to do.
 */
function side(language) {
  console.log(`\n=== ${language === 'cs' ? 'Server' : 'Client'} ===`);
  let sources = scan(language);
  const renamed = renameDeclarations(language, sources);
  if (language === 'ts') {
    // The entity interfaces the server writes carry the C# types' names.
    const server = renameTargets();
    manifest.groups.forEach((group) => server.get(group).forEach((name) => renamed.get(group).add(name)));
  }
  if (options['dry-run'] || options['declarations-only']) {
    return true;
  }
  sources = scan(language);

  if (options.diagnostics) {
    const { count, left } = fix(language, diagnosticsOf(readFileSync(options.diagnostics, 'utf8'), language === 'cs' ? '.' : 'client'), renamed, sources);
    return report(count, left);
  }

  let step = 0;
  for (let round = 1; round <= maxRounds; round++) {
    const { command, args, cwd } = BUILDS[language][step];
    const { code, output } = run(command, args, { cwd, capture: true });
    const { count, left } = fix(language, diagnosticsOf(output, cwd), renamed, sources);
    console.log(`round ${round}: ${count} fixed, ${left.length} not about a renamed member`);
    if (count > 0) {
      continue;
    }
    if (code !== 0 || left.some((diagnostic) => CODES.has(diagnostic.code))) {
      if (left.length === 0) {
        console.error(output.slice(-4000));
      }
      return report(0, left) && code === 0;
    }
    if (++step === BUILDS[language].length) {
      return true;
    }
  }
  console.error(`Stopped after ${maxRounds} builds.`);
  return false;
}

/** The C# types renamed so far, without renaming any. */
function renameTargets() {
  const { declared } = scan('cs');
  const targets = new Map(manifest.groups.map((group) => [group, new Set()]));
  for (const { types, code } of declared.values()) {
    for (const type of types) {
      for (const group of manifest.groups) {
        if (membersOf(code, type, `${group}1`, 'cs').length > 0) {
          targets.get(group).add(type.name);
        }
      }
    }
  }
  return targets;
}

/** Prints what is left and says whether that is nothing. */
function report(count, left) {
  console.log(`${count} fixed, ${left.length} left`);
  for (const { path, line, column, code, message } of left) {
    console.log(`  ${path}(${line},${column}): ${code} ${normalize(message)}`);
  }
  return left.length === 0;
}

let clean = true;
if (both || options.server) {
  clean = side('cs') && clean;
}
if (clean && (both || options.client)) {
  clean = side('ts') && clean;
}
if (review.size > 0) {
  console.log(`\nReview by hand:\n${[...review].sort().map((line) => `  ${line}`).join('\n')}`);
}
process.exitCode = clean ? 0 : 1;
