'use strict';

/**
 * 2026-12-07 교사 요청: 동의 2종(필수+올케어) · 취업상담카드 PDF/DOCX
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'consent-card-20261207-secret';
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
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

async function binaryRequest(method, pathName, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json', Accept: body?.kind ? 'application/pdf' : '*/*' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (method === 'POST' && body?.kind === 'employment_card' && pathName.includes('docx')) {
    headers.Accept = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  const res = await fetch(`${baseUrl}${pathName}${pathName.includes('?') ? '&' : '?'}download=1`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, buf, headers: res.headers };
}

describe('Consent allcare + employment card (2026-12-07)', { timeout: 120000 }, () => {
  let school;
  const ids = {};
  const tokens = {};
  const createdUserIds = [];

  before(async () => {
    await applyPendingMigrations();
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const schools = await query(`SELECT id, name FROM schools WHERE status = 'active' ORDER BY id LIMIT 1`);
    assert.ok(schools.rows.length, 'need school');
    school = schools.rows[0];
    const hash = await bcrypt.hash(PASSWORD, 10);

    async function createUser(key, userType, extra = {}) {
      const email = `card.${key}.${stamp}@jjob.test`;
      const u = await query(
        `INSERT INTO users (email, password_hash, name, user_type, school_id, phone, is_active, is_counselor, major, graduation_year)
         VALUES ($1,$2,$3,$4,$5,$6,true,$7,$8,$9) RETURNING id`,
        [email, hash, `CARD_${key}`, userType, school.id, '010-1207-0000', Boolean(extra.is_counselor), extra.major || '전자', extra.graduation_year || 2024]
      );
      createdUserIds.push(u.rows[0].id);
      ids[key] = u.rows[0].id;
      const roleCode = userType === 'admin' ? 'system_admin' : userType;
      const role = await query('SELECT id FROM roles WHERE code = $1', [roleCode]);
      if (role.rows.length) {
        await query(
          `INSERT INTO user_roles (user_id, role_id, school_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
          [u.rows[0].id, role.rows[0].id, school.id]
        );
      }
      const login = await jsonRequest('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
      assert.equal(login.status, 200, JSON.stringify(login.data));
      tokens[key] = login.data.token;
    }

    await createUser('teacher', 'teacher', { is_counselor: true });
    await createUser('admin', 'admin');
    await createUser('grad', 'graduate', { major: '기계', graduation_year: 2025 });
  });

  after(async () => {
    if (createdUserIds.length) {
      await query('DELETE FROM counseling_documents WHERE journal_id IN (SELECT id FROM counseling_journals WHERE teacher_id = ANY($1) OR student_id = ANY($1))', [createdUserIds]).catch(() => {});
      await query('DELETE FROM counseling_journals WHERE teacher_id = ANY($1) OR student_id = ANY($1)', [createdUserIds]).catch(() => {});
      await query('DELETE FROM user_roles WHERE user_id = ANY($1)', [createdUserIds]).catch(() => {});
      await query('DELETE FROM users WHERE id = ANY($1)', [createdUserIds]).catch(() => {});
    }
    if (server) await new Promise((r) => server.close(r));
  });

  test('register graduate with allcare opt-in stores both packages', async () => {
    const email = `card.allcare.${stamp}@jjob.test`;
    const { status, data } = await jsonRequest('POST', '/api/auth/register', {
      body: {
        email,
        password: PASSWORD,
        name: '올케어졸업',
        user_type: 'graduate',
        school_id: school.id,
        phone: '01099998888',
        graduation_year: 2026,
        major: '전기',
        department_name: '전기과',
        privacy_consent: true,
        privacy_consent_items: {
          personal: true,
          unique_id: true,
          disadvantage: true,
          followup_confirmed: true,
          allcare: {
            opt_in: true,
            personal: true,
            unique_id: true,
            third_party: true,
            disadvantage: true,
          },
        },
        privacy_consent_name: '올케어졸업',
      },
    });
    assert.equal(status, 201, JSON.stringify(data));
    createdUserIds.push(data.user.id);
    const row = await query('SELECT privacy_consent_items, privacy_consent_version FROM users WHERE id = $1', [data.user.id]);
    assert.equal(row.rows[0].privacy_consent_version, 'kosaf-2026-v2');
    assert.equal(row.rows[0].privacy_consent_items.allcare.opt_in, true);
    assert.equal(row.rows[0].privacy_consent_items.allcare.third_party, true);
  });

  test('register graduate allcare incomplete → 400', async () => {
    const { status } = await jsonRequest('POST', '/api/auth/register', {
      body: {
        email: `card.badallcare.${stamp}@jjob.test`,
        password: PASSWORD,
        name: '불완전올케어',
        user_type: 'graduate',
        school_id: school.id,
        phone: '01011112222',
        graduation_year: 2026,
        major: '전기',
        department_name: '전기과',
        privacy_consent: true,
        privacy_consent_items: {
          personal: true,
          unique_id: true,
          disadvantage: true,
          followup_confirmed: true,
          allcare: { opt_in: true, personal: true, unique_id: false, third_party: true, disadvantage: true },
        },
      },
    });
    assert.equal(status, 400);
  });

  test('employment_card PDF/DOCX with editable autofill overrides', async () => {
    const journal = await query(
      `INSERT INTO counseling_journals
         (teacher_id, teacher_name, student_id, student_name, title, content, type, counseling_date, school_id, is_private)
       VALUES ($1,'CARD_teacher',$2,'자동이름','취업상담','내용','취업상담', CURRENT_DATE, $3, true)
       RETURNING id`,
      [ids.teacher, ids.grad, school.id]
    );
    const jid = journal.rows[0].id;

    const prefill = await jsonRequest('GET', `/api/counseling-journals/${jid}/card-prefill`, { token: tokens.teacher });
    assert.equal(prefill.status, 200, JSON.stringify(prefill.data));
    assert.equal(prefill.data.card.student_name, 'CARD_grad');
    assert.ok(prefill.data.card.phone);
    assert.ok(prefill.data.card.graduation_year);

    const pdf = await binaryRequest('POST', `/api/counseling-journals/${jid}/pdf`, {
      token: tokens.teacher,
      body: {
        kind: 'employment_card',
        card: {
          student_name: '수정된이름',
          school_name: '수정학교',
          methods: ['face', 'phone'],
          types: ['new'],
          status: ['unemployed'],
          request_content: '희망 직무 상담',
          summary: '종합 의견 테스트',
        },
      },
    });
    assert.ok([200, 201].includes(pdf.status), `pdf status ${pdf.status}: ${pdf.buf.slice(0, 40)}`);
    assert.equal(pdf.buf.slice(0, 4).toString(), '%PDF');

    const docx = await binaryRequest('POST', `/api/counseling-journals/${jid}/docx`, {
      token: tokens.teacher,
      body: { kind: 'employment_card', card: { student_name: '수정된이름' } },
    });
    assert.ok([200, 201].includes(docx.status), `docx status ${docx.status}`);
    assert.equal(docx.buf.slice(0, 2).toString(), 'PK');

    const saved = await query('SELECT card_payload FROM counseling_journals WHERE id = $1', [jid]);
    assert.equal(saved.rows[0].card_payload.student_name, '수정된이름');
  });

  test('admin privacy-consent shows allcare package', async () => {
    await query(
      `UPDATE users SET
         privacy_consent_at = CURRENT_TIMESTAMP,
         privacy_consent_version = 'kosaf-2026-v2',
         privacy_consent_items = $1::jsonb,
         privacy_consent_name = name
       WHERE id = $2`,
      [JSON.stringify({
        personal: true, unique_id: true, disadvantage: true, followup_confirmed: true,
        allcare: { opt_in: true, personal: true, unique_id: true, third_party: true, disadvantage: true },
      }), ids.grad]
    );
    const { status, data } = await jsonRequest('GET', `/api/users/${ids.grad}/privacy-consent`, { token: tokens.admin });
    assert.equal(status, 200, JSON.stringify(data));
    assert.equal(data.user.privacy_consent_items.allcare.opt_in, true);
  });
});
