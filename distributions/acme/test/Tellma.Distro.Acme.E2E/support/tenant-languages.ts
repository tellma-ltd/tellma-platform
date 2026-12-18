// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The languages tests' tenant. A change to a tenant's content languages
// reshapes every name field of the tenant, so the flows that make one run in
// a tenant of their own, which the e2e host provisions with its own
// administrator and no other principal, so no other flow's picker or pages
// see its languages move. This module imports nothing of Playwright's test
// runner, so the configuration imports it too.

/** The languages tests' tenant and its sole administrator, whom Acme's development data binds to it alone. */
export const LANGUAGES_TENANT = {
  /** The tenant's id. */
  id: 10,
  /** The tenant's name. */
  name: 'Acme Languages',
  /** The administrator's email address. */
  admin: 'languages@localhost',
  /** The administrator's fixed identity subject. */
  subject: '00000000-0000-0000-0000-000000000028',
} as const;

/** The tenant as the e2e host's TELLMA_E2E_PROVISION names it: its id, name and first administrator. */
export const LANGUAGES_TENANT_PROVISION = `${LANGUAGES_TENANT.id}=${LANGUAGES_TENANT.name}|${LANGUAGES_TENANT.admin}|${LANGUAGES_TENANT.subject}`;
