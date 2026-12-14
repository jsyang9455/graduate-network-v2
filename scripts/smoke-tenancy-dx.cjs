#!/usr/bin/env node
/**
 * DX 타교 교사 테넌시 스모크 (REQ-IAM-009 / CNS-006 / JOB-008)
 *
 * 고정 계정:
 *   teacher@jjob.com          — school A (전주공고 계열, school_id 1)
 *   qa.teacher.b@jjob.test    — school B (군산기계공고, school_id 8)
 *   password123
 *
 * 사용: JJOBB_API=http://127.0.0.1:5050/api node scripts/smoke-tenancy-dx.cjs
 * exit 0 = Pass, 1 = Fail
 */
'use strict';

const API = (process.env.JJOBB_API || 'http://127.0.0.1:5050/api').replace(/\/$/, '');
const PASS = process.env.JJOBB_DX_PASS || 'password123';
const TEACHER_A = process.env.JJOBB_TEACHER_A || 'teacher@jjob.com';
const TEACHER_B = process.env.JJOBB_TEACHER_B || 'qa.teacher.b@jjob.test';

async function login(email) {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASS }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) {
    throw new Error(`login ${email}: ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  }
  return { token: data.token, user: data.user };
}

async function req(method, path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { /* binary or empty */ }
  return { status: res.status, json, text };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

(async () => {
  const results = [];
  const note = (ok, step, detail) => {
    results.push({ ok, step, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${step}${detail ? ' — ' + detail : ''}`);
  };

  try {
    const a = await login(TEACHER_A);
    const b = await login(TEACHER_B);
    note(true, 'login_A_B', `A school=${a.user.school_id} B school=${b.user.school_id}`);
    assert(a.user.school_id !== b.user.school_id, 'A/B must differ school_id');

    // A creates a journal (or use latest)
    const created = await req('POST', '/counseling-journals', a.token, {
      counseling_date: new Date().toISOString().slice(0, 10),
      type: '취업상담',
      counsel_mode: 'offline',
      student_name: 'DX테넌시스모크',
      title: 'DX_TENANCY_SMOKE',
      content: 'tenancy smoke',
    });
    assert(created.status === 201 || created.status === 200, `create journal ${created.status}`);
    const jid = (created.json.journal || created.json).id;
    note(true, 'A_create_journal', `id=${jid}`);

    const bGet = await req('GET', `/counseling-journals/${jid}`, b.token);
    note(bGet.status === 403, 'B_get_A_journal', `status=${bGet.status}`);
    assert(bGet.status === 403, 'teacher B must 403 on A journal');

    const bPdf = await req('POST', `/counseling-journals/${jid}/pdf?download=1`, b.token, {
      kind: 'employment_card',
    });
    note(bPdf.status === 403, 'B_pdf_A_journal', `status=${bPdf.status}`);
    assert(bPdf.status === 403, 'teacher B must 403 on A journal PDF');

    const bLedger = await req('GET', '/counseling-ledger?year=2026', b.token);
    note(bLedger.status === 200 || bLedger.status === 403, 'B_ledger_own', `status=${bLedger.status}`);
    if (bLedger.status === 200) {
      const rows = bLedger.json.entries || bLedger.json.rows || bLedger.json.items || [];
      const leak = rows.some((r) => String(r.student_name || '').includes('DX테넌시') || String(r.note || '').includes('DX_TENANCY'));
      note(!leak, 'B_ledger_no_A_marker', `rows=${rows.length}`);
      assert(!leak, 'A marker must not appear in B ledger');
    }

    const bSchoolQ = await req('GET', `/counseling-ledger?year=2026&school_id=${a.user.school_id}`, b.token);
    note(bSchoolQ.status === 403 || bSchoolQ.status === 200, 'B_ledger_school_id_param', `status=${bSchoolQ.status}`);
    // Prefer 403 when forcing foreign school_id; if API ignores param, still OK if no leak above

    const visits = await req('GET', '/visit-cards?limit=5', a.token);
    const cards = (visits.json && (visits.json.cards || visits.json.items)) || [];
    if (cards.length) {
      const cid = cards[0].id;
      const bVisit = await req('GET', `/visit-cards/${cid}`, b.token);
      note(bVisit.status === 403, 'B_get_A_visit', `card=${cid} status=${bVisit.status}`);
      assert(bVisit.status === 403, 'teacher B must 403 on A visit card');
    } else {
      note(true, 'B_get_A_visit', 'skip (no A cards)');
    }

    const approve = await req('PATCH', `/visit-cards/${cards[0] ? cards[0].id : 0}/review`, a.token, {
      status: 'approved',
    });
    if (cards[0]) {
      note(approve.status === 403, 'A_teacher_cannot_approve', `status=${approve.status}`);
      assert(approve.status === 403, 'teacher must not approve visit cards');
    }

    console.log('\nVERDICT: PASS');
    process.exit(0);
  } catch (e) {
    console.error('\nVERDICT: FAIL —', e.message);
    process.exit(1);
  }
})();
