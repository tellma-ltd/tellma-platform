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

import { spawnSync } from 'node:child_process';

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

/**
 * Runs a command-line tool to its end.
 *
 * @callback RunTool
 * @param {string} tool The tool.
 * @param {readonly string[]} args Its arguments.
 * @returns {{ status: number | null, stdout: string, stderr: string, error?: Error }} What it returned and printed.
 */

/** @type {RunTool} */
const runTool = (tool, args) => spawnSync(tool, args, { encoding: 'utf8' });

/**
 * Creates those of a run's databases that do not exist yet, empty, in a
 * folder, on LocalDB alone: another server's default folder is its owner's
 * choice. With no folder it does nothing.
 *
 * @param {string} server The server as a SQL client names it, such as `(localdb)\\MSSQLLocalDB`.
 * @param {readonly string[]} names The run's databases.
 * @param {string | undefined} folder The files' folder, if the machine names one.
 * @param {RunTool} run Runs `sqllocaldb` and `sqlcmd`; a test passes its own.
 * @returns {number} How many databases it created.
 */
export function createDatabasesAhead(server, names, folder, run = runTool) {
  const instance = /^\(localdb\)\\(.+)$/i.exec(server)?.[1];
  if (!folder || !instance) {
    return 0;
  }

  // The instance stops itself when idle, as it may have during a long client build. The tool exits 0
  // even when it fails, so only the pipe tells whether the instance runs.
  const started = run('sqllocaldb', ['start', instance]);
  const pipe = instancePipe(run('sqllocaldb', ['info', instance]).stdout ?? '');
  if (!pipe) {
    throw new Error(
      `The LocalDB instance ${instance} is not running: ${started.error?.message ?? started.stdout}`,
    );
  }
  const query = (/** @type {string} */ statement) => {
    const args = ['-S', pipe, '-E', '-d', 'master', '-l', '30', '-b', '-h', '-1', '-W'];
    const result = run('sqlcmd', [...args, '-Q', statement]);
    if (result.status !== 0) {
      throw new Error(
        `sqlcmd failed on ${statement}: ${result.error?.message ?? `${result.stdout}${result.stderr}`}`,
      );
    }
    return result.stdout;
  };

  const existing = query('SELECT [name] FROM sys.databases;').split(/\r?\n/);
  const statements = creationStatements(names, existing, folder);
  for (const statement of statements) {
    query(statement);
  }
  return statements.length;
}
