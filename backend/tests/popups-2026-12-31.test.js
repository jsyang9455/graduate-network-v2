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

const fs = require('fs');
const os = require('os');
const path = require('path');
const { getStorage, resetStorageForTests } = require('../modules/storage');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const created = [];
let storageDir;

async function formRequest(method, url, token, fields, file) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (file) form.append('image', new Blob([file.data], { type: file.type || 'image/png' }), file.name || '안내.png');
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, data: await res.json() };
}

async function create(token, fields, file) {
  const res = await formRequest('POST', '/api/popups', token, fields, file);
  assert.equal(res.status, 201, JSON.stringify(res.data));
  created.push(res.data.popup.id);
  return res.data.popup;
}

async function visibleIds(token) {
  const res = await jsonRequest('GET', '/api/popups', { token });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return res.data.popups.map((p) => p.id);
}

async function imageStatus(id, token) {
  const res = await fetch(`${baseUrl}/api/popups/${id}/image`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  await res.arrayBuffer();
  return res.status;
}

async function imageKey(id) {
  return (await query('SELECT image_key FROM popups WHERE id = $1', [id])).rows[0]?.image_key || null;
}

describe('REQ-IAM-009 / REQ-PLT-002/003/004 popup notices', { timeout: 120000 }, () => {
  before(async () => {
    storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'popup-test-'));
    process.env.STORAGE_LOCAL_DIR = storageDir;
    resetStorageForTests();
    await applyPendingMigrations();
    schoolA = (await query(`SELECT * FROM schools WHERE name = '전주공업고등학교' LIMIT 1`)).rows[0];
    await query(
      `INSERT INTO schools (code, name, region, status)
       VALUES ('Q30B', '상담검증고등학교', '전북', 'active')
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name`
    );
    schoolB = (await query(`SELECT * FROM schools WHERE code = 'Q30B'`)).rows[0];
    const defs = {
      sys: ['qa.1231.sys@jjob.test', 'admin', schoolA.id],
      adminA: ['qa.1231.admin.a@jjob.test', 'school_admin', schoolA.id],
      adminB: ['qa.1231.admin.b@jjob.test', 'school_admin', schoolB.id],
      studentA: ['qa.1231.student.a@jjob.test', 'student', schoolA.id],
      studentB: ['qa.1231.student.b@jjob.test', 'student', schoolB.id],
      teacher: ['qa.1231.teacher@jjob.test', 'teacher', schoolA.id],
    };
    server = app.listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    for (const [key, [email, user_type, school_id]] of Object.entries(defs)) {
      accounts[key] = await upsertUser({ email, name: `팝업검증${key}`, user_type, school_id });
      tokens[key] = await login(email);
    }
  });

  after(async () => {
    if (created.length) await query('DELETE FROM popups WHERE id = ANY($1::int[])', [created]);
    if (server) await new Promise((resolve) => server.close(resolve));
    fs.rmSync(storageDir, { recursive: true, force: true });
    await pool.end();
  });

  test('system admin creates, edits, and deletes a public popup with text, image, and link', async () => {
    const popup = await create(tokens.sys, {
      title: '채용박람회 안내', body: '첫 줄\n둘째 줄', link_url: 'https://example.com/fair', link_label: '신청하기', sort_order: '0',
    }, { data: PNG });
    assert.equal(popup.school_id, null);
    assert.equal(popup.has_image, true);
    assert.equal(popup.image_name, '안내.png');
    assert.equal(popup.status, 'live');
    assert.ok((await visibleIds()).includes(popup.id));
    assert.equal(await imageStatus(popup.id), 200);
    const firstKey = await imageKey(popup.id);

    const kept = await formRequest('PUT', `/api/popups/${popup.id}`, tokens.sys, { title: '수정된 안내', link_url: 'jobs.html' });
    assert.equal(kept.status, 200, JSON.stringify(kept.data));
    assert.equal(kept.data.popup.title, '수정된 안내');
    assert.equal(kept.data.popup.link_url, 'jobs.html');
    assert.equal(await imageKey(popup.id), firstKey);

    const replaced = await formRequest('PUT', `/api/popups/${popup.id}`, tokens.sys, { title: '수정된 안내' }, { data: PNG });
    assert.equal(replaced.status, 200);
    await assert.rejects(getStorage().get(firstKey));
    const secondKey = await imageKey(popup.id);

    const cleared = await formRequest('PUT', `/api/popups/${popup.id}`, tokens.sys, {
      title: '수정된 안내', body: '글만', remove_image: 'true',
    });
    assert.equal(cleared.data.popup.has_image, false);
    await assert.rejects(getStorage().get(secondKey));

    await formRequest('PUT', `/api/popups/${popup.id}`, tokens.sys, { title: '삭제 전' }, { data: PNG });
    const lastKey = await imageKey(popup.id);
    const removed = await jsonRequest('DELETE', `/api/popups/${popup.id}`, { token: tokens.sys });
    assert.equal(removed.status, 200);
    await assert.rejects(getStorage().get(lastKey));
    assert.equal((await visibleIds()).includes(popup.id), false);
  });

  test('hidden and out-of-period popups are not shown', async () => {
    const hidden = await create(tokens.sys, { title: '숨김', is_active: 'false' }, { data: PNG });
    const future = await create(tokens.sys, { title: '예정', body: '내용', start_date: '2099-01-01' });
    const ended = await create(tokens.sys, { title: '종료', body: '내용', start_date: '2020-01-01', end_date: '2020-01-31' });
    assert.deepEqual([hidden.status, future.status, ended.status], ['hidden', 'scheduled', 'ended']);
    assert.equal(ended.end_date, '2020-01-31');
    const ids = await visibleIds(tokens.sys);
    for (const p of [hidden, future, ended]) assert.equal(ids.includes(p.id), false);
    assert.equal(await imageStatus(hidden.id), 404);
    assert.equal(await imageStatus(hidden.id, tokens.sys), 200);
  });

  test('school popups stay inside their school', async () => {
    const own = await create(tokens.adminA, { title: 'A학교 안내', school_id: String(schoolB.id) }, { data: PNG });
    assert.equal(own.school_id, schoolA.id);
    const global = await create(tokens.sys, { title: '전체 안내', body: '내용' });

    assert.ok((await visibleIds(tokens.studentA)).includes(own.id));
    assert.equal((await visibleIds(tokens.studentB)).includes(own.id), false);
    assert.equal((await visibleIds()).includes(own.id), false);
    assert.equal(await imageStatus(own.id, tokens.studentA), 200);
    assert.equal(await imageStatus(own.id, tokens.studentB), 404);
    assert.equal(await imageStatus(own.id), 404);

    const listB = await jsonRequest('GET', '/api/popups/manage', { token: tokens.adminB });
    assert.equal(listB.status, 200);
    assert.ok(listB.data.popups.every((p) => p.school_id === schoolB.id));
    for (const [token, id] of [[tokens.adminB, own.id], [tokens.adminA, global.id]]) {
      const put = await formRequest('PUT', `/api/popups/${id}`, token, { title: '침범', body: 'x' });
      assert.equal(put.status, 403);
      assert.equal((await jsonRequest('DELETE', `/api/popups/${id}`, { token })).status, 403);
    }
  });

  test('non-admins cannot manage popups', async () => {
    assert.equal((await jsonRequest('GET', '/api/popups/manage')).status, 401);
    for (const token of [tokens.studentA, tokens.teacher]) {
      assert.equal((await jsonRequest('GET', '/api/popups/manage', { token })).status, 403);
      assert.equal((await formRequest('POST', '/api/popups', token, { title: 'x', body: 'x' })).status, 403);
    }
  });

  test('invalid input is rejected', async () => {
    const bad = [
      { body: '제목 없음' },
      { title: '내용 없음' },
      { title: 'x', body: 'x', link_url: 'javascript:alert(1)' },
      { title: 'x', body: 'x', link_url: '//evil.example' },
      { title: 'x', body: 'x', link_url: '/\\evil.example' },
      { title: 'x', body: 'x', start_date: '2026-02-30' },
      { title: 'x', body: 'x', start_date: '2026-05-02', end_date: '2026-05-01' },
      { title: 'x', body: 'x', school_id: '999999999' },
    ];
    for (const fields of bad) {
      const res = await formRequest('POST', '/api/popups', tokens.sys, fields);
      assert.equal(res.status, 400, JSON.stringify(fields));
    }
    const svg = await formRequest('POST', '/api/popups', tokens.sys, { title: 'x' },
      { data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), type: 'image/png' });
    assert.equal(svg.status, 400);
    const big = await formRequest('POST', '/api/popups', tokens.sys, { title: 'x' },
      { data: Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]) });
    assert.equal(big.status, 413);
    assert.equal((await jsonRequest('DELETE', '/api/popups/abc', { token: tokens.sys })).status, 404);
  });
});
