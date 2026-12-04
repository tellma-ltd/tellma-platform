// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { tmE2eHost } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS } from './acme';

// The session testers' sign-in. The flows that sign out end the tester's
// identity session, and the identity engine still takes that session's
// cookie afterwards and then fails the grant (a known gap the sign-out flows
// pin), or fails the authorization outright once the ended session's row is
// pruned. The tester's kept sign-in is such a cookie after a run that signed
// out, so a sign-in that fails with it drops the kept file and signs in
// again with an email code, and the sign-out flows run on every host,
// failing rather than skipping when a sign-in breaks for any other reason.

/** The principals whose sessions the sign-out and step-up flows end. */
export const ACME_SESSION_TESTERS: readonly string[] = [
  ACME_PRINCIPALS.sessionEn,
  ACME_PRINCIPALS.sessionAr,
];

/**
 * Signs a principal in through a sign-in step and, for a session tester
 * whose kept sign-in fails, drops that sign-in and runs the step again, now
 * with an email code. Any other principal's failure, and a session tester's
 * second one, is the caller's.
 *
 * @param email - The principal's email address.
 * @param signIn - The sign-in step, which reads the kept sign-in first.
 * @returns A promise that settles once the step succeeded.
 */
export async function signInFreshOnFailure(
  email: string,
  signIn: () => Promise<void>,
): Promise<void> {
  try {
    await signIn();
  } catch (error) {
    if (!ACME_SESSION_TESTERS.includes(email)) {
      throw error;
    }
    await rm(keptSignIn(email), { force: true });
    await signIn();
  }
}

/**
 * The file the e2e harness keeps a principal's identity sign-in in, named as
 * the harness names it.
 *
 * @param email - The principal's email address.
 * @returns The file's path.
 */
function keptSignIn(email: string): string {
  const name = email.toLowerCase().replace(/[^a-z0-9.@-]/g, '_');
  return join(tmE2eHost().stateDir, `${name}.json`);
}
