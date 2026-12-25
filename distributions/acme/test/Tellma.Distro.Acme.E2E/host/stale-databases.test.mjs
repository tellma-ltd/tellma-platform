// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DIVERGED, staleDatabases } from './stale-databases.mjs';

// The explanation the host gives when the migrator refuses a kept database
// that a rewritten migration left behind: it names this run's databases and
// no other, and only for that refusal on a kept server.

/** A kept LocalDB run of the browser suite in a worktree whose suffix is pc3. */
const KEPT = {
  fresh: false,
  prefix: 'Tellma.e2e.pc3.acme',
  catalogName: 'Tellma.e2e.pc3.acme.catalog',
  server: '(localdb)\\MSSQLLocalDB',
};

/** The migrator's refusal of the first tenant's database, as it prints it. */
const REFUSAL = `tenant 1: failed (The database 'Tellma.e2e.pc3.acme.1' was not migrated: its ${DIVERGED} from this migrator's.)`;

describe('the e2e host on kept databases a rewritten migration left behind', () => {
  it("names this run's databases, the catalog last, and how to drop them", () => {
    const explanation = staleDatabases(REFUSAL, KEPT, [1, 2]);

    assert.match(
      explanation,
      /Tellma\.e2e\.pc3\.acme\.1, Tellma\.e2e\.pc3\.acme\.2, Tellma\.e2e\.pc3\.acme\.catalog and any other Tellma\.e2e\.pc3\.acme\.\* one/,
    );
    assert.match(
      explanation,
      /sqlcmd -S "\(localdb\)\\MSSQLLocalDB" -Q "DROP DATABASE \[Tellma\.e2e\.pc3\.acme\.catalog\]"/,
    );
    assert.match(explanation, /Drop no other database: Tellma\.dev\.\*/);
  });

  it('names the tenants the run provisions, as the smoke does', () => {
    const smoke = {
      ...KEPT,
      prefix: 'Tellma.smoke.pc3.acme',
      catalogName: 'Tellma.smoke.pc3.acme.catalog',
    };

    assert.match(staleDatabases(REFUSAL, smoke, [1, 2, 3]), /Tellma\.smoke\.pc3\.acme\.3, /);
  });

  it('explains nothing on a fresh server, or for any other failure', () => {
    assert.equal(staleDatabases(REFUSAL, { ...KEPT, fresh: true }, [1, 2]), '');
    assert.equal(staleDatabases('catalog: failed (Login failed.)', KEPT, [1, 2]), '');
  });
});
