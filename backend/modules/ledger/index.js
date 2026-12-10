'use strict';

/**
 * REQ-CNS-010 — 상담 대장 서비스: 일지 → 대장 행 생성(멱등 upsert), 순번 재부여, 입력 검증.
 * 모든 쿼리는 school_id 범위.
 */

const { query } = require('../../config/database');
const { deriveCounselMode } = require('../documents/employment-card');
const { PURPOSE_CODES } = require('../documents/ledger');

/**
 * 상담 유형 → 방문목적 규칙표 (Q5 초안, 교사 검수 대상):
 *   취업상담·진로상담·진학상담 → counsel(취업상담)
 *   그 외(생활·심리·학습·기타)  → simple(단순방문) + purpose_other 에 유형명
 * 카드 보강: topics[interview] → interview(면접지도), topics[resume|cover] → resume(이력서·자소서 지도)
 * 카드 card_payload.visit_purposes(코드 배열)가 있으면 그것이 우선.
 */
const TYPE_TO_PURPOSE = Object.freeze({
  취업상담: 'counsel',
  진로상담: 'counsel',
  진학상담: 'counsel',
});

function purposesForJournal(journal) {
  const card = journal.card_payload && typeof journal.card_payload === 'object' ? journal.card_payload : {};
  if (Array.isArray(card.visit_purposes) && card.visit_purposes.length) {
    const codes = card.visit_purposes.filter((c) => PURPOSE_CODES.includes(c));
    if (codes.length) return { purposes: [...new Set(codes)], purpose_other: card.visit_purpose_other || null };
  }
  const set = new Set();
  let other = null;
  const mapped = TYPE_TO_PURPOSE[journal.type];
  if (mapped) set.add(mapped);
  else {
    set.add('simple');
    other = journal.type && journal.type !== '기타' ? journal.type : null;
  }
  const topics = Array.isArray(card.topics) ? card.topics : [];
  if (topics.includes('interview')) set.add('interview');
  if (topics.includes('resume') || topics.includes('cover')) set.add('resume');
  const ordered = PURPOSE_CODES.filter((c) => set.has(c));
  return { purposes: ordered, purpose_other: other };
}

function norm(s) {
  return String(s || '').replace(/\s+/g, '').toLowerCase();
}

function toYear(v) {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n >= 1900 && n <= 2200 ? n : null;
}

/** 일지(+학생 프로필) → 대장 행 필드 */
function mapJournalToEntry(journal, student, schoolName) {
  const card = journal.card_payload && typeof journal.card_payload === 'object' ? journal.card_payload : {};
  const s = student || {};
  const gradName = card.school_name || s.school_name || s.school_table_name || '';
  let scope = null;
  if (gradName) {
    scope = norm(gradName) === norm(schoolName) ? 'own' : 'other';
  } else if (s.school_id != null && Number(s.school_id) === Number(journal.school_id)) {
    scope = 'own';
  }
  const { purposes, purpose_other: purposeOther } = purposesForJournal(journal);
  return {
    visit_date: journal.counseling_date,
    graduate_user_id: journal.student_id || null,
    student_name: card.student_name || journal.student_name,
    grad_school_scope: scope,
    grad_school_name: gradName || (scope === 'own' ? schoolName : null) || null,
    graduation_year: toYear(card.graduation_year) || toYear(s.graduation_year),
    major: card.major || s.major || s.department_name || null,
    purposes,
    purpose_other: purposeOther,
    counsel_mode: journal.counsel_mode || deriveCounselMode(card.methods) || null,
  };
}

async function renumber(schoolId) {
  await query(
    `UPDATE counseling_ledger_entries e SET seq_no = r.rn
     FROM (
       SELECT id, ROW_NUMBER() OVER (
         PARTITION BY EXTRACT(YEAR FROM visit_date) ORDER BY visit_date, id
       )::int AS rn
       FROM counseling_ledger_entries WHERE school_id = $1
     ) r
     WHERE e.id = r.id AND e.school_id = $1 AND e.seq_no IS DISTINCT FROM r.rn`,
    [schoolId]
  );
}

/**
 * 기간 내 일지 → 대장 upsert. teacherId 지정 시 해당 교사 일지만.
 * 반환 { created, updated, skipped }
 */
async function generateFromJournals({ schoolId, from, to, overwrite = false, teacherId = null, actorId = null }) {
  const school = await query('SELECT name FROM schools WHERE id = $1', [schoolId]);
  const schoolName = school.rows[0]?.name || '';
  const params = [schoolId, from, to];
  let where = 'j.school_id = $1 AND j.counseling_date BETWEEN $2 AND $3';
  if (teacherId != null) {
    params.push(teacherId);
    where += ` AND j.teacher_id = $${params.length}`;
  }
  const journals = await query(
    `SELECT j.*,
            u.school_id AS stu_school_id, u.school_name AS stu_school_name,
            u.graduation_year AS stu_graduation_year, u.major AS stu_major,
            u.department_name AS stu_department_name,
            s.name AS stu_school_table_name
     FROM counseling_journals j
     LEFT JOIN users u ON u.id = j.student_id
     LEFT JOIN schools s ON s.id = u.school_id
     WHERE ${where}
     ORDER BY j.counseling_date, j.id`,
    params
  );
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const j of journals.rows) {
    const student = j.student_id ? {
      school_id: j.stu_school_id,
      school_name: j.stu_school_name,
      school_table_name: j.stu_school_table_name,
      graduation_year: j.stu_graduation_year,
      major: j.stu_major,
      department_name: j.stu_department_name,
    } : null;
    const f = mapJournalToEntry(j, student, schoolName);
    const existing = await query(
      'SELECT id FROM counseling_ledger_entries WHERE journal_id = $1 AND school_id = $2',
      [j.id, schoolId]
    );
    if (existing.rows.length) {
      if (!overwrite) {
        skipped += 1;
        continue;
      }
      await query(
        `UPDATE counseling_ledger_entries SET
           visit_date = $1, graduate_user_id = $2, student_name = $3, grad_school_scope = $4,
           grad_school_name = $5, graduation_year = $6, major = $7, purposes = $8::text[],
           purpose_other = $9, counsel_mode = $10, updated_at = CURRENT_TIMESTAMP
         WHERE id = $11 AND school_id = $12`,
        [f.visit_date, f.graduate_user_id, f.student_name, f.grad_school_scope, f.grad_school_name,
         f.graduation_year, f.major, f.purposes, f.purpose_other, f.counsel_mode,
         existing.rows[0].id, schoolId]
      );
      updated += 1;
      continue;
    }
    const ins = await query(
      `INSERT INTO counseling_ledger_entries
         (school_id, journal_id, visit_date, graduate_user_id, student_name, grad_school_scope,
          grad_school_name, graduation_year, major, purposes, purpose_other, counsel_mode, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::text[],$11,$12,$13)
       ON CONFLICT (journal_id) DO NOTHING
       RETURNING id`,
      [schoolId, j.id, f.visit_date, f.graduate_user_id, f.student_name, f.grad_school_scope,
       f.grad_school_name, f.graduation_year, f.major, f.purposes, f.purpose_other, f.counsel_mode, actorId]
    );
    if (ins.rows.length) created += 1; else skipped += 1;
  }
  await renumber(schoolId);
  return { created, updated, skipped };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s) {
  if (!DATE_RE.test(String(s))) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === String(s);
}

/**
 * 수동 행 입력 검증. partial=true 면 제공된 키만 반환(PUT 부분수정).
 * 반환 { ok:true, value } | { ok:false, message }
 */
function validateEntryInput(body, { partial = false } = {}) {
  const b = body || {};
  const v = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k);

  if (has('visit_date') || !partial) {
    if (!isValidDate(b.visit_date)) return { ok: false, message: 'visit_date must be YYYY-MM-DD' };
    v.visit_date = b.visit_date;
  }
  if (has('student_name') || !partial) {
    const n = String(b.student_name || '').trim();
    if (!n || n.length > 100) return { ok: false, message: 'student_name required (≤100)' };
    v.student_name = n;
  }
  if (has('grad_school_scope')) {
    if (b.grad_school_scope !== null && !['own', 'other'].includes(b.grad_school_scope)) {
      return { ok: false, message: 'grad_school_scope must be own or other' };
    }
    v.grad_school_scope = b.grad_school_scope;
  }
  if (has('grad_school_name')) v.grad_school_name = b.grad_school_name ? String(b.grad_school_name).slice(0, 150) : null;
  if (has('graduation_year')) {
    if (b.graduation_year === null || b.graduation_year === '') v.graduation_year = null;
    else {
      const y = toYear(b.graduation_year);
      if (!y) return { ok: false, message: 'graduation_year invalid' };
      v.graduation_year = y;
    }
  }
  if (has('major')) v.major = b.major ? String(b.major).slice(0, 150) : null;
  if (has('purposes')) {
    if (!Array.isArray(b.purposes) || b.purposes.some((p) => !PURPOSE_CODES.includes(p))) {
      return { ok: false, message: `purposes must be subset of ${PURPOSE_CODES.join('|')}` };
    }
    v.purposes = [...new Set(b.purposes)];
  } else if (!partial) {
    v.purposes = [];
  }
  if (has('purpose_other')) v.purpose_other = b.purpose_other ? String(b.purpose_other).slice(0, 200) : null;
  if (has('counsel_mode')) {
    if (b.counsel_mode !== null && b.counsel_mode !== '' && !['online', 'offline'].includes(b.counsel_mode)) {
      return { ok: false, message: 'counsel_mode must be online or offline' };
    }
    v.counsel_mode = b.counsel_mode || null;
  }
  if (has('note')) v.note = b.note ? String(b.note).slice(0, 2000) : null;
  if (has('graduate_user_id')) {
    if (b.graduate_user_id === null) v.graduate_user_id = null;
    else {
      const id = Number(b.graduate_user_id);
      if (!Number.isInteger(id) || id <= 0) return { ok: false, message: 'graduate_user_id invalid' };
      v.graduate_user_id = id;
    }
  }
  return { ok: true, value: v };
}

module.exports = {
  TYPE_TO_PURPOSE,
  purposesForJournal,
  mapJournalToEntry,
  renumber,
  generateFromJournals,
  validateEntryInput,
  isValidDate,
};
