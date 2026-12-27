'use strict';

/**
 * 2026-12-22 REQ fixes:
 * TRP guest vs auth is UI; JOB-003 apply role; NFR-003 PII at rest;
 * RSM-002 versions; JOB-006 computed stats.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'req1222-test-secret';
process.env.JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';
process.env.PII_ENCRYPTION_KEY = process.env.PII_ENCRYPTION_KEY || 'local-dev-pii-key-change-me';
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_LOCAL_DIR = require('path').join(__dirname, '../../tmp-test-uploads');

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { query, queryRaw } = require('../config/database');
const { applyPendingMigrations } = require('../scripts/apply-migrations');
const { isEncrypted } = require('../lib/pii');
const { encryptExistingPii } = require('../scripts/pii-backfill');
const app = require('../server');

let server;
let baseUrl;
let schoolA;
const accounts = {};
const PASSWORD = 'password123';

async function jsonRequest(method, pathName, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

async function upsertUser({ email, name, user_type, school_id, phone }) {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length) {
    const result = await query(
      `UPDATE users SET password_hash = $1, name = $2, user_type = $3, school_id = $4,
              phone = $5, is_active = true
       WHERE id = $6 RETURNING *`,
      [hash, name, user_type, school_id, phone || '010-0000-0000', existing.rows[0].id]
    );
    return result.rows[0];
  }
  const result = await query(
    `INSERT INTO users (email, password_hash, name, user_type, school_id, phone, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, true)
     RETURNING *`,
    [email, hash, name, user_type, school_id, phone || '010-0000-0000']
  );
  return result.rows[0];
}

async function login(email) {
  const { status, data } = await jsonRequest('POST', '/api/auth/login', {
    body: { email, password: PASSWORD },
  });
  assert.equal(status, 200, `login failed for ${email}: ${JSON.stringify(data)}`);
  return data.token;
}

describe('REQ 2026-12-22 fixes', { timeout: 120000 }, () => {
  before(async () => {
    await applyPendingMigrations();
    const a = await query(`SELECT * FROM schools WHERE name = '전주공업고등학교' LIMIT 1`);
    if (!a.rows.length) throw new Error('Default school missing');
    schoolA = a.rows[0];

    accounts.student = await upsertUser({
      email: 'qa.r1222.student@jjob.test', name: 'R학생', user_type: 'student', school_id: schoolA.id, phone: '010-1222-0001',
    });
    accounts.graduate = await upsertUser({
      email: 'qa.r1222.grad@jjob.test', name: 'R졸업', user_type: 'graduate', school_id: schoolA.id,
    });
    accounts.teacher = await upsertUser({
      email: 'qa.r1222.teacher@jjob.test', name: 'R교사', user_type: 'teacher', school_id: schoolA.id,
    });
    accounts.company = await upsertUser({
      email: 'qa.r1222.company@jjob.test', name: 'R기업', user_type: 'company', school_id: schoolA.id,
    });

    await query(`DELETE FROM job_applications WHERE user_id = ANY($1::int[])`, [[
      accounts.student.id, accounts.graduate.id, accounts.teacher.id, accounts.company.id,
    ]]);
    await query(`DELETE FROM resumes WHERE user_id = $1`, [accounts.student.id]);
    await query(`DELETE FROM jobs WHERE company_id = $1 AND title = 'R1222 공고'`, [accounts.company.id]);

    const job = await query(
      `INSERT INTO jobs (company_id, title, description, location, job_type, status, school_id)
       VALUES ($1, 'R1222 공고', '설명', '전주', 'full-time', 'active', $2)
       RETURNING *`,
      [accounts.company.id, schoolA.id]
    );
    accounts.jobId = job.rows[0].id;
    await encryptExistingPii();

    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test('REQ-JOB-003 company and teacher cannot apply (403); student can', async () => {
    const companyToken = await login('qa.r1222.company@jjob.test');
    const teacherToken = await login('qa.r1222.teacher@jjob.test');
    const studentToken = await login('qa.r1222.student@jjob.test');

    const companyApply = await jsonRequest('POST', `/api/jobs/${accounts.jobId}/apply`, {
      token: companyToken, body: {},
    });
    assert.equal(companyApply.status, 403, JSON.stringify(companyApply.data));

    const teacherApply = await jsonRequest('POST', `/api/jobs/${accounts.jobId}/apply`, {
      token: teacherToken, body: {},
    });
    assert.equal(teacherApply.status, 403, JSON.stringify(teacherApply.data));

    const studentApply = await jsonRequest('POST', `/api/jobs/${accounts.jobId}/apply`, {
      token: studentToken, body: {},
    });
    assert.equal(studentApply.status, 201, JSON.stringify(studentApply.data));
  });

  test('REQ-NFR-003 email/phone stored encrypted; login and /me still plaintext', async () => {
    const token = await login('qa.r1222.student@jjob.test');
    const raw = await queryRaw('SELECT email, phone FROM users WHERE id = $1', [accounts.student.id]);
    assert.ok(isEncrypted(raw.rows[0].email), `email not encrypted: ${raw.rows[0].email}`);
    assert.ok(isEncrypted(raw.rows[0].phone), `phone not encrypted: ${raw.rows[0].phone}`);

    const me = await jsonRequest('GET', '/api/auth/me', { token });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'qa.r1222.student@jjob.test');
    assert.equal(me.data.user.phone, '010-1222-0001');
  });

  test('REQ-RSM-002 save creates version history and restore works', async () => {
    const token = await login('qa.r1222.student@jjob.test');
    const created = await jsonRequest('POST', '/api/resumes', {
      token,
      body: { title: 'R1222 이력서', summary: '초안', status: 'draft' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const resumeId = created.data.resume.id;

    const updated = await jsonRequest('PUT', `/api/resumes/${resumeId}`, {
      token,
      body: { title: 'R1222 이력서 v2', summary: '수정본', status: 'published' },
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.data));
    assert.ok(updated.data.resume.version >= 2);

    const listed = await jsonRequest('GET', `/api/resumes/${resumeId}/versions`, { token });
    assert.equal(listed.status, 200, JSON.stringify(listed.data));
    assert.ok((listed.data.versions || []).length >= 1);

    const first = listed.data.versions[listed.data.versions.length - 1];
    const restored = await jsonRequest('POST', `/api/resumes/${resumeId}/versions/${first.id}/restore`, {
      token, body: {},
    });
    assert.equal(restored.status, 200, JSON.stringify(restored.data));
    assert.equal(restored.data.resume.title, first.title);
  });

  test('REQ-JOB-006 public and scoped employment stats are computed', async () => {
    const pub = await jsonRequest('GET', '/api/stats');
    assert.equal(pub.status, 200, JSON.stringify(pub.data));
    assert.ok(pub.data.employment_rate && pub.data.employment_rate.value);
    assert.equal(pub.data.computed, true);

    const token = await login('qa.r1222.student@jjob.test');
    const mine = await jsonRequest('GET', '/api/stats/employment', { token });
    assert.equal(mine.status, 200, JSON.stringify(mine.data));
    assert.equal(mine.data.scope, 'self');
    assert.ok(mine.data.applications_total >= 1);
  });

  test('REQ-PLT-006 logical dump restores into a throwaway database', async () => {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const { Client } = require('pg');
    const { writeLogicalDump, restoreLogicalDump } = require('../lib/sqlDump');
    const dumpFile = path.join(os.tmpdir(), `jjobb-plt006-${Date.now()}.sql`);
    const targetDb = `jjobb_baktest_${Date.now()}`;
    const adminCfg = {
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 5432),
      database: 'postgres',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD,
    };
    try {
      await writeLogicalDump(dumpFile);
      const sql = fs.readFileSync(dumpFile, 'utf8');
      assert.ok(sql.includes('CREATE TABLE "users"'));
      assert.ok(sql.includes('INSERT INTO "users"'));

      await restoreLogicalDump(dumpFile, { targetDb, recreate: true });
      const restored = new Client({ ...adminCfg, database: targetDb });
      await restored.connect();
      const users = await restored.query('SELECT COUNT(*)::int AS n FROM users');
      const versions = await restored.query('SELECT COUNT(*)::int AS n FROM resume_versions');
      await restored.end();
      assert.ok(users.rows[0].n >= 1);
      assert.ok(versions.rows[0].n >= 0);
    } finally {
      const admin = new Client(adminCfg);
      await admin.connect();
      await admin.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [targetDb]
      );
      await admin.query(`DROP DATABASE IF EXISTS "${targetDb}"`);
      await admin.end();
      if (fs.existsSync(dumpFile)) fs.unlinkSync(dumpFile);
    }
  });
});
