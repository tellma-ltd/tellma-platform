// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/** The files rename.mjs may edit after a compiler's error. */

/** A client template: the compiler names it, but it declares no type, so the scan does not read it. */
const TEMPLATE = /^(?:client|distributions)\/(?:[^/]+\/)*[^/]+\.html$/;

/** A folder of generated, installed or built files. */
const GENERATED = /(?:^|\/)(?:\.{1,2}|\.angular|bin|dist|generated|Migrations|node_modules|obj)\//;

/**
 * Whether a diagnostic's file is one the script may edit: a source its scan
 * read, or a client template. A path outside the repository, starting with
 * `../`, and a generated file are neither.
 *
 * @param language - `cs` or `ts`.
 * @param path - The file, from the repository's root.
 * @param scanned - The scanned sources, by path.
 * @returns Whether it may be edited.
 */
export function mayEdit(language, path, scanned) {
  return !GENERATED.test(path) && (scanned.has(path) || (language === 'ts' && TEMPLATE.test(path)));
}
