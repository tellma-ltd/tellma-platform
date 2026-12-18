// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The languages tests' tenants. A change to a tenant's content languages
// reshapes every name field of the tenant, so the flows that make one run in
// a tenant of their own, which the e2e host provisions with its own
// administrator and no other principal, so no other flow's picker or pages
// see its languages move. Each project has its own tenant and administrator,
// so the two projects never change one tenant's languages at once, and each
// tenant's first language is its project's, so its administrator, who reads
// that language, reads the tenant's pages in it whatever second language the
// flows add or remove. This
// module imports nothing of Playwright's test runner, so the configuration
// imports it too.

/** A languages tests' tenant and its sole administrator, whom Acme's development data binds to it alone. */
export interface LanguagesTenant {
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

/** The languages tests' tenant of each project, by the project's language. */
export const LANGUAGES_TENANTS = {
  en: {
    id: 10,
    name: 'Acme Languages',
    admin: 'languages@localhost',
    subject: '00000000-0000-0000-0000-000000000028',
    primary: 'en',
  },
  ar: {
    id: 11,
    name: 'Acme Languages (Arabic)',
    admin: 'languages-ar@localhost',
    subject: '00000000-0000-0000-0000-000000000029',
    primary: 'ar',
  },
} as const satisfies Readonly<Record<'en' | 'ar', LanguagesTenant>>;

/**
 * A tenant as the e2e host's TELLMA_E2E_PROVISION names it: its id, name, first administrator and
 * content language.
 *
 * @param tenant - The tenant.
 * @returns Its provision line.
 */
function provision(tenant: LanguagesTenant): string {
  return `${tenant.id}=${tenant.name}|${tenant.admin}|${tenant.subject}|${tenant.primary}`;
}

/** Both projects' tenants as the e2e host's TELLMA_E2E_PROVISION names them. */
export const LANGUAGES_TENANT_PROVISIONS: readonly string[] = [
  provision(LANGUAGES_TENANTS.en),
  provision(LANGUAGES_TENANTS.ar),
];
