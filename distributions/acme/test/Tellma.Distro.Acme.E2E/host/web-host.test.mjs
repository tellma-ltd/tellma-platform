// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { publishedHost, webHostCommand, webHostName } from './web-host.mjs';

// Which web host serves a built app: the published one, which delivers it as
// production does, whenever the app has one beside it.

/** The web host's project, as the e2e host names it. */
const HOST = {
  project: 'Acme.Web',
  configuration: 'Release',
  origin: 'https://localhost:5001',
  repoRoot: 'repo',
};

/**
 * Runs a case over a scratch folder.
 *
 * @param {(folder: string) => void} run The case.
 */
function withFolder(run) {
  const folder = mkdtempSync(join(tmpdir(), 'acme-web-host-'));
  try {
    run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe('the web host of a built app', () => {
  it('is the published one, run from its own folder, when the app was published with it', () => {
    withFolder((folder) => {
      const webroot = join(folder, 'wwwroot');
      const assembly = join(folder, 'Tellma.Distro.Acme.Web.dll');
      mkdirSync(webroot);
      writeFileSync(assembly, '');

      assert.equal(publishedHost(webroot), folder);
      assert.deepEqual(webHostCommand(webroot, HOST), {
        args: [assembly, '--urls', HOST.origin],
        cwd: folder,
      });
      // The log says how old the server's code is.
      utimesSync(assembly, new Date(), new Date('2026-01-02T03:04:05Z'));
      assert.equal(
        webHostName(webroot),
        `the published one in ${folder}, built 2026-01-02T03:04:05.000Z`,
      );
    });
  });

  it("is the project's, over the app's folder, when the app stands alone", () => {
    withFolder((folder) => {
      const webroot = join(folder, 'wwwroot');
      mkdirSync(webroot);

      assert.equal(publishedHost(webroot), null);
      assert.match(webHostName(webroot), /^the project's/);
      const { args, cwd } = webHostCommand(webroot, HOST);
      assert.equal(cwd, 'repo');
      assert.deepEqual(args.slice(0, 5), ['run', '--project', 'Acme.Web', '-c', 'Release']);
      assert.deepEqual(args.slice(-4), ['--urls', HOST.origin, '--webroot', webroot]);
    });
  });
});
