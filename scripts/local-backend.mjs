import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  chmodSync,
} from 'node:fs';
import path from 'node:path';
import { randomBytes, createHmac } from 'node:crypto';
import { prepareRealtime } from './prepare-realtime.mjs';
const dir = path.resolve('.cache/local-backend');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = path.join(dir, 'config.json');
function token(role, secret) {
  const encode = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const body =
    encode({ alg: 'HS256', typ: 'JWT' }) +
    '.' +
    encode({
      iss: 'supabase-local',
      role,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 315360000,
    });
  return body + '.' + createHmac('sha256', secret).update(body).digest('base64url');
}
if (!existsSync(file)) {
  const secret = randomBytes(32).toString('hex');
  writeFileSync(
    file,
    JSON.stringify({
      url: 'http://127.0.0.1:54321',
      password: randomBytes(24).toString('hex'),
      jwt: secret,
      key: token('anon', secret),
      adminKey: token('service_role', secret),
      realtimeKey: randomBytes(8).toString('hex'),
      secretBase: randomBytes(48).toString('hex'),
    }),
    { mode: 0o600 },
  );
}
const c = JSON.parse(readFileSync(file, 'utf8'));
if (!c.snapshotKey) {
  c.snapshotKey = randomBytes(32).toString('hex');
  writeFileSync(file, JSON.stringify(c), { mode: 0o600 });
}
function run(args, input) {
  return execFileSync('docker', args, { input, stdio: ['pipe', 'pipe', 'pipe'] })
    .toString()
    .trim();
}
function sql(text) {
  return run(
    [
      'exec',
      '-i',
      'kashflow-db',
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-At',
    ],
    text,
  );
}
async function wait(check, label) {
  for (let i = 0; i < 120; i++) {
    try {
      if (await check()) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(label + ' 준비 시간 초과');
}
function ensure(name, image, args, env) {
  try {
    const state = run(['inspect', '--format', '{{.State.Running}}', name]);
    if (state === 'true') return;
    run(['start', name]);
    return;
  } catch {}
  const envFile = path.join(dir, name + '.env');
  writeFileSync(
    envFile,
    Object.entries(env)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n'),
    { mode: 0o600 },
  );
  run([
    'run',
    '-d',
    '--name',
    name,
    '--label',
    'io.kashflow.local=true',
    '--network',
    'kashflow-local',
    '--env-file',
    envFile,
    ...args,
    image,
  ]);
}
function migrate() {
  sql(
    'create table if not exists public._kashflow_migrations(name text primary key); revoke all on public._kashflow_migrations from public,anon,authenticated;',
  );
  const done = new Set(sql('select name from public._kashflow_migrations;').split('\n'));
  for (const name of readdirSync('supabase/migrations')
    .filter((v) => v.endsWith('.sql'))
    .sort())
    if (!done.has(name)) {
      const source = readFileSync(path.join('supabase/migrations', name), 'utf8');
      sql(
        `begin;\n${source}\ninsert into public._kashflow_migrations values ('${name.replaceAll("'", "''")}');\ncommit;`,
      );
      console.log('적용:', name);
    }
  sql(
    `insert into kashflow_private.snapshot_key(id,secret) values(true,'${c.snapshotKey}') on conflict(id) do update set secret=excluded.secret;`,
  );
  sql("notify pgrst, 'reload schema';");
}
try {
  if (process.argv[2] === 'migrate') {
    migrate();
    process.exit(0);
  }
  if (process.argv[2] === 'stop') {
    for (const name of [
      'kashflow-gateway',
      'realtime-dev.kashflow-realtime',
      'kashflow-rest',
      'kashflow-auth',
      'kashflow-db',
    ])
      try {
        run(['stop', name]);
      } catch {}
    process.exit(0);
  }
  try {
    run(['network', 'inspect', 'kashflow-local']);
  } catch {
    run(['network', 'create', 'kashflow-local']);
  }
  // Official PostgreSQL image avoids the large optional extension image on VFS.
  ensure(
    'kashflow-db',
    'postgres:17-alpine',
    [
      '-p',
      '127.0.0.1:54322:5432',
      '--mount',
      'type=volume,source=kashflow-postgres,destination=/var/lib/postgresql/data',
    ],
    {
      POSTGRES_PASSWORD: c.password,
      POSTGRES_INITDB_ARGS: '--auth-host=scram-sha-256',
      POSTGRES_HOST_AUTH_METHOD: 'scram-sha-256',
    },
  );
  await wait(() => {
    try {
      return run(['exec', 'kashflow-db', 'pg_isready', '-U', 'postgres']).includes('accepting');
    } catch {
      return false;
    }
  }, 'PostgreSQL');
  prepareRealtime();
  sql(
    `alter system set wal_level='logical'; alter system set max_replication_slots=20; alter system set max_wal_senders=20; alter system set output_plugin_libraries=wal2json,pgoutput; select pg_reload_conf();`,
  );
  if (sql('show wal_level;') !== 'logical') {
    run(['restart', 'kashflow-db']);
    await wait(
      () => run(['exec', 'kashflow-db', 'pg_isready', '-U', 'postgres']).includes('accepting'),
      'PostgreSQL',
    );
  }
  sql(`do $$ begin
 if not exists(select 1 from pg_roles where rolname='dashboard_user') then create role dashboard_user nologin; end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
 if not exists(select 1 from pg_roles where rolname='authenticator') then create role authenticator login noinherit password '${c.password}'; end if;
 if not exists(select 1 from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin login createrole password '${c.password}'; end if;
 if not exists(select 1 from pg_roles where rolname='supabase_admin') then create role supabase_admin login superuser password '${c.password}'; end if;
 end $$;
 grant anon,authenticated,service_role to authenticator;
 create schema if not exists auth authorization supabase_auth_admin;
 create schema if not exists extensions;
 create extension if not exists pgcrypto with schema extensions;
 create schema if not exists realtime authorization supabase_admin;
 create schema if not exists _realtime;
 alter schema _realtime owner to supabase_admin;
 grant usage on schema public,auth,extensions to anon,authenticated,service_role;
 grant all on schema auth to supabase_auth_admin;
 alter role supabase_auth_admin set search_path=auth;
 alter default privileges for role supabase_auth_admin in schema auth grant select on tables to postgres;
 create or replace function auth.uid() returns uuid language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $f$;
 create or replace function auth.role() returns text language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role') $f$;`);
  sql(
    'alter function auth.uid() owner to supabase_auth_admin; alter function auth.role() owner to supabase_auth_admin;',
  );
  ensure('kashflow-auth', 'supabase/gotrue:v2.197.0', [], {
    GOTRUE_API_HOST: '0.0.0.0',
    GOTRUE_API_PORT: '9999',
    API_EXTERNAL_URL: c.url + '/auth/v1',
    GOTRUE_SITE_URL: 'http://127.0.0.1:3000',
    GOTRUE_URI_ALLOW_LIST: 'http://localhost:3000',
    GOTRUE_DB_DRIVER: 'postgres',
    GOTRUE_DB_DATABASE_URL: `postgres://supabase_auth_admin:${c.password}@kashflow-db:5432/postgres?sslmode=disable`,
    GOTRUE_JWT_SECRET: c.jwt,
    GOTRUE_JWT_EXP: '3600',
    GOTRUE_JWT_AUD: 'authenticated',
    GOTRUE_JWT_ADMIN_ROLES: 'service_role',
    GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
    GOTRUE_DISABLE_SIGNUP: 'true',
    GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true',
    GOTRUE_MAILER_AUTOCONFIRM: 'true',
  });
  ensure('kashflow-rest', 'postgrest/postgrest:v16.4', [], {
    PGRST_DB_URI: `postgres://authenticator:${c.password}@kashflow-db:5432/postgres`,
    PGRST_DB_SCHEMAS: 'public',
    PGRST_DB_ANON_ROLE: 'anon',
    PGRST_JWT_SECRET: c.jwt,
    PGRST_DB_EXTRA_SEARCH_PATH: 'public,extensions',
  });
  ensure('realtime-dev.kashflow-realtime', 'supabase/realtime:v2.143.4', [], {
    PORT: '4000',
    DB_HOST: 'kashflow-db',
    DB_PORT: '5432',
    DB_USER: 'supabase_admin',
    DB_PASSWORD: c.password,
    DB_NAME: 'postgres',
    DB_AFTER_CONNECT_QUERY: 'SET search_path TO _realtime',
    DB_ENC_KEY: c.realtimeKey,
    API_JWT_SECRET: c.jwt,
    SECRET_KEY_BASE: c.secretBase,
    METRICS_JWT_SECRET: c.jwt,
    ERL_AFLAGS: '-proto_dist inet_tcp',
    DNS_NODES: "''",
    APP_NAME: 'realtime',
    SEED_SELF_HOST: 'true',
    RUN_JANITOR: 'true',
    DISABLE_HEALTHCHECK_LOGGING: 'true',
  });
  const kongFile = path.join(dir, 'kong.yml');
  writeFileSync(
    kongFile,
    `_format_version: "2.1"\nservices:\n  - name: auth\n    url: http://kashflow-auth:9999/\n    routes:\n      - name: auth\n        strip_path: true\n        paths: [/auth/v1/]\n  - name: rest\n    url: http://kashflow-rest:3000/\n    routes:\n      - name: rest\n        strip_path: true\n        paths: [/rest/v1/]\n  - name: realtime\n    url: http://realtime-dev.kashflow-realtime:4000/socket\n    protocol: ws\n    routes:\n      - name: realtime\n        strip_path: true\n        paths: [/realtime/v1/]\nplugins:\n  - name: cors\n    config:\n      origins: ['*']\n      headers: [Authorization, apikey, Content-Type, X-Client-Info, Prefer, X-Supabase-Api-Version]\n      exposed_headers: [Content-Range, Range]\n`,
  );
  chmodSync(kongFile, 0o644);
  ensure(
    'kashflow-gateway',
    'kong:2.8.1',
    [
      '-p',
      '127.0.0.1:54321:8000',
      '--mount',
      `type=bind,source=${kongFile},destination=/home/kong/kong.yml,readonly`,
    ],
    {
      KONG_DATABASE: 'off',
      KONG_DECLARATIVE_CONFIG: '/home/kong/kong.yml',
      KONG_DNS_ORDER: 'LAST,A,CNAME',
      KONG_PLUGINS: 'cors',
      KONG_ADMIN_LISTEN: 'off',
      KONG_PROXY_ACCESS_LOG: '/dev/null',
    },
  );
  await wait(async () => {
    const r = await fetch(c.url + '/auth/v1/health');
    return r.ok;
  }, '인증');
  migrate();
  console.log('로컬 인증·DB·REST·Realtime 서비스를 준비했습니다.');
} catch (error) {
  let message = error instanceof Error ? error.message : String(error);
  for (const value of [c.password, c.jwt, c.key, c.adminKey, c.realtimeKey, c.secretBase])
    message = message.replaceAll(value, '[redacted]');
  console.error(message);
  process.exit(1);
}
