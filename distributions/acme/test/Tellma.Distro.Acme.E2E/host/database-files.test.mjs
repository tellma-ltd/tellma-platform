// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createDatabasesAhead, creationStatements, instancePipe } from './database-files.mjs';

// The databases the host creates ahead of the migrator, in the folder a
// machine names for them: both files named there, in the platform's
// collation, and only where the server holds no such database yet.

/** The databases of a run with the two seeded tenants. */
const NAMES = ['Tellma.e2e.acme.catalog', 'Tellma.e2e.acme.1', 'Tellma.e2e.acme.2'];

/** The LocalDB instance as a SQL client names it. */
const LOCALDB = '(localdb)\\MSSQLLocalDB';

/** The instance's pipe. */
const PIPE = 'np:\\\\.\\pipe\\LOCALDB#1A2B\\tsql\\query';

/** @typedef {string[][]} Calls The calls a machine's tools received: the tool, then its arguments. */

/**
 * The tools of a machine whose instance holds the first tenant's database.
 *
 * @param {Calls} calls Receives each call.
 * @param {{ pipe?: string, status?: number }} state The pipe `sqllocaldb` prints, and what `sqlcmd` exits with.
 * @returns {import('./database-files.mjs').RunTool} The tools.
 */
function machine(calls, { pipe = PIPE, status = 0 } = {}) {
  return (tool, args) => {
    calls.push([tool, ...args]);
    if (tool === 'sqllocaldb') {
      const stdout = args[0] === 'info' ? `Instance pipe name: ${pipe}\r\n` : 'started';
      return { status: 0, stdout, stderr: '' };
    }
    return { status, stdout: status ? 'Msg 1' : 'master\r\nTellma.e2e.acme.1\r\n', stderr: '' };
  };
}

describe("the e2e host's databases in a folder of their own", () => {
  it('names both files of each database in the folder', () => {
    const statements = creationStatements(NAMES, ['master'], 'D:\\localdb\\databases\\');

    assert.equal(statements.length, 3);
    assert.equal(
      statements[1],
      "CREATE DATABASE [Tellma.e2e.acme.1] ON (NAME = N'data', FILENAME = N'D:\\localdb\\databases\\Tellma.e2e.acme.1.mdf') " +
        "LOG ON (NAME = N'log', FILENAME = N'D:\\localdb\\databases\\Tellma.e2e.acme.1.ldf') COLLATE Latin1_General_100_CI_AS;",
    );
  });

  it('creates only the databases the server does not hold', () => {
    const statements = creationStatements(
      NAMES,
      ['master', 'tellma.E2E.acme.catalog', 'Tellma.e2e.acme.1'],
      'D:\\data',
    );

    assert.equal(statements.length, 1);
    assert.match(statements[0], /^CREATE DATABASE \[Tellma\.e2e\.acme\.2\] /);
  });

  it("reads a running instance's pipe, and none from a stopped one", () => {
    assert.equal(
      instancePipe(
        'State:              Running\r\nInstance pipe name: np:\\\\.\\pipe\\LOCALDB#1A2B\\tsql\\query\r\n',
      ),
      'np:\\\\.\\pipe\\LOCALDB#1A2B\\tsql\\query',
    );
    assert.equal(instancePipe('State:              Stopped\r\nInstance pipe name:\r\n'), undefined);
  });

  it('starts the instance, then creates the missing databases over its pipe', () => {
    /** @type {Calls} */
    const calls = [];
    const created = createDatabasesAhead(LOCALDB, NAMES, 'D:\\data', machine(calls));

    assert.equal(created, 2);
    assert.deepEqual(calls.slice(0, 2), [
      ['sqllocaldb', 'start', 'MSSQLLocalDB'],
      ['sqllocaldb', 'info', 'MSSQLLocalDB'],
    ]);
    for (const [tool, ...args] of calls.slice(2)) {
      assert.equal(tool, 'sqlcmd');
      assert.equal(args[args.indexOf('-S') + 1], PIPE);
    }
    assert.deepEqual(
      calls.slice(3).map((call) => call.at(-1)),
      creationStatements(NAMES, ['Tellma.e2e.acme.1'], 'D:\\data'),
    );
  });

  it('runs nothing without a folder, or on another server', () => {
    /** @type {Calls} */
    const calls = [];
    assert.equal(createDatabasesAhead(LOCALDB, NAMES, undefined, machine(calls)), 0);
    assert.equal(createDatabasesAhead('127.0.0.1,1433', NAMES, 'D:\\data', machine(calls)), 0);
    assert.deepEqual(calls, []);
  });

  it('fails with what the tool said when the instance is stopped or a statement fails', () => {
    assert.throws(
      () => createDatabasesAhead(LOCALDB, NAMES, 'D:\\data', machine([], { pipe: '' })),
      /MSSQLLocalDB is not running: started/,
    );
    assert.throws(
      () => createDatabasesAhead(LOCALDB, NAMES, 'D:\\data', machine([], { status: 1 })),
      /sqlcmd failed on SELECT .*: Msg 1/,
    );
  });
});
