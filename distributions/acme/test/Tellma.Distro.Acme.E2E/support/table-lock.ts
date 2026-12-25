// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { controlPlane } from './control-plane';

// A lock on one table of a tenant's database, which a flow holds while it acts
// on a background job. A sample job ends within moments of its start; with the
// table its next write goes to locked, the job stands still there, running as
// the server and the client see it, until the flow stops it or lets it go. The
// product takes no part in it. Readers never wait, since a tenant's database
// serves them the last committed rows, but every other writer of the table
// does: a flow locks a table only in a tenant that is its own.

/** A table a flow locks: where a job's next write goes. */
export type LockedTable =
  /** The files' rows: an export that has written its workbook waits here to keep it. */
  | 'core.Blobs'
  /** The customers' rows: an import of customers waits here to save a chunk. */
  | 'acme.Customers';

/** A lock a flow holds. */
export interface TableLock {
  /**
   * Waits until a request of the server waits on the lock, so the job a flow
   * started stands still at its write.
   *
   * @returns A promise that settles once one does.
   */
  awaited(): Promise<void>;
  /**
   * Releases the lock, once: every later call waits for the same release.
   *
   * @returns A promise that settles once the lock's process has ended.
   */
  release(): Promise<void>;
}

/**
 * Locks a table of a tenant's database for writers, in a process of the
 * suite's own whose end, however it comes, ends the lock.
 *
 * @param tenant - The tenant, one that no other flow writes to.
 * @param table - The table.
 * @returns The lock, held.
 * @throws Error when the lock's process ends before it holds the lock.
 */
export async function lockTable(tenant: number, table: LockedTable): Promise<TableLock> {
  const plane = await controlPlane();
  const child = spawn(
    'dotnet',
    [
      'run',
      '--project',
      plane.tableLock,
      '-c',
      plane.configuration,
      '--no-build',
      '--no-launch-profile',
      '--',
      String(tenant),
      ...table.split('.'),
    ],
    { cwd: plane.cwd, env: { ...process.env, ...plane.env }, stdio: ['pipe', 'pipe', 'pipe'] },
  );

  // --- The process's end, with what it printed for a failure's message ---
  let output = '';
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const ended = new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  const failed = ended.then((code) => {
    throw new Error(`The lock on ${table} of tenant ${tenant} ended (${code}):\n${output}`);
  });

  // --- The lines it writes as the lock is held, and as a request first waits on it ---
  const said = new Map<string, () => void>();
  const line = (text: string): Promise<void> =>
    Promise.race([new Promise<void>((resolve) => said.set(text, resolve)), failed]);
  const held = line('held');
  const awaited = line('awaited');
  // Neither is a failure of its own while no flow waits for it: a released lock ends its process.
  failed.catch(() => undefined);
  awaited.catch(() => undefined);
  createInterface({ input: child.stdout }).on('line', (text) => {
    output += `${text}\n`;
    said.get(text)?.();
  });

  await held;
  let released: Promise<void> | undefined;
  return {
    awaited: () => awaited,
    // The end of its input is the process's order to release the lock.
    release: () =>
      (released ??= (async () => {
        child.stdin.end();
        const code = await ended;
        if (code !== 0) {
          throw new Error(`The lock on ${table} of tenant ${tenant} ended (${code}):\n${output}`);
        }
      })()),
  };
}
