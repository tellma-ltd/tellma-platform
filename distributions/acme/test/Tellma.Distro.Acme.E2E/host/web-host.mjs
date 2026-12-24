// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// How the e2e host starts the web host. An app published with the web host
// runs as production runs it: the published host, from its own folder. Only
// that host reads the publish's static asset manifest, which serves the
// scripts and styles precompressed; `dotnet run --webroot` serves the same
// files as they are, about four times larger. Any other built app runs from
// the project's sources.

/** The web host's assembly, beside a publish's `wwwroot`. */
const ASSEMBLY = 'Tellma.Distro.Acme.Web.dll';

/**
 * The published web host an app belongs to.
 *
 * @param {string} webroot The built app's folder, an absolute path.
 * @returns {string | null} The publish's folder, or null when the app was not published with a host.
 */
export function publishedHost(webroot) {
  const folder = dirname(webroot);
  return basename(webroot) === 'wwwroot' && existsSync(join(folder, ASSEMBLY)) ? folder : null;
}

/**
 * Which web host serves a built app, for the log: a publish made earlier runs
 * the server's code of that day, whatever the sources hold now.
 *
 * @param {string} webroot The built app's folder, an absolute path.
 * @returns {string} The host, and when a published one's assembly was built.
 */
export function webHostName(webroot) {
  const published = publishedHost(webroot);
  return published === null
    ? "the project's, which builds from the sources now"
    : `the published one in ${published}, built ${statSync(join(published, ASSEMBLY)).mtime.toISOString()}`;
}

/**
 * The `dotnet` command that serves a built app.
 *
 * @param {string} webroot The built app's folder, an absolute path.
 * @param {{ project: string, configuration: string, origin: string, repoRoot: string }} host The web host's project
 *   folder and build configuration, for an app published without one, its URL and the repository's root.
 * @returns {{ args: string[], cwd: string }} The arguments, and the folder to run in.
 */
export function webHostCommand(webroot, { project, configuration, origin, repoRoot }) {
  const published = publishedHost(webroot);
  if (published !== null) {
    return { args: [join(published, ASSEMBLY), '--urls', origin], cwd: published };
  }
  return {
    args: [
      'run',
      '--project',
      project,
      '-c',
      configuration,
      '--no-launch-profile',
      '--',
      '--urls',
      origin,
      '--webroot',
      webroot,
    ],
    cwd: repoRoot,
  };
}
