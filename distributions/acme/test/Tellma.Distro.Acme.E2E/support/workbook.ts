// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { readFile, writeFile } from 'node:fs/promises';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

// A workbook the import flows write themselves: one sheet of plain cells,
// text as inline strings and numbers as numbers, with nothing else in the
// package (no styles, no shared strings), which is all an import reads. The
// package is a zip archive of deflated parts, written here so the suite takes
// no dependency for it. And what a workbook the app downloads holds, read
// from the archive the same way: every part's text and attribute values, and
// its first sheet's cells with the number format each one's style applies.

/** A cell's value: text, or a number. */
export type WorkbookCell = string | number;

/** The XML namespace of a spreadsheet's main parts. */
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

/** The XML namespace of a package's relationships. */
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships';

/** The relationship namespace the workbook names its sheets' parts in. */
const OFFICE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/**
 * Writes a workbook of one sheet: the first row the headers, then the rows.
 *
 * @param path - Where the file is written.
 * @param sheet - The sheet's name.
 * @param headers - The header row.
 * @param rows - The data rows, each as long as the header row.
 * @returns A promise that settles once the file is written.
 */
export async function writeWorkbook(
  path: string,
  sheet: string,
  headers: readonly string[],
  rows: readonly (readonly WorkbookCell[])[],
): Promise<void> {
  const parts: [string, string][] = [
    [
      '[Content_Types].xml',
      xml(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '</Types>',
      ),
    ],
    [
      '_rels/.rels',
      xml(
        `<Relationships xmlns="${RELATIONSHIPS}">` +
          `<Relationship Id="rId1" Type="${OFFICE_RELATIONSHIPS}/officeDocument" Target="xl/workbook.xml"/>` +
          '</Relationships>',
      ),
    ],
    [
      'xl/workbook.xml',
      xml(
        `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE_RELATIONSHIPS}">` +
          `<sheets><sheet name="${escape(sheet)}" sheetId="1" r:id="rId1"/></sheets>` +
          '</workbook>',
      ),
    ],
    [
      'xl/_rels/workbook.xml.rels',
      xml(
        `<Relationships xmlns="${RELATIONSHIPS}">` +
          `<Relationship Id="rId1" Type="${OFFICE_RELATIONSHIPS}/worksheet" Target="worksheets/sheet1.xml"/>` +
          '</Relationships>',
      ),
    ],
    ['xl/worksheets/sheet1.xml', worksheet([headers, ...rows])],
  ];
  await writeFile(path, zip(parts.map(([name, text]) => [name, Buffer.from(text, 'utf8')])));
}

/**
 * A part's XML with its declaration.
 *
 * @param body - The part's root element.
 * @returns The part's text.
 */
function xml(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`;
}

/**
 * Escapes text for an XML attribute or element.
 *
 * @param text - The text.
 * @returns The escaped text.
 */
function escape(text: string): string {
  return text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;');
}

/**
 * The sheet part: each row's cells at their references, text inline and numbers as numbers.
 *
 * @param rows - The rows, the headers first.
 * @returns The part's text.
 */
function worksheet(rows: readonly (readonly WorkbookCell[])[]): string {
  const lines = rows.map((row, index) => {
    const r = index + 1;
    const cells = row.map((value, column) => {
      const ref = `${columnName(column)}${String(r)}`;
      return typeof value === 'number'
        ? `<c r="${ref}"><v>${String(value)}</v></c>`
        : `<c r="${ref}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`;
    });
    return `<row r="${String(r)}">${cells.join('')}</row>`;
  });
  return xml(`<worksheet xmlns="${MAIN}"><sheetData>${lines.join('')}</sheetData></worksheet>`);
}

/**
 * A column's letters, such as `A` for the first and `AA` for the 27th.
 *
 * @param index - The column's zero-based index.
 * @returns Its letters.
 */
function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** A cell of a workbook's first sheet, as the file stores it. */
export interface WorkbookStoredCell {
  /** The cell's reference, such as `B2`. */
  readonly ref: string;
  /** The value: a string cell's text, or a number as the file spells it. */
  readonly value: string;
  /** Whether the file stores the value as a number. */
  readonly numeric: boolean;
  /** The number format code the cell's style applies: `General` when it names none. */
  readonly format: string;
}

/**
 * An element name's optional namespace prefix in a pattern: the app's export
 * writes its parts' elements under a prefix (`<x:c>`), a hand-made workbook
 * writes them under none.
 */
const PREFIX = '(?:[\\w.-]+:)?';

/**
 * A pattern of an element of a spreadsheet part, prefixed or not.
 *
 * @param source - The pattern, `@` standing for each element name's prefix.
 * @param flags - The pattern's flags.
 * @returns The pattern.
 */
function element(source: string, flags: string): RegExp {
  return new RegExp(source.replaceAll('@', PREFIX), flags);
}

/** The built-in number formats a workbook's styles may name by id alone, by id. */
const BUILT_IN_FORMATS: Readonly<Record<number, string>> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  14: 'mm-dd-yy',
  22: 'm/d/yy h:mm',
  49: '@',
};

/**
 * Reads every XML part of a workbook, so a flow can check what any of it
 * says character by character: each part's text nodes and attribute values,
 * character references decoded. A sheet's cells, its shared strings, its
 * styles' number format codes (which Excel renders around a date's digits)
 * and the package's manifests are all among them.
 *
 * @param path - The workbook's file.
 * @returns Each part's texts in document order, by the part's name.
 */
export async function readWorkbookParts(
  path: string,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const parts = new Map<string, readonly string[]>();
  for (const [name, bytes] of unzip(await readFile(path))) {
    if (/\.(?:xml|rels)$/u.test(name)) {
      parts.set(name, xmlTexts(decode(bytes)));
    }
  }
  return parts;
}

/**
 * Reads the cells of a workbook's first sheet, each with the number format
 * its style applies: a date the file stores as a serial number shows as a
 * date only through its format code.
 *
 * @param path - The workbook's file.
 * @returns The cells, in the sheet's order.
 */
export async function readWorkbookCells(path: string): Promise<readonly WorkbookStoredCell[]> {
  const parts = unzip(await readFile(path));
  const text = (name: string): string => {
    const bytes = parts.get(name);
    return bytes === undefined ? '' : decode(bytes);
  };

  // --- The shared strings: each item's runs, joined ---
  const shared = [
    ...text('xl/sharedStrings.xml').matchAll(element('<@si\\b[^>]*>([\\s\\S]*?)</@si>', 'gu')),
  ].map((item) => runs(item[1]!));

  // --- The styles: each cell format's number format code, custom or built in ---
  const styles = text('xl/styles.xml');
  const custom = new Map(
    [...styles.matchAll(element('<@numFmt\\b[^>]*>', 'gu'))].map((tag) => {
      const attrs = attributes(tag[0]);
      return [Number(attrs.get('numFmtId')), attrs.get('formatCode') ?? ''] as const;
    }),
  );
  const cellFormats =
    element('<@cellXfs\\b[^>]*>([\\s\\S]*?)</@cellXfs>', 'u').exec(styles)?.[1] ?? '';
  const formats = [...cellFormats.matchAll(element('<@xf\\b[^>]*>', 'gu'))].map((tag) => {
    const id = Number(attributes(tag[0]).get('numFmtId') ?? '0');
    return custom.get(id) ?? BUILT_IN_FORMATS[id] ?? `built-in ${String(id)}`;
  });

  // --- The first sheet's cells: shared, inline or numeric, each with its style's format ---
  const sheet = [...parts.keys()]
    .filter((name) => /^xl\/worksheets\/[^/]+\.xml$/u.test(name))
    .sort()[0];
  if (sheet === undefined) {
    throw new Error('The workbook has no worksheet.');
  }
  return [...text(sheet).matchAll(element('<@c\\b([^>]*?)(?:/>|>([\\s\\S]*?)</@c>)', 'gu'))].map(
    (cell) => {
      const attrs = attributes(cell[1]!);
      const body = cell[2] ?? '';
      const type = attrs.get('t');
      const stored = unescape(element('<@v>([^<]*)</@v>', 'u').exec(body)?.[1] ?? '');
      const value =
        type === 's' ? (shared[Number(stored)] ?? '') : type === 'inlineStr' ? runs(body) : stored;
      return {
        ref: attrs.get('r') ?? '',
        value,
        numeric: type === undefined || type === 'n',
        format: formats[Number(attrs.get('s') ?? '0')] ?? 'General',
      };
    },
  );
}

/**
 * The tokens of a number format code: the code without its locale tag,
 * quoted literals and escaped characters, which show as they are.
 *
 * @param code - The format code.
 * @returns What is left, its tokens.
 */
function formatTokens(code: string): string {
  return code.replace(/\[[^\]]*\]|"[^"]*"|\\./gu, '');
}

/**
 * Whether a number format code shows a date: it holds a day and a year token.
 *
 * @param code - The format code.
 * @returns Whether it formats a date.
 */
export function isDateFormat(code: string): boolean {
  const tokens = formatTokens(code);
  return /d/iu.test(tokens) && /y/iu.test(tokens);
}

/**
 * Whether a number format code shows a date and a time: it holds a day, a
 * year and an hour token.
 *
 * @param code - The format code.
 * @returns Whether it formats a date and a time.
 */
export function isDateTimeFormat(code: string): boolean {
  return isDateFormat(code) && /h/iu.test(formatTokens(code));
}

/**
 * A part's text: UTF-8, without the byte order mark the app's export starts each part with.
 *
 * @param bytes - The part's bytes.
 * @returns Its text.
 */
function decode(bytes: Buffer): string {
  return bytes.toString('utf8').replace(/^\uFEFF/u, '');
}

/**
 * The texts an XML part holds: every text node, CDATA section and attribute
 * value, decoded, in document order.
 *
 * @param part - The part's XML.
 * @returns The texts.
 */
function xmlTexts(part: string): string[] {
  const texts: string[] = [];
  for (const [token, cdata] of part.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>|<[^>]*>|[^<]+/gu)) {
    if (cdata !== undefined) {
      texts.push(cdata);
    } else if (token.startsWith('<')) {
      texts.push(...attributes(token).values());
    } else if (token.trim() !== '') {
      texts.push(unescape(token));
    }
  }
  return texts;
}

/**
 * A tag's attributes, their values decoded.
 *
 * @param tag - The tag, or the attribute list inside it.
 * @returns The values, by attribute name.
 */
function attributes(tag: string): Map<string, string> {
  return new Map(
    [...tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu)].map(
      (match) => [match[1]!, unescape(match[2] ?? match[3] ?? '')] as const,
    ),
  );
}

/**
 * The text of a string item's runs: its `<t>` elements, joined.
 *
 * @param item - The item's XML.
 * @returns The text.
 */
function runs(item: string): string {
  return [...item.matchAll(element('<@t\\b[^>]*>([^<]*)</@t>', 'gu'))]
    .map((run) => unescape(run[1]!))
    .join('');
}

/**
 * Decodes the character references an XML text node or attribute value may hold.
 *
 * @param text - The text, as the part spells it.
 * @returns The text.
 */
function unescape(text: string): string {
  const named: Readonly<Record<string, string>> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
  };
  return text.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/giu,
    (_, hex?: string, decimal?: string, name?: string) =>
      hex !== undefined
        ? String.fromCodePoint(Number.parseInt(hex, 16))
        : decimal !== undefined
          ? String.fromCodePoint(Number(decimal))
          : named[name!]!,
  );
}

// --- The zip archive ---

/** The CRC-32 table of the zip format's polynomial. */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

/**
 * The CRC-32 of a part's bytes, as the zip format checks them.
 *
 * @param bytes - The bytes.
 * @returns The checksum.
 */
function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * A zip archive of deflated entries: each entry's local header and data,
 * then the central directory and its end record.
 *
 * @param entries - The entries' names and bytes, in order.
 * @returns The archive.
 */
function zip(entries: readonly [string, Buffer][]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data);
    const crc = crc32(data);

    // --- The local header: version 2.0, deflate, no date, the sizes and the name ---
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0, 10);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, deflated);

    // --- Its central directory record, which points back at the local header ---
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(deflated.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + deflated.length;
  }

  // --- The end record: the entry count, and where the central directory starts and how long it is ---
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/**
 * The entries of a zip archive, by name: each one stored or deflated, found
 * through the central directory, as a workbook's parts are.
 *
 * @param archive - The archive's bytes.
 * @returns Each entry's bytes, by its name.
 */
function unzip(archive: Buffer): Map<string, Buffer> {
  // --- The end record, the last thing in an archive with no comment, and at most 64 KiB before the end with one ---
  let end = archive.length - 22;
  while (
    end >= Math.max(0, archive.length - 22 - 0xffff) &&
    archive.readUInt32LE(end) !== 0x06054b50
  ) {
    end--;
  }
  if (end < 0 || archive.readUInt32LE(end) !== 0x06054b50) {
    throw new Error('The file is no zip archive: it has no end record.');
  }
  const count = archive.readUInt16LE(end + 10);
  let record = archive.readUInt32LE(end + 16);
  const entries = new Map<string, Buffer>();
  for (let index = 0; index < count; index++) {
    // --- A central directory record: the method, the compressed size, the name and the local header's place ---
    if (archive.readUInt32LE(record) !== 0x02014b50) {
      throw new Error(`The archive's central directory record ${String(index)} is malformed.`);
    }
    const method = archive.readUInt16LE(record + 10);
    const size = archive.readUInt32LE(record + 20);
    const nameLength = archive.readUInt16LE(record + 28);
    const extraLength = archive.readUInt16LE(record + 30);
    const commentLength = archive.readUInt16LE(record + 32);
    const local = archive.readUInt32LE(record + 42);
    const name = archive.toString('utf8', record + 46, record + 46 + nameLength);

    // --- The local header's own name and extra field come before the data ---
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const data = archive.subarray(start, start + size);
    if (method !== 0 && method !== 8) {
      throw new Error(
        `The archive's entry ${name} is compressed by method ${String(method)}, neither stored nor deflated.`,
      );
    }
    entries.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    record += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
