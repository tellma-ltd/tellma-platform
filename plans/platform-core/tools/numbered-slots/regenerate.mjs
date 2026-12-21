// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Rebuilds every checked-in file that a tool writes and a multilingual group's
 * column names reach, so none is edited or merged by hand.
 *
 *   node plans/platform-core/tools/numbered-slots/regenerate.mjs [--only=<step>]... [--dry-run]
 *
 *   migrations      The Acme tenant, fixture, migrator test distribution and catalog migrations.
 *                   Each is replaced by a fresh one of the same name, never added to, and only
 *                   when its model differs from its snapshot.
 *   server-goldens  The public API, Queryex, route, stack, report, report schema, client entity
 *                   and Acme wire recordings, each written and then checked.
 *   client          The client packages and their API reports.
 *
 * Run rename.mjs and sweep.mjs first: the tree must build. It is safe to run
 * twice, since the second run finds nothing to change. After a merge, take
 * either side of a generated file and run it.
 *
 * It writes none of the vectors a person maintains: display-name-golden.json,
 * paste-leaf-golden.json, drill-golden.json and launch-landing-vectors.json
 * have no generator, so sweep.mjs lists their names instead.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { files, normalize, read, root, run, write } from './source.mjs';

const STEPS = { migrations, 'server-goldens': serverGoldens, client };

const { values: options } = parseArgs({
  options: {
    only: { type: 'string', multiple: true, default: Object.keys(STEPS) },
    'dry-run': { type: 'boolean', default: false },
  },
});
const unknown = options.only.filter((step) => !(step in STEPS));
if (unknown.length > 0) {
  throw new Error(`No step is named ${unknown.join(', ')}; the steps are ${Object.keys(STEPS).join(', ')}.`);
}

/** Each migration a group's columns reach: its project, name, namespace and output folder, as its README gives them. */
const MIGRATIONS = [
  {
    project: 'test/shared/Tellma.Testing.Entities',
    name: 'Initial',
    namespace: 'Tellma.Testing.Entities.Migrations',
    output: 'Migrations',
  },
  {
    project: 'test/core/assets/Tellma.Core.Migrator.TestDistribution',
    name: 'Initial',
    namespace: 'Tellma.Core.Migrator.TestDistribution.Migrations',
    output: 'Migrations',
  },
  {
    project: 'distributions/acme/src/Tellma.Distro.Acme.Migrator',
    name: 'InitialTenant',
    namespace: 'Tellma.Distro.Acme.Migrator.Migrations.Tenant',
    output: 'Migrations/Tenant',
  },
  {
    project: 'src/core/Tellma.Core.Migrator',
    name: 'Initial',
    namespace: 'Tellma.Core.Migrator.Migrations',
    output: 'Migrations',
    // The constant a web host compares the catalog's history with.
    latest: 'src/core/Tellma.Core/Tenancy/CatalogMigrations.cs',
  },
];

/** The suites that write a recording when the variable is set, and the tests that do; all of a suite's without a filter. */
const RECORDINGS = [
  { project: 'test/core/Tellma.Core.Abstractions.Tests', tests: ['PublicApiGoldenTests'] },
  { project: 'test/core/Tellma.Core.Queryex.Tests', tests: [] },
  {
    project: 'test/core/Tellma.Core.Tests',
    tests: ['RouteContractsTests', 'ClientEntityFixturesTests', 'StackDescriptorGoldenTests', 'ReportDocumentSchemaTests', 'ReportGoldenTests'],
  },
  { project: 'distributions/acme/test/Tellma.Distro.Acme.Web.Tests', tests: ['WireSnapshotTests'] },
];

/** Runs a command, or prints it under `--dry-run`, and fails unless it succeeds. */
function must(command, args, settings) {
  if (options['dry-run']) {
    console.log(`would run ${command} ${args.join(' ')}`);
    return '';
  }
  const { code, output } = run(command, args, settings);
  if (code !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with ${code}.\n${output.slice(-4000)}`);
  }
  return output;
}

// --- Migrations ---

function migrations() {
  must('dotnet', ['tool', 'restore']);
  for (const migration of MIGRATIONS) {
    const target = ['--project', migration.project, '--startup-project', migration.project];
    const generated = () => files(migration.project).filter((path) => /\/Migrations\/.*\.cs$/.test(path));
    const add = ['ef', 'migrations', 'add', migration.name, ...target, '--namespace', migration.namespace, '--output-dir', migration.output];
    if (options['dry-run']) {
      console.log(`would compare the model of ${migration.project} with its snapshot, and when they differ delete ${generated().join(', ')} and run dotnet ${add.join(' ')}`);
      continue;
    }

    // --- Nothing to do while the snapshot matches the model: a fresh migration would only change its id ---
    if (!hasPendingChanges(target)) {
      console.log(`${migration.project}: up to date.`);
      continue;
    }

    // --- Out with the old migration and its snapshot, which come back when the scaffold fails ---
    const old = new Map(generated().map((path) => [path, read(path)]));
    old.forEach((_, path) => rmSync(join(root, path)));
    const { code, output } = run('dotnet', add, { capture: true });
    if (code !== 0) {
      old.forEach((text, path) => write(path, text));
      throw new Error(`The migration of ${migration.project} was not scaffolded; the old one is back.\n${output.slice(-4000)}`);
    }
    const fresh = generated();
    fresh.forEach((path) => write(path, read(path)));

    // --- The id a host knows the catalog by ---
    if (migration.latest) {
      const id = fresh.map((path) => /(\d{14}_\w+)\.cs$/.exec(path)?.[1]).find(Boolean);
      const source = read(migration.latest);
      const moved = source.replace(/(const string Latest = ")[^"]+(")/, `$1${id}$2`);
      if (!id || !moved.includes(`"${id}"`)) {
        throw new Error(`${migration.latest} was not pointed at the new migration.`);
      }
      write(migration.latest, moved);
    }
  }
}

/** Whether a project's model differs from its migrations' snapshot. */
function hasPendingChanges(target) {
  const { output } = run('dotnet', ['ef', 'migrations', 'has-pending-model-changes', ...target], { capture: true });
  if (/No changes have been made to the model/.test(output)) {
    return false;
  }
  // The command fails alike for a changed model and for a project that does not build.
  if (/Changes have been made to the model/.test(output)) {
    return true;
  }
  throw new Error(`dotnet ef could not compare the model.\n${output.slice(-4000)}`);
}

// --- Recordings ---

function serverGoldens() {
  for (const { project, tests } of RECORDINGS) {
    const filter = tests.length === 0 ? [] : ['--filter', tests.map((name) => `FullyQualifiedName~${name}`).join('|')];
    must('dotnet', ['build', project, '--nologo', '-v:q']);

    // The recording run fails on purpose, so its exit code says nothing; the run after it is the check.
    const record = ['test', project, '--no-build', '--nologo', ...filter];
    if (options['dry-run']) {
      console.log(`would run TELLMA_UPDATE_GOLDENS=1 dotnet ${record.join(' ')}`);
    } else {
      run('dotnet', record, { env: { TELLMA_UPDATE_GOLDENS: '1' }, capture: true });
    }
    must('dotnet', record, { env: { TELLMA_UPDATE_GOLDENS: '' }, capture: true });
  }
}

// --- The client ---

function client() {
  // The reports are read from the built packages.
  must('pnpm', ['run', 'build'], { cwd: 'client' });
  must('pnpm', ['run', 'api:approve'], { cwd: 'client' });
}

// --- The run ---

for (const step of Object.keys(STEPS).filter((name) => options.only.includes(name))) {
  console.log(`\n=== ${step} ===`);
  STEPS[step]();
}

// --- Every changed text file as the repository stores it ---
if (!options['dry-run']) {
  const { output } = run('git', ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'], { capture: true });
  for (const entry of output.split('\0')) {
    const path = entry.slice(3);
    if (/^.[^D] /.test(entry) && /\.(?:cs|json|txt|sql|md|ts)$/.test(path)) {
      const text = read(path);
      if (normalize(text) !== text) {
        write(path, text);
        console.log(`${path}: byte-order mark or carriage returns removed.`);
      }
    }
  }
  run('git', ['status', '--short']);
}
