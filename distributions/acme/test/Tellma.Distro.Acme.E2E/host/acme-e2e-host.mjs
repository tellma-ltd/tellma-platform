// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * The Acme e2e host, which Playwright's webServer starts: it brings up a SQL
 * Server, migrates the deployment onto it, builds the client app, and then
 * runs the Acme web host in Development, with the in-process identity engine,
 * serving the built app (its service worker, content security policy and
 * hashed names) on https://localhost:<port>. Sign-in codes go to the
 * development mail drop, a directory of one JSON file per message.
 *
 * Inputs, all environment variables:
 *
 *   ACME_E2E_PORT              the host's port (set by scripts/e2e.mjs)
 *   TELLMA_E2E_MAIL_DROP       the mail drop's directory (set by the config)
 *   TELLMA_E2E_STATE_DIR       the signed-in states' directory (set by the config)
 *   TELLMA_E2E_SQL             `localdb` (the Windows default), `container`
 *                              (the default elsewhere: a throwaway SQL Server
 *                              container) or a connection string to a server;
 *                              unset, TELLMA_TEST_SQL is used when it is set
 *   TELLMA_TEST_SQL_IMAGE      the container's image
 *   TELLMA_TEST_SQL_DATA       a folder for the files of the run's databases on
 *                              LocalDB, in place of LocalDB's own on C:
 *   TELLMA_E2E_CONFIGURATION   the .NET build configuration, Debug by default
 *   TELLMA_E2E_WEBROOT         an app already built, served with no client build;
 *                              a published wwwroot is served by the web host
 *                              published with it, as production serves it
 *   TELLMA_E2E_DATABASES       the deployment's name in its databases' names,
 *                              `e2e` by default (lower-case letters and digits)
 *   TELLMA_E2E_HOST_DIR        the host's own output (its log and blob root),
 *                              .artifacts/host by default; on Windows, a blob
 *                              root that path would make too long moves to the
 *                              user's temporary directory
 *   TELLMA_E2E_PROVISION       live tenants to provision after the migration,
 *                              as `<id>=<name>` pairs separated by semicolons;
 *                              `<id>=<name>|<email>|<subject>` names the
 *                              tenant's first administrator (Development only),
 *                              and a further `|<languages>`, such as `|ar`,
 *                              the tenant's content languages, comma-separated,
 *                              in place of the distribution's first language
 *   TELLMA_E2E_CONTROL_PLANE   a file the host writes the Migrator's settings
 *                              to, so the suite's own helpers can change a
 *                              tenant's state as an operator would, and hold a
 *                              table's lock through the tool the host then
 *                              builds; unset, no such file is written
 *
 * On a server that outlives the run (LocalDB or a named one) the databases
 * are kept between runs, named Tellma.<deployment>.<DB_SUFFIX from .dev-ports.local>.acme.*,
 * so a rerun migrates nothing and keeps its signed-in states. A kept database
 * migrated before a migration was rewritten is one the migrator refuses: the
 * host then stops with the names of this run's databases to drop, and drops
 * none itself. A container is fresh every run, and so are the states. The host exits when Playwright
 * stops it, and takes the web host and the container with it. On Windows Playwright ends the host's
 * process tree without a signal, so no cleanup of the host's runs then: a detached reaper removes the
 * container once the host is gone, however it ended (host/container-reaper.mjs).
 *
 * Usage: node host/acme-e2e-host.mjs   (Playwright's webServer runs it)
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { containerId, listenForReaper, removal } from './container-reaper.mjs';
import {
  CONTAINER_FORMAT,
  CONTAINER_LABEL,
  containerLabels,
  parseContainers,
  processAlive,
  staleContainers,
} from './containers.mjs';
import { creationStatements, instancePipe } from './database-files.mjs';
import { staleDatabases } from './stale-databases.mjs';
import { webHostCommand, webHostName } from './web-host.mjs';
import { parseEnv } from 'node:util';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(packageDir, '..', '..', '..', '..');
const artifacts = process.env['TELLMA_E2E_HOST_DIR']
  ? resolve(process.env['TELLMA_E2E_HOST_DIR'])
  : join(packageDir, '.artifacts', 'host');
const acmeSrc = join(repoRoot, 'distributions', 'acme', 'src');
const windows = process.platform === 'win32';

/** The longest root the file-system blob store accepts on Windows, so its deepest blob path fits 260 characters. */
const MAX_WINDOWS_BLOB_ROOT = 153;

/**
 * The web host's log settings that put its connections in its log: when a
 * client's request dies with no answer (a socket hang up, a reset), the log
 * says whether the host ever saw the connection, and when and why it closed
 * it. Kestrel's connection events (accepted, closed, rejected, aborted), its
 * refused requests (a header timeout, bad request data), its HTTP/2
 * connection and stream errors, the socket transport's resets and FINs, and
 * the TLS handshakes that fail are all Debug, under the Warning the
 * deployment's settings keep for Microsoft.AspNetCore. Each line carries its
 * time to the millisecond and the connection's id, so a request's line, its
 * connection's lines and a test's failure line up.
 *
 * @type {Readonly<Record<string, string>>}
 */
const CONNECTION_LOGGING = {
  'Serilog__MinimumLevel__Override__Microsoft.AspNetCore.Server.Kestrel.Connections': 'Debug',
  'Serilog__MinimumLevel__Override__Microsoft.AspNetCore.Server.Kestrel.BadRequests': 'Debug',
  'Serilog__MinimumLevel__Override__Microsoft.AspNetCore.Server.Kestrel.Http2': 'Debug',
  'Serilog__MinimumLevel__Override__Microsoft.AspNetCore.Server.Kestrel.Transport.Sockets': 'Debug',
  'Serilog__MinimumLevel__Override__Microsoft.AspNetCore.Server.Kestrel.Https': 'Debug',
  // The deployment's console line, with milliseconds and the connection's id.
  Serilog__WriteTo__0__Args__outputTemplate:
    '{Timestamp:HH:mm:ss.fff} [{Level:u3}] {Message:lj} {TraceId} {ConnectionId}{NewLine}{Exception}',
};

// The blob root: beside the host's log, unless a deep clone on Windows makes
// that path longer than the blob store accepts. It then moves to a short
// folder of the user's temporary directory, named after the host's output
// folder, so two clones never share one.
const blobRoot =
  !windows || join(artifacts, 'blobs').length <= MAX_WINDOWS_BLOB_ROOT
    ? join(artifacts, 'blobs')
    : join(
        tmpdir(),
        `tellma-blobs-${createHash('sha256').update(artifacts.toLowerCase()).digest('hex').slice(0, 12)}`,
      );

/** The children to stop when the host stops, newest first. */
const cleanups = [];
let stopping = false;

// --- Inputs ---
const port = Number(process.env['ACME_E2E_PORT']);
const mailDrop = process.env['TELLMA_E2E_MAIL_DROP'];
const stateDir = process.env['TELLMA_E2E_STATE_DIR'];
if (!Number.isInteger(port) || port <= 0 || !mailDrop || !stateDir) {
  fail(
    'ACME_E2E_PORT, TELLMA_E2E_MAIL_DROP and TELLMA_E2E_STATE_DIR must be set. Run the suite through `pnpm run e2e`.',
  );
}
const configuration = process.env['TELLMA_E2E_CONFIGURATION'] || 'Debug';
const origin = `https://localhost:${port}`;
const deployment = process.env['TELLMA_E2E_DATABASES'] || 'e2e';
if (!/^[a-z][a-z0-9]*$/.test(deployment)) {
  fail(`TELLMA_E2E_DATABASES is '${deployment}'; it is a lower-case word, such as e2e.`);
}
const provisions = parseProvisions(process.env['TELLMA_E2E_PROVISION'] ?? '');

// --- The stops the host sees: Linux's signals, and on Windows Ctrl+C, Ctrl+Break and a closed console ---
// Playwright's own stop on Windows (`taskkill /T /F`) is none of these: no handler runs then, and the
// container's reaper (host/container-reaper.mjs) removes it instead.
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
process.on('SIGHUP', () => stop(129));
if (windows) {
  process.on('SIGBREAK', () => stop(149));
}
process.on('exit', () => runCleanups());

try {
  mkdirSync(artifacts, { recursive: true });
  const sql = await bringUpSql();
  if (sql.fresh) {
    // A fresh catalog knows none of the kept identity cookies.
    rmSync(stateDir, { recursive: true, force: true });
  }
  mkdirSync(stateDir, { recursive: true });

  const webroot = process.env['TELLMA_E2E_WEBROOT']
    ? resolve(process.env['TELLMA_E2E_WEBROOT'])
    : buildClient();
  if (!existsSync(join(webroot, 'index.html'))) {
    fail(`The app at ${webroot} has no index.html.`);
  }

  // --- The deployment: the catalog, the identity store and the seeded tenants ---
  const settings = {
    // `dotnet run` builds first, and MSBuild keeps the worker nodes of that build alive for any
    // later build of the same user and SDK to reuse, as children of the `dotnet run` process.
    // Stopping the host ends that process's whole tree (stopTree on Windows, and Playwright's own
    // stop of the host), which would also end the nodes another build on the machine is using
    // then (error MSB4166). Without node reuse, each build's nodes exit with it.
    MSBUILDDISABLENODEREUSE: '1',
    ASPNETCORE_ENVIRONMENT: 'Development',
    DOTNET_ENVIRONMENT: 'Development',
    Tellma__PublicOrigin: origin,
    Tellma__Catalog__ConnectionString: sql.catalog,
    Tellma__Sql__Profiles__default: sql.profile,
    Tellma__Sql__DatabasePrefix: sql.prefix,
    // The migrator stages the sample pictures where the web host reads them.
    Tellma__Blobs__FileSystem__RootPath: blobRoot,
  };
  if (blobRoot !== join(artifacts, 'blobs')) {
    log(
      `the blobs are kept in ${blobRoot}: the output folder's path is too long for the blob store on Windows`,
    );
  }
  const migrator = (
    /** @type {string[]} */ build,
    /** @type {string[]} */ command,
    /** @type {Record<string, string>} */ extra = {},
  ) =>
    run(
      'dotnet',
      [
        'run',
        '--project',
        join(acmeSrc, 'Tellma.Distro.Acme.Migrator'),
        '-c',
        configuration,
        ...build,
        '--no-launch-profile',
        '--',
        ...command,
      ],
      { ...settings, ...extra },
      command[0],
      (output) => staleDatabases(output, sql, [1, 2, ...provisions.map((tenant) => tenant.id)]),
    );
  createDatabasesAhead([
    sql.catalogName,
    ...[1, 2, ...provisions.map((tenant) => tenant.id)].map((id) => `${sql.prefix}.${id}`),
  ]);
  log(`migrating ${sql.catalogName}`);
  await migrator([], ['migrate']);

  // --- The live tenants the run asks for beyond the seed's, each administered by the seeded administrator ---
  // A line that names its id converges: a rerun on a kept database finds the tenant registered and
  // active, and changes nothing. The migrate above built the Migrator, so these runs skip the build.
  for (const tenant of provisions) {
    log(`provisioning tenant ${tenant.id}, "${tenant.name}"`);
    const administrator = tenant.admin
      ? ['--admin-email', tenant.admin.email, '--admin-subject', tenant.admin.subject]
      : [];
    await migrator(
      ['--no-build'],
      [
        'provision',
        '--tenant',
        String(tenant.id),
        '--name',
        tenant.name,
        '--category',
        'Live',
        ...administrator,
      ],
      seedLanguages(tenant),
    );
  }

  // --- The suite's control plane: the Migrator's settings, for its helpers' operator commands ---
  // Only a run whose configuration names the file gets one; the web host offers no such route.
  const controlPlane = process.env['TELLMA_E2E_CONTROL_PLANE'];
  if (controlPlane) {
    // The helpers' other tool, built here once: parallel workers run it without a build.
    const tableLock = join(packageDir, '..', 'Tellma.Distro.Acme.TableLock');
    log('building the table lock tool');
    await run('dotnet', ['build', tableLock, '-c', configuration], settings, 'build');
    mkdirSync(dirname(controlPlane), { recursive: true });
    writeFileSync(
      controlPlane,
      JSON.stringify(
        {
          project: join(acmeSrc, 'Tellma.Distro.Acme.Migrator'),
          tableLock,
          configuration,
          cwd: repoRoot,
          env: settings,
        },
        null,
        2,
      ),
    );
    cleanups.push(() => rmSync(controlPlane, { force: true }));
  }

  // --- The web host, serving the built app with the mail drop as its email transport ---
  // Kestrel serves HTTPS in Development with the ASP.NET development certificate, which a fresh
  // machine (a CI runner) lacks. The browsers ignore its issuer, but the web host does not: its
  // sign-in fetches the identity engine's discovery document from its own https://localhost
  // origin, which fails with an untrusted root unless .NET trusts the certificate. On Linux,
  // --trust adds it to the user's .NET root store with no prompt; it exits 4 when only the
  // OpenSSL and browser stores, which the host never uses, are left untrusted. On Windows,
  // trusting asks the user, so the host only creates it there, as a developer has trusted it.
  const linux = process.platform === 'linux';
  const trust = linux ? ['--trust'] : [];
  const certificate = spawnSync('dotnet', ['dev-certs', 'https', ...trust], { encoding: 'utf8' });
  if (linux && certificate.status !== 0 && certificate.status !== 4) {
    log(`the development certificate could not be trusted (code ${certificate.status}):`);
    log(`${certificate.stdout ?? ''}${certificate.stderr ?? ''}`.trim());
  }
  rmSync(mailDrop, { recursive: true, force: true });
  mkdirSync(mailDrop, { recursive: true });
  log(`starting the web host on ${origin} (its log: ${join(artifacts, 'host.log')})`);
  log(`the web host is ${webHostName(webroot)}`);
  const command = webHostCommand(webroot, {
    project: join(acmeSrc, 'Tellma.Distro.Acme.Web'),
    configuration,
    origin,
    repoRoot,
  });
  const web = start(
    'dotnet',
    command.args,
    {
      ...settings,
      Email__Provider: 'development-drop',
      Email__DevelopmentDrop__Directory: mailDrop,
      // Every worker's browser reaches the host from one loopback address, and
      // parallel tests share the principals, so the per-address and per-user
      // request rates stand for a whole office, not one person: the defaults
      // (60 anonymous requests and 300 sign-ins a minute per address) would
      // refuse a run. So do the per-user Excel slots: one user's flows in
      // parallel workers export and import at once, where the defaults
      // (2 exports, 1 import) would refuse all but the first.
      Tellma__Api__AnonymousRequestsPerMinutePerIp: '100000',
      Tellma__Api__LoginRequestsPerMinutePerIp: '100000',
      Tellma__Api__RequestsPerMinutePerUser: '100000',
      Tellma__Api__RequestsPerMinutePerUserAcrossTenants: '100000',
      Tellma__Api__ConcurrentExportsPerUser: '64',
      Tellma__Api__ConcurrentImportsPerUser: '64',
      // The same loopback address asks the identity engine for every
      // principal's sign-in code, one each on a fresh host: the default of 10
      // codes an hour per address is one office's, below the suite's
      // principals. Development accepts the raise; production refuses it.
      TellmaIdentity__Development__MaxEmailCodesPerAddressPerHour: '200',
      // The support flows send requests as the shared principals in every project and on every
      // run, and a local database outlives its run: the daily limit (20 by default) stands for
      // the office too.
      Tellma__Support__MaxRequestsPerUserPerDay: '1000',
      // A flow that locks a table holds a job's save open while it acts on the job
      // (support/table-lock.ts). The save keeps its user's stamps row, which the user's requests
      // write their last activity to once a minute: the one that does, and every request of the
      // user after it, would wait for the save. No flow reads the time of a user's last activity, so a user's
      // first request alone writes it.
      Tellma__Access__ActivityStampInterval: '365.00:00:00',
      ...CONNECTION_LOGGING,
    },
    join(artifacts, 'host.log'),
    command.cwd,
  );
  web.on('exit', (code, signal) => {
    if (!stopping) {
      fail(`The web host exited (${signal ?? code}); its log is ${join(artifacts, 'host.log')}.`);
    }
  });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

/**
 * The SQL Server the run uses, and the names and settings of its databases.
 *
 * @returns {Promise<{ catalog: string, catalogName: string, profile: string, prefix: string, server: string, fresh: boolean }>}
 */
async function bringUpSql() {
  const choice =
    process.env['TELLMA_E2E_SQL'] ||
    process.env['TELLMA_TEST_SQL'] ||
    (windows ? 'localdb' : 'container');
  const suffix = devPorts()['DB_SUFFIX'];
  const base = suffix ? `Tellma.${deployment}.${suffix}.acme` : `Tellma.${deployment}.acme`;

  // --- A throwaway container, removed when the host stops ---
  if (choice === 'container') {
    const image =
      process.env['TELLMA_TEST_SQL_IMAGE'] || 'mcr.microsoft.com/mssql/server:2022-latest';
    const name = `tellma-e2e-acme-${port}`;
    const password = `Tm-${randomBytes(12).toString('hex')}-A1`;
    // A run removes the containers that are provably stale: their host is gone
    // (a run killed before its cleanup), or they outlived any run. A container
    // another live run uses stays, as does one an older host script started
    // without the labels; one that holds this run's name is this run's.
    const listed = spawnSync(
      'docker',
      ['ps', '-a', '--filter', `label=${CONTAINER_LABEL}`, '--format', CONTAINER_FORMAT],
      { encoding: 'utf8' },
    ).stdout;
    const stale = staleContainers(parseContainers(listed ?? ''), {
      now: Date.now(),
      alive: processAlive,
    });
    spawnSync('docker', ['rm', '-f', name, ...stale], { stdio: 'ignore' });
    const labels = containerLabels(suffix || 'default', process.pid, Date.now()).flatMap(
      (label) => ['--label', label],
    );
    log(`starting SQL Server (${image})`);
    const started = spawnSync(
      'docker',
      [
        'run',
        '-d',
        '--name',
        name,
        ...labels,
        '-e',
        'ACCEPT_EULA=Y',
        '-e',
        `MSSQL_SA_PASSWORD=${password}`,
        '-p',
        '127.0.0.1::1433',
        image,
      ],
      { encoding: 'utf8' },
    );
    if (started.status !== 0) {
      fail(
        `Docker could not start SQL Server: ${started.stderr || started.error?.message}. Start Docker, or set TELLMA_E2E_SQL to a connection string.`,
      );
    }
    // `docker run -d` prints the new container's id last (an image pull's progress may come first).
    // Both removals name it by that id, never by its name, which the next run on the same port reuses.
    // Output with no id leaves the host's own removal, by name, and no reaper, which takes ids only.
    const id = containerId(started.stdout ?? '');
    const [docker, removeArgs] = removal(id ?? name);
    cleanups.push(() => spawnSync(docker, removeArgs, { stdio: 'ignore', windowsHide: true }));
    if (id) {
      await startReaper(id);
    } else {
      log(
        `docker run printed no container id, so no reaper watches ${name}: it is removed when the host stops cleanly, or by the next run`,
      );
    }
    await waitForContainer(name, password);
    const mapped = /:(\d+)\s*$/m.exec(
      spawnSync('docker', ['port', name, '1433/tcp'], { encoding: 'utf8' }).stdout ?? '',
    );
    if (!mapped) {
      fail("Docker did not report the SQL Server container's port.");
    }
    const server = `Server=127.0.0.1,${mapped[1]}`;
    const credential = `User ID=sa;Password=${password};TrustServerCertificate=True`;
    return databases(server, credential, base, true);
  }

  // --- LocalDB, started if it is not running ---
  if (choice === 'localdb') {
    if (!windows) {
      fail(
        'LocalDB runs only on Windows. Set TELLMA_E2E_SQL to `container` or to a connection string.',
      );
    }
    spawnSync('sqllocaldb', ['start', 'MSSQLLocalDB'], { stdio: 'ignore' });
    return databases(
      'Server=(localdb)\\MSSQLLocalDB',
      'Integrated Security=True;TrustServerCertificate=True',
      base,
      false,
    );
  }

  // --- A server named by its connection string: its server keys, and its credential as the profile ---
  const pairs = choice
    .split(';')
    .map((pair) => pair.trim())
    .filter((pair) => pair.includes('='));
  const isServerKey = (pair) =>
    /^(server|data source|address|addr|network address)\s*=/i.test(pair);
  const isDatabaseKey = (pair) => /^(database|initial catalog|max pool size)\s*=/i.test(pair);
  const server = pairs.filter(isServerKey).join(';');
  if (!server) {
    fail(
      `TELLMA_E2E_SQL is neither \`localdb\`, \`container\` nor a connection string that names a server.`,
    );
  }
  const credential = pairs.filter((pair) => !isServerKey(pair) && !isDatabaseKey(pair)).join(';');
  return databases(server, credential, base, false);
}

/**
 * The deployment's databases on one server.
 *
 * @param {string} server The server's connection-string keys.
 * @param {string} credential The credential's connection-string keys.
 * @param {string} base The databases' common name.
 * @param {boolean} fresh Whether the server is new to this run.
 */
function databases(server, credential, base, fresh) {
  const catalogName = `${base}.catalog`;
  return {
    catalog: [server, `Database=${catalogName}`, credential].filter(Boolean).join(';'),
    catalogName,
    // The platform's startup check wants every credential profile to cap its pool.
    profile: [credential, 'Max Pool Size=20'].filter(Boolean).join(';'),
    prefix: base,
    // The server as a SQL client names it, for the commands a refused kept database's message gives.
    server: server.replace(/^[^=]*=\s*/, ''),
    fresh,
  };
}

/**
 * Creates the run's databases, empty, in the folder TELLMA_TEST_SQL_DATA names, on LocalDB alone:
 * another server's default folder is its owner's choice. The migrator then migrates them as it
 * migrates those it creates. With no folder named it does nothing.
 *
 * @param {readonly string[]} names The run's databases.
 */
function createDatabasesAhead(names) {
  const folder = process.env['TELLMA_TEST_SQL_DATA'];
  if (!folder || !/^\(localdb\)\\/i.test(sql.server)) {
    return;
  }

  // The instance stops itself when idle, as it may have during a long client build.
  const instance = sql.server.slice(sql.server.indexOf('\\') + 1);
  spawnSync('sqllocaldb', ['start', instance], { stdio: 'ignore' });
  const pipe = instancePipe(
    spawnSync('sqllocaldb', ['info', instance], { encoding: 'utf8' }).stdout ?? '',
  );
  if (!pipe) {
    fail(`The LocalDB instance ${instance} is not running.`);
  }
  const query = (/** @type {string} */ statement) => {
    const args = ['-S', pipe, '-E', '-d', 'master', '-l', '30', '-b', '-h', '-1', '-W'];
    const result = spawnSync('sqlcmd', [...args, '-Q', statement], { encoding: 'utf8' });
    if (result.status !== 0) {
      fail(
        `sqlcmd failed on ${statement}: ${result.error?.message ?? result.stdout}${result.stderr ?? ''}`,
      );
    }
    return result.stdout;
  };

  const existing = query('SELECT [name] FROM sys.databases;').split(/\r?\n/);
  const statements = creationStatements(names, existing, folder);
  log(`creating ${statements.length} database(s) in ${folder}`);
  for (const statement of statements) {
    query(statement);
  }
}

/**
 * Waits until the container's SQL Server answers a query, or fails after three minutes.
 *
 * @param {string} name The container's name.
 * @param {string} password The sa password.
 */
async function waitForContainer(name, password) {
  const deadline = Date.now() + 180_000;
  for (;;) {
    const probe = spawnSync(
      'docker',
      [
        'exec',
        name,
        '/opt/mssql-tools18/bin/sqlcmd',
        '-S',
        'localhost',
        '-U',
        'sa',
        '-P',
        password,
        '-C',
        '-l',
        '5',
        '-Q',
        'SELECT 1',
      ],
      { stdio: 'ignore' },
    );
    if (probe.status === 0) {
      return;
    }
    const state = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', name], {
      encoding: 'utf8',
    }).stdout?.trim();
    if (state !== 'true') {
      fail(
        `The SQL Server container stopped. If the image exits at once, set TELLMA_TEST_SQL_IMAGE=mcr.microsoft.com/mssql/server:2025-latest.`,
      );
    }
    if (Date.now() > deadline) {
      fail('The SQL Server container did not answer within three minutes.');
    }
    // A probe that failed returns at once; the next one waits for the server's own start-up.
    await new Promise((settle) => setTimeout(settle, 1000));
  }
}

/**
 * Starts the container's reaper, which removes the container once this host
 * is gone, however it ends (host/container-reaper.mjs): the host listens on
 * a loopback port, the reaper's launcher starts the detached watcher and
 * exits, and the watcher's connection is held open for the host's life. The
 * listener also stays open for the host's life, so a watcher that connects
 * after the host stopped waiting for it still watches, and never reads a
 * closed port as a host that is gone.
 *
 * A launcher that fails, or a watcher not connected within 15 s, leaves the
 * container to the host's own cleanups and to the next run's sweep until it
 * connects, so the host says so and carries on.
 *
 * @param {string} container The container's id.
 */
async function startReaper(container) {
  // The listener stays open for the host's life, so a watcher that starts late still finds it.
  const listener = await listenForReaper(15_000);
  const launched = spawnSync(
    process.execPath,
    [
      join(dirname(fileURLToPath(import.meta.url)), 'container-reaper.mjs'),
      'launch',
      String(listener.port),
      container,
      join(artifacts, 'reaper.log'),
    ],
    { stdio: 'ignore', windowsHide: true },
  );
  if (launched.status !== 0) {
    listener.close();
    log(
      `the container's reaper could not start (exit ${launched.status ?? launched.error?.message}): the container is removed only when the host stops cleanly, or by the next run`,
    );
    return;
  }
  if (!(await listener.connected)) {
    log(
      `the container's reaper has not connected yet: until it does, the container is removed only when the host stops cleanly, or by the next run`,
    );
    return;
  }
  log(`the container's reaper is watching (its log: ${join(artifacts, 'reaper.log')})`);
}

/**
 * Builds the client app with `tellma-client build` and returns its output.
 *
 * @returns {string} The built app's directory.
 */
function buildClient() {
  const client = join(acmeSrc, 'Tellma.Distro.Acme.Client');
  log('building the client app (tellma-client build)');
  const built = spawnSync('pnpm', ['--dir', client, 'run', 'build'], {
    stdio: 'inherit',
    shell: windows,
  });
  if (built.status !== 0) {
    fail(`The client build failed (exit ${built.status ?? built.signal}).`);
  }
  return join(client, 'dist', 'acme', 'browser');
}

/**
 * The settings that give a provisioned tenant its own content languages: a seed entry under the
 * tenant's id, which the provisioning's settings step reads the tenant's languages from. Only the
 * tenant's own provision run carries it, so the migration never sees it, and a rerun on a kept
 * database leaves the tenant's settings as they are.
 *
 * @param {{ id: number, name: string, languages?: string[] }} tenant The tenant.
 * @returns {Record<string, string>} The settings, none for a tenant that names no languages.
 */
function seedLanguages(tenant) {
  if (!tenant.languages) {
    return {};
  }
  // The entry's key is the tenant's id, past the configured seed tenants' own indexes.
  const entry = `Tellma__Seed__Tenants__${tenant.id}`;
  return Object.fromEntries([
    [`${entry}__Id`, String(tenant.id)],
    [`${entry}__Name`, tenant.name],
    [`${entry}__Category`, 'Live'],
    ...tenant.languages.map((language, index) => [`${entry}__Languages__${index}`, language]),
  ]);
}

/**
 * The live tenants TELLMA_E2E_PROVISION names, failing the host when it is malformed.
 *
 * @param {string} text `<id>=<name>` pairs separated by semicolons, each optionally followed by
 *   `|<email>|<subject>`, its first administrator, and then by `|<languages>`, its content
 *   languages, comma-separated; or nothing.
 * @returns {{ id: number, name: string, admin?: { email: string, subject: string }, languages?: string[] }[]} The tenants, in the order given.
 */
function parseProvisions(text) {
  return text
    .split(';')
    .map((pair) => pair.trim())
    .filter((pair) => pair.length > 0)
    .map((pair) => {
      const match =
        /^(\d{1,3})\s*=\s*([^|]*\S)\s*(?:\|\s*([^|\s]+)\s*\|\s*([^|\s]+)\s*(?:\|\s*([a-z]{2,3}(?:-[A-Za-z0-9]+)*(?:,[a-z]{2,3}(?:-[A-Za-z0-9]+)*)*)\s*)?)?$/.exec(
          pair,
        );
      const id = match ? Number(match[1]) : 0;
      // The migrator takes a requested id in 1-999; 1 and 2 are the seed's tenants.
      if (!match || id < 3) {
        fail(
          `TELLMA_E2E_PROVISION holds '${pair}'; each pair is <id>=<name>, <id>=<name>|<email>|<subject> or <id>=<name>|<email>|<subject>|<languages>, with an id from 3 to 999 and languages such as en,ar.`,
        );
      }
      const name = match[2].trim();
      if (!match[3]) {
        return { id, name };
      }
      const admin = { email: match[3], subject: match[4] };
      return match[5] ? { id, name, admin, languages: match[5].split(',') } : { id, name, admin };
    });
}

/**
 * Runs a command to its end, failing the host when it fails.
 *
 * @param {string} command The command.
 * @param {string[]} args Its arguments.
 * @param {Record<string, string>} env Variables over the host's own.
 * @param {string} [what] What the command does, for the failure's message; its last argument by default.
 * @param {(output: string) => string} [explain] Explains a failure from the command's output, or returns nothing.
 */
function run(command, args, env, what = args.at(-1), explain = () => '') {
  return new Promise((settle) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      stdio: ['inherit', 'pipe', 'pipe'],
    });

    // --- The output goes on to the host's own, and is kept for the failure's explanation ---
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
      process.stderr.write(chunk);
    });
    child.on('error', (error) => fail(`${command} did not start: ${error.message}`));
    child.on('close', (code, signal) => {
      if (code !== 0) {
        const explanation = explain(output);
        fail(
          `${command} ${what} failed (${signal ?? code}).${explanation ? ` ${explanation}` : ''}`,
        );
      }
      settle();
    });
  });
}

/**
 * Starts a long-running command whose output goes to a log file, stopped with the host.
 *
 * @param {string} command The command.
 * @param {string[]} args Its arguments.
 * @param {Record<string, string>} env Variables over the host's own.
 * @param {string} logFile The log file.
 * @param {string} cwd The folder it runs in.
 */
function start(command, args, env, logFile, cwd) {
  const output = createWriteStream(logFile);
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(output);
  child.stderr.pipe(output);
  child.on('error', (error) => fail(`${command} did not start: ${error.message}`));
  cleanups.push(() => stopTree(child));
  return child;
}

/**
 * Stops a child and every process it started: dotnet run starts the host as a child of its own.
 *
 * @param {import('node:child_process').ChildProcess} child The child.
 */
function stopTree(child) {
  if (child.exitCode !== null || child.pid === undefined) {
    return;
  }
  if (windows) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
}

/** The worktree's .dev-ports.local, or nothing when there is none. */
function devPorts() {
  const file = join(repoRoot, '.dev-ports.local');
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
}

/** Runs every cleanup once, newest first. */
function runCleanups() {
  while (cleanups.length > 0) {
    try {
      cleanups.pop()();
    } catch {
      // A cleanup that fails leaves the others to run.
    }
  }
}

/**
 * Stops the host and everything it started.
 *
 * @param {number} code The exit code.
 */
function stop(code) {
  stopping = true;
  runCleanups();
  process.exit(code);
}

/**
 * Reports a failure and stops the host.
 *
 * @param {string} message What failed.
 * @returns {never}
 */
function fail(message) {
  console.error(`[acme-e2e-host] ${message}`);
  stop(1);
}

/**
 * Reports progress.
 *
 * @param {string} message The progress.
 */
function log(message) {
  console.log(`[acme-e2e-host] ${message}`);
}
