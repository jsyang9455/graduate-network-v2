'use strict';

/**
 * REQ-CNS-010 / REQ-CNS-008 / REQ-DOC-001 — 상담 대장 (고졸자 후속관리 상담 대장)
 * 권한: counseling 메뉴(read/write). 모든 쿼리 school_id 범위, 타교 403.
 */

const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { auth } = require('../middleware/auth');
const { schoolScope } = require('../middleware/schoolScope');
const { requireMenu, resolveSchoolId } = require('../lib/menuAccess');
const { isSystemAdmin, isSchoolAdmin } = require('../lib/roles');
const { sendError } = require('../lib/httpErrors');
const { writeAudit, requestIp } = require('../modules/audit');
const { saveGeneratedFile } = require('../modules/documents/store');
const { renderLedgerPdf } = require('../modules/documents/ledger');
const ledger = require('../modules/ledger');

const ENTRY_SELECT = `
  e.id, e.school_id, e.journal_id, e.seq_no,
  to_char(e.visit_date, 'YYYY-MM-DD') AS visit_date,
  e.graduate_user_id, e.student_name, e.grad_school_scope, e.grad_school_name,
  e.graduation_year, e.major, e.purposes, e.purpose_other, e.counsel_mode, e.note,
  e.created_by, e.created_at, e.updated_at`;

function fail(res, r) {
  return sendError(res, r.status, r.code, r.message);
}

/** year | from/to 파싱 → { from, to, label } | { error } */
function parsePeriod(src) {
  const year = src.year != null && src.year !== '' ? parseInt(src.year, 10) : null;
  if (src.year != null && src.year !== '' && (!Number.isInteger(year) || year < 1900 || year > 2200)) {
    return { error: 'year invalid' };
  }
  let from = src.from || null;
  let to = src.to || null;
  if (year != null && !from && !to) {
    from = `${year}-01-01`;
    to = `${year}-12-31`;
  }
  if ((from && !ledger.isValidDate(from)) || (to && !ledger.isValidDate(to))) {
    return { error: 'from/to must be YYYY-MM-DD' };
  }
  let label = '';
  if (year != null && from === `${year}-01-01` && to === `${year}-12-31`) label = `${year}년`;
  else if (from || to) label = `${from || ''} ~ ${to || ''}`;
  return { from, to, label, year };
}

async function listEntries(schoolId, { from, to, counselMode }) {
  const params = [schoolId];
  let where = 'e.school_id = $1';
  if (from) { params.push(from); where += ` AND e.visit_date >= $${params.length}`; }
  if (to) { params.push(to); where += ` AND e.visit_date <= $${params.length}`; }
  if (counselMode) { params.push(counselMode); where += ` AND e.counsel_mode = $${params.length}`; }
  const r = await query(
    `SELECT ${ENTRY_SELECT} FROM counseling_ledger_entries e
     WHERE ${where} ORDER BY e.visit_date, e.id`,
    params
  );
  return r.rows;
}

async function schoolInfo(schoolId) {
  const r = await query('SELECT id, name FROM schools WHERE id = $1', [schoolId]);
  return r.rows[0] || { id: schoolId, name: '' };
}

// GET /api/counseling-ledger
router.get('/', auth, schoolScope, requireMenu('counseling', 'read'), async (req, res) => {
  try {
    const target = resolveSchoolId(req, req.query);
    if (target.status) return fail(res, target);
    const period = parsePeriod(req.query);
    if (period.error) return sendError(res, 400, 'VALIDATION', period.error);
    const mode = req.query.counsel_mode || null;
    if (mode && !['online', 'offline'].includes(mode)) {
      return sendError(res, 400, 'VALIDATION', 'counsel_mode must be online or offline');
    }
    const entries = await listEntries(target.schoolId, { from: period.from, to: period.to, counselMode: mode });
    res.json({ entries, total: entries.length, school_id: target.schoolId, from: period.from, to: period.to });
  } catch (err) {
    console.error('ledger list error:', err);
    return sendError(res, 500, 'INTERNAL', '상담 대장을 불러오지 못했습니다.');
  }
});

// POST /api/counseling-ledger/generate — 일지에서 행 upsert (멱등)
router.post('/generate', auth, schoolScope, requireMenu('counseling', 'write'), async (req, res) => {
  try {
    const target = resolveSchoolId(req, req.body);
    if (target.status) return fail(res, target);
    const { from, to } = req.body || {};
    if (!ledger.isValidDate(from) || !ledger.isValidDate(to)) {
      return sendError(res, 400, 'VALIDATION', 'from and to (YYYY-MM-DD) are required');
    }
    if (from > to) return sendError(res, 400, 'VALIDATION', 'from must be on or before to');
    // 담당 교사는 본인 일지만, 학교/시스템 관리자는 학교 전체 일지 (REQ-CNS-006)
    const teacherId = (isSystemAdmin(req.user) || isSchoolAdmin(req.user)) ? null : req.user.id;
    const result = await ledger.generateFromJournals({
      schoolId: target.schoolId,
      from,
      to,
      overwrite: req.body.overwrite === true,
      teacherId,
      actorId: req.user.id,
    });
    await writeAudit({
      actorId: req.user.id,
      schoolId: target.schoolId,
      action: 'counseling.ledger.generate',
      resource: `schools:${target.schoolId}`,
      payload: { from, to, overwrite: req.body.overwrite === true, ...result },
      ip: requestIp(req),
    });
    res.json(result);
  } catch (err) {
    console.error('ledger generate error:', err);
    return sendError(res, 500, 'INTERNAL', '상담 대장 생성에 실패했습니다.');
  }
});

async function buildLedgerPdf(req, res, src) {
  const target = resolveSchoolId(req, src);
  if (target.status) { fail(res, target); return null; }
  const period = parsePeriod(src);
  if (period.error) { sendError(res, 400, 'VALIDATION', period.error); return null; }
  const mode = src.counsel_mode || null;
  if (mode && !['online', 'offline'].includes(mode)) {
    sendError(res, 400, 'VALIDATION', 'counsel_mode must be online or offline');
    return null;
  }
  const entries = await listEntries(target.schoolId, { from: period.from, to: period.to, counselMode: mode });
  const school = await schoolInfo(target.schoolId);
  const buffer = await renderLedgerPdf({
    schoolName: school.name,
    periodLabel: period.label,
    entries,
  });
  return { buffer, school, period, entries, schoolId: target.schoolId };
}

function sendPdf(res, buffer, name, disposition = 'attachment') {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(name)}`);
  return res.send(buffer);
}

// GET /api/counseling-ledger/pdf — 저장 없이 바로 PDF
router.get('/pdf', auth, schoolScope, requireMenu('counseling', 'read'), async (req, res) => {
  try {
    const out = await buildLedgerPdf(req, res, req.query);
    if (!out) return undefined;
    return sendPdf(res, out.buffer, `상담대장-${out.period.year || 'all'}.pdf`, req.query.download === '1' ? 'attachment' : 'inline');
  } catch (err) {
    console.error('ledger pdf(GET) error:', err);
    return sendError(res, 500, 'INTERNAL', '상담 대장 PDF 생성에 실패했습니다.');
  }
});

// POST /api/counseling-ledger/pdf — 생성·저장(files) 후 file 반환(또는 download=1 / Accept: application/pdf 면 바이너리)
router.post('/pdf', auth, schoolScope, requireMenu('counseling', 'read'), async (req, res) => {
  try {
    const src = { ...(req.query || {}), ...(req.body || {}) };
    const out = await buildLedgerPdf(req, res, src);
    if (!out) return undefined;
    const name = `상담대장-${out.period.year || 'all'}.pdf`;
    const file = await saveGeneratedFile({
      buffer: out.buffer,
      mime: 'application/pdf',
      kind: 'counseling_ledger_pdf',
      schoolId: out.schoolId,
      ownerUserId: req.user.id,
      originalName: name,
    });
    const wantsBinary = String(req.headers.accept || '').includes('application/pdf') || req.query.download === '1';
    if (wantsBinary) return sendPdf(res, out.buffer, name);
    return res.status(201).json({ file, rows: out.entries.length, school_id: out.schoolId });
  } catch (err) {
    console.error('ledger pdf(POST) error:', err);
    return sendError(res, 500, 'INTERNAL', '상담 대장 PDF 생성에 실패했습니다.');
  }
});

// POST /api/counseling-ledger — 수동 행
router.post('/', auth, schoolScope, requireMenu('counseling', 'write'), async (req, res) => {
  try {
    const target = resolveSchoolId(req, req.body);
    if (target.status) return fail(res, target);
    const v = ledger.validateEntryInput(req.body);
    if (!v.ok) return sendError(res, 400, 'VALIDATION', v.message);
    const f = v.value;
    if (f.graduate_user_id) {
      const u = await query('SELECT school_id FROM users WHERE id = $1', [f.graduate_user_id]);
      if (!u.rows.length) return sendError(res, 404, 'NOT_FOUND', '졸업생을 찾을 수 없습니다.');
      if (!isSystemAdmin(req.user) && Number(u.rows[0].school_id) !== target.schoolId) {
        return sendError(res, 403, 'FORBIDDEN', '소속 학교 권한이 없습니다');
      }
    }
    const ins = await query(
      `INSERT INTO counseling_ledger_entries
         (school_id, visit_date, graduate_user_id, student_name, grad_school_scope, grad_school_name,
          graduation_year, major, purposes, purpose_other, counsel_mode, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::text[],$10,$11,$12,$13)
       RETURNING id`,
      [target.schoolId, f.visit_date, f.graduate_user_id || null, f.student_name, f.grad_school_scope || null,
       f.grad_school_name || null, f.graduation_year || null, f.major || null, f.purposes || [],
       f.purpose_other || null, f.counsel_mode || null, f.note || null, req.user.id]
    );
    await ledger.renumber(target.schoolId);
    const row = await query(`SELECT ${ENTRY_SELECT} FROM counseling_ledger_entries e WHERE e.id = $1`, [ins.rows[0].id]);
    res.status(201).json({ entry: row.rows[0] });
  } catch (err) {
    console.error('ledger create error:', err);
    return sendError(res, 500, 'INTERNAL', '상담 대장 행을 추가하지 못했습니다.');
  }
});

async function loadOwnedEntry(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { sendError(res, 404, 'NOT_FOUND', '대장 행을 찾을 수 없습니다.'); return null; }
  const r = await query('SELECT id, school_id FROM counseling_ledger_entries WHERE id = $1', [id]);
  if (!r.rows.length) { sendError(res, 404, 'NOT_FOUND', '대장 행을 찾을 수 없습니다.'); return null; }
  if (!isSystemAdmin(req.user) && Number(r.rows[0].school_id) !== Number(req.user.school_id)) {
    sendError(res, 403, 'FORBIDDEN', '소속 학교 권한이 없습니다');
    return null;
  }
  return r.rows[0];
}

// PUT /api/counseling-ledger/:id
router.put('/:id', auth, schoolScope, requireMenu('counseling', 'write'), async (req, res) => {
  try {
    const existing = await loadOwnedEntry(req, res);
    if (!existing) return undefined;
    const v = ledger.validateEntryInput(req.body, { partial: true });
    if (!v.ok) return sendError(res, 400, 'VALIDATION', v.message);
    const keys = Object.keys(v.value);
    if (!keys.length) return sendError(res, 400, 'VALIDATION', 'no fields to update');
    if (v.value.graduate_user_id) {
      const u = await query('SELECT school_id FROM users WHERE id = $1', [v.value.graduate_user_id]);
      if (!u.rows.length) return sendError(res, 404, 'NOT_FOUND', '졸업생을 찾을 수 없습니다.');
      if (Number(u.rows[0].school_id) !== Number(existing.school_id)) {
        return sendError(res, 403, 'FORBIDDEN', '소속 학교 권한이 없습니다');
      }
    }
    const sets = [];
    const params = [];
    keys.forEach((k) => {
      params.push(v.value[k]);
      sets.push(k === 'purposes' ? `${k} = $${params.length}::text[]` : `${k} = $${params.length}`);
    });
    params.push(existing.id, existing.school_id);
    await query(
      `UPDATE counseling_ledger_entries SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${params.length - 1} AND school_id = $${params.length}`,
      params
    );
    await ledger.renumber(existing.school_id);
    const row = await query(`SELECT ${ENTRY_SELECT} FROM counseling_ledger_entries e WHERE e.id = $1`, [existing.id]);
    res.json({ entry: row.rows[0] });
  } catch (err) {
    console.error('ledger update error:', err);
    return sendError(res, 500, 'INTERNAL', '상담 대장 행을 수정하지 못했습니다.');
  }
});

// DELETE /api/counseling-ledger/:id
router.delete('/:id', auth, schoolScope, requireMenu('counseling', 'write'), async (req, res) => {
  try {
    const existing = await loadOwnedEntry(req, res);
    if (!existing) return undefined;
    await query('DELETE FROM counseling_ledger_entries WHERE id = $1 AND school_id = $2', [existing.id, existing.school_id]);
    await ledger.renumber(existing.school_id);
    res.json({ message: '대장 행이 삭제되었습니다.' });
  } catch (err) {
    console.error('ledger delete error:', err);
    return sendError(res, 500, 'INTERNAL', '상담 대장 행을 삭제하지 못했습니다.');
  }
});

module.exports = router;
