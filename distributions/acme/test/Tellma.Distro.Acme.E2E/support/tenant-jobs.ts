// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The jobs tests' tenants. The flows that stop a running export or import hold
// it by locking a table of its tenant's database, which every other writer of
// the table then waits on; and the flows that open, read and clear the notices
// of a user's jobs need an inbox no other flow's jobs reach. Both run in a
// tenant of their own, which the e2e host provisions with its own
// administrator and no other principal. Each project has its own tenant and
// administrator, so the two projects run side by side, and each tenant's first
// language is its project's. This module imports nothing of Playwright's test
// runner, so the configuration imports it too.

/** A jobs tests' tenant and its sole administrator, whom Acme's development data binds to it alone. */
export interface JobsTenant {
  /** The tenant's id. */
  readonly id: number;
  /** The tenant's name. */
  readonly name: string;
  /** The administrator's email address. */
  readonly admin: string;
  /** The administrator's fixed identity subject. */
  readonly subject: string;
  /** The tenant's first content language, which it is provisioned with alone. */
  readonly primary: 'en' | 'ar';
}

/** The jobs tests' tenant of each project, by the project's language. */
export const JOBS_TENANTS = {
  en: {
    id: 14,
    name: 'Acme Jobs',
    admin: 'jobs@localhost',
    subject: '00000000-0000-0000-0000-000000000034',
    primary: 'en',
  },
  ar: {
    id: 15,
    name: 'Acme Jobs (Arabic)',
    admin: 'jobs-ar@localhost',
    subject: '00000000-0000-0000-0000-000000000035',
    primary: 'ar',
  },
} as const satisfies Readonly<Record<'en' | 'ar', JobsTenant>>;

/**
 * A tenant as the e2e host's TELLMA_E2E_PROVISION names it: its id, name, first administrator and
 * content language.
 *
 * @param tenant - The tenant.
 * @returns Its provision line.
 */
function provision(tenant: JobsTenant): string {
  return `${tenant.id}=${tenant.name}|${tenant.admin}|${tenant.subject}|${tenant.primary}`;
}

/** Both projects' tenants as the e2e host's TELLMA_E2E_PROVISION names them. */
export const JOBS_TENANT_PROVISIONS: readonly string[] = [
  provision(JOBS_TENANTS.en),
  provision(JOBS_TENANTS.ar),
];
