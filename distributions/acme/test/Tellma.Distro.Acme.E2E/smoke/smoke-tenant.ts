// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The tenant the smoke provisions beside the development seed's two, which
// its configuration hands the e2e host and its flow then signs in to.

/** A live tenant the smoke's host provisions after the migration. */
export interface SmokeTenant {
  /** The id the migrator's provision command requests. */
  readonly id: number;
  /** The tenant's name, as the tenant picker and the app bar show it. */
  readonly name: string;
}

/** The smoke's own tenant: a live tenant administered by the development administrator. */
export const SMOKE_TENANT: SmokeTenant = { id: 3, name: 'Acme Smoke' };
