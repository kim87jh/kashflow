import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const query = (sql) =>
  JSON.parse(
    execFileSync(
      'docker',
      ['exec', 'kashflow-db', 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-c', sql],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim(),
  );
const tables = query(
  `select coalesce(json_agg(t),'[]') from(select table_name,json_agg(json_build_object('name',column_name,'type',udt_name,'nullable',is_nullable='YES','optional',column_default is not null or is_nullable='YES') order by ordinal_position) as columns from information_schema.columns where table_schema='public' and table_name not like '\\_%' group by table_name order by table_name)t`,
);
const functions = query(
  `select coalesce(json_agg(t),'[]') from(select p.proname as name,format_type(p.prorettype,null) as returns,coalesce((select json_agg(json_build_object('name',p.proargnames[a.n],'type',format_type(a.oid,null),'optional',a.n>p.pronargs-p.pronargdefaults) order by a.n) from unnest(p.proargtypes::oid[]) with ordinality a(oid,n)),'[]') as args from pg_proc p join pg_namespace n on p.pronamespace=n.oid where n.nspname='public' and p.prorettype in('jsonb'::regtype,'json'::regtype,'void'::regtype) and left(p.proname,1)<>'_' order by p.proname)t`,
);
function type(t) {
  return ['json', 'jsonb'].includes(t)
    ? 'Json'
    : [
          'int2',
          'int4',
          'int8',
          'integer',
          'bigint',
          'smallint',
          'numeric',
          'float4',
          'float8',
        ].includes(t)
      ? 'number'
      : ['bool', 'boolean'].includes(t)
        ? 'boolean'
        : 'string';
}
let out = `// Generated from the running local PostgreSQL catalog. Do not edit.\nexport type Json = string | number | boolean | null | {[key:string]:Json|undefined} | Json[];\nexport type Database = {public:{Tables:{\n`;
for (const table of tables) {
  out += `${JSON.stringify(table.table_name)}:{\n`;
  for (const mode of ['Row', 'Insert', 'Update']) {
    out += `${mode}:{\n`;
    for (const c of table.columns)
      out += `${JSON.stringify(c.name)}${mode === 'Update' || (mode === 'Insert' && c.optional) ? '?' : ''}:${type(c.type)}${c.nullable ? '|null' : ''};\n`;
    out += '};\n';
  }
  out += 'Relationships:[];\n};\n';
}
out += '};Views:Record<string,never>;Functions:{\n';
for (const fn of functions) {
  out += `${JSON.stringify(fn.name)}:{Args:{${fn.args.map((a) => `${JSON.stringify(a.name)}${a.optional ? '?' : ''}:${type(a.type)}`).join(';')}};Returns:${fn.returns === 'void' ? 'undefined' : 'Json'}};\n`;
}
out += '};Enums:Record<string,never>;CompositeTypes:Record<string,never>}};\n';
writeFileSync('src/lib/supabase/database.types.ts', out);
console.log('실제 DB 스키마에서 TypeScript 타입을 생성했습니다.');
