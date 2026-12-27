'use strict';

/**
 * REQ-PLT-006: daily logical backup, 7-day retention.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { writeLogicalDump } = require('./sqlDump');

const RETENTION_DAYS = Number(process.env.BACKUP_RETENTION_DAYS || 7);

function backupDir() {
  return process.env.BACKUP_DIR
    || path.join(__dirname, '..', '..', 'backups');
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function runPgDump(outFile) {
  const env = {
    ...process.env,
    PGPASSWORD: process.env.DB_PASSWORD || process.env.PGPASSWORD || '',
  };
  const args = [
    '-h', process.env.DB_HOST || 'localhost',
    '-p', String(process.env.DB_PORT || 5432),
    '-U', process.env.DB_USER || 'postgres',
    '-d', process.env.DB_NAME || 'graduate_network',
    '-F', 'p',
    '-f', outFile,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PG_DUMP_BIN || 'pg_dump', args, { env });
    let err = '';
    child.stderr.on('data', (c) => { err += c.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(err.trim() || `pg_dump exited ${code}`));
    });
  });
}

function pruneOldBackups(dir, days = RETENTION_DAYS) {
  if (!fs.existsSync(dir)) return [];
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const removed = [];
  for (const name of fs.readdirSync(dir)) {
    if (!/^jjobb_\d{8}_\d{6}\.sql$/.test(name)) continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.mtimeMs < cutoff) {
      fs.unlinkSync(full);
      removed.push(name);
    }
  }
  return removed;
}

async function runDailyBackup() {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `jjobb_${stamp()}.sql`);
  try {
    await runPgDump(file);
  } catch (err) {
    console.warn('pg_dump unavailable, using Node logical dump:', err.message);
    await writeLogicalDump(file);
  }
  const removed = pruneOldBackups(dir);
  return { file, removed, retentionDays: RETENTION_DAYS };
}

function listBackups() {
  const dir = backupDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((n) => /^jjobb_\d{8}_\d{6}\.sql$/.test(n))
    .map((name) => {
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      return { name, path: full, size: st.size, mtime: st.mtime.toISOString() };
    })
    .sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
}

module.exports = {
  backupDir,
  runDailyBackup,
  pruneOldBackups,
  listBackups,
  RETENTION_DAYS,
};
