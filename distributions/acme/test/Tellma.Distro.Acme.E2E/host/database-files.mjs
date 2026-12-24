// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// Where a run's databases keep their files. The migrator names none, so the
// server puts them in its default folder, which on LocalDB cannot be changed.
// When TELLMA_TEST_SQL_DATA names a folder, as the nightly tier's Windows
// runners do to keep off their slow C: drive, the host creates the databases
// there before the migrator runs, empty, and the migrator takes an empty
// database as one of its own.

/**
 * The statements that create a run's databases in a folder: one per database
 * the server does not hold yet, so a rerun on kept databases creates none.
 *
 * @param {readonly string[]} names The run's databases.
 * @param {readonly string[]} existing The databases the server holds.
 * @param {string} folder The files' folder, a Windows path that exists.
 * @returns {string[]} The statements, each to run as a batch of its own.
 */
export function creationStatements(names, existing, folder) {
  // Names are compared without case, as the server compares them.
  const held = new Set(existing.map((name) => name.toLowerCase()));
  const root = folder.replace(/[\\/]+$/, '').replaceAll("'", "''");
  return names
    .filter((name) => !held.has(name.toLowerCase()))
    .map((name) => {
      const path = `${root}\\${name}`;
      // The platform's collation, which the migrator requires of a database it finds.
      return `CREATE DATABASE [${name}] ON (NAME = N'data', FILENAME = N'${path}.mdf') LOG ON (NAME = N'log', FILENAME = N'${path}.ldf') COLLATE Latin1_General_100_CI_AS;`;
    });
}

/**
 * The named pipe of a running LocalDB instance, which every sqlcmd accepts as
 * a server; not every one knows the `(localdb)` names.
 *
 * @param {string} info What `sqllocaldb info <instance>` printed.
 * @returns {string | undefined} The pipe, or nothing when the instance is not running.
 */
export function instancePipe(info) {
  return /np:\S+/.exec(info)?.[0];
}
