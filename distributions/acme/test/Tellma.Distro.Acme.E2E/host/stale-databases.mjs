// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The e2e host's kept databases that a rewritten migration left behind. On a
// server that outlives the run, the host keeps its databases between runs;
// once a migration they were migrated with is rewritten, the migrator refuses
// them, naming the database and both histories, before it changes anything.
// The host drops nothing itself: it names this run's own databases, the only
// ones to drop, and how, and leaves every other database alone.

/** The phrase the migrator's refusal of a database whose migration history has diverged carries. */
export const DIVERGED = 'migration history has diverged';

/**
 * @typedef {object} RunDatabases
 * @property {boolean} fresh Whether the server is new to this run, so it holds no kept database.
 * @property {string} prefix The run's databases' common name, `Tellma.<deployment>[.<suffix>].acme`.
 * @property {string} catalogName The run's catalog database.
 * @property {string} server The server as a SQL client names it.
 */

/**
 * Explains a migrator failure that a kept database caused, or returns
 * nothing for any other failure and on a fresh server.
 *
 * @param {string} output The migrator's output.
 * @param {RunDatabases} sql The run's databases.
 * @param {readonly number[]} tenantIds The run's tenants: the seed's and the ones it provisions.
 * @returns {string} The explanation, or an empty string.
 */
export function staleDatabases(output, sql, tenantIds) {
  if (sql.fresh || !output.includes(DIVERGED)) {
    return '';
  }
  const tenants = tenantIds.map((id) => `${sql.prefix}.${id}`);
  return [
    `This run's kept databases on ${sql.server} were migrated before a migration was rewritten, and the migrator refused them (its output above names which).`,
    `Drop this run's databases, ${[...tenants, sql.catalogName].join(', ')} and any other ${sql.prefix}.* one, the catalog last, then run again;`,
    `one at a time, for example: sqlcmd -S "${sql.server}" -Q "DROP DATABASE [${sql.catalogName}]".`,
    `Drop no other database: Tellma.dev.* and the other worktrees' databases are not this run's.`,
  ].join(' ');
}
