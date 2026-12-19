// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { writeFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';

// A workbook the import flows write themselves: one sheet of plain cells,
// text as inline strings and numbers as numbers, with nothing else in the
// package (no styles, no shared strings), which is all an import reads. The
// package is a zip archive of deflated parts, written here so the suite takes
// no dependency for it.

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
