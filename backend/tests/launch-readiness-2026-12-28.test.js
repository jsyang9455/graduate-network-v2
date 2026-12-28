'use strict';

/**
 * 오픈 전 보완 (2026-12-28)
 * - 관리자 임시 비밀번호 발급 (REQ-IAM-006/009, REQ-NFR-002)
 * - 같은 이메일 동시 가입 409 (REQ-IAM-006)
 * - 회원 목록 페이지 이동 시 누락·중복 없음 (REQ-IAM-009)
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'launch1228-test-secret';
process.env.JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';
process.env.PII_ENCRYPTION_KEY = process.env.PII_ENCRYPTION_KEY || 'local-dev-pii-key-change-me';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { query } = require('../config/database');
const { applyPendingMigrations } = require('../scripts/apply-migrations');
const app = require('../server');

const PASSWORD = 'password123';
const RUN = Date.now();
const mail = (name) => `qa.l1228.${RUN}.${name.toLowerCase()}@jjob.test`;

let server;
let baseUrl;
let schoolA;
let schoolB;
const users = {};

async function jsonRequest(method, pathName, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${pathName}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const loginAs = (email, password = PASSWORD) =>
  jsonRequest('POST', '/api/auth/login', { body: { email, password } });

async function addUser(key, user_type, school_id) {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const r = await query(
    `INSERT INTO users (email, password_hash, name, user_type, school_id, is_active)
     VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
    [mail(key), hash, `오픈${key}`, user_type, school_id]
  );
  users[key] = { id: r.rows[0].id, email: mail(key) };
}

async function token(key) {
  const r = await loginAs(users[key].email);
  assert.equal(r.status, 200, `${key} login: ${JSON.stringify(r.data)}`);
  return r.data.token;
}

const reset = async (actor, target) =>
  jsonRequest('POST', `/api/users/${users[target].id}/reset-password`, { token: await token(actor) });

describe('launch readiness 2026-12-28', { timeout: 120000 }, () => {
  before(async () => {
    await applyPendingMigrations();
    schoolA = (await query(`SELECT id FROM schools WHERE code = 'JJTH'`)).rows[0].id;
    schoolB = (await query(
      `INSERT INTO schools (code, name, region, status) VALUES ($1, $2, '전북', 'active') RETURNING id`,
      [`L${RUN}`, `오픈테스트학교${RUN}`]
    )).rows[0].id;
    await addUser('sys', 'admin', null);
    await addUser('adminA', 'school_admin', schoolA);
    await addUser('adminA2', 'school_admin', schoolA);
    await addUser('teacherA', 'teacher', schoolA);
    await addUser('gradA', 'graduate', schoolA);
    await addUser('gradB', 'graduate', schoolB);
    await addUser('company', 'company', null);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await query(`UPDATE users SET is_active = false WHERE name LIKE '오픈%' AND id = ANY($1::int[])`,
      [Object.values(users).map((u) => u.id)]);
    await query(`UPDATE users SET is_active = false WHERE name = $1`, [`동시가입${RUN}`]);
    await query(`UPDATE schools SET status = 'inactive' WHERE id = $1`, [schoolB]);
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test('school admin resets a same-school member; only the temporary password works', async () => {
    const r = await reset('adminA', 'gradA');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const temp = r.data.temporary_password;
    assert.match(temp, /^[a-z2-9]{10}$/);
    assert.equal((await loginAs(users.gradA.email)).status, 401);
    const login = await loginAs(users.gradA.email, temp);
    assert.equal(login.status, 200);

    const audit = await query(
      `SELECT actor_id, payload FROM audit_logs WHERE action = 'user.reset_password' AND resource = $1`,
      [`users:${users.gradA.id}`]
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(Number(audit.rows[0].actor_id), Number(users.adminA.id));
    assert.ok(!JSON.stringify(audit.rows[0]).includes(temp), 'password must not be logged');

    const changed = await jsonRequest('POST', '/api/auth/change-password', {
      token: login.data.token, body: { currentPassword: temp, newPassword: PASSWORD },
    });
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
    assert.equal((await loginAs(users.gradA.email)).status, 200);
  });

  test('reset is refused outside the allowed scope and leaves the password unchanged', async () => {
    for (const [actor, target, status] of [
      ['adminA', 'gradB', 403],
      ['adminA', 'company', 403],
      ['adminA', 'adminA2', 403],
      ['adminA', 'sys', 403],
      ['teacherA', 'gradA', 403],
      ['gradA', 'teacherA', 403],
      ['adminA', 'adminA', 400],
    ]) {
      const r = await reset(actor, target);
      assert.equal(r.status, status, `${actor} -> ${target}: ${JSON.stringify(r.data)}`);
      assert.equal(r.data.temporary_password, undefined);
      assert.equal((await loginAs(users[target].email)).status, 200, `${target} password changed`);
    }
    const anon = await jsonRequest('POST', `/api/users/${users.gradA.id}/reset-password`);
    assert.equal(anon.status, 401);
  });

  test('system admin can reset companies and school admins', async () => {
    for (const target of ['company', 'adminA2']) {
      const r = await reset('sys', target);
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal((await loginAs(users[target].email, r.data.temporary_password)).status, 200);
    }
  });

  test('simultaneous signups with one email give a single 201 and 409 for the rest', async () => {
    const body = {
      email: mail('dup'), password: PASSWORD, name: `동시가입${RUN}`, user_type: 'student',
      school_id: schoolA, graduation_year: 2027,
    };
    const rs = await Promise.all(
      Array.from({ length: 6 }, () => jsonRequest('POST', '/api/auth/register', { body }))
    );
    assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409, 409, 409, 409, 409]);
    assert.ok(rs.filter((r) => r.status === 409).every((r) => r.data.code === 'CONFLICT'));
  });

  test('paging through members with identical created_at has no gaps or repeats', async () => {
    const hash = await bcrypt.hash(PASSWORD, 4);
    await query(
      `INSERT INTO users (email, password_hash, name, user_type, school_id, is_active, created_at)
       SELECT 'qa.l1228.${RUN}.p' || g || '@jjob.test', $1, '오픈쪽' || g, 'graduate', $2, true, TIMESTAMP '2026-01-01'
       FROM generate_series(1, 25) g`,
      [hash, schoolB]
    );
    const ids = [];
    const t = await token('sys');
    for (let page = 1; page <= 4; page += 1) {
      const r = await jsonRequest('GET',
        `/api/users?user_type=graduate&search=${encodeURIComponent('오픈쪽')}&limit=7&page=${page}`, { token: t });
      ids.push(...r.data.users.map((u) => u.id));
    }
    await query(`DELETE FROM users WHERE name LIKE '오픈쪽%'`);
    assert.equal(ids.length, 25);
    assert.equal(new Set(ids).size, 25);
  });
});
