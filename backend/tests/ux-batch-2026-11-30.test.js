'use strict';

/**
 * UX batch 2026-11-30: global company jobs, admin counselor, messages+notify.
 * REQ-PLT-002, REQ-JOB-007, REQ-IAM-009, REQ-MSG (in-app), REQ-CNS
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'ux-batch-20261130-secret';
process.env.JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';
process.env.DISABLE_CRON = '1';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { query } = require('../config/database');
const { applyPendingMigrations } = require('../scripts/apply-migrations');
const app = require('../server');
const { canSeeJob, appendJobSchoolFilter } = require('../lib/jobAccess');

let server;
let baseUrl;
const stamp = Date.now();
const PASSWORD = 'password123';
const created = { schoolIds: [], userIds: [], jobIds: [] };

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

async function createSchool(name) {
  const r = await query(
    `INSERT INTO schools (name, code, status) VALUES ($1, $2, 'active') RETURNING id, name`,
    [name, `UX30_${stamp}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 40)]
  );
  created.schoolIds.push(r.rows[0].id);
  return r.rows[0];
}

async function createUser({ email, name, user_type, school_id, is_counselor = false, role }) {
  const hash = await bcrypt.hash(PASSWORD, 4);
  const r = await query(
    `INSERT INTO users (email, password_hash, name, user_type, school_id, phone, is_active, is_counselor)
     VALUES ($1,$2,$3,$4,$5,'010-1130-0000', true, $6) RETURNING id, email, user_type, school_id, is_counselor`,
    [email, hash, name, user_type, school_id, is_counselor]
  );
  created.userIds.push(r.rows[0].id);
  if (role) {
    const roleRow = await query(`SELECT id FROM roles WHERE code = $1`, [role]);
    if (roleRow.rows.length) {
      await query(
        `INSERT INTO user_roles (user_id, role_id, school_id) VALUES ($1,$2,$3)`,
        [r.rows[0].id, roleRow.rows[0].id, role === 'system_admin' ? null : school_id]
      );
    }
  }
  return r.rows[0];
}

async function login(email) {
  const res = await jsonRequest('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.token;
}

describe('UX batch 2026-11-30', () => {
  let schoolA;
  let schoolB;
  let studentA;
  let studentB;
  let teacher;
  let admin;
  let company;
  const tokens = {};

  before(async () => {
    await applyPendingMigrations();
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    schoolA = await createSchool('UX30학교A');
    schoolB = await createSchool('UX30학교B');
    studentA = await createUser({
      email: `qa.ux30.stu.a.${stamp}@jjob.test`,
      name: 'UX30학생A',
      user_type: 'graduate',
      school_id: schoolA.id,
      role: 'graduate',
    });
    studentB = await createUser({
      email: `qa.ux30.stu.b.${stamp}@jjob.test`,
      name: 'UX30학생B',
      user_type: 'graduate',
      school_id: schoolB.id,
      role: 'graduate',
    });
    teacher = await createUser({
      email: `qa.ux30.teacher.${stamp}@jjob.test`,
      name: 'UX30상담교사',
      user_type: 'teacher',
      school_id: schoolA.id,
      is_counselor: true,
      role: 'teacher',
    });
    admin = await createUser({
      email: `qa.ux30.admin.${stamp}@jjob.test`,
      name: 'UX30관리자상담',
      user_type: 'admin',
      school_id: null,
      is_counselor: true,
      role: 'system_admin',
    });
    company = await createUser({
      email: `qa.ux30.co.${stamp}@jjob.test`,
      name: 'UX30기업',
      user_type: 'company',
      school_id: null,
      role: 'company',
    });
    const existingCp = await query('SELECT id FROM company_profiles WHERE user_id = $1', [company.id]);
    if (existingCp.rows.length) {
      await query(
        `UPDATE company_profiles SET approval_status = 'approved', approved_at = CURRENT_TIMESTAMP, company_name = 'UX30기업'
         WHERE user_id = $1`,
        [company.id]
      );
    } else {
      await query(
        `INSERT INTO company_profiles (user_id, company_name, approval_status, approved_at)
         VALUES ($1, 'UX30기업', 'approved', CURRENT_TIMESTAMP)`,
        [company.id]
      );
    }

    tokens.studentA = await login(studentA.email);
    tokens.studentB = await login(studentB.email);
    tokens.teacher = await login(teacher.email);
    tokens.admin = await login(admin.email);
    tokens.company = await login(company.email);
  });

  after(async () => {
    if (created.jobIds.length) {
      await query('DELETE FROM job_applications WHERE job_id = ANY($1::int[])', [created.jobIds]).catch(() => {});
      await query('DELETE FROM jobs WHERE id = ANY($1::int[])', [created.jobIds]).catch(() => {});
    }
    if (created.userIds.length) {
      await query('DELETE FROM notifications WHERE user_id = ANY($1::int[])', [created.userIds]).catch(() => {});
      await query(
        'DELETE FROM messages WHERE from_user_id = ANY($1::int[]) OR to_user_id = ANY($1::int[])',
        [created.userIds]
      ).catch(() => {});
      await query('DELETE FROM audit_logs WHERE actor_id = ANY($1::int[])', [created.userIds]).catch(() => {});
      await query('DELETE FROM company_profiles WHERE user_id = ANY($1::int[])', [created.userIds]).catch(() => {});
      await query('DELETE FROM user_roles WHERE user_id = ANY($1::int[])', [created.userIds]).catch(() => {});
      await query('DELETE FROM users WHERE id = ANY($1::int[])', [created.userIds]).catch(() => {});
    }
    if (created.schoolIds.length) {
      await query(`UPDATE schools SET status = 'inactive' WHERE id = ANY($1::int[])`, [created.schoolIds]).catch(() => {});
    }
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test('unit: null-school jobs visible to authenticated school users', () => {
    assert.equal(canSeeJob({ user_type: 'graduate', school_id: 1 }, { id: 1, school_id: null, company_id: 9 }), true);
    assert.equal(canSeeJob({ user_type: 'graduate', school_id: 1 }, { id: 2, school_id: 2, company_id: 9 }), false);
    const filter = appendJobSchoolFilter('SELECT * FROM jobs j WHERE 1=1', [], 0, {
      user_type: 'graduate',
      school_id: 1,
    });
    assert.match(filter.queryText, /IS NULL/);
  });

  test('company posts global job; both schools see it', async () => {
    const createdJob = await jsonRequest('POST', '/api/jobs', {
      token: tokens.company,
      body: {
        title: 'UX30 전역 공고',
        description: '모든 학교 졸업생',
        location: '전주',
        job_type: 'full-time',
        deadline: '2027-12-31',
      },
    });
    assert.equal(createdJob.status, 201, JSON.stringify(createdJob.data));
    assert.equal(createdJob.data.job.school_id, null);
    created.jobIds.push(createdJob.data.job.id);

    const listA = await jsonRequest('GET', '/api/jobs?limit=100', { token: tokens.studentA });
    const listB = await jsonRequest('GET', '/api/jobs?limit=100', { token: tokens.studentB });
    assert.ok((listA.data.jobs || []).some((j) => Number(j.id) === Number(createdJob.data.job.id)));
    assert.ok((listB.data.jobs || []).some((j) => Number(j.id) === Number(createdJob.data.job.id)));

    const detail = await jsonRequest('GET', `/api/jobs/${createdJob.data.job.id}`, { token: tokens.studentB });
    assert.equal(detail.status, 200);
  });

  test('/counseling/teachers is same-school only (QA 2026-12-01: null-school admin excluded for students)', async () => {
    const list = await jsonRequest('GET', '/api/counseling/teachers', { token: tokens.studentA });
    assert.equal(list.status, 200, JSON.stringify(list.data));
    const ids = (list.data.teachers || []).map((t) => Number(t.id));
    assert.ok(ids.includes(Number(teacher.id)));
    assert.equal(ids.includes(Number(admin.id)), false, 'null-school admin counselor must not be listed for school users');
    const adminList = await jsonRequest('GET', '/api/counseling/teachers', { token: tokens.admin });
    assert.ok((adminList.data.teachers || []).some((t) => Number(t.id) === Number(admin.id)));
  });

  test('student message to teacher lands in inbox + notification', async () => {
    const send = await jsonRequest('POST', '/api/messages', {
      token: tokens.studentA,
      body: { to_user_id: String(teacher.id), message: 'UX30 상담 문의 메시지입니다' },
    });
    assert.equal(send.status, 201, JSON.stringify(send.data));
    assert.equal(Number(send.data.message.to_user_id), Number(teacher.id));

    const inbox = await jsonRequest('GET', '/api/messages/inbox', { token: tokens.teacher });
    assert.equal(inbox.status, 200);
    assert.ok((inbox.data.messages || []).some((m) => Number(m.id) === Number(send.data.message.id)));

    const notes = await jsonRequest('GET', '/api/notifications', { token: tokens.teacher });
    assert.equal(notes.status, 200);
    assert.ok((notes.data.notifications || []).some((n) => n.event_code === 'MSG_RECEIVED'));
  });

  test('PUT users can set is_counselor on admin', async () => {
    const otherAdmin = await createUser({
      email: `qa.ux30.admin2.${stamp}@jjob.test`,
      name: 'UX30관리자2',
      user_type: 'admin',
      school_id: null,
      is_counselor: false,
      role: 'system_admin',
    });
    const patch = await jsonRequest('PUT', `/api/users/${otherAdmin.id}`, {
      token: tokens.admin,
      body: {
        name: otherAdmin.name,
        email: otherAdmin.email,
        user_type: 'admin',
        is_counselor: true,
      },
    });
    assert.equal(patch.status, 200, JSON.stringify(patch.data));
    const row = await query('SELECT is_counselor FROM users WHERE id = $1', [otherAdmin.id]);
    assert.equal(row.rows[0].is_counselor, true);
  });
});
