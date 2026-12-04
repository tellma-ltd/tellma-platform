// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJson, TmJsonObject, TmSecurableMetadata } from '@tellma/core';
import { tmSearchNormalize } from '@tellma/core/search-normalize';

import { type TmPermissionDiagnostic, tmPermissionDiagnostics } from '../roles/tm-role-problems';
import { TM_PERMISSION_WILDCARD } from '../roles/tm-role-securables';

// The access answers on the client (spec 0032 §4.6, §4.9; spec 0014 §5,
// §10): `access/check`'s decisions, one per securable in request order, and
// `access/holders`' answer for one securable, read from their camelCase wire
// shapes, which omit nulls. Each reader drops what it cannot read rather
// than throw, so one odd item never blanks a page. The pairs the Access tab
// checks and the access page offers are the securables section's, without
// the wildcard, in the registry's order; the search over them folds each
// pair's label and raw names alike.

/** What a decision or a holder allows: nothing, some records, or every record. */
export type TmAccessOutcome = 'Denied' | 'Filtered' | 'Unrestricted';

/** A securable: a resource and an action. */
export interface TmAccessPair {
  /** The resource, such as `acme.SalesInvoice`. */
  readonly resource: string;
  /** The action, such as `Save`. */
  readonly action: string;
}

/** A stored permission of a role that reaches the user: through a membership, or a public role. */
export interface TmRoleAccessGrant {
  /** The grant's kind. */
  readonly kind: 'role';
  /** The stored permission. */
  readonly permissionId: number;
  /** The role that holds it. */
  readonly roleId: number;
  /** The role's name. */
  readonly roleName: string;
  /** Whether the role is public, so it reaches every user. */
  readonly isPublic: boolean;
  /** The permission's filter, Queryex text; `null` for every record. */
  readonly filter: string | null;
  /** When the membership that brings it ends; `null` for no end. */
  readonly endsAt: string | null;
}

/** A bespoke criterion that grants some records, such as the user's own. */
export interface TmBespokeAccessGrant {
  /** The grant's kind. */
  readonly kind: 'bespoke';
  /** The criterion's reason key, such as `self`. */
  readonly reason: string;
  /** The criterion's filter as readable text; `null` when it has none. */
  readonly filter: string | null;
}

/** The system user's grant of every securable. */
export interface TmSystemAccessGrant {
  /** The grant's kind. */
  readonly kind: 'system';
}

/** One grant behind a decision. */
export type TmAccessGrant = TmRoleAccessGrant | TmBespokeAccessGrant | TmSystemAccessGrant;

/** A stored permission that grants nothing, and why. */
export interface TmAccessProblem {
  /** The stored permission. */
  readonly permissionId: number;
  /** The role that holds it. */
  readonly roleId: number;
  /** The permission's resource. */
  readonly resource: string;
  /** The permission's action. */
  readonly action: string;
  /** Why it grants nothing, such as `FilterInvalid`. */
  readonly code: string;
  /** An invalid filter's diagnostics. */
  readonly diagnostics: readonly TmPermissionDiagnostic[];
}

/** What a user may do with one securable, and why. */
export interface TmAccessDecision extends TmAccessPair {
  /** What it allows. */
  readonly outcome: TmAccessOutcome;
  /** The grants behind it; none for a denial. */
  readonly grants: readonly TmAccessGrant[];
  /** The broken permissions that would have reached it. */
  readonly problems: readonly TmAccessProblem[];
}

/** A user who holds a securable through their own roles. */
export interface TmAccessHolder {
  /** The user. */
  readonly userId: number;
  /** What the user's roles allow: some records or every record. */
  readonly outcome: TmAccessOutcome;
  /** The stored permissions behind it. */
  readonly permissionIds: readonly number[];
  /** When the access ends: the latest end of the memberships behind it; `null` for no end. */
  readonly endsAt: string | null;
}

/** Who holds one securable across the tenant, and through what. */
export interface TmAccessHolders extends TmAccessPair {
  /** What the public roles and the bespoke criteria allow every user. */
  readonly everyone: TmAccessOutcome;
  /** Every matching stored permission of an active role, the public ones included. */
  readonly grants: readonly TmRoleAccessGrant[];
  /** The holders the caller may read, by display name. */
  readonly holders: readonly TmAccessHolder[];
  /** Every holder, the ones the caller may not read included. */
  readonly total: number;
  /** Whether more holders the caller may read exist than are listed. */
  readonly capped: boolean;
  /** The bespoke criteria that reach every user. */
  readonly criteria: readonly TmBespokeAccessGrant[];
  /** The stored permissions that would have matched but grant nothing. */
  readonly problems: readonly TmAccessProblem[];
  /** The listed users' and the roles' display rows, by entity name. */
  readonly related: Readonly<Record<string, readonly TmJson[]>>;
}

/**
 * A JSON object, or `undefined` for any other value.
 *
 * @param value - The value.
 * @returns The object.
 */
function objectOf(value: unknown): TmJsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as TmJsonObject) : undefined;
}

/**
 * A list's items, or none for any other value.
 *
 * @param value - The value.
 * @returns The items.
 */
function listOf(value: unknown): readonly TmJson[] {
  return Array.isArray(value) ? (value as readonly TmJson[]) : [];
}

/**
 * A text member, or `null`.
 *
 * @param value - The member.
 * @returns The text.
 */
function textOf(value: TmJson | undefined): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * An outcome, a denial for any value the client does not know.
 *
 * @param value - The member.
 * @returns The outcome.
 */
function outcomeOf(value: TmJson | undefined): TmAccessOutcome {
  return value === 'Filtered' || value === 'Unrestricted' ? value : 'Denied';
}

/**
 * Reads a role's grant; a grant of the holders' answer carries no kind.
 *
 * @param entry - The wire grant.
 * @returns The grant, or `null` when it lacks its ids.
 */
function roleGrantOf(entry: TmJsonObject): TmRoleAccessGrant | null {
  const { permissionId, roleId } = entry;
  if (typeof permissionId !== 'number' || typeof roleId !== 'number') {
    return null;
  }
  return {
    kind: 'role',
    permissionId,
    roleId,
    roleName: textOf(entry['roleName']) ?? '',
    isPublic: entry['isPublic'] === true,
    filter: textOf(entry['filter']),
    endsAt: textOf(entry['endsAt']),
  };
}

/**
 * Reads a bespoke criterion.
 *
 * @param entry - The wire grant.
 * @returns The criterion, or `null` when it has no reason.
 */
function bespokeGrantOf(entry: TmJsonObject): TmBespokeAccessGrant | null {
  const reason = textOf(entry['reason']);
  return reason === null ? null : { kind: 'bespoke', reason, filter: textOf(entry['filter']) };
}

/**
 * Reads a decision's grants by their kind; an unknown kind is skipped.
 *
 * @param value - The wire grants.
 * @returns The grants.
 */
function grantsOf(value: TmJson | undefined): readonly TmAccessGrant[] {
  return listOf(value).flatMap((item): TmAccessGrant[] => {
    const entry = objectOf(item);
    const grant =
      entry?.['kind'] === 'role'
        ? roleGrantOf(entry)
        : entry?.['kind'] === 'bespoke'
          ? bespokeGrantOf(entry)
          : entry?.['kind'] === 'system'
            ? ({ kind: 'system' } as const)
            : null;
    return grant === null ? [] : [grant];
  });
}

/**
 * Reads the broken permissions.
 *
 * @param value - The wire problems.
 * @returns The problems.
 */
function problemsOf(value: TmJson | undefined): readonly TmAccessProblem[] {
  return listOf(value).flatMap((item): TmAccessProblem[] => {
    const entry = objectOf(item);
    const permissionId = entry?.['permissionId'];
    const roleId = entry?.['roleId'];
    const code = textOf(entry?.['code']);
    if (typeof permissionId !== 'number' || typeof roleId !== 'number' || code === null) {
      return [];
    }
    return [
      {
        permissionId,
        roleId,
        resource: textOf(entry?.['resource']) ?? '',
        action: textOf(entry?.['action']) ?? '',
        code,
        diagnostics: tmPermissionDiagnostics(entry?.['diagnostics']),
      },
    ];
  });
}

/**
 * Reads one of `access/check`'s decisions.
 *
 * @param value - The wire decision.
 * @returns The decision, or `null` for an item without its pair.
 */
export function tmAccessDecision(value: unknown): TmAccessDecision | null {
  const entry = objectOf(value);
  const resource = textOf(entry?.['resource']);
  const action = textOf(entry?.['action']);
  if (resource === null || action === null) {
    return null;
  }
  return { resource, action, outcome: outcomeOf(entry?.['outcome']), grants: grantsOf(entry?.['grants']), problems: problemsOf(entry?.['problems']) };
}

/**
 * Reads `access/check`'s answer: one decision per securable, in request
 * order, `null` in an item's place when it lacks its pair.
 *
 * @param value - The answer.
 * @returns The decisions.
 */
export function tmAccessDecisions(value: unknown): readonly (TmAccessDecision | null)[] {
  return listOf(value).map(tmAccessDecision);
}

/**
 * Reads `access/holders`' answer. Missing parts read as empty.
 *
 * @param value - The answer.
 * @param pair - The securable asked about, for an answer that does not name it.
 * @returns The holders.
 */
export function tmAccessHolders(value: unknown, pair: TmAccessPair): TmAccessHolders {
  const entry = objectOf(value) ?? {};
  const holders = listOf(entry['holders']).flatMap((item): TmAccessHolder[] => {
    const holder = objectOf(item);
    const userId = holder?.['userId'];
    if (typeof userId !== 'number') {
      return [];
    }
    const ids = listOf(holder?.['permissionIds']).filter((id): id is number => typeof id === 'number');
    return [{ userId, outcome: outcomeOf(holder?.['outcome']), permissionIds: ids, endsAt: textOf(holder?.['endsAt']) }];
  });
  const related: Record<string, readonly TmJson[]> = {};
  for (const [name, rows] of Object.entries(objectOf(entry['related']) ?? {})) {
    related[name] = listOf(rows);
  }
  return {
    resource: textOf(entry['resource']) ?? pair.resource,
    action: textOf(entry['action']) ?? pair.action,
    everyone: outcomeOf(entry['everyone']),
    grants: listOf(entry['grants']).flatMap((item) => {
      const grant = objectOf(item);
      const read = grant === undefined ? null : roleGrantOf(grant);
      return read === null ? [] : [read];
    }),
    holders,
    total: typeof entry['total'] === 'number' ? entry['total'] : holders.length,
    capped: entry['capped'] === true,
    criteria: listOf(entry['criteria']).flatMap((item) => {
      const grant = objectOf(item);
      const read = grant === undefined ? null : bespokeGrantOf(grant);
      return read === null ? [] : [read];
    }),
    problems: problemsOf(entry['problems']),
    related,
  };
}

/**
 * The key of a pair in maps and pickers: its resource and action, which no
 * name contains a line break of.
 *
 * @param pair - The pair.
 * @returns The key.
 */
export function tmAccessKey(pair: TmAccessPair): string {
  return `${pair.resource}\n${pair.action}`;
}

/**
 * The pairs to check or offer: the securables section's, without the
 * wildcard, each once, in the registry's order.
 *
 * @param securables - The securables section.
 * @returns The pairs.
 */
export function tmAccessPairs(securables: readonly TmSecurableMetadata[]): readonly TmAccessPair[] {
  const seen = new Set<string>();
  const pairs: TmAccessPair[] = [];
  for (const { resource, action } of securables) {
    const key = tmAccessKey({ resource, action });
    if (resource !== TM_PERMISSION_WILDCARD && action !== TM_PERMISSION_WILDCARD && !seen.has(key)) {
      seen.add(key);
      pairs.push({ resource, action });
    }
  }
  return pairs;
}

/**
 * Splits items into runs of at most a size, in order.
 *
 * @param items - The items.
 * @param size - The longest run.
 * @returns The runs.
 */
export function tmAccessChunks<T>(items: readonly T[], size: number): readonly (readonly T[])[] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/**
 * The text a pair's search matches: its label and its raw names, each
 * folded on a line of its own. Folding turns punctuation into spaces, so
 * the raw pair as an error shows it (`acme.SalesInvoice · Save`) and as a
 * permission names it (`acme.SalesInvoice:Save`) fold alike.
 *
 * @param label - The pair's label, such as "Sales invoices: Create and edit".
 * @param pair - The pair.
 * @returns The folded text.
 */
export function tmAccessSearchText(label: string, pair: TmAccessPair): string {
  return [tmSearchNormalize(label), tmSearchNormalize(`${pair.resource} ${pair.action}`)].join('\n');
}

/**
 * Whether a search matches a pair: the folded query is a stretch of the
 * label's or the raw names' folded text, so a pasted label or raw pair
 * finds its own row and not a longer name's. An empty query matches every
 * pair.
 *
 * @param text - The pair's folded search text.
 * @param query - The query.
 * @returns Whether it matches.
 */
export function tmAccessMatches(text: string, query: string): boolean {
  return text.includes(tmSearchNormalize(query));
}
