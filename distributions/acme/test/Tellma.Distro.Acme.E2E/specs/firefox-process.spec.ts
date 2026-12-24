// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { expect, test } from '../support/acme';

// The Firefox project's launch options give the app a process of its own
// (`fission.webContentIsolationStrategy`), without which Playwright can lose
// its channel to a page as the app loads: the page runs on, and no script a
// test evaluates in it is ever answered. The loss is rare, so the test checks
// what makes it possible instead, in what the browser reports: a process that
// opens a channel for the app's document after another page's, or one more
// channel for a page that only reloads.

/** The script that loads the app in a Firefox of its own. */
const LOADER = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'firefox-load.mjs');

/** A message of the browser in Playwright's protocol log, as far as the test reads it. */
interface BrowserMessage {
  /** The event's name; absent on an answer. */
  readonly method?: string;
  /** The event's members. */
  readonly params?: {
    /** The frame of an attached frame. */
    readonly frameId?: string;
    /** The parent of an attached frame; absent on the page's main frame. */
    readonly parentFrameId?: string;
    /** The id of a new script context, which each content process counts from 1. */
    readonly executionContextId?: string;
  };
}

/** What the browser reported during one load. */
interface LoadReport {
  /** The opener policy of the document that loaded. */
  policy: string | null;
  /** The first script context of each channel opened to the page. */
  readonly channels: string[];
}

/**
 * Reads the loads from the loader's output.
 *
 * @param log - The loader's lines and the protocol log between them.
 * @returns Each load's report, by the load's name.
 */
function loadReports(log: string): ReadonlyMap<string, LoadReport> {
  const reports = new Map<string, LoadReport>();
  let current: LoadReport | undefined;
  // Whether a channel has announced the page and no script context yet.
  let opened = false;
  for (const line of log.split(/\r?\n/)) {
    const load = /^load: (.+)$/.exec(line)?.[1];
    if (load !== undefined) {
      current = { policy: null, channels: [] };
      reports.set(load, current);
      continue;
    }
    if (current === undefined) {
      continue;
    }
    const policy = /^policy: (.+)$/.exec(line)?.[1];
    if (policy !== undefined) {
      current.policy = policy;
      continue;
    }
    const json = / RECV (\{.*\})$/.exec(line)?.[1];
    if (json === undefined) {
      continue;
    }
    const { method, params } = JSON.parse(json) as BrowserMessage;
    if (method === 'Page.frameAttached' && params?.parentFrameId === undefined) {
      // A channel starts by announcing the page's main frame, then its script contexts.
      opened = true;
    } else if (method === 'Runtime.executionContextCreated' && opened) {
      opened = false;
      current.channels.push(params?.executionContextId ?? 'none');
    }
  }
  return reports;
}

test.describe("Firefox's processes", () => {
  test.skip(({ browserName }) => browserName !== 'firefox', "it reads Firefox's own protocol");

  test('the app loads in a process of its own, and a reload keeps its channel @cross-engine', async ({
    baseURL,
  }) => {
    // --- The project's own launch options, in a browser whose protocol log can be read ---
    const { stderr } = await promisify(execFile)(
      process.execPath,
      [LOADER, `${baseURL}/1`, JSON.stringify(test.info().project.use.launchOptions ?? {})],
      {
        env: { ...process.env, DEBUG: 'pw:protocol', DEBUG_COLORS: '0' },
        maxBuffer: 64 * 1024 * 1024,
      },
    );

    // --- Both loads, compared at once, so that a failure shows what each did ---
    expect(Object.fromEntries(loadReports(stderr))).toEqual({
      // One new channel, from a process that had shown no page before: in the process of the blank
      // page before it, the ids of the script contexts would go on from that page's.
      first: { policy: 'same-origin', channels: ['id-1'] },
      // The same process and the same channel.
      reload: { policy: 'same-origin', channels: [] },
    });
  });
});
