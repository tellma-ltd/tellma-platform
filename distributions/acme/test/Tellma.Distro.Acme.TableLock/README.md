# Tellma.Distro.Acme.TableLock

A console application that holds an exclusive lock on one table of a tenant's database, for the
Acme browser suite's flows that act on a background job while it runs. A sample export or import
ends within moments of its start; with the table its next write goes to locked, it stands still
there, really running, until the flow stops it or lets it go. The product takes no part: it has no
switch, no delay and no knowledge of the lock.

```
Tellma.Distro.Acme.TableLock <tenant id> <schema> <table>
```

- It reads the deployment's `Tellma__Catalog__ConnectionString` and `Tellma__Sql__DatabasePrefix`
  from the environment, and opens the tenant's database, `<prefix>.<tenant id>`.
- It writes `held` once it holds the lock, and `awaited` once the first request waits on it.
- It releases the lock and exits when its standard input ends, so the lock ends with the flow, or
  with the flow's process however that ends.
- When its look for a waiting request fails, it writes why to standard error and exits with 1 at
  once, releasing the lock, so a flow that waits for `awaited` fails then and not at its own limit.

Only writers wait: a tenant's database runs with read committed snapshot, so its readers go on over
the last committed rows. The lock covers the tenant's whole table, so a flow takes it only in a
tenant no other flow writes to.

The browser suite's host (`../Tellma.Distro.Acme.E2E/host/acme-e2e-host.mjs`) builds it, and
`lockTable` in the suite's `support/table-lock.ts` runs it. It holds no tests and is not a test
project.
