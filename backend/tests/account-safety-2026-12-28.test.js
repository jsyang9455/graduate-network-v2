'use strict';

/**
 * 계정 보호 (2026-12-28)
 * - 탈퇴한 이메일로 재가입하면 새 계정 (REQ-IAM-006)
 * - 이름에 태그 문자 거부 (REQ-NFR-002)
 * - 관리자 이메일 수정 시 암호화·조회키 동기화 (REQ-NFR-003)
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'safety1228-test-secret';
process.env.JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';
process.env.PII_ENCRYPTION_KEY = process.env.PII_ENCRYPTION_KEY || 'local-dev-pii-key-change-me';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { query, queryRaw } = require('../config/database');
const { applyPendingMigrations } = require('../scripts/apply-migrations');
const { encryptExistingPii } = require('../scripts/pii-backfill');
const app = require('../server');

const PASSWORD = 'password123';
const NEW_PASSWORD = 'newpassword456';
const RUN = Date.now();
const mail = (name) => `qa.s1228.${RUN}.${name}@jjob.test`;
let server;
let baseUrl;
let schoolId;
let adminToken;

async function call(method, pathName, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${pathName}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const login = (email, password = PASSWORD) => call('POST', '/api/auth/login', { body: { email, password } });
const register = (key, extra = {}) => call('POST', '/api/auth/register', {
  body: {
    email: mail(key), password: PASSWORD, name: `안전${key}`, user_type: 'student',
    school_id: schoolId, graduation_year: 2027, ...extra,
  },
});

describe('account safety 2026-12-28', { timeout: 120000 }, () => {
  before(async () => {
    await applyPendingMigrations();
    schoolId = (await query(`SELECT id FROM schools WHERE code = 'JJTH'`)).rows[0].id;
    await query(
      `INSERT INTO users (email, password_hash, name, user_type, is_active) VALUES ($1, $2, '안전관리', 'admin', true)`,
      [mail('sys'), await bcrypt.hash(PASSWORD, 10)]
    );
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    adminToken = (await login(mail('sys'))).data.token;
    assert.ok(adminToken);
  });

  after(async () => {
    await query(`UPDATE users SET is_active = false WHERE name LIKE '안전%'`);
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test('re-registering a withdrawn email creates a new account without the old data', async () => {
    const old = await register('re');
    assert.equal(old.status, 201, JSON.stringify(old.data));
    const oldId = old.data.user.id;
    const resume = await call('POST', '/api/resumes', { token: old.data.token, body: { title: '옛 이력서' } });
    assert.equal(resume.status, 201, JSON.stringify(resume.data));
    assert.equal((await call('POST', '/api/users/withdraw', { token: old.data.token, body: {} })).status, 200);

    const again = await register('re', { password: NEW_PASSWORD, name: '안전다른사람' });
    assert.equal(again.status, 201, JSON.stringify(again.data));
    assert.notEqual(again.data.user.id, oldId);
    assert.equal(again.data.user.email, mail('re'));
    assert.equal((await call('GET', '/api/resumes', { token: again.data.token })).data.resumes.length, 0);
    assert.equal((await call('GET', `/api/resumes/${resume.data.resume.id}`, { token: again.data.token })).status, 403);

    assert.equal((await login(mail('re'))).status, 401, 'old password must not work');
    assert.equal((await login(mail('re'), NEW_PASSWORD)).data.user.id, again.data.user.id);

    const kept = (await query('SELECT name, is_active FROM users WHERE id = $1', [oldId])).rows[0];
    assert.deepEqual({ ...kept }, { name: '안전re', is_active: false });
    const restore = await call('PATCH', `/api/users/${oldId}/restore`, { token: adminToken });
    assert.equal(restore.status, 409, JSON.stringify(restore.data));

    // 재기동 시 실행되는 PII 백필이 유니크 충돌 없이 끝나야 한다
    await encryptExistingPii();
    assert.equal((await login(mail('re'), NEW_PASSWORD)).status, 200);
  });

  test('a withdrawn account that was not reused can still be restored', async () => {
    const u = await register('back');
    await call('POST', '/api/users/withdraw', { token: u.data.token, body: {} });
    assert.equal((await call('PATCH', `/api/users/${u.data.user.id}/restore`, { token: adminToken })).status, 200);
    assert.equal((await login(mail('back'))).status, 200);
  });

  test('simultaneous re-registration gives one account', async () => {
    const u = await register('race');
    await call('POST', '/api/users/withdraw', { token: u.data.token, body: {} });
    const rs = await Promise.all(Array.from({ length: 5 }, () => register('race')));
    assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409, 409, 409, 409]);
  });

  test('names containing markup are refused on signup, profile and admin edit', async () => {
    const bad = '<img src=x onerror=alert(1)>';
    assert.equal((await register('bad', { name: bad })).status, 400);
    assert.equal((await register('badco', {
      user_type: 'company', name: '안전담당', company_name: bad, biz_no: '1234567891',
    })).status, 400);
    const u = await register('ok');
    assert.equal((await call('PUT', '/api/users/profile', { token: u.data.token, body: { name: bad } })).status, 400);
    assert.equal((await call('PUT', `/api/users/${u.data.user.id}`, { token: adminToken, body: { name: bad } })).status, 400);
  });

  test('admin email edit keeps encryption and lookup in step', async () => {
    const a = await register('edita');
    await register('editb');
    const id = a.data.user.id;
    const put = (body) => call('PUT', `/api/users/${id}`, { token: adminToken, body });
    assert.equal((await put({ email: mail('editb') })).status, 409);
    assert.equal((await put({ email: 'not-an-email' })).status, 400);
    const r = await put({ email: mail('editc'), phone: '010-1234-5678' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.user.email, mail('editc'));
    const raw = (await queryRaw('SELECT email, phone FROM users WHERE id = $1', [id])).rows[0];
    assert.match(raw.email, /^enc:v1:/);
    assert.match(raw.phone, /^enc:v1:/);
    assert.equal((await login(mail('edita'))).status, 401);
    assert.equal((await login(mail('editc'))).status, 200);
    assert.equal((await put({ name: '안전수정' })).status, 200);
    assert.equal((await login(mail('editc'))).status, 200);
  });
});
