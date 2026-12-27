'use strict';

/**
 * REQ-PLT-006 logical SQL dump/restore when pg_dump/psql are unavailable
 * (e.g. local embedded Postgres that only ships the server binary).
 */
const fs = require('fs');
const { Client } = require('pg');

function dbConfig(database) {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    database: database || process.env.DB_NAME || 'graduate_network',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || process.env.PGPASSWORD || '',
  };
}

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function quoteLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function splitSqlStatements(sql) {
  const out = [];
  let cur = '';
  let i = 0;
  let quote = null;
  let dollar = null;

  while (i < sql.length) {
    const c = sql[i];

    if (dollar) {
      if (sql.startsWith(dollar, i)) {
        cur += dollar;
        i += dollar.length;
        dollar = null;
        continue;
      }
      cur += c;
      i += 1;
      continue;
    }

    if (quote) {
      cur += c;
      if (c === quote) {
        if (sql[i + 1] === quote) {
          cur += sql[i + 1];
          i += 2;
          continue;
        }
        quote = null;
      }
      i += 1;
      continue;
    }

    if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur += c;
      i += 1;
      continue;
    }
    if (c === '$') {
      const m = sql.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (m) {
        dollar = m[0];
        cur += dollar;
        i += dollar.length;
        continue;
      }
    }
    if (c === ';') {
      const stmt = cur.trim();
      if (stmt) out.push(stmt);
      cur = '';
      i += 1;
      continue;
    }
    cur += c;
    i += 1;
  }
  const tail = cur.trim();
  if (tail) out.push(tail);
  return out;
}

async function withClient(database, fn) {
  const client = new Client(dbConfig(database));
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function writeLogicalDump(outFile) {
  const sql = await withClient(undefined, async (client) => dumpSql(client));
  fs.writeFileSync(outFile, sql, 'utf8');
  return outFile;
}

async function dumpSql(client) {
  const lines = [];
  lines.push('-- jjobb logical dump (REQ-PLT-006)');
  lines.push(`-- generated_at ${new Date().toISOString()}`);
  lines.push('SET client_encoding = \'UTF8\';');
  lines.push('SET standard_conforming_strings = on;');
  lines.push('SET check_function_bodies = false;');
  lines.push('SET session_replication_role = replica;');
  lines.push('');

  const functions = await client.query(`
    SELECT pg_get_functiondef(p.oid) AS def
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
    ORDER BY p.proname
  `);
  functions.rows.forEach((row) => {
    lines.push(`${row.def};`);
    lines.push('');
  });

  const sequences = await client.query(`
    SELECT sequencename, start_value, increment_by, min_value, max_value, cache_size, cycle
    FROM pg_sequences
    WHERE schemaname = 'public'
    ORDER BY sequencename
  `);
  sequences.rows.forEach((seq) => {
    lines.push(
      `CREATE SEQUENCE ${quoteIdent(seq.sequencename)}`
      + ` INCREMENT BY ${seq.increment_by}`
      + ` MINVALUE ${seq.min_value}`
      + ` MAXVALUE ${seq.max_value}`
      + ` START WITH ${seq.start_value}`
      + ` CACHE ${seq.cache_size}`
      + `${seq.cycle ? ' CYCLE' : ' NO CYCLE'};`
    );
  });
  lines.push('');

  const tables = await client.query(`
    SELECT c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname
  `);

  for (const { table_name: table } of tables.rows) {
    const cols = await client.query(`
      SELECT a.attname AS name,
             pg_catalog.format_type(a.atttypid, a.atttypmod) AS type,
             a.attnotnull AS not_null,
             pg_get_expr(ad.adbin, ad.adrelid) AS default_expr
      FROM pg_attribute a
      LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
      WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attnum
    `, [`public.${table}`]);

    const colSql = cols.rows.map((col) => {
      let piece = `  ${quoteIdent(col.name)} ${col.type}`;
      if (col.default_expr) piece += ` DEFAULT ${col.default_expr}`;
      if (col.not_null) piece += ' NOT NULL';
      return piece;
    }).join(',\n');
    lines.push(`CREATE TABLE ${quoteIdent(table)} (\n${colSql}\n);`);
    lines.push('');

    const colNames = cols.rows.map((c) => c.name);
    if (!colNames.length) continue;
    const selectList = colNames.map((name) => `${quoteIdent(name)}::text AS ${quoteIdent(name)}`).join(', ');
    const data = await client.query(`SELECT ${selectList} FROM ${quoteIdent(table)}`);
    const typeByName = Object.fromEntries(cols.rows.map((c) => [c.name, c.type]));
    for (const row of data.rows) {
      const values = colNames.map((name) => {
        const raw = row[name];
        if (raw == null) return 'NULL';
        return `${quoteLiteral(raw)}::${typeByName[name]}`;
      });
      lines.push(
        `INSERT INTO ${quoteIdent(table)} (${colNames.map(quoteIdent).join(', ')}) VALUES (${values.join(', ')});`
      );
    }
    if (data.rows.length) lines.push('');
  }

  const owned = await client.query(`
    SELECT seq.relname AS seq, tab.relname AS table_name, att.attname AS column_name
    FROM pg_class seq
    JOIN pg_namespace n ON n.oid = seq.relnamespace
    JOIN pg_depend d ON d.objid = seq.oid AND d.deptype = 'a'
    JOIN pg_class tab ON tab.oid = d.refobjid
    JOIN pg_attribute att ON att.attrelid = tab.oid AND att.attnum = d.refobjsubid
    WHERE n.nspname = 'public' AND seq.relkind = 'S'
    ORDER BY seq.relname
  `);
  owned.rows.forEach((row) => {
    lines.push(
      `ALTER SEQUENCE ${quoteIdent(row.seq)} OWNED BY ${quoteIdent(row.table_name)}.${quoteIdent(row.column_name)};`
    );
  });
  lines.push('');

  const seqState = await client.query(`
    SELECT sequencename, last_value, start_value
    FROM pg_sequences
    WHERE schemaname = 'public'
  `);
  seqState.rows.forEach((seq) => {
    const value = seq.last_value == null ? seq.start_value : seq.last_value;
    const isCalled = seq.last_value != null;
    lines.push(`SELECT setval(${quoteLiteral(seq.sequencename)}, ${value}, ${isCalled ? 'true' : 'false'});`);
  });
  lines.push('');

  const constraints = await client.query(`
    SELECT c.conname, rel.relname AS table_name, pg_get_constraintdef(c.oid) AS def,
           CASE c.contype WHEN 'p' THEN 1 WHEN 'u' THEN 2 WHEN 'c' THEN 3 WHEN 'f' THEN 4 ELSE 5 END AS ord
    FROM pg_constraint c
    JOIN pg_class rel ON rel.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public'
    ORDER BY ord, rel.relname, c.conname
  `);
  constraints.rows.forEach((row) => {
    lines.push(
      `ALTER TABLE ${quoteIdent(row.table_name)} ADD CONSTRAINT ${quoteIdent(row.conname)} ${row.def};`
    );
  });
  lines.push('');

  const indexes = await client.query(`
    SELECT pg_get_indexdef(i.indexrelid) AS def
    FROM pg_index i
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid)
    ORDER BY t.relname, i.indexrelid
  `);
  indexes.rows.forEach((row) => {
    lines.push(`${row.def};`);
  });
  lines.push('');

  const triggers = await client.query(`
    SELECT pg_get_triggerdef(t.oid) AS def
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT t.tgisinternal
    ORDER BY c.relname, t.tgname
  `);
  triggers.rows.forEach((row) => {
    lines.push(`${row.def};`);
  });
  lines.push('');
  lines.push('SET session_replication_role = DEFAULT;');
  lines.push('');
  return `${lines.join('\n')}\n`;
}

async function restoreLogicalDump(file, { targetDb, recreate = true } = {}) {
  const dbName = targetDb || process.env.DB_NAME || 'graduate_network';
  const sql = fs.readFileSync(file, 'utf8');
  const statements = splitSqlStatements(sql);

  if (recreate) {
    await withClient('postgres', async (admin) => {
      await admin.query(
        `SELECT pg_terminate_backend(pid)
         FROM pg_stat_activity
         WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName]
      );
      await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(dbName)}`);
      await admin.query(`CREATE DATABASE ${quoteIdent(dbName)}`);
    });
  }

  await withClient(dbName, async (client) => {
    for (const stmt of statements) {
      await client.query(stmt);
    }
  });
  return { dbName, statements: statements.length };
}

module.exports = {
  writeLogicalDump,
  restoreLogicalDump,
  splitSqlStatements,
  dumpSql,
};
