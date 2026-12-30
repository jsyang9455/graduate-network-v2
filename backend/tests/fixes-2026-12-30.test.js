'use strict';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'wave1-test-secret';
process.env.JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';
process.env.DISABLE_CRON = '1';
process.env.STORAGE_DRIVER = 'local';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { query, pool } = require('../config/database');
const { applyPendingMigrations } = require('../scripts/apply-migrations');
const app = require('../server');

let server;
let baseUrl;
let schoolA;
let schoolB;
const PASSWORD = 'password123';
const accounts = {};
const tokens = {};

async function upsertUser({ email, name, user_type, school_id, major, is_counselor = false }) {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const existing = await query('SELECT id FROM users WHERE email_lookup = $1 OR email = $2', [
    require('../lib/pii').emailLookup(email),
    email,
  ]).catch(() => query('SELECT id FROM users WHERE email = $1', [email]));
  if (existing.rows.length) {
    const result = await query(
      `UPDATE users SET password_hash = $1, name = $2, user_type = $3, school_id = $4,
              major = $5, is_counselor = $6, is_active = true
       WHERE id = $7 RETURNING *`,
      [hash, name, user_type, school_id, major || null, is_counselor, existing.rows[0].id]
    );
    return result.rows[0];
  }
  const result = await query(
    `INSERT INTO users (email, password_hash, name, user_type, school_id, major, is_counselor, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,true) RETURNING *`,
    [email, hash, name, user_type, school_id, major || null, is_counselor]
  );
  return result.rows[0];
}

async function jsonRequest(method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

async function login(email) {
  const { status, data } = await jsonRequest('POST', '/api/auth/login', {
    body: { email, password: PASSWORD },
  });
  assert.equal(status, 200, `login failed for ${email}: ${JSON.stringify(data)}`);
  return data.token;
}

describe('2026-12-30 counseling, stories, member summary, field trip delete', { timeout: 120000 }, () => {
  before(async () => {
    await applyPendingMigrations();
    schoolA = (await query(`SELECT * FROM schools WHERE name = '전주공업고등학교' LIMIT 1`)).rows[0];
    await query(
      `INSERT INTO schools (code, name, region, status)
       VALUES ('Q30B', '상담검증고등학교', '전북', 'active')
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name`
    );
    schoolB = (await query(`SELECT * FROM schools WHERE code = 'Q30B'`)).rows[0];

    accounts.student = await upsertUser({
      email: 'qa.1230.student@jjob.test', name: '검증학생', user_type: 'student', school_id: schoolA.id, major: '전기과',
    });
    accounts.teacher = await upsertUser({
      email: 'qa.1230.teacher@jjob.test', name: '검증상담교사', user_type: 'teacher', school_id: schoolA.id, is_counselor: false,
    });
    accounts.otherTeacher = await upsertUser({
      email: 'qa.1230.teacher.b@jjob.test', name: '타교수', user_type: 'teacher', school_id: schoolB.id, is_counselor: true,
    });
    accounts.admin = await upsertUser({
      email: 'qa.1230.admin@jjob.test', name: '검증관리자', user_type: 'school_admin', school_id: schoolA.id,
    });
    accounts.sys = await upsertUser({
      email: 'qa.1230.sys@jjob.test', name: '검증시스템', user_type: 'admin', school_id: schoolA.id,
    });
    accounts.nullAdmin = await upsertUser({
      email: 'qa.1230.nulladmin@jjob.test', name: '학교없는상담관리자', user_type: 'admin', school_id: null, is_counselor: true,
    });

    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    tokens.student = await login('qa.1230.student@jjob.test');
    tokens.admin = await login('qa.1230.admin@jjob.test');
    tokens.sys = await login('qa.1230.sys@jjob.test');
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  test('student sees a counselor only after the school admin designates one', async () => {
    const before = await jsonRequest('GET', '/api/counseling/teachers', { token: tokens.student });
    assert.equal(before.status, 200);
    const beforeIds = (before.data.teachers || []).map((t) => Number(t.id));
    assert.equal(beforeIds.includes(Number(accounts.teacher.id)), false);

    const saved = await jsonRequest('PUT', `/api/users/${accounts.teacher.id}`, {
      token: tokens.admin,
      body: { name: '검증상담교사', user_type: 'teacher', is_counselor: true },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));

    const after = await jsonRequest('GET', '/api/counseling/teachers', { token: tokens.student });
    assert.equal(after.status, 200, JSON.stringify(after.data));
    const ids = (after.data.teachers || []).map((t) => Number(t.id));
    assert.ok(ids.includes(Number(accounts.teacher.id)), JSON.stringify(after.data.teachers));
    assert.equal(ids.includes(Number(accounts.otherTeacher.id)), false);
  });

  test('stale token school_id does not hide same-school counselors', async () => {
    await query('UPDATE users SET school_id = NULL WHERE id = $1', [accounts.student.id]);
    const staleLogin = await login('qa.1230.student@jjob.test');
    await query('UPDATE users SET school_id = $1 WHERE id = $2', [schoolA.id, accounts.student.id]);
    const list = await jsonRequest('GET', '/api/counseling/teachers', { token: staleLogin });
    assert.equal(list.status, 200, JSON.stringify(list.data));
    const ids = (list.data.teachers || []).map((t) => Number(t.id));
    assert.ok(ids.includes(Number(accounts.teacher.id)));
    tokens.student = await login('qa.1230.student@jjob.test');
  });

  test('student cannot book a null-school system counselor', async () => {
    const book = await jsonRequest('POST', '/api/counseling', {
      token: tokens.student,
      body: {
        counselor_id: accounts.nullAdmin.id,
        session_date: '2099-01-02T10:00:00+09:00',
        topic: 'QA1230',
      },
    });
    assert.equal(book.status, 403, JSON.stringify(book.data));
  });

  test('staff admin can create, update, and delete a success story', async () => {
    const created = await jsonRequest('POST', '/api/success-stories', {
      token: tokens.admin,
      body: { display_name: '검증졸업', graduation_label: "'26년 졸업", achievement: '검증기업 취업' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.story.id;

    const updated = await jsonRequest('PUT', `/api/success-stories/${id}`, {
      token: tokens.admin,
      body: { display_name: '검증졸업', graduation_label: "'26년 졸업", achievement: '검증기업 합격' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.story.achievement, '검증기업 합격');

    const pub = await jsonRequest('GET', '/api/success-stories');
    assert.equal(pub.status, 200);
    assert.ok((pub.data.stories || []).some((s) => Number(s.id) === Number(id)));

    const denied = await jsonRequest('POST', '/api/success-stories', {
      token: tokens.student,
      body: { display_name: '학생', achievement: '불가' },
    });
    assert.equal(denied.status, 403);

    const removed = await jsonRequest('DELETE', `/api/success-stories/${id}`, { token: tokens.admin });
    assert.equal(removed.status, 200);
    const pubAfter = await jsonRequest('GET', '/api/success-stories');
    assert.equal((pubAfter.data.stories || []).some((s) => Number(s.id) === Number(id)), false);
  });

  test('member summary filters by school, join year, and major', async () => {
    const summary = await jsonRequest('GET', `/api/users/summary?school_id=${schoolA.id}&major=${encodeURIComponent('전기과')}`, {
      token: tokens.sys,
    });
    assert.equal(summary.status, 200, JSON.stringify(summary.data));
    assert.ok(summary.data.total >= 1);
    assert.ok((summary.data.by_type.student || 0) >= 1);
    assert.ok(Array.isArray(summary.data.join_years));
    assert.ok((summary.data.majors || []).includes('전기과'));

    const denied = await jsonRequest('GET', '/api/users/summary', { token: tokens.student });
    assert.equal(denied.status, 403);

    const schoolAdmin = await jsonRequest('GET', `/api/users/summary?school_id=${schoolB.id}`, { token: tokens.admin });
    assert.equal(schoolAdmin.status, 200);
    const other = await jsonRequest('GET', `/api/users?school_id=${schoolB.id}&user_type=teacher&limit=50`, { token: tokens.admin });
    assert.equal(other.status, 200);
    const leaked = (other.data.users || []).some((u) => Number(u.school_id) === Number(schoolB.id) && u.user_type === 'teacher');
    assert.equal(leaked, false);
  });

  test('admin can delete a field trip and it disappears from the list', async () => {
    const created = await jsonRequest('POST', '/api/field-trips', {
      token: tokens.admin,
      body: { company_name: '검증기업', title: '[DEMO] 삭제검증 견학', place: '검증장소' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.field_trip.id;

    const listed = await jsonRequest('GET', '/api/field-trips', { token: tokens.admin });
    assert.ok((listed.data.field_trips || []).some((t) => Number(t.id) === Number(id)));

    const removed = await jsonRequest('DELETE', `/api/field-trips/${id}`, { token: tokens.admin });
    assert.equal(removed.status, 200, JSON.stringify(removed.data));

    const after = await jsonRequest('GET', '/api/field-trips', { token: tokens.admin });
    assert.equal((after.data.field_trips || []).some((t) => Number(t.id) === Number(id)), false);

    const studentDelete = await jsonRequest('DELETE', `/api/field-trips/${id}`, { token: tokens.student });
    assert.equal(studentDelete.status, 403);
  });

  test('deleting an industry-visit announcement also hides the linked field trip', async () => {
    const created = await jsonRequest('POST', '/api/announcements', {
      token: tokens.admin,
      body: { type: 'industry-visit', title: '[DEMO] 공지삭제 견학', organizer: '데모기업', location: '데모장소' },
    });
    assert.equal(created.status, 200, JSON.stringify(created.data));
    const annId = created.data.announcement.id;
    const trips = await query('SELECT id, is_active FROM field_trips WHERE source_announcement_id = $1', [annId]);
    assert.equal(trips.rows.length, 1);
    assert.equal(trips.rows[0].is_active, true);

    const removed = await jsonRequest('DELETE', `/api/announcements/${annId}`, { token: tokens.admin });
    assert.equal(removed.status, 200, JSON.stringify(removed.data));
    const after = await query('SELECT is_active FROM field_trips WHERE id = $1', [trips.rows[0].id]);
    assert.equal(after.rows[0].is_active, false);
  });
});
