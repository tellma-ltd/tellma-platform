// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';

// The state tests' tenant and the suite's control plane. Flows that change a
// tenant's state run in a tenant of their own, which the e2e host provisions
// with its own administrator and no other principal, so no other flow's
// picker or pages see it move. The state changes go through the Migrator's
// `set-state`, as an operator's would: the host writes the Migrator's
// settings to the file the suite's configuration names, and the web host
// offers no such route. This module imports nothing of Playwright's test
// runner, so the configuration imports it too.

/** The state tests' tenant, as the e2e host provisions it and the Acme development data knows it. */
export const STATE_TENANT = {
  /** The tenant's id. */
  id: 9,
  /** Its name. */
  name: 'Acme State',
  /** Its first administrator and only individual, whom no other flow signs in as. */
  admin: 'state@localhost',
  /** The administrator's development subject. */
  subject: '00000000-0000-0000-0000-000000000027',
} as const;

/** The state tests' tenant as a TELLMA_E2E_PROVISION pair: its id, name and first administrator. */
export const STATE_TENANT_PROVISION = `${STATE_TENANT.id}=${STATE_TENANT.name}|${STATE_TENANT.admin}|${STATE_TENANT.subject}`;

/** The states the flows move the tenant between. */
export type TmServingState = 'Active' | 'ReadOnly';

/** The Migrator's settings, as the e2e host writes them. */
interface ControlPlane {
  /** The Migrator's project. */
  readonly project: string;
  /** The build configuration the host built it in. */
  readonly configuration: string;
  /** The folder the Migrator runs in. */
  readonly cwd: string;
  /** The variables the host ran it with. */
  readonly env: Readonly<Record<string, string>>;
}

/**
 * Moves the state tests' tenant to a state through the Migrator's
 * `set-state`, as an operator would. The web host notices the change at its
 * tenant registry's next refresh and tells every connected tab.
 *
 * @param state - The state.
 * @param reason - Why, as the catalog records it.
 * @param options - `already: true` accepts a tenant that is in the state
 *   already, as after a run stopped before it restored the state.
 * @returns Whether the run moved the tenant: false when it was in the state already.
 * @throws Error when the run's configuration names no control plane, or the Migrator refuses.
 */
export async function setTenantState(
  state: TmServingState,
  reason: string,
  options: { readonly already?: boolean } = {},
): Promise<boolean> {
  const file = process.env['TELLMA_E2E_CONTROL_PLANE'];
  if (!file) {
    throw new Error(
      "TELLMA_E2E_CONTROL_PLANE is not set: only the browser suite's configuration gives the host a control plane.",
    );
  }
  const plane = JSON.parse(await readFile(file, 'utf8')) as ControlPlane;
  const args = [
    'run',
    '--project',
    plane.project,
    '-c',
    plane.configuration,
    '--no-build',
    '--no-launch-profile',
    '--',
    'set-state',
    '--tenant',
    String(STATE_TENANT.id),
    '--state',
    state,
    '--reason',
    reason,
  ];

  // --- One run of the Migrator; its output explains a refusal ---
  const { code, output } = await new Promise<{ code: number | null; output: string }>(
    (resolve, reject) => {
      const child = spawn('dotnet', args, {
        cwd: plane.cwd,
        env: { ...process.env, ...plane.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let text = '';
      child.stdout.on('data', (chunk: Buffer) => (text += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (text += chunk.toString()));
      child.on('error', reject);
      child.on('close', (exit) => resolve({ code: exit, output: text }));
    },
  );
  if (code === 0) {
    return true;
  }
  const unmoved = new RegExp(`cannot move from ${state} to ${state}`);
  if (options.already === true && unmoved.test(output)) {
    return false;
  }
  throw new Error(`The Migrator's set-state ${state} failed (${code}):\n${output}`);
}
