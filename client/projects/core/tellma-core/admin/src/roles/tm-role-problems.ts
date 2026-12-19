// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJson, TmJsonObject, TmServerText } from '@tellma/core';

// A role's drifted permissions (spec 0032 §5.5): the record's `problems`
// extra, one entry per stored permission that grants nothing, with its
// reason's code and, for an invalid filter, the engine's diagnostics as a
// role save would report them. The reasons read through the server's
// `Access_Problem_<Code>` strings. The Access tab and the access page read
// the same reasons from `access/check` and `access/holders` (spec 0032 §4.6,
// §4.9), whose diagnostics carry their arguments as a list of key and value
// pairs rather than an object.

/** One diagnostic of an invalid stored filter. */
export interface TmPermissionDiagnostic {
  /** The code, such as `QX1001` or `Query.PathNotReachable`. */
  readonly code: string;
  /** The message's arguments. */
  readonly arguments: TmJsonObject;
}

/** A stored permission that grants nothing, and why. */
export interface TmPermissionProblem {
  /** The permission's id. */
  readonly permissionId: number;
  /** The reason's code, such as `UnknownResource` or `FilterInvalid`. */
  readonly code: string;
  /** The filter's diagnostics, for `FilterInvalid`; none otherwise. */
  readonly diagnostics: readonly TmPermissionDiagnostic[];
}

/** The key of each reason's text; a code the client does not know reads as its own name. */
const PROBLEM_KEYS: Readonly<Record<string, string>> = {
  UnknownResource: 'Access_Problem_UnknownResource',
  UnknownAction: 'Access_Problem_UnknownAction',
  FilterUnsupported: 'Access_Problem_FilterUnsupported',
  FilterInvalid: 'Access_Problem_FilterInvalid',
  VersionUnsupported: 'Access_Problem_VersionUnsupported',
  WildcardResourceOnPublicRole: 'Access_Problem_WildcardResourceOnPublicRole',
};

/**
 * The key of a reason's text.
 *
 * @param code - The reason's code.
 * @returns The key, or `undefined` for a code the client does not know.
 */
export function tmProblemKey(code: string): string | undefined {
  return Object.hasOwn(PROBLEM_KEYS, code) ? PROBLEM_KEYS[code] : undefined;
}

/**
 * The key of a diagnostic's message, as the Queryex editor words it: the
 * engine's codes under `Queryex_`, any other code with its dots as underscores.
 *
 * @param code - The diagnostic's code.
 * @returns The key.
 */
export function tmDiagnosticKey(code: string): string {
  return code.startsWith('QX') ? `Queryex_${code}` : code.replaceAll('.', '_');
}

/**
 * A JSON object, or `undefined` for any other value.
 *
 * @param value - The value.
 * @returns The object.
 */
function objectOf(value: TmJson | undefined): TmJsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as TmJsonObject) : undefined;
}

/**
 * A diagnostic's arguments as an object: an object as it is, or a list of
 * `{ key, value }` pairs, as the access endpoints write them, by key. Any
 * other value reads as none.
 *
 * @param value - The arguments.
 * @returns The arguments, by name.
 */
function argumentsOf(value: TmJson | undefined): TmJsonObject {
  if (!Array.isArray(value)) {
    return objectOf(value) ?? {};
  }
  const found: Record<string, TmJson> = {};
  for (const item of value) {
    const pair = objectOf(item);
    if (typeof pair?.['key'] === 'string') {
      found[pair['key']] = pair['value'] ?? null;
    }
  }
  return found;
}

/**
 * Reads a problem's diagnostics; an item of another shape is skipped.
 *
 * @param value - The diagnostics, `undefined` when the problem has none.
 * @returns The diagnostics.
 */
export function tmPermissionDiagnostics(value: TmJson | undefined): readonly TmPermissionDiagnostic[] {
  return (Array.isArray(value) ? value : []).flatMap((diagnostic) => {
    const shape = objectOf(diagnostic);
    return typeof shape?.['code'] === 'string' ? [{ code: shape['code'], arguments: argumentsOf(shape['arguments']) }] : [];
  });
}

/**
 * Why a stored permission grants nothing, in the active language: its
 * reason's text, which an invalid filter's first diagnostic completes, or
 * the code itself for a reason the client does not know.
 *
 * @param server - The server's strings.
 * @param problem - The problem's code and diagnostics.
 * @returns The text.
 */
export function tmProblemText(server: TmServerText, problem: Pick<TmPermissionProblem, 'code' | 'diagnostics'>): string {
  const key = tmProblemKey(problem.code);
  if (key === undefined) {
    return problem.code;
  }
  const first = problem.diagnostics[0];
  const diagnostic = first === undefined ? '' : server.message(tmDiagnosticKey(first.code), first.arguments)();
  return server.message(key, { diagnostic })();
}

/**
 * Reads the `problems` extra: each drifted permission by its id. A value of
 * another shape reads as none.
 *
 * @param value - The extra's value, `undefined` when the read returned none.
 * @returns The problems, by permission id.
 */
export function tmPermissionProblems(value: TmJson | undefined): ReadonlyMap<number, TmPermissionProblem> {
  const found = new Map<number, TmPermissionProblem>();
  for (const item of Array.isArray(value) ? value : []) {
    const entry = objectOf(item);
    const id = entry?.['permissionId'];
    const code = entry?.['code'];
    if (typeof id !== 'number' || typeof code !== 'string') {
      continue;
    }
    found.set(id, { permissionId: id, code, diagnostics: tmPermissionDiagnostics(entry?.['diagnostics']) });
  }
  return found;
}
