/**
 * E2E test isolation: before every e2e file, recreate the working database from
 * a pristine, migrated + seeded TEMPLATE database, so each file starts from the
 * identical known state and no file's writes can bleed into another's
 * assertions. Wired as a vitest `setupFile`, so its top-level `beforeAll` runs
 * once per test file, before that file's own `beforeAll` boots the Nest app
 * (which then connects to the freshly reset working DB).
 *
 * Active only when the managed runner (scripts/validate-e2e.sh) supplies the
 * three E2E_RESET_* variables; otherwise it is a no-op, so running a single file
 * by hand against a disposable DB still works.
 */
import { beforeAll } from 'vitest';
import { Client } from 'pg';

const adminUrl = process.env.E2E_RESET_ADMIN_URL;
const template = process.env.E2E_RESET_TEMPLATE;
const target = process.env.E2E_RESET_TARGET;

function ident(name: string): string {
  // Defence in depth: these come from our own runner, never user input, but a
  // database name still goes into DDL unparameterised, so validate it strictly.
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`unsafe database identifier: ${name}`);
  }
  return `"${name}"`;
}

beforeAll(async () => {
  if (!adminUrl || !template || !target) return; // not under the managed runner
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    // Kill any lingering CLIENT connections to the working DB so DROP can
    // proceed. Restrict to client backends: background workers (autovacuum, the
    // launcher) cannot be terminated and would error ("must be a superuser to
    // terminate superuser process").
    await admin.query(
      `select pg_terminate_backend(pid)
         from pg_stat_activity
        where datname = $1 and pid <> pg_backend_pid()
          and backend_type = 'client backend'`,
      [target],
    );
    await admin.query(`drop database if exists ${ident(target)}`);
    // Clone the pristine template. Retry a couple of times in case a connection
    // to the template is transiently being torn down.
    let lastErr: unknown;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await admin.query(`create database ${ident(target)} template ${ident(template)}`);
        lastErr = undefined;
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (lastErr) throw lastErr;
  } finally {
    await admin.end();
  }
}, 60_000);
