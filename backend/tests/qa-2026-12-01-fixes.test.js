'use strict';

/**
 * QA 2026-12-01 P1 fixes.
 * REQ-JOB-001/003 apply deadline + withdraw · REQ-IAM-009 same-school messages & counselors
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'qa-20261201-test-secret';
process.env.JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';
process.env.DISABLE_CRON = '1';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { query } = require('../config/database');
const { applyPendingMigrations } = require('../scripts/apply-migrations');
const app = require('../server');

let server;
let baseUrl;
const stamp = Date.now();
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
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

describe('QA 2026-12-01 fixes (apply deadline, messages, counseling school, withdraw)', { timeout: 120000 }, () => {
  let schoolA;
  let schoolB;
  let openJobId;
  let closedJobId;
  const ids = {};
  const tokens = {};
  const createdUserIds = [];
  const createdJobIds = [];

  before(async () => {
    await applyPendingMigrations();

    const schools = await query(
      `SELECT id, name FROM schools WHERE status = 'active' ORDER BY id LIMIT 2`
    );
    assert.ok(schools.rows.length >= 1, 'need at least one school');
    schoolA = schools.rows[0];
    if (schools.rows.length >= 2) {
      schoolB = schools.rows[1];
    } else {
      const ins = await query(
        `INSERT INTO schools (code, name, region, status)
         VALUES ($1, $2, '전북', 'active') RETURNING id, name`,
        [`QA_1201_B_${stamp}`, `QA1201학교B_${stamp}`]
      );
      schoolB = ins.rows[0];
    }

    const hash = await bcrypt.hash(PASSWORD, 10);
    async function createUser(key, userType, schoolId, extra = {}) {
      const email = `qa.1201.${key.toLowerCase()}.${stamp}@jjob.test`;
      const u = await query(
        `INSERT INTO users (email, password_hash, name, user_type, school_id, phone, is_active, is_counselor)
         VALUES ($1,$2,$3,$4,$5,$6,true,$7) RETURNING id`,
        [email, hash, `QA1201_${key}`, userType, schoolId, '010-1201-0000', Boolean(extra.is_counselor)]
      );
      const id = u.rows[0].id;
      createdUserIds.push(id);
      const roleCode = userType === 'admin' ? 'system_admin' : userType;
      const role = await query('SELECT id FROM roles WHERE code = $1', [roleCode]);
      if (role.rows.length) {
        await query(
          `INSERT INTO user_roles (user_id, role_id, school_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
          [id, role.rows[0].id, schoolId]
        );
      }
      ids[key] = id;
      ids[`${key}Email`] = email;
    }

    await createUser('studentA', 'student', schoolA.id);
    await createUser('studentA2', 'student', schoolA.id);
    await createUser('studentB', 'graduate', schoolB.id);
    await createUser('teacherA', 'teacher', schoolA.id, { is_counselor: true });
    await createUser('teacherB', 'teacher', schoolB.id, { is_counselor: true });
    await createUser('adminNull', 'admin', null, { is_counselor: true });
    await createUser('company', 'company', null);

    await query(
      `INSERT INTO company_profiles (user_id, company_name, approval_status, approved_at)
       VALUES ($1, 'QA1201승인기업', 'approved', CURRENT_TIMESTAMP)`,
      [ids.company]
    );

    const open = await query(
      `INSERT INTO jobs (company_id, title, description, location, job_type, status, deadline, school_id)
       VALUES ($1, 'QA1201열린공고', 'x', '전주', 'full-time', 'active', '2099-12-31', $2) RETURNING id`,
      [ids.company, schoolA.id]
    );
    openJobId = open.rows[0].id;
    const closed = await query(
      `INSERT INTO jobs (company_id, title, description, location, job_type, status, deadline, school_id)
       VALUES ($1, 'QA1201마감공고', 'x', '전주', 'full-time', 'active', '2020-01-01', $2) RETURNING id`,
      [ids.company, schoolA.id]
    );
    closedJobId = closed.rows[0].id;
    createdJobIds.push(openJobId, closedJobId);

    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    for (const key of ['studentA', 'studentA2', 'studentB', 'teacherA', 'teacherB', 'adminNull', 'company']) {
      const r = await jsonRequest('POST', '/api/auth/login', {
        body: { email: ids[`${key}Email`], password: PASSWORD },
      });
      assert.equal(r.status, 200, `${key} login: ${JSON.stringify(r.data)}`);
      tokens[key] = r.data.token;
    }
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await query('DELETE FROM job_applications WHERE user_id = ANY($1::int[])', [createdUserIds]);
    await query('DELETE FROM jobs WHERE id = ANY($1::int[])', [createdJobIds]);
    await query(
      'DELETE FROM messages WHERE from_user_id = ANY($1::int[]) OR to_user_id = ANY($1::int[])',
      [createdUserIds]
    );
    await query(
      'DELETE FROM counseling_sessions WHERE user_id = ANY($1::int[]) OR counselor_id = ANY($1::int[])',
      [createdUserIds]
    );
    await query('DELETE FROM notifications WHERE user_id = ANY($1::int[])', [createdUserIds]);
    await query('DELETE FROM audit_logs WHERE actor_id = ANY($1::int[])', [createdUserIds]);
    await query('DELETE FROM company_profiles WHERE user_id = ANY($1::int[])', [createdUserIds]);
    await query('DELETE FROM user_roles WHERE user_id = ANY($1::int[])', [createdUserIds]);
    await query('DELETE FROM users WHERE id = ANY($1::int[])', [createdUserIds]);
  });

  test('REQ-JOB-001 apply to past-deadline job → 400 JOB_CLOSED; open job → 201', async () => {
    const closed = await jsonRequest('POST', `/api/jobs/${closedJobId}/apply`, {
      token: tokens.studentA,
      body: { cover_letter: 'late' },
    });
    assert.equal(closed.status, 400, JSON.stringify(closed.data));
    assert.equal(closed.data.code, 'JOB_CLOSED');
    const rows = await query(
      'SELECT id FROM job_applications WHERE job_id = $1 AND user_id = $2',
      [closedJobId, ids.studentA]
    );
    assert.equal(rows.rows.length, 0);

    const open = await jsonRequest('POST', `/api/jobs/${openJobId}/apply`, {
      token: tokens.studentA2,
      body: { cover_letter: 'ok' },
    });
    assert.equal(open.status, 201, JSON.stringify(open.data));
  });

  test('REQ-IAM-009 student → other-school teacher message 403; same-school 201', async () => {
    const cross = await jsonRequest('POST', '/api/messages', {
      token: tokens.studentA,
      body: { to_user_id: ids.teacherB, message: 'cross-school' },
    });
    assert.equal(cross.status, 403, JSON.stringify(cross.data));

    const nullAdmin = await jsonRequest('POST', '/api/messages', {
      token: tokens.studentA,
      body: { to_user_id: ids.adminNull, message: 'null-school admin counselor' },
    });
    assert.equal(nullAdmin.status, 403, JSON.stringify(nullAdmin.data));

    const same = await jsonRequest('POST', '/api/messages', {
      token: tokens.studentA,
      body: { to_user_id: ids.teacherA, message: 'same-school' },
    });
    assert.equal(same.status, 201, JSON.stringify(same.data));
  });

  test('REQ-IAM-009 /counseling/teachers: company empty, student same-school only, system admin sees all', async () => {
    const co = await jsonRequest('GET', '/api/counseling/teachers', { token: tokens.company });
    assert.equal(co.status, 200, JSON.stringify(co.data));
    assert.deepEqual(co.data.teachers, []);

    const st = await jsonRequest('GET', '/api/counseling/teachers', { token: tokens.studentA });
    assert.equal(st.status, 200);
    const stIds = (st.data.teachers || []).map((t) => Number(t.id));
    assert.ok(stIds.includes(Number(ids.teacherA)));
    assert.equal(stIds.includes(Number(ids.teacherB)), false);
    assert.equal(stIds.includes(Number(ids.adminNull)), false);

    const admin = await jsonRequest('GET', '/api/counseling/teachers', { token: tokens.adminNull });
    const adminIds = (admin.data.teachers || []).map((t) => Number(t.id));
    assert.ok(adminIds.includes(Number(ids.teacherB)));

    const book = await jsonRequest('POST', '/api/counseling', {
      token: tokens.studentA,
      body: { counselor_id: ids.adminNull, session_date: '2099-01-01T10:00:00+09:00', topic: 'QA1201' },
    });
    assert.equal(book.status, 403, JSON.stringify(book.data));
  });

  test('REQ-JOB-003 withdraw: owner only, pending/reviewed only, notifies company, re-apply allowed', async () => {
    const applied = await jsonRequest('POST', `/api/jobs/${openJobId}/apply`, {
      token: tokens.studentA,
      body: { cover_letter: 'first' },
    });
    assert.equal(applied.status, 201, JSON.stringify(applied.data));
    const appId = applied.data.application.id;

    const other = await jsonRequest('DELETE', `/api/jobs/applications/${appId}`, { token: tokens.studentA2 });
    assert.equal(other.status, 403, JSON.stringify(other.data));

    const ok = await jsonRequest('DELETE', `/api/jobs/applications/${appId}`, { token: tokens.studentA });
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    const gone = await query('SELECT id FROM job_applications WHERE id = $1', [appId]);
    assert.equal(gone.rows.length, 0);

    const notes = await query(
      `SELECT id FROM notifications WHERE user_id = $1 AND event_code = 'JOB_APPLICATION_WITHDRAWN'`,
      [ids.company]
    );
    assert.ok(notes.rows.length >= 1, 'company notified');

    const again = await jsonRequest('POST', `/api/jobs/${openJobId}/apply`, {
      token: tokens.studentA,
      body: { cover_letter: 'second' },
    });
    assert.equal(again.status, 201, JSON.stringify(again.data));

    await query('UPDATE job_applications SET status = $1 WHERE id = $2', ['accepted', again.data.application.id]);
    const locked = await jsonRequest('DELETE', `/api/jobs/applications/${again.data.application.id}`, {
      token: tokens.studentA,
    });
    assert.equal(locked.status, 400, JSON.stringify(locked.data));
  });

  test('REQ-CNS: approve/reject emits CNS_STATUS to student', async () => {
    const booked = await jsonRequest('POST', '/api/counseling', {
      token: tokens.studentA,
      body: {
        counselor_id: ids.teacherA,
        session_date: '2099-06-01T10:00:00+09:00',
        topic: 'QA1201 CNS_STATUS',
        session_type: '진로 상담',
      },
    });
    assert.equal(booked.status, 201, JSON.stringify(booked.data));
    const sessionId = booked.data.session.id;

    const appr = await jsonRequest('PUT', `/api/counseling/${sessionId}`, {
      token: tokens.teacherA,
      body: { status: 'approved', notes: '승인합니다' },
    });
    assert.equal(appr.status, 200, JSON.stringify(appr.data));

    const notes = await query(
      `SELECT id, event_code FROM notifications
       WHERE user_id = $1 AND event_code = 'CNS_STATUS' ORDER BY id DESC LIMIT 1`,
      [ids.studentA]
    );
    assert.ok(notes.rows.length >= 1, 'student got CNS_STATUS');
  });

  test('REQ-CNS session_date: +09:00 offset stored as UTC absolute (10:00 KST → 01:00Z)', async () => {
    const booked = await jsonRequest('POST', '/api/counseling', {
      token: tokens.studentA,
      body: {
        counselor_id: ids.teacherA,
        session_date: '2099-12-23T10:00:00+09:00',
        topic: 'QA1201 timezone',
        session_type: '진로 상담',
      },
    });
    assert.equal(booked.status, 201, JSON.stringify(booked.data));
    const sessionId = booked.data.session.id;
    const row = await query(
      `SELECT session_date AT TIME ZONE 'UTC' AS utc_wall,
              EXTRACT(EPOCH FROM session_date) AS epoch
       FROM counseling_sessions WHERE id = $1`,
      [sessionId]
    );
    const iso = new Date(booked.data.session.session_date).toISOString();
    assert.ok(iso.includes('T01:00:00.000Z') || iso.startsWith('2099-12-23T01:00:00'), `got ${iso}`);
    // DB absolute instant = 2099-12-23 01:00 UTC
    const epoch = Number(row.rows[0].epoch);
    assert.equal(epoch, Date.parse('2099-12-23T01:00:00.000Z') / 1000);
  });

  test('REQ-JOB-001 expired jobs close for all posters; status=all returns closed', async () => {
    const past = await query(
      `INSERT INTO jobs (company_id, title, description, location, job_type, status, school_id, deadline)
       VALUES ($1, 'QA1201 admin past deadline', 'x', '전주', 'full-time', 'active', $2, '2020-01-01')
       RETURNING id`,
      [ids.adminNull, schoolA.id]
    );
    createdJobIds.push(past.rows[0].id);

    const listActive = await jsonRequest('GET', '/api/jobs?status=active&limit=100', { token: tokens.studentA });
    assert.equal(listActive.status, 200);
    assert.equal(
      (listActive.data.jobs || []).some((j) => Number(j.id) === Number(past.rows[0].id)),
      false,
      'expired should not appear in active'
    );

    const listAll = await jsonRequest('GET', '/api/jobs?status=all&limit=100', { token: tokens.studentA });
    assert.equal(listAll.status, 200);
    const found = (listAll.data.jobs || []).find((j) => Number(j.id) === Number(past.rows[0].id));
    assert.ok(found, 'expired job visible in status=all');
    assert.equal(found.status, 'closed');

    const db = await query('SELECT status FROM jobs WHERE id = $1', [past.rows[0].id]);
    assert.equal(db.rows[0].status, 'closed');
  });

  test('REQ-JOB-007 company-owned jobs cleared to school_id null (migration 024)', async () => {
    const job = await query(
      `INSERT INTO jobs (company_id, title, description, location, job_type, status, school_id, deadline)
       VALUES ($1, 'QA1201 legacy school job', 'x', '전주', 'full-time', 'active', $2, '2099-12-31')
       RETURNING id, school_id`,
      [ids.company, schoolA.id]
    );
    createdJobIds.push(job.rows[0].id);
    assert.equal(Number(job.rows[0].school_id), Number(schoolA.id));

    // Re-run the migration statement (idempotent)
    await query(`
      UPDATE jobs j SET school_id = NULL
      FROM users u
      WHERE j.company_id = u.id AND u.user_type = 'company' AND j.school_id IS NOT NULL
    `);
    const refreshed = await query('SELECT school_id FROM jobs WHERE id = $1', [job.rows[0].id]);
    assert.equal(refreshed.rows[0].school_id, null);

    const listB = await jsonRequest('GET', '/api/jobs?limit=100', { token: tokens.studentB });
    assert.ok((listB.data.jobs || []).some((j) => Number(j.id) === Number(job.rows[0].id)));
  });
});
