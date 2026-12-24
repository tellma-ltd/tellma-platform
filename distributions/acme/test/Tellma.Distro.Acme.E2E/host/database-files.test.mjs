// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { creationStatements, instancePipe } from './database-files.mjs';

// The databases the host creates ahead of the migrator, in the folder a
// machine names for them: both files named there, in the platform's
// collation, and only where the server holds no such database yet.

/** The databases of a run with the two seeded tenants. */
const NAMES = ['Tellma.e2e.acme.catalog', 'Tellma.e2e.acme.1', 'Tellma.e2e.acme.2'];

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
});
