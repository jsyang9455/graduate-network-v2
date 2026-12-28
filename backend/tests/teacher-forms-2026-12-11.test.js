'use strict';

/**
 * 2026-12-11 교사 양식 (docs/qa/teacher-forms-work-order-2026-12-11.md)
 *  REQ-DOC-001 form-sheet 공통 PDF / REQ-CNS-007 사진≤4 / REQ-CNS-008 counsel_mode
 *  REQ-CNS-009 양식 템플릿 / REQ-CNS-010 상담 대장 / REQ-JOB-008 기업체방문조사카드
 *  학교 2곳 픽스처(타교 403).
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'teacher-forms-20261211-secret';
process.env.JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';
process.env.DISABLE_CRON = '1';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const bcrypt = require('bcrypt');
const { query } = require('../config/database');
const { applyPendingMigrations } = require('../scripts/apply-migrations');
const app = require('../server');
const { renderEmploymentCardPdf } = require('../modules/documents/employment-card');
const { renderLedgerPdf } = require('../modules/documents/ledger');
const { renderVisitCardPdf } = require('../modules/documents/visit-card');
const { loadTemplate } = require('../modules/documents/form-template');

let server;
let baseUrl;
const stamp = Date.now();
const PASSWORD = 'password123';
const RANGE_FROM = '2031-05-01';
const RANGE_TO = '2031-05-31';

const ids = {};
const tokens = {};
const createdUserIds = [];
const createdSchoolIds = [];
let schoolA;
let schoolB;

// ── helpers ──────────────────────────────────────────────────
async function jsonRequest(method, pathName, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${pathName}`, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { status: res.status, data };
}

/** application/pdf 바이너리 응답 (download=1) */
async function pdfRequest(method, pathName, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/pdf' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${pathName}${pathName.includes('?') ? '&' : '?'}download=1`, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  if (res.headers.get('content-type')?.includes('json')) {
    try { json = JSON.parse(buf.toString('utf8')); } catch { /* ignore */ }
  }
  return { status: res.status, buf, json };
}

function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n += 1) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** 8x8 RGB(알파 없음) PNG — SMask 가 생기지 않아 Image XObject 수 = 사진 수 */
function makePng(r, g, b) {
  const w = 8;
  const h = 8;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x += 1) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function uploadPhoto(token, color) {
  const form = new FormData();
  form.append('kind', 'attachment');
  form.append('file', new Blob([makePng(...color)], { type: 'image/png' }), `photo-${color.join('-')}.png`);
  const res = await fetch(`${baseUrl}/api/files`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const data = await res.json();
  assert.equal(res.status, 201, JSON.stringify(data));
  return data.file.id;
}

function countImages(buf) {
  return (buf.toString('latin1').match(/\/Subtype \/Image/g) || []).length;
}
function countPages(buf) {
  return (buf.toString('latin1').match(/\/Type \/Page(?!s)/g) || []).length;
}
function inflatedStreams(buf) {
  const s = buf.toString('latin1');
  const out = [];
  const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = re.exec(s))) {
    try { out.push(zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1')); } catch { /* not flate */ }
  }
  return out;
}
/** 연한 파랑 헤더 #DCE9F7 채움 연산자 (0.8627 0.9137 0.9686 sc) */
function hasHeadFill(buf) {
  return inflatedStreams(buf).some((s) => /0\.86\d* 0\.91\d* 0\.96\d* sc/.test(s));
}

let pypdfAvailable;
/** pypdf 로 텍스트 추출(없으면 null → 해당 단언 생략) */
function pdfText(buf) {
  if (pypdfAvailable === false) return null;
  const script = 'import sys,io\nfrom pypdf import PdfReader\nr=PdfReader(io.BytesIO(sys.stdin.buffer.read()))\nprint("\\n".join(p.extract_text() or "" for p in r.pages))';
  const r = spawnSync('python3', ['-c', script], { input: buf, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  if (r.status !== 0) { pypdfAvailable = false; return null; }
  pypdfAvailable = true;
  return r.stdout;
}

async function createUser(key, userType, schoolId, extra = {}) {
  const email = `tf.${key.toLowerCase()}.${stamp}@jjob.test`;
  const hash = await bcrypt.hash(PASSWORD, 10);
  const u = await query(
    `INSERT INTO users (email, password_hash, name, user_type, school_id, phone, is_active, major, graduation_year, school_name)
     VALUES ($1,$2,$3,$4,$5,'010-1211-0000',true,$6,$7,$8) RETURNING id`,
    [email, hash, extra.name || `TF_${key}`, userType, schoolId, extra.major || null, extra.graduation_year || null, extra.school_name || null]
  );
  createdUserIds.push(u.rows[0].id);
  ids[key] = u.rows[0].id;
  if (userType === 'company') {
    await query(
      `INSERT INTO company_profiles (user_id, company_name, approval_status, approved_at)
       VALUES ($1, $2, 'approved', CURRENT_TIMESTAMP)`,
      [u.rows[0].id, `TF회사_${key}`]
    );
  }
  const login = await jsonRequest('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
  assert.equal(login.status, 200, `${key}: ${JSON.stringify(login.data)}`);
  tokens[key] = login.data.token;
}

async function insertJournal({ teacher, student = null, studentName, date, mode = null, schoolId, type = '취업상담' }) {
  const r = await query(
    `INSERT INTO counseling_journals
       (teacher_id, teacher_name, student_id, student_name, counseling_date, type, title, content, school_id, counsel_mode)
     VALUES ($1,'TF_teacher',$2,$3,$4,$5,'제목','내용',$6,$7) RETURNING id`,
    [teacher, student, studentName, date, type, schoolId, mode]
  );
  return r.rows[0].id;
}

const CARD = {
  methods: ['phone'], types: ['new'], status: ['unemployed'],
  request_content: '희망 직무 상담', summary: '종합 의견 테스트',
};

describe('Teacher forms 2026-12-11', { timeout: 240000 }, () => {
  before(async () => {
    await applyPendingMigrations();
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const a = await query(`INSERT INTO schools (name, status) VALUES ($1, 'active') RETURNING id, name`, [`TF학교A-${stamp}`]);
    const b = await query(`INSERT INTO schools (name, status) VALUES ($1, 'active') RETURNING id, name`, [`TF학교B-${stamp}`]);
    schoolA = a.rows[0];
    schoolB = b.rows[0];
    createdSchoolIds.push(schoolA.id, schoolB.id);

    await createUser('teacherA', 'teacher', schoolA.id, { name: 'TF_teacherA' });
    await createUser('teacherA2', 'teacher', schoolA.id, { name: 'TF_teacherA2' });
    await createUser('adminA', 'school_admin', schoolA.id);
    await createUser('teacherB', 'teacher', schoolB.id);
    await createUser('adminB', 'school_admin', schoolB.id);
    await createUser('sys', 'admin', null);
    await createUser('gradA', 'graduate', schoolA.id, { name: 'TF졸업생', major: '전자', graduation_year: 2025 });
    await createUser('coA', 'company', schoolA.id);
    await createUser('coGlobal', 'company', null);
  });

  after(async () => {
    const u = createdUserIds;
    const s = createdSchoolIds;
    const swallow = () => {};
    await query('DELETE FROM company_visit_cards WHERE school_id = ANY($1) OR created_by = ANY($2)', [s, u]).catch(swallow);
    await query('DELETE FROM counseling_ledger_entries WHERE school_id = ANY($1)', [s]).catch(swallow);
    await query('DELETE FROM counseling_journals WHERE school_id = ANY($1) OR teacher_id = ANY($2)', [s, u]).catch(swallow);
    await query('DELETE FROM files WHERE school_id = ANY($1) OR owner_user_id = ANY($2)', [s, u]).catch(swallow);
    await query('DELETE FROM counseling_form_items WHERE school_id = ANY($1)', [s]).catch(swallow);
    await query('DELETE FROM counseling_form_sections WHERE school_id = ANY($1)', [s]).catch(swallow);
    await query('DELETE FROM notifications WHERE user_id = ANY($1)', [u]).catch(swallow);
    await query('DELETE FROM audit_logs WHERE actor_id = ANY($1) OR school_id = ANY($2)', [u, s]).catch(swallow);
    await query('DELETE FROM company_profiles WHERE user_id = ANY($1)', [u]).catch(swallow);
    await query('DELETE FROM user_roles WHERE user_id = ANY($1)', [u]).catch(swallow);
    await query('DELETE FROM users WHERE id = ANY($1)', [u]).catch(swallow);
    await query('DELETE FROM schools WHERE id = ANY($1)', [s]).catch(swallow);
    if (server) await new Promise((r) => server.close(r));
  });

  // ── REQ-DOC-001 form-sheet ─────────────────────────────────
  describe('form-sheet (REQ-DOC-001)', () => {
    test('card PDF: %PDF, 파랑 헤더 채움, 사진칸, counsel_mode 체크 렌더', async () => {
      const trace = [];
      const photos = [makePng(200, 0, 0), makePng(0, 200, 0), makePng(0, 0, 200), makePng(120, 120, 0)];
      const buf = await renderEmploymentCardPdf(
        { id: 1, counsel_mode: 'online', teacher_name: '교사', student_name: '학생', counseling_date: new Date() },
        { name: '학생', school_name: '시험학교' },
        { ...CARD },
        { photos, schoolName: '시험학교', trace }
      );
      assert.equal(buf.slice(0, 4).toString(), '%PDF');
      assert.ok(hasHeadFill(buf), '#DCE9F7 header fill missing');
      // 사진 4 + 헤더 로고 2(푸른등대·전주공고)
      assert.equal(countImages(buf), 6);
      const online = trace.find((t) => t.type === 'check' && t.label === '온라인' && !t.plain
        && trace.indexOf(t) > trace.findIndex((x) => x.type === 'head' && x.text === '온라인/오프라인'));
      assert.equal(online.checked, true);
      const offline = trace.filter((t) => t.type === 'check' && t.label === '오프라인');
      assert.ok(offline.length && offline.every((t) => t.checked === false));
      const filledSlots = trace.filter((t) => t.type === 'photo' && t.filled).length;
      assert.equal(filledSlots, 4);
    });

    test('방문조사카드/대장 모듈 PDF 시그니처', async () => {
      const v = await renderVisitCardPdf({ payload: { company_name: '시험기업', ins_health: true }, visit_date: '2026-12-11' }, { watermark: '미승인' });
      assert.equal(v.slice(0, 4).toString(), '%PDF');
      assert.equal(countPages(v), 1, 'form1 은 1쪽 양식');
      assert.equal(countImages(v), 2, '머리글 로고 2(푸른등대·전주공고)');
      assert.ok(hasHeadFill(v));
      const l = await renderLedgerPdf({ schoolName: '시험학교', periodLabel: '2026년', entries: [] });
      assert.equal(l.slice(0, 4).toString(), '%PDF');
      assert.equal(countPages(l), 1);
    });
  });

  // ── REQ-CNS-007/008 journal ────────────────────────────────
  describe('journal counsel_mode + photos (REQ-CNS-007/008)', () => {
    let jid;
    const photoIds = [];

    test('journal create/update counsel_mode, invalid → 400', async () => {
      const bad = await jsonRequest('POST', '/api/counseling-journals', {
        token: tokens.teacherA,
        body: { student_name: '홍길동', counseling_date: '2031-04-01', type: '취업상담', title: 't', content: 'c', counsel_mode: 'hybrid' },
      });
      assert.equal(bad.status, 400);
      assert.equal(bad.data.code, 'VALIDATION');

      const ok = await jsonRequest('POST', '/api/counseling-journals', {
        token: tokens.teacherA,
        body: {
          student_id: ids.gradA, student_name: '홍길동', counseling_date: '2031-04-01', type: '취업상담',
          title: 't', content: 'c', counsel_mode: 'online', card: { ...CARD, custom: {} },
        },
      });
      assert.equal(ok.status, 201, JSON.stringify(ok.data));
      assert.equal(ok.data.journal.counsel_mode, 'online');
      assert.deepEqual(ok.data.journal.photos, []);
      jid = ok.data.journal.id;

      const upd = await jsonRequest('PUT', `/api/counseling-journals/${jid}`, {
        token: tokens.teacherA, body: { counsel_mode: 'offline' },
      });
      assert.equal(upd.status, 200, JSON.stringify(upd.data));
      assert.equal(upd.data.journal.counsel_mode, 'offline');

      const badUpd = await jsonRequest('PUT', `/api/counseling-journals/${jid}`, {
        token: tokens.teacherA, body: { counsel_mode: 'x' },
      });
      assert.equal(badUpd.status, 400);
    });

    test('PUT photos: 4장 OK, 5장 → 400 PHOTO_LIMIT, 타교 파일 → 403', async () => {
      const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255]];
      for (const c of colors) photoIds.push(await uploadPhoto(tokens.teacherA, c));

      const five = await jsonRequest('PUT', `/api/counseling-journals/${jid}/photos`, {
        token: tokens.teacherA, body: { file_ids: photoIds },
      });
      assert.equal(five.status, 400);
      assert.equal(five.data.code, 'PHOTO_LIMIT');

      const four = await jsonRequest('PUT', `/api/counseling-journals/${jid}/photos`, {
        token: tokens.teacherA, body: { file_ids: photoIds.slice(0, 4) },
      });
      assert.equal(four.status, 200, JSON.stringify(four.data));
      assert.deepEqual(four.data.photos.map((p) => p.sort_order), [1, 2, 3, 4]);
      assert.deepEqual(four.data.photos.map((p) => p.file_id), photoIds.slice(0, 4));

      const foreign = await uploadPhoto(tokens.teacherB, [10, 10, 10]);
      const cross = await jsonRequest('PUT', `/api/counseling-journals/${jid}/photos`, {
        token: tokens.teacherA, body: { file_ids: [photoIds[0], foreign] },
      });
      assert.equal(cross.status, 403);
      // 실패 시 기존 사진 유지
      const get = await jsonRequest('GET', `/api/counseling-journals/${jid}`, { token: tokens.teacherA });
      assert.equal(get.data.photos.length, 4);

      const nonImage = await query(
        `INSERT INTO files (school_id, owner_user_id, bucket_key, mime, size, kind, original_name)
         VALUES ($1,$2,'x/none','application/pdf',1,'attachment','a.pdf') RETURNING id`,
        [schoolA.id, ids.teacherA]
      );
      const bad = await jsonRequest('PUT', `/api/counseling-journals/${jid}/photos`, {
        token: tokens.teacherA, body: { file_ids: [nonImage.rows[0].id] },
      });
      assert.equal(bad.status, 400);
    });

    test('다른 교사·타교는 사진/PDF 403, 담당 교사 PDF 는 사진 4장 포함 (employment_card/journal)', async () => {
      const denyPut = await jsonRequest('PUT', `/api/counseling-journals/${jid}/photos`, {
        token: tokens.teacherB, body: { file_ids: [] },
      });
      assert.equal(denyPut.status, 403);
      const denyPdf = await pdfRequest('POST', `/api/counseling-journals/${jid}/pdf`, {
        token: tokens.teacherB, body: { kind: 'employment_card' },
      });
      assert.equal(denyPdf.status, 403);
      const denyOther = await pdfRequest('POST', `/api/counseling-journals/${jid}/pdf`, {
        token: tokens.teacherA2, body: { kind: 'journal' },
      });
      assert.equal(denyOther.status, 403);

      const card = await pdfRequest('POST', `/api/counseling-journals/${jid}/pdf`, {
        token: tokens.teacherA, body: { kind: 'employment_card', counsel_mode: 'online', card: { student_name: '수정된이름' } },
      });
      assert.equal(card.status, 200);
      assert.equal(card.buf.slice(0, 4).toString(), '%PDF');
      assert.equal(countImages(card.buf), 6); // photos 4 + header logos 2
      assert.ok(hasHeadFill(card.buf));
      const t = pdfText(card.buf);
      if (t) {
        assert.ok(t.includes('상담 기본 정보'), 'section title');
        assert.ok(t.includes('수정된이름'));
      }

      const journalPdf = await pdfRequest('POST', `/api/counseling-journals/${jid}/pdf`, {
        token: tokens.teacherA, body: { kind: 'journal' },
      });
      assert.equal(journalPdf.status, 200);
      assert.equal(countImages(journalPdf.buf), 4);
      assert.ok(hasHeadFill(journalPdf.buf));

      const saved = await query('SELECT counsel_mode, card_payload FROM counseling_journals WHERE id = $1', [jid]);
      assert.equal(saved.rows[0].counsel_mode, 'online');
      assert.equal(saved.rows[0].card_payload.student_name, '수정된이름');
    });

    test('card-prefill 에 counsel_mode/photos 포함, 호환 photo_file_id 단일 지정', async () => {
      const pre = await jsonRequest('GET', `/api/counseling-journals/${jid}/card-prefill`, { token: tokens.teacherA });
      assert.equal(pre.status, 200);
      assert.equal(pre.data.journal.counsel_mode, 'online');
      assert.equal(pre.data.journal.photos.length, 4);

      const legacy = await pdfRequest('POST', `/api/counseling-journals/${jid}/pdf`, {
        token: tokens.teacherA, body: { kind: 'employment_card', photo_file_id: photoIds[0] },
      });
      assert.equal(legacy.status, 200);
      assert.equal(countImages(legacy.buf), 3); // photo 1 + header logos 2
      const list = await jsonRequest('PUT', `/api/counseling-journals/${jid}/photos`, {
        token: tokens.teacherA, body: { file_ids: [] },
      });
      assert.equal(list.status, 200);
      assert.deepEqual(list.data.photos, []);
    });
  });

  // ── REQ-CNS-010 ledger ─────────────────────────────────────
  describe('counseling ledger (REQ-CNS-010/008)', () => {
    before(async () => {
      for (let i = 0; i < 11; i += 1) {
        await insertJournal({
          teacher: ids.teacherA,
          student: i === 0 ? ids.gradA : null,
          studentName: i === 0 ? 'TF졸업생' : `방문${i}`,
          date: `2031-05-${String(i + 1).padStart(2, '0')}`,
          mode: i % 2 === 0 ? 'online' : 'offline',
          schoolId: schoolA.id,
          type: i === 3 ? '생활상담' : '취업상담',
        });
      }
      await insertJournal({ teacher: ids.teacherA2, studentName: '타교사일지', date: '2031-05-20', mode: 'offline', schoolId: schoolA.id });
      await insertJournal({ teacher: ids.teacherB, studentName: '타교일지', date: '2031-05-21', mode: 'online', schoolId: schoolB.id });
    });

    test('generate: 담당 교사 본인 일지만, 재호출 멱등', async () => {
      const g1 = await jsonRequest('POST', '/api/counseling-ledger/generate', {
        token: tokens.teacherA, body: { from: RANGE_FROM, to: RANGE_TO },
      });
      assert.equal(g1.status, 200, JSON.stringify(g1.data));
      assert.deepEqual(g1.data, { created: 11, updated: 0, skipped: 0 });
      const g2 = await jsonRequest('POST', '/api/counseling-ledger/generate', {
        token: tokens.teacherA, body: { from: RANGE_FROM, to: RANGE_TO },
      });
      assert.deepEqual(g2.data, { created: 0, updated: 0, skipped: 11 });
      const dup = await query('SELECT journal_id, COUNT(*) c FROM counseling_ledger_entries WHERE school_id = $1 GROUP BY journal_id HAVING COUNT(*) > 1', [schoolA.id]);
      assert.equal(dup.rows.length, 0);

      // 학교 관리자: 학교 전체(교사 A2 일지 +1), 타교 일지 제외
      const g3 = await jsonRequest('POST', '/api/counseling-ledger/generate', {
        token: tokens.adminA, body: { from: RANGE_FROM, to: RANGE_TO },
      });
      assert.deepEqual(g3.data, { created: 1, updated: 0, skipped: 11 });

      const bad = await jsonRequest('POST', '/api/counseling-ledger/generate', {
        token: tokens.teacherA, body: { from: 'x', to: RANGE_TO },
      });
      assert.equal(bad.status, 400);
    });

    test('list: 순번·자동기입(본교/전공/졸업연도)·counsel_mode 필터', async () => {
      const list = await jsonRequest('GET', `/api/counseling-ledger?from=${RANGE_FROM}&to=${RANGE_TO}`, { token: tokens.adminA });
      assert.equal(list.status, 200);
      assert.equal(list.data.total, 12);
      assert.deepEqual(list.data.entries.map((e) => e.seq_no), Array.from({ length: 12 }, (_, i) => i + 1));
      const first = list.data.entries[0];
      assert.equal(first.visit_date, '2031-05-01');
      assert.equal(first.student_name, 'TF졸업생');
      assert.equal(first.major, '전자');
      assert.equal(first.graduation_year, 2025);
      assert.equal(first.grad_school_scope, 'own');
      assert.equal(first.counsel_mode, 'online');
      assert.deepEqual(first.purposes, ['counsel']);
      const life = list.data.entries.find((e) => e.visit_date === '2031-05-04');
      assert.deepEqual(life.purposes, ['simple']);
      assert.equal(life.purpose_other, '생활상담');

      const online = await jsonRequest('GET', `/api/counseling-ledger?from=${RANGE_FROM}&to=${RANGE_TO}&counsel_mode=online`, { token: tokens.adminA });
      assert.ok(online.data.entries.length > 0 && online.data.entries.every((e) => e.counsel_mode === 'online'));
      const badMode = await jsonRequest('GET', '/api/counseling-ledger?counsel_mode=zzz', { token: tokens.adminA });
      assert.equal(badMode.status, 400);
    });

    test('manual CRUD + 타교/학생 403', async () => {
      const created = await jsonRequest('POST', '/api/counseling-ledger', {
        token: tokens.teacherA,
        body: {
          visit_date: '2031-05-30', student_name: '수동방문', grad_school_scope: 'other', grad_school_name: '타고등학교',
          graduation_year: 2024, major: '기계', purposes: ['facility', 'simple'], counsel_mode: 'offline', note: '비고',
        },
      });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const eid = created.data.entry.id;
      assert.equal(created.data.entry.grad_school_scope, 'other');
      assert.equal(created.data.entry.seq_no, 13);

      const badPurpose = await jsonRequest('POST', '/api/counseling-ledger', {
        token: tokens.teacherA, body: { visit_date: '2031-05-30', student_name: 'x', purposes: ['nope'] },
      });
      assert.equal(badPurpose.status, 400);

      const upd = await jsonRequest('PUT', `/api/counseling-ledger/${eid}`, {
        token: tokens.teacherA, body: { note: '수정됨', counsel_mode: 'online' },
      });
      assert.equal(upd.status, 200);
      assert.equal(upd.data.entry.note, '수정됨');
      assert.equal(upd.data.entry.counsel_mode, 'online');

      // 타교
      assert.equal((await jsonRequest('PUT', `/api/counseling-ledger/${eid}`, { token: tokens.adminB, body: { note: 'x' } })).status, 403);
      assert.equal((await jsonRequest('DELETE', `/api/counseling-ledger/${eid}`, { token: tokens.teacherB })).status, 403);
      assert.equal((await jsonRequest('GET', `/api/counseling-ledger?school_id=${schoolA.id}`, { token: tokens.adminB })).status, 403);
      const listB = await jsonRequest('GET', '/api/counseling-ledger', { token: tokens.adminB });
      assert.equal(listB.status, 200);
      assert.equal(listB.data.total, 0);
      // 졸업생(권한 없음)
      assert.equal((await jsonRequest('GET', '/api/counseling-ledger', { token: tokens.gradA })).status, 403);
      // system_admin 은 school_id 지정 필요
      assert.equal((await jsonRequest('GET', '/api/counseling-ledger', { token: tokens.sys })).status, 400);
      assert.equal((await jsonRequest('GET', `/api/counseling-ledger?school_id=${schoolA.id}`, { token: tokens.sys })).status, 200);

      const del = await jsonRequest('DELETE', `/api/counseling-ledger/${eid}`, { token: tokens.teacherA });
      assert.equal(del.status, 200);
    });

    test('PDF: 12행 → 2쪽, 학교명·연도, 타교 403, POST 저장 file', async () => {
      const pdf = await pdfRequest('POST', '/api/counseling-ledger/pdf', {
        token: tokens.adminA, body: { from: RANGE_FROM, to: RANGE_TO },
      });
      assert.equal(pdf.status, 200);
      assert.equal(pdf.buf.slice(0, 4).toString(), '%PDF');
      assert.equal(countPages(pdf.buf), 2);
      assert.ok(hasHeadFill(pdf.buf));
      const text = pdfText(pdf.buf);
      if (text) {
        assert.ok(text.includes(schoolA.name), 'school name in title');
        assert.ok(text.includes('상담 대장'));
        assert.ok(text.includes('TF졸업생'));
        assert.ok(!text.includes('타교일지'), 'other school journal must not leak');
      }
      const yearPdf = await pdfRequest('POST', '/api/counseling-ledger/pdf', { token: tokens.adminA, body: { year: 2031 } });
      assert.equal(countPages(yearPdf.buf), 2);
      const empty = await pdfRequest('POST', '/api/counseling-ledger/pdf', { token: tokens.adminA, body: { year: 2040 } });
      assert.equal(countPages(empty.buf), 1);

      const meta = await jsonRequest('POST', '/api/counseling-ledger/pdf', { token: tokens.adminA, body: { year: 2031 } });
      assert.equal(meta.status, 201);
      assert.equal(meta.data.file.kind, 'counseling_ledger_pdf');
      const dl = await fetch(`${baseUrl}/api/files/${meta.data.file.id}`, { headers: { Authorization: `Bearer ${tokens.teacherA}` } });
      assert.equal(dl.status, 200);
      const dlB = await fetch(`${baseUrl}/api/files/${meta.data.file.id}`, { headers: { Authorization: `Bearer ${tokens.teacherB}` } });
      assert.equal(dlB.status, 403);

      const cross = await pdfRequest('POST', '/api/counseling-ledger/pdf', {
        token: tokens.adminB, body: { school_id: schoolA.id, year: 2031 },
      });
      assert.equal(cross.status, 403);
      const get = await pdfRequest('GET', `/api/counseling-ledger/pdf?year=2031`, { token: tokens.teacherA });
      assert.equal(get.status, 200);
      assert.equal(get.buf.slice(0, 4).toString(), '%PDF');
    });

    test('ledger PDF 모듈: 정확히 10행 → 1쪽, 11행 → 2쪽', async () => {
      const mk = (n) => Array.from({ length: n }, (_, i) => ({
        seq_no: i + 1, visit_date: '2026-01-01', student_name: `n${i}`, purposes: ['counsel'], counsel_mode: 'online',
        grad_school_scope: 'own', grad_school_name: 'S',
      }));
      assert.equal(countPages(await renderLedgerPdf({ schoolName: 'S', periodLabel: '2026년', entries: mk(10) })), 1);
      assert.equal(countPages(await renderLedgerPdf({ schoolName: 'S', periodLabel: '2026년', entries: mk(11) })), 2);
    });
  });

  // ── REQ-JOB-008 visit cards ────────────────────────────────
  describe('visit cards (REQ-JOB-008)', () => {
    const payload = {
      company_name: 'TF방문기업', ceo_name: '대표', biz_reg_no: '123-45-67890', address: '전주시',
      military_exemption: 'designated', hire_count: '3', employment_form: 'regular', salary: '월 250만원',
      ins_national_pension: true, ins_health: true, meal_provided: true, etc_notes: '비고 내용',
    };
    let cid;

    test('company draft → PDF는 관리자만, submit 후 기업 PDF 403, 관리자 기타·방문자 저장', async () => {
      const bad = await jsonRequest('POST', '/api/visit-cards', { token: tokens.coA, body: { payload: [] } });
      assert.equal(bad.status, 400);
      const created = await jsonRequest('POST', '/api/visit-cards', {
        token: tokens.coA, body: { payload, visitor_name: '방문자', visitor_phone: '010-0000-0000', visit_date: '2026-12-11' },
      });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      cid = created.data.card.id;
      assert.equal(created.data.card.status, 'draft');
      assert.equal(created.data.card.source, 'company');
      assert.equal(created.data.card.school_id, schoolA.id);
      // 기업이 보낸 방문자·기타는 무시
      assert.equal(created.data.card.visitor_name, null);
      assert.ok(!created.data.card.payload?.etc_notes);

      const companyPdf = await pdfRequest('POST', `/api/visit-cards/${cid}/pdf`, { token: tokens.coA, body: {} });
      assert.equal(companyPdf.status, 403);

      const preview = await pdfRequest('POST', `/api/visit-cards/${cid}/pdf`, { token: tokens.adminA, body: {} });
      assert.equal(preview.status, 200);
      assert.equal(preview.buf.slice(0, 4).toString(), '%PDF');
      assert.ok(hasHeadFill(preview.buf));
      const t = pdfText(preview.buf);
      if (t) {
        assert.ok(t.includes('기업 방문 조사 카드'));
        assert.ok(t.includes('TF방문기업'));
        assert.ok(t.includes('미승인'), 'watermark');
      }

      const sub = await jsonRequest('POST', `/api/visit-cards/${cid}/submit`, { token: tokens.coA, body: {} });
      assert.equal(sub.status, 200, JSON.stringify(sub.data));
      assert.equal(sub.data.card.status, 'submitted');
      const again = await jsonRequest('POST', `/api/visit-cards/${cid}/submit`, { token: tokens.coA, body: {} });
      assert.equal(again.status, 409);

      const denied = await pdfRequest('POST', `/api/visit-cards/${cid}/pdf`, { token: tokens.coA, body: {} });
      assert.equal(denied.status, 403);
      // 제출 후 작성자 수정 불가
      const put = await jsonRequest('PUT', `/api/visit-cards/${cid}`, { token: tokens.coA, body: { payload } });
      assert.equal(put.status, 409);
      // 관리자는 제출 중에도 기타·방문자 저장 가능
      const adminPut = await jsonRequest('PUT', `/api/visit-cards/${cid}`, {
        token: tokens.adminA,
        body: { payload: { etc_notes: '관리자비고' }, visitor_name: '관리자방문자', visit_date: '2026-12-11' },
      });
      assert.equal(adminPut.status, 200, JSON.stringify(adminPut.data));
      assert.equal(adminPut.data.card.status, 'submitted');
      assert.equal(adminPut.data.card.visitor_name, '관리자방문자');
      assert.equal(adminPut.data.card.payload.etc_notes, '관리자비고');
    });

    test('list/get 가시성: 작성자·같은 학교 관리자만, 타교 403, 교사(승인권한 없음) 403', async () => {
      const mine = await jsonRequest('GET', '/api/visit-cards', { token: tokens.coA });
      assert.equal(mine.status, 200);
      assert.ok(Array.isArray(mine.data.cards));
      assert.ok(mine.data.cards.some((c) => c.id === cid));
      const adminA = await jsonRequest('GET', '/api/visit-cards?status=submitted', { token: tokens.adminA });
      assert.ok(adminA.data.cards.some((c) => c.id === cid));
      const adminB = await jsonRequest('GET', '/api/visit-cards', { token: tokens.adminB });
      assert.ok(!adminB.data.cards.some((c) => c.id === cid));
      assert.equal((await jsonRequest('GET', `/api/visit-cards/${cid}`, { token: tokens.adminB })).status, 403);
      assert.equal((await jsonRequest('GET', `/api/visit-cards/${cid}`, { token: tokens.teacherA })).status, 403);
      const detail = await jsonRequest('GET', `/api/visit-cards/${cid}`, { token: tokens.adminA });
      assert.equal(detail.status, 200);
      assert.equal(detail.data.card.payload.company_name, 'TF방문기업');
      assert.equal(detail.data.card.permissions.review, true);
    });

    test('review: 승인 권한(같은 학교 관리자) / 타교·교사 403, 반려 사유 필수, 승인 후 PDF 200', async () => {
      const body = { status: 'approved' };
      assert.equal((await jsonRequest('PATCH', `/api/visit-cards/${cid}/review`, { token: tokens.adminB, body })).status, 403);
      assert.equal((await jsonRequest('PATCH', `/api/visit-cards/${cid}/review`, { token: tokens.teacherA, body })).status, 403);
      assert.equal((await jsonRequest('PATCH', `/api/visit-cards/${cid}/review`, { token: tokens.coA, body })).status, 403);
      const noReason = await jsonRequest('PATCH', `/api/visit-cards/${cid}/review`, {
        token: tokens.adminA, body: { status: 'rejected' },
      });
      assert.equal(noReason.status, 400);
      const invalid = await jsonRequest('PATCH', `/api/visit-cards/${cid}/review`, { token: tokens.adminA, body: { status: 'x' } });
      assert.equal(invalid.status, 400);

      // 반려 → 작성자 수정(draft 로 복귀) → 재제출
      const rej = await jsonRequest('PATCH', `/api/visit-cards/${cid}/review`, {
        token: tokens.adminA, body: { status: 'rejected', rejection_reason: '주소 확인 필요' },
      });
      assert.equal(rej.status, 200);
      assert.equal(rej.data.card.status, 'rejected');
      assert.equal(rej.data.card.rejection_reason, '주소 확인 필요');
      const edit = await jsonRequest('PUT', `/api/visit-cards/${cid}`, {
        token: tokens.coA, body: { payload: { ...payload, address: '전주시 완산구' } },
      });
      assert.equal(edit.status, 200);
      assert.equal(edit.data.card.status, 'draft');
      assert.equal((await jsonRequest('POST', `/api/visit-cards/${cid}/submit`, { token: tokens.coA, body: {} })).status, 200);

      const appr = await jsonRequest('PATCH', `/api/visit-cards/${cid}/review`, { token: tokens.adminA, body });
      assert.equal(appr.status, 200, JSON.stringify(appr.data));
      assert.equal(appr.data.card.status, 'approved');
      assert.ok(appr.data.card.reviewed_at);
      const twice = await jsonRequest('PATCH', `/api/visit-cards/${cid}/review`, { token: tokens.adminA, body });
      assert.equal(twice.status, 409);

      const note = await query(
        `SELECT 1 FROM notifications WHERE user_id = $1 AND event_code = 'VISIT_CARD_APPROVED'`, [ids.coA]
      );
      assert.ok(note.rows.length >= 1, 'author notified');

      assert.equal((await pdfRequest('POST', `/api/visit-cards/${cid}/pdf`, { token: tokens.coA, body: {} })).status, 403);
      const adminPdf = await pdfRequest('POST', `/api/visit-cards/${cid}/pdf`, { token: tokens.adminA, body: {} });
      assert.equal(adminPdf.status, 200);
      assert.equal(adminPdf.buf.slice(0, 4).toString(), '%PDF');
      const t = pdfText(adminPdf.buf);
      if (t) {
        assert.ok(t.includes('TF방문기업'));
        assert.ok(t.includes('전주시 완산구'));
        assert.ok(!t.includes('미승인'));
      }
      assert.equal((await pdfRequest('POST', `/api/visit-cards/${cid}/pdf`, { token: tokens.adminB, body: {} })).status, 403);
    });

    test('승인 후 payload 수정 → submitted 로 회귀(재승인 필요), 이후 PDF 403', async () => {
      const put = await jsonRequest('PUT', `/api/visit-cards/${cid}`, {
        token: tokens.coA, body: { payload: { ...payload, salary: '월 300만원' } },
      });
      assert.equal(put.status, 200, JSON.stringify(put.data));
      assert.equal(put.data.card.status, 'submitted');
      assert.equal(put.data.card.reviewed_at, null);
      const pdf = await pdfRequest('POST', `/api/visit-cards/${cid}/pdf`, { token: tokens.coA, body: {} });
      assert.equal(pdf.status, 403);
      // 기업 PDF 차단(FORBIDDEN) 또는 미승인(VISIT_CARD_NOT_APPROVED)
      assert.ok(['FORBIDDEN', 'VISIT_CARD_NOT_APPROVED'].includes(pdf.json.code), pdf.json.code);
      assert.equal((await jsonRequest('DELETE', `/api/visit-cards/${cid}`, { token: tokens.coA })).status, 409);
    });

    test('전역(school_id NULL) 기업 카드: school_admin 403, system_admin 승인', async () => {
      const created = await jsonRequest('POST', '/api/visit-cards', {
        token: tokens.coGlobal, body: { payload: { company_name: '전역기업' } },
      });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const gid = created.data.card.id;
      assert.equal(created.data.card.school_id, null);
      assert.equal((await jsonRequest('POST', `/api/visit-cards/${gid}/submit`, { token: tokens.coGlobal, body: {} })).status, 200);

      assert.equal((await jsonRequest('PATCH', `/api/visit-cards/${gid}/review`, { token: tokens.adminA, body: { status: 'approved' } })).status, 403);
      assert.equal((await jsonRequest('GET', `/api/visit-cards/${gid}`, { token: tokens.adminA })).status, 403);
      const sysList = await jsonRequest('GET', '/api/visit-cards?status=submitted', { token: tokens.sys });
      assert.ok(sysList.data.cards.some((c) => c.id === gid));
      const ok = await jsonRequest('PATCH', `/api/visit-cards/${gid}/review`, { token: tokens.sys, body: { status: 'approved' } });
      assert.equal(ok.status, 200, JSON.stringify(ok.data));
      assert.equal((await pdfRequest('POST', `/api/visit-cards/${gid}/pdf`, { token: tokens.coGlobal, body: {} })).status, 403);
      const sysPdf = await pdfRequest('POST', `/api/visit-cards/${gid}/pdf`, { token: tokens.sys, body: {} });
      assert.equal(sysPdf.status, 200);
    });

    test('교사 작성 카드(source=teacher) + draft 삭제, 졸업생은 작성 불가', async () => {
      const created = await jsonRequest('POST', '/api/visit-cards', {
        token: tokens.teacherA,
        body: { payload: { company_name: '교사방문기업' }, visitor_name: 'TF_teacherA', company_user_id: ids.coA },
      });
      assert.equal(created.status, 201, JSON.stringify(created.data));
      assert.equal(created.data.card.source, 'teacher');
      assert.equal(created.data.card.company_user_id, ids.coA);
      // 작성 기업도 본인 카드로 열람 가능
      assert.equal((await jsonRequest('GET', `/api/visit-cards/${created.data.card.id}`, { token: tokens.coA })).status, 200);
      assert.equal((await jsonRequest('GET', `/api/visit-cards/${created.data.card.id}`, { token: tokens.teacherA2 })).status, 403);
      // 타교 교사가 우리 학교 기업 지정 → 403
      const cross = await jsonRequest('POST', '/api/visit-cards', {
        token: tokens.teacherB, body: { payload: { company_name: 'x' }, company_user_id: ids.coA },
      });
      assert.equal(cross.status, 403);
      assert.equal((await jsonRequest('DELETE', `/api/visit-cards/${created.data.card.id}`, { token: tokens.teacherA })).status, 200);
      assert.equal((await jsonRequest('POST', '/api/visit-cards', { token: tokens.gradA, body: { payload: {} } })).status, 403);
      assert.equal((await jsonRequest('POST', '/api/visit-cards', { body: { payload: {} } })).status, 401);
    });
  });

  // ── REQ-CNS-009 form templates ─────────────────────────────
  describe('form templates (REQ-CNS-009)', () => {
    let sectionId;
    let itemId;
    let customKey;
    let journalId;

    test('GET templates: 시스템 기본(sections[].items[]), 권한', async () => {
      const t = await jsonRequest('GET', '/api/counseling-forms/templates?form_code=card', { token: tokens.teacherA });
      assert.equal(t.status, 200, JSON.stringify(t.data));
      assert.equal(t.data.source, 'system');
      assert.ok(t.data.sections.length >= 7);
      const basic = t.data.sections.find((s) => s.section_key === 'basic');
      assert.ok(basic.items.some((i) => i.item_key === 'place' && i.is_system));
      assert.equal((await jsonRequest('GET', '/api/counseling-forms/templates?form_code=zzz', { token: tokens.teacherA })).status, 400);
      assert.equal((await jsonRequest('GET', '/api/counseling-forms/templates?form_code=card', { token: tokens.gradA })).status, 403);
      assert.equal((await jsonRequest('GET', '/api/counseling-forms/templates?form_code=card')).status, 401);
    });

    test('쓰기는 counseling manage 만 (교사 403), 관리자 섹션·항목 추가 (item_key 수용)', async () => {
      const teacher = await jsonRequest('POST', '/api/counseling-forms/sections', {
        token: tokens.teacherA, body: { form_code: 'card', title: '교사시도' },
      });
      assert.equal(teacher.status, 403);

      const sec = await jsonRequest('POST', '/api/counseling-forms/sections', {
        token: tokens.adminA, body: { form_code: 'card', section_key: 'c_tf_sec', title: '학교 추가 섹션' },
      });
      assert.equal(sec.status, 201, JSON.stringify(sec.data));
      sectionId = sec.data.section.id;
      assert.equal(sec.data.section.is_system, false);
      const dupKey = await jsonRequest('POST', '/api/counseling-forms/sections', {
        token: tokens.adminA, body: { form_code: 'card', section_key: 'c_tf_sec', title: '중복' },
      });
      assert.equal(dupKey.status, 409);

      customKey = `c_tf_${stamp}`;
      const item = await jsonRequest('POST', '/api/counseling-forms/items', {
        token: tokens.adminA,
        body: { section_id: sectionId, item_key: customKey, label: '추가 항목', field_type: 'text', required: false },
      });
      assert.equal(item.status, 201, JSON.stringify(item.data));
      itemId = item.data.item.id;
      assert.equal(item.data.item.item_key, customKey);

      const dupItem = await jsonRequest('POST', '/api/counseling-forms/items', {
        token: tokens.adminA, body: { section_id: sectionId, item_key: customKey, label: '중복', field_type: 'text' },
      });
      assert.equal(dupItem.status, 409);
      const noOpts = await jsonRequest('POST', '/api/counseling-forms/items', {
        token: tokens.adminA, body: { section_id: sectionId, label: '선택', field_type: 'radio' },
      });
      assert.equal(noOpts.status, 400);
      const badType = await jsonRequest('POST', '/api/counseling-forms/items', {
        token: tokens.adminA, body: { section_id: sectionId, label: 'x', field_type: 'file' },
      });
      assert.equal(badType.status, 400);
      const radio = await jsonRequest('POST', '/api/counseling-forms/items', {
        token: tokens.adminA, body: { section_id: sectionId, label: '선택형', field_type: 'checkbox_group', options: ['가', '나'] },
      });
      assert.equal(radio.status, 201);
      assert.deepEqual(radio.data.item.options, ['가', '나']);

      const tpl = await jsonRequest('GET', '/api/counseling-forms/templates?form_code=card', { token: tokens.teacherA });
      assert.equal(tpl.data.source, 'school');
      const mine = tpl.data.sections.find((s) => s.id === sectionId);
      assert.ok(mine.items.some((i) => i.item_key === customKey));
      // 타교는 여전히 시스템 기본
      const other = await jsonRequest('GET', '/api/counseling-forms/templates?form_code=card', { token: tokens.teacherB });
      assert.equal(other.data.source, 'system');
    });

    test('시스템 섹션/항목 삭제 409(숨김만), 타교 변경 403', async () => {
      const tpl = await jsonRequest('GET', '/api/counseling-forms/templates?form_code=card', { token: tokens.adminA });
      const basic = tpl.data.sections.find((s) => s.section_key === 'basic');
      const place = basic.items.find((i) => i.item_key === 'place');
      assert.equal(basic.is_system, true);
      assert.equal((await jsonRequest('DELETE', `/api/counseling-forms/items/${place.id}`, { token: tokens.adminA })).status, 409);
      assert.equal((await jsonRequest('DELETE', `/api/counseling-forms/sections/${basic.id}`, { token: tokens.adminA })).status, 409);
      // 시스템 원본 id(school_id NULL) 삭제도 409
      const sysRow = await query(`SELECT id FROM counseling_form_items WHERE school_id IS NULL AND item_key = 'place' LIMIT 1`);
      assert.equal((await jsonRequest('DELETE', `/api/counseling-forms/items/${sysRow.rows[0].id}`, { token: tokens.adminA })).status, 409);

      // 숨김은 가능
      const hide = await jsonRequest('PATCH', `/api/counseling-forms/items/${place.id}`, {
        token: tokens.adminA, body: { is_active: false },
      });
      assert.equal(hide.status, 200);
      assert.equal(hide.data.item.is_active, false);
      await jsonRequest('PATCH', `/api/counseling-forms/items/${place.id}`, { token: tokens.adminA, body: { is_active: true } });

      // 타교 관리자 → 403
      assert.equal((await jsonRequest('PATCH', `/api/counseling-forms/sections/${sectionId}`, {
        token: tokens.adminB, body: { title: 'x' },
      })).status, 403);
      assert.equal((await jsonRequest('DELETE', `/api/counseling-forms/items/${itemId}`, { token: tokens.adminB })).status, 403);
      assert.equal((await jsonRequest('POST', '/api/counseling-forms/items', {
        token: tokens.adminB, body: { section_id: sectionId, label: '침입', field_type: 'text' },
      })).status, 403);
      assert.equal((await jsonRequest('GET', `/api/counseling-forms/templates?form_code=card&school_id=${schoolA.id}`, { token: tokens.adminB })).status, 403);
    });

    test('커스텀 항목 값이 PDF 에 표시되고, 삭제(소프트) 후에도 과거 일지 값 보존', async () => {
      journalId = await insertJournal({ teacher: ids.teacherA, studentName: '양식학생', date: '2031-06-01', schoolId: schoolA.id });
      const put = await jsonRequest('PUT', `/api/counseling-journals/${journalId}`, {
        token: tokens.teacherA, body: { card: { custom: { [customKey]: '커스텀값XYZ' } } },
      });
      assert.equal(put.status, 200, JSON.stringify(put.data));

      const tplNow = await loadTemplate(schoolA.id, 'card', { includeDeleted: true });
      const traceBefore = [];
      await renderEmploymentCardPdf({ id: journalId }, { name: '양식학생' }, { custom: { [customKey]: '커스텀값XYZ' } }, { template: tplNow, trace: traceBefore });
      assert.ok(traceBefore.some((t) => t.type === 'text' && t.text === '커스텀값XYZ'));
      assert.ok(traceBefore.some((t) => t.type === 'head' && t.text === '추가 항목'));

      const pdf = await pdfRequest('POST', `/api/counseling-journals/${journalId}/pdf`, {
        token: tokens.teacherA, body: { kind: 'employment_card' },
      });
      assert.equal(pdf.status, 200);
      const text1 = pdfText(pdf.buf);
      if (text1) assert.ok(text1.includes('커스텀값XYZ'));

      const del = await jsonRequest('DELETE', `/api/counseling-forms/items/${itemId}`, { token: tokens.adminA });
      assert.equal(del.status, 200, JSON.stringify(del.data));
      const tpl = await jsonRequest('GET', '/api/counseling-forms/templates?form_code=card', { token: tokens.adminA });
      const mine = tpl.data.sections.find((s) => s.id === sectionId);
      assert.ok(!mine.items.some((i) => i.item_key === customKey), 'deleted item hidden from template');

      const pdf2 = await pdfRequest('POST', `/api/counseling-journals/${journalId}/pdf`, {
        token: tokens.teacherA, body: { kind: 'employment_card' },
      });
      assert.equal(pdf2.status, 200);
      const text2 = pdfText(pdf2.buf);
      if (text2) assert.ok(text2.includes('커스텀값XYZ'), 'past value preserved after soft delete');

      // 값이 없는 일지에는 삭제된 항목이 나타나지 않음
      const traceEmpty = [];
      const tplDeleted = await loadTemplate(schoolA.id, 'card', { includeDeleted: true });
      await renderEmploymentCardPdf({ id: 1 }, {}, {}, { template: tplDeleted, trace: traceEmpty });
      assert.ok(!traceEmpty.some((t) => t.type === 'head' && t.text === '추가 항목'));
    });

    test('시스템 항목 숨김은 PDF 에서 제외, 섹션/항목 상한 400', async () => {
      const tpl = await jsonRequest('GET', '/api/counseling-forms/templates?form_code=card', { token: tokens.adminA });
      const place = tpl.data.sections.find((s) => s.section_key === 'basic').items.find((i) => i.item_key === 'place');
      await jsonRequest('PATCH', `/api/counseling-forms/items/${place.id}`, { token: tokens.adminA, body: { is_active: false } });
      const tplHidden = await loadTemplate(schoolA.id, 'card', { includeDeleted: true });
      const trace = [];
      await renderEmploymentCardPdf({ id: 1 }, {}, { place: '숨김테스트장소' }, { template: tplHidden, trace });
      assert.ok(!trace.some((t) => t.type === 'text' && t.text === '숨김테스트장소'));
      await jsonRequest('PATCH', `/api/counseling-forms/items/${place.id}`, { token: tokens.adminA, body: { is_active: true } });

      // 섹션 상한(학교당 20): 기존(card 7+journal 2+추가 1) 이후 채워서 초과
      let status = 201;
      for (let i = 0; i < 20 && status === 201; i += 1) {
        const r = await jsonRequest('POST', '/api/counseling-forms/sections', {
          token: tokens.adminA, body: { form_code: 'card', title: `상한${i}` },
        });
        status = r.status;
      }
      assert.equal(status, 400);
    });

    test('journal form_code 템플릿 로드 + 일지 PDF 에 커스텀 항목', async () => {
      const t = await jsonRequest('GET', '/api/counseling-forms/templates?form_code=journal', { token: tokens.teacherA });
      assert.equal(t.status, 200);
      const content = t.data.sections.find((s) => s.section_key === 'content');
      assert.ok(content);
      const add = await jsonRequest('POST', '/api/counseling-forms/items', {
        token: tokens.adminA, body: { section_id: content.id, item_key: `c_j_${stamp}`, label: '일지추가', field_type: 'text' },
      });
      assert.equal(add.status, 201, JSON.stringify(add.data));
      const jid = await insertJournal({ teacher: ids.teacherA, studentName: '일지학생', date: '2031-06-02', schoolId: schoolA.id });
      assert.equal((await jsonRequest('PUT', `/api/counseling-journals/${jid}`, {
        token: tokens.teacherA, body: { card: { custom: { [`c_j_${stamp}`]: '일지커스텀' } } },
      })).status, 200);
      const pdf = await pdfRequest('POST', `/api/counseling-journals/${jid}/pdf`, { token: tokens.teacherA, body: { kind: 'journal' } });
      assert.equal(pdf.status, 200);
      const text = pdfText(pdf.buf);
      if (text) {
        assert.ok(text.includes('일지추가'));
        assert.ok(text.includes('일지커스텀'));
        assert.ok(text.includes('상담 내용'));
      }
    });
  });
});
