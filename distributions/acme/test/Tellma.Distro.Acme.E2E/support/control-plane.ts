// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { readFile } from 'node:fs/promises';

// The suite's control plane: the Migrator's settings, and the suite's own
// database tool, which the e2e host writes to the file the suite's
// configuration names. A helper runs either as a process of its own, so what
// a flow asks of the deployment goes past the web host, which offers no route
// for it. This module imports nothing of Playwright's test runner, since the
// configuration imports modules that import it.

/** The deployment's tools and settings, as the e2e host writes them. */
export interface ControlPlane {
  /** The Migrator's project. */
  readonly project: string;
  /** The project of the tool that holds a table's lock. */
  readonly tableLock: string;
  /** The build configuration the host built both in. */
  readonly configuration: string;
  /** The folder both run in. */
  readonly cwd: string;
  /** The variables the host ran the Migrator with, the databases' names and credentials among them. */
  readonly env: Readonly<Record<string, string>>;
}

/**
 * Reads the run's control plane.
 *
 * @returns The tools and settings the e2e host wrote.
 * @throws Error when the run's configuration names no control plane.
 */
export async function controlPlane(): Promise<ControlPlane> {
  const file = process.env['TELLMA_E2E_CONTROL_PLANE'];
  if (!file) {
    throw new Error(
      "TELLMA_E2E_CONTROL_PLANE is not set: only the browser suite's configuration gives the host a control plane.",
    );
  }
  return JSON.parse(await readFile(file, 'utf8')) as ControlPlane;
}
