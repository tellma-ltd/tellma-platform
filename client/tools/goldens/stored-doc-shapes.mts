// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Records the shape of every document the client stores in the browser beside
 * the format versions it is read by (`tools/goldens/stored-doc-shapes.json`):
 *
 *   pnpm run doc-shapes:approve
 *
 * A browser keeps its documents across a deployment. One written by the build
 * before is read again under the same format, so a shape may change only
 * together with its format: this script refuses to record a new shape under
 * the versions the old one had, and `tools/tests/stored-doc-shapes.spec.mts`
 * fails until the new shape is recorded.
 *
 * A shape is read from the document's TypeScript type, member by member, to
 * its scalars. An entity list's rows are the application's own, so only what
 * the platform decides about them is recorded: how a row names a text in each
 * content language. The rows a document relates its own to are the same.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { argv } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import ts from 'typescript';

/** The client workspace's root. */
const clientDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The core library's sources. */
const coreDir = join(clientDir, 'projects', 'core', 'tellma-core');

/** The server's contracts. */
const contractsDir = join(clientDir, '..', 'src', 'core', 'Tellma.Core.Abstractions');

/** The recording. */
export const DOC_SHAPES_FILE = join(clientDir, 'tools', 'goldens', 'stored-doc-shapes.json');

/** One document, as the recording holds it. */
export interface StoredDocShape {
  /** The client's format, which names the stored copy. */
  readonly format: number;
  /** The server's format, part of the document's tag; absent for a document with no tag of its own. */
  readonly serverFormat?: number;
  /** Each scalar the document holds, as `path: type`, in order. */
  readonly shape: readonly string[];
}

/** Every document by its name, or by the prefix its names share. */
export type StoredDocShapes = Readonly<Record<string, StoredDocShape>>;

// --- The versions ---

/** The one match of a pattern in a file: the number it captures. */
function numberIn(file: string, pattern: RegExp): number {
  const match = pattern.exec(readFileSync(file, 'utf8'));
  if (match?.[1] === undefined) {
    throw new Error(`${file} holds no ${String(pattern)}.`);
  }
  return Number(match[1]);
}

/** The client's formats: the store's own, and each attention document's. */
function clientFormats(): Map<string, number> {
  const formats = new Map<string, number>();
  const table =
    /TM_DOC_FORMATS[^{]*\{([^}]*)\}/.exec(
      readFileSync(join(coreDir, 'src', 'state', 'store', 'tm-doc-formats.ts'), 'utf8'),
    )?.[1] ?? '';
  for (const [, name, format] of table.matchAll(/^\s*'?([\w:]+)'?:\s*(\d+),/gm)) {
    formats.set(name!, Number(format));
  }
  const documents = readFileSync(
    join(coreDir, 'src', 'attention', 'tm-attention-documents.ts'),
    'utf8',
  );
  for (const [, name, format] of documents.matchAll(
    /name: '(\w+)',\s*route:[\s\S]*?formatVersion: (\d+),/g,
  )) {
    formats.set(name!, Number(format));
  }
  return formats;
}

/** The server's formats, by the document whose tag carries each. */
function serverFormats(): ReadonlyMap<string, number> {
  return new Map([
    [
      'settings',
      numberIn(
        join(contractsDir, 'Settings', 'TenantSettingsForClient.cs'),
        /FormatVersion = (\d+);/,
      ),
    ],
    [
      'me',
      numberIn(join(contractsDir, 'Caching', 'VersionTagWire.cs'), /MeFormatVersion = (\d+);/),
    ],
    [
      'entity:',
      numberIn(join(contractsDir, 'Caching', 'CachedEntitySet.cs'), /FormatVersion = (\d+);/),
    ],
  ]);
}

// --- The shapes ---

/** Names every stored document's type. No document is stored under `tree:` yet, so it has none. */
const PROBE = `
import type { ɵTmSlotName } from './private/src/tm-slot-name';
import type { TmZoneDoc } from './src/l10n/tm-device-zone';
import type { TmMembership } from './src/launch/tm-membership';
import type { TmLaunchDocs, TmSyncDoc } from './src/state/launch/tm-launch-docs';
import type { TmDistributionInfo } from './src/state/tm-distribution-info';

export interface Stored extends Required<TmLaunchDocs> {
  readonly tenants: readonly TmMembership[];
  readonly distribution: TmDistributionInfo;
  readonly sync: TmSyncDoc;
  readonly zone: TmZoneDoc;
  readonly 'entity:': readonly { readonly [Name in ɵTmSlotName<'name'>]?: string }[];
}
`;

/**
 * The scalars a type holds, as `path: type`.
 *
 * @param checker - The program's checker.
 * @param type - The type.
 * @param path - The path that leads to it.
 * @param within - The object types the path went through, so a recursive one ends.
 * @returns The lines.
 */
function linesOf(
  checker: ts.TypeChecker,
  type: ts.Type,
  path: string,
  within: readonly ts.Type[],
): string[] {
  const text = (): string =>
    checker.typeToString(
      type,
      undefined,
      ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias,
    );

  // --- Free JSON, which has no shape of its own ---
  if (
    type.aliasSymbol?.name === 'TmJson' ||
    type.aliasSymbol?.name === 'TmJsonObject' ||
    type.symbol?.name === 'TmJsonObject'
  ) {
    return [`${path}: ${type.aliasSymbol?.name ?? type.symbol.name}`];
  }

  // --- A union: each part, sorted, since the compiler's order is not the source's ---
  if (type.isUnion()) {
    const parts = type.types.flatMap((part) => linesOf(checker, part, '', within));
    const scalars = parts.filter((part) => part.startsWith(': ')).map((part) => part.slice(2));
    return [
      ...(scalars.length > 0 ? [`${path}: ${[...new Set(scalars)].sort().join(' | ')}`] : []),
      ...parts.filter((part) => !part.startsWith(': ')).map((part) => path + part),
    ];
  }
  if ((type.flags & ts.TypeFlags.Object) === 0 || within.includes(type)) {
    return [`${path}: ${text()}`];
  }

  // --- A list, a map, then a record's members ---
  const inner = [...within, type];
  const element =
    checker.isArrayType(type) || checker.isTupleType(type)
      ? checker.getTypeArguments(type as ts.TypeReference)
      : [];
  if (element.length > 0) {
    return element.flatMap((item) => linesOf(checker, item, `${path}[]`, inner));
  }
  const values = checker
    .getIndexInfosOfType(type)
    .flatMap((index) => linesOf(checker, index.type, `${path}{}`, inner));
  const members = checker.getPropertiesOfType(type).flatMap((member) => {
    const optional = (member.flags & ts.SymbolFlags.Optional) !== 0;
    const own = checker.getTypeOfSymbol(member);
    return linesOf(
      checker,
      optional ? checker.getNonNullableType(own) : own,
      `${path}.${member.name}${optional ? '?' : ''}`,
      inner,
    );
  });
  return values.length + members.length === 0 ? [`${path}: ${text()}`] : [...values, ...members];
}

/**
 * Every stored document's versions and shape, as the sources declare them now.
 *
 * @returns The documents, by name.
 */
export function storedDocShapes(): StoredDocShapes {
  // --- A program over the library's sources and the probe, which exists in memory only ---
  const config = ts.getParsedCommandLineOfConfigFile(
    join(clientDir, 'tsconfig.json'),
    { noEmit: true, types: [] },
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined },
  )!;
  const probe = join(coreDir, 'stored-docs.probe.ts').replaceAll('\\', '/');
  const host = ts.createCompilerHost(config.options);
  const { fileExists, getSourceFile } = host;
  host.fileExists = (file) => file === probe || fileExists(file);
  host.getSourceFile = (file, options, ...rest) =>
    file === probe
      ? ts.createSourceFile(file, PROBE, options)
      : getSourceFile(file, options, ...rest);
  const program = ts.createProgram([probe], config.options, host);
  const source = program.getSourceFile(probe)!;
  const errors = program.getSemanticDiagnostics(source);
  if (errors.length > 0) {
    throw new Error(
      `The stored documents' types do not resolve: ${errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, ' ')).join('; ')}`,
    );
  }

  // --- Each document of the probe, under its versions ---
  const checker = program.getTypeChecker();
  const stored = checker.getDeclaredTypeOfSymbol(
    checker
      .getExportsOfModule(checker.getSymbolAtLocation(source)!)
      .find((symbol) => symbol.name === 'Stored')!,
  );
  const formats = clientFormats();
  const server = serverFormats();
  const documents = checker.getPropertiesOfType(stored);
  const missing = [...formats.keys()].filter(
    (name) => name !== 'tree:' && !documents.some((document) => document.name === name),
  );
  if (missing.length > 0) {
    throw new Error(`The probe declares no type for the stored documents ${missing.join(', ')}.`);
  }
  const shapeOf = (document: ts.Symbol): string[] =>
    linesOf(checker, checker.getTypeOfSymbol(document), '', []);
  const row = shapeOf(documents.find((document) => document.name === 'entity:')!);
  return Object.fromEntries(
    documents
      .map((document) => {
        const name = document.name;
        const format = formats.get(name);
        if (format === undefined) {
          throw new Error(`The stored document ${name} has no format.`);
        }
        const serverFormat = server.get(name);
        // Its related rows are free JSON to the compiler, and hold the entities' texts all the same.
        const own = shapeOf(document);
        const related = own.some((line) => line.startsWith('.related{}'))
          ? row.map((line) => `.related{}${line}`)
          : [];
        const shape = [...own, ...related].sort();
        return [
          name,
          { format, ...(serverFormat !== undefined && { serverFormat }), shape },
        ] as const;
      })
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/**
 * The documents whose shape changed while a version that must rise with it did not.
 *
 * @param recorded - The recording.
 * @param current - The sources' documents.
 * @returns One line each, saying which version to raise.
 */
export function staleFormats(recorded: StoredDocShapes, current: StoredDocShapes): string[] {
  return Object.entries(current).flatMap(([name, now]) => {
    const before = recorded[name];
    if (before === undefined || JSON.stringify(before.shape) === JSON.stringify(now.shape)) {
      return [];
    }
    return [
      ...(now.format > before.format
        ? []
        : [`${name} changed its shape: raise its client format from ${before.format}.`]),
      ...(now.serverFormat === undefined ||
      before.serverFormat === undefined ||
      now.serverFormat > before.serverFormat
        ? []
        : [
            `${name} changed its shape: raise its server format version from ${before.serverFormat}.`,
          ]),
    ];
  });
}

/**
 * The recording.
 *
 * @returns The documents it holds.
 */
export function recordedDocShapes(): StoredDocShapes {
  return JSON.parse(readFileSync(DOC_SHAPES_FILE, 'utf8')) as StoredDocShapes;
}

// --- As a script: record, unless a version was left behind ---
if (argv[1] !== undefined && import.meta.url === pathToFileURL(argv[1]).href) {
  const current = storedDocShapes();
  let recorded: StoredDocShapes = {};
  try {
    recorded = recordedDocShapes();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
  const stale = staleFormats(recorded, current);
  if (stale.length > 0) {
    console.error(`Nothing recorded.\n${stale.join('\n')}`);
    process.exitCode = 1;
  } else {
    writeFileSync(DOC_SHAPES_FILE, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
    console.log(`Recorded ${Object.keys(current).length} documents in ${DOC_SHAPES_FILE}.`);
  }
}
