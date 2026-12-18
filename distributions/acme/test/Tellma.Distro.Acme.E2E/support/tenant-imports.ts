// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The imports tests' tenants. The flows that pause an import on a warning in
// its second chunk import more customers than one chunk holds, ten thousand,
// so they run in a tenant of their own, which the e2e host provisions with
// its own administrator and no other principal, so no other flow's search
// pages, exports or pickers see those rows. Each project has its own tenant
// and administrator, so the two projects' notices never reach one inbox, and
// each tenant's first language is its project's. This module imports nothing
// of Playwright's test runner, so the configuration imports it too.

/** An imports tests' tenant and its sole administrator, whom Acme's development data binds to it alone. */
export interface ImportsTenant {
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

/** The imports tests' tenant of each project, by the project's language. */
export const IMPORTS_TENANTS = {
  en: {
    id: 12,
    name: 'Acme Imports',
    admin: 'imports@localhost',
    subject: '00000000-0000-0000-0000-000000000030',
    primary: 'en',
  },
  ar: {
    id: 13,
    name: 'Acme Imports (Arabic)',
    admin: 'imports-ar@localhost',
    subject: '00000000-0000-0000-0000-000000000031',
    primary: 'ar',
  },
} as const satisfies Readonly<Record<'en' | 'ar', ImportsTenant>>;

/**
 * A tenant as the e2e host's TELLMA_E2E_PROVISION names it: its id, name, first administrator and
 * content language.
 *
 * @param tenant - The tenant.
 * @returns Its provision line.
 */
function provision(tenant: ImportsTenant): string {
  return `${tenant.id}=${tenant.name}|${tenant.admin}|${tenant.subject}|${tenant.primary}`;
}

/** Both projects' tenants as the e2e host's TELLMA_E2E_PROVISION names them. */
export const IMPORTS_TENANT_PROVISIONS: readonly string[] = [
  provision(IMPORTS_TENANTS.en),
  provision(IMPORTS_TENANTS.ar),
];
