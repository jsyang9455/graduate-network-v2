'use strict';

/**
 * REQ-JOB-008 — 기업체방문조사카드 (form1)
 * 작성: jobs write (기업·교사). 승인: company_approval write — 같은 학교 관리자,
 * school_id NULL(전역 기업) 카드는 system_admin 만, 타교 403 (D-9, REQ-JOB-007/IAM-009).
 * 상태: draft → submitted → approved | rejected
 */

const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { auth } = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const { schoolScope, assertSameSchool } = require('../middleware/schoolScope');
const { isSystemAdmin, isStaffAdmin, canonicalRole } = require('../lib/roles');
const { sendError } = require('../lib/httpErrors');
const rbac = require('../modules/rbac');
const notify = require('../modules/notify');
const { writeAudit, requestIp } = require('../modules/audit');
const { saveGeneratedFile } = require('../modules/documents/store');
const { renderVisitCardPdf } = require('../modules/documents/visit-card');

const STATUSES = ['draft', 'submitted', 'approved', 'rejected'];
const PAYLOAD_MAX_BYTES = 64 * 1024;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const CARD_SELECT = `
  c.id, c.school_id, c.company_user_id, c.job_id, c.created_by, c.source, c.status, c.payload,
  c.visitor_name, c.visitor_phone,
  to_char(c.visit_date, 'YYYY-MM-DD') AS visit_date,
  c.reviewed_by, c.reviewed_at, c.rejection_reason, c.created_at, c.updated_at,
  COALESCE(c.payload->>'company_name', cp.company_name) AS company_name`;

const CARD_FROM = `
  FROM company_visit_cards c
  LEFT JOIN company_profiles cp ON cp.user_id = c.company_user_id`;

const FORBIDDEN = '소속 학교 권한이 없습니다';

function isAuthor(user, card) {
  return Number(card.created_by) === Number(user.id)
    || (card.company_user_id != null && Number(card.company_user_id) === Number(user.id));
}

/** 승인 권한: company_approval write + (전역 카드는 system_admin 만, 학교 카드는 같은 학교) */
async function canReview(req, card) {
  if (isSystemAdmin(req.user)) return true;
  if (card.school_id == null) return false;
  if (!assertSameSchool(req, card.school_id)) return false;
  return rbac.can(req.user, 'company_approval', 'write');
}

async function loadCard(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  const r = await query(`SELECT ${CARD_SELECT} ${CARD_FROM} WHERE c.id = $1`, [n]);
  return r.rows[0] || null;
}

const { normalizeVisitPayload, companyNameOf } = require('../modules/documents/visit-payload');

/** 관리자 전용: 기타사항·방문자·방문일 (기업/교사는 기업·구인·근로·전형만) */
const ADMIN_FLAT_KEYS = ['etc_notes'];

function stripAdminPayloadFields(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = { ...payload };
  for (const k of ADMIN_FLAT_KEYS) delete out[k];
  if (out.etc && typeof out.etc === 'object') {
    const etc = { ...out.etc };
    delete etc.note;
    out.etc = etc;
  }
  return out;
}

function mergePreserveAdminFields(incoming, existing) {
  const base = stripAdminPayloadFields(incoming);
  const prev = (existing && typeof existing === 'object') ? existing : {};
  if (prev.etc_notes != null && base.etc_notes == null) base.etc_notes = prev.etc_notes;
  if (prev.etc && typeof prev.etc === 'object') {
    base.etc = { ...(base.etc || {}), note: (prev.etc.note != null ? prev.etc.note : (base.etc && base.etc.note)) };
    if (base.etc.note == null && prev.etc_notes != null) base.etc.note = prev.etc_notes;
  }
  return base;
}

function applyAdminPayloadFields(target, incoming) {
  const out = { ...(target || {}) };
  const src = (incoming && typeof incoming === 'object') ? incoming : {};
  if (Object.prototype.hasOwnProperty.call(src, 'etc_notes')) out.etc_notes = src.etc_notes;
  if (src.etc && typeof src.etc === 'object' && Object.prototype.hasOwnProperty.call(src.etc, 'note')) {
    out.etc = { ...(out.etc || {}), note: src.etc.note };
    out.etc_notes = src.etc.note != null ? String(src.etc.note) : out.etc_notes;
  }
  return out;
}

function parsePayload(raw) {
  if (raw === undefined) return { provided: false };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'payload must be an object' };
  if (Buffer.byteLength(JSON.stringify(raw)) > PAYLOAD_MAX_BYTES) return { error: 'payload too large' };
  // 웹 중첩키(company.name …) → PDF/API 평탄키 정규화
  return { provided: true, value: normalizeVisitPayload(raw) };
}

function parseMeta(body) {
  const out = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  if (has('visitor_name')) out.visitor_name = body.visitor_name ? String(body.visitor_name).slice(0, 100) : null;
  if (has('visitor_phone')) out.visitor_phone = body.visitor_phone ? String(body.visitor_phone).slice(0, 40) : null;
  if (has('visit_date')) {
    if (body.visit_date === null || body.visit_date === '') out.visit_date = null;
    else if (DATE_RE.test(String(body.visit_date))) out.visit_date = String(body.visit_date);
    else return { error: 'visit_date must be YYYY-MM-DD' };
  }
  return { value: out };
}

/** PDF·기타/방문자 필드: 학교/시스템 관리자(승인자)만 */
async function canAdminVisitFields(req, card) {
  return canReview(req, card);
}

async function checkJob(req, jobId, card) {
  if (jobId == null) return null;
  const id = Number(jobId);
  if (!Number.isInteger(id) || id <= 0) return { status: 400, code: 'VALIDATION', message: 'job_id invalid' };
  const r = await query('SELECT id, company_id, school_id FROM jobs WHERE id = $1', [id]);
  if (!r.rows.length) return { status: 404, code: 'NOT_FOUND', message: '공고를 찾을 수 없습니다.' };
  const job = r.rows[0];
  if (isSystemAdmin(req.user)) return null;
  if (canonicalRole(req.user) === 'company') {
    if (Number(job.company_id) !== Number(req.user.id)) return { status: 403, code: 'FORBIDDEN', message: FORBIDDEN };
    return null;
  }
  const cardSchool = card && card.school_id != null ? card.school_id : req.user.school_id;
  if (job.school_id != null && Number(job.school_id) !== Number(cardSchool)) {
    return { status: 403, code: 'FORBIDDEN', message: FORBIDDEN };
  }
  return null;
}

async function notifyReviewers(card, title, message) {
  try {
    const params = [];
    let where;
    if (card.school_id == null) {
      where = `u.user_type IN ('admin', 'system_admin')`;
    } else {
      params.push(card.school_id);
      where = `u.user_type = 'school_admin' AND u.school_id = $1`;
    }
    const r = await query(`SELECT u.id FROM users u WHERE u.is_active = true AND ${where}`, params);
    for (const row of r.rows) {
      await notify.emit('VISIT_CARD_SUBMITTED', {
        userId: row.id,
        type: 'visit_card',
        title,
        message,
        link: `visit-card.html?id=${card.id}`,
        schoolId: card.school_id,
        payload: { card_id: card.id },
      });
    }
  } catch (err) {
    console.warn('visit card notify reviewers failed:', err.message);
  }
}

async function notifyAuthor(card, approved, reason) {
  const ids = new Set([card.created_by, card.company_user_id].filter((v) => v != null).map(Number));
  for (const userId of ids) {
    try {
      await notify.emit(approved ? 'VISIT_CARD_APPROVED' : 'VISIT_CARD_REJECTED', {
        userId,
        type: 'visit_card',
        title: approved ? '기업체방문조사카드 승인' : '기업체방문조사카드 반려',
        message: approved
          ? '기업체방문조사카드가 승인되었습니다. PDF를 다운로드할 수 있습니다.'
          : `기업체방문조사카드가 반려되었습니다.${reason ? ` 사유: ${reason}` : ''}`,
        link: `visit-card.html?id=${card.id}`,
        schoolId: card.school_id,
        payload: { card_id: card.id, status: approved ? 'approved' : 'rejected', rejection_reason: reason || null },
      });
    } catch (err) {
      console.warn('visit card notify author failed:', err.message);
    }
  }
}

async function withFlags(req, card) {
  const author = isAuthor(req.user, card);
  const reviewer = await canReview(req, card);
  const adminFields = reviewer;
  return {
    ...card,
    permissions: {
      edit: author && ['draft', 'rejected', 'approved'].includes(card.status),
      edit_admin_fields: adminFields,
      delete: author && ['draft', 'rejected'].includes(card.status),
      submit: author && ['draft', 'rejected'].includes(card.status),
      review: reviewer && card.status === 'submitted',
      // PDF 출력은 관리자(승인자)만 — 승인 후 정식, draft 미리보기도 관리자만
      pdf: adminFields && (card.status === 'approved' || card.status === 'draft'),
    },
  };
}

/** 열람 가능: 작성자 또는 승인 권한자(학교 범위) */
async function canView(req, card) {
  if (isAuthor(req.user, card)) return true;
  return canReview(req, card);
}

// ─── GET /api/visit-cards ────────────────────────────────────
router.get('/', auth, authorize('jobs', 'read'), schoolScope, async (req, res) => {
  try {
    const params = [req.user.id];
    const scopes = ['c.created_by = $1', 'c.company_user_id = $1'];
    if (isSystemAdmin(req.user)) {
      scopes.push('TRUE');
    } else if (req.user.school_id != null && await rbac.can(req.user, 'company_approval', 'write')) {
      params.push(req.user.school_id);
      scopes.push(`c.school_id = $${params.length}`);
    }
    const where = [`(${scopes.join(' OR ')})`];
    if (req.query.status) {
      if (!STATUSES.includes(String(req.query.status))) {
        return sendError(res, 400, 'VALIDATION', `status must be one of ${STATUSES.join(', ')}`);
      }
      params.push(String(req.query.status));
      where.push(`c.status = $${params.length}`);
    }
    if (req.query.company_id) {
      const cid = Number(req.query.company_id);
      if (!Number.isInteger(cid)) return sendError(res, 400, 'VALIDATION', 'company_id invalid');
      params.push(cid);
      where.push(`c.company_user_id = $${params.length}`);
    }
    if (isSystemAdmin(req.user) && req.query.school_id) {
      params.push(Number(req.query.school_id));
      where.push(`c.school_id = $${params.length}`);
    }
    const r = await query(
      `SELECT ${CARD_SELECT} ${CARD_FROM} WHERE ${where.join(' AND ')} ORDER BY c.updated_at DESC, c.id DESC`,
      params
    );
    res.json({ cards: r.rows, total: r.rows.length });
  } catch (err) {
    console.error('visit cards list error:', err);
    return sendError(res, 500, 'INTERNAL', '방문조사카드 목록을 불러오지 못했습니다.');
  }
});

// ─── POST /api/visit-cards ───────────────────────────────────
router.post('/', auth, authorize('jobs', 'write'), schoolScope, async (req, res) => {
  try {
    const body = req.body || {};
    const pl = parsePayload(body.payload === undefined ? {} : body.payload);
    if (pl.error) return sendError(res, 400, 'VALIDATION', pl.error);
    const meta = parseMeta(body);
    if (meta.error) return sendError(res, 400, 'VALIDATION', meta.error);

    const isCompany = canonicalRole(req.user) === 'company';
    let schoolId = req.user.school_id != null ? Number(req.user.school_id) : null;
    let companyUserId = null;
    let source = 'teacher';

    if (isCompany) {
      source = 'company';
      companyUserId = req.user.id;
    } else {
      if (isSystemAdmin(req.user) && body.school_id !== undefined) {
        schoolId = body.school_id === null ? null : Number(body.school_id);
        if (schoolId !== null && !Number.isInteger(schoolId)) return sendError(res, 400, 'VALIDATION', 'school_id invalid');
      }
      if (body.company_user_id != null) {
        const cid = Number(body.company_user_id);
        const c = await query(`SELECT id, school_id FROM users WHERE id = $1 AND user_type = 'company'`, [cid]);
        if (!c.rows.length) return sendError(res, 404, 'NOT_FOUND', '기업 회원을 찾을 수 없습니다.');
        if (!isSystemAdmin(req.user) && c.rows[0].school_id != null
          && Number(c.rows[0].school_id) !== Number(schoolId)) {
          return sendError(res, 403, 'FORBIDDEN', FORBIDDEN);
        }
        companyUserId = c.rows[0].id;
      }
    }
    if (!isSystemAdmin(req.user) && !isCompany && schoolId == null) {
      return sendError(res, 403, 'FORBIDDEN', FORBIDDEN);
    }

    const jobErr = await checkJob(req, body.job_id, { school_id: schoolId });
    if (jobErr) return sendError(res, jobErr.status, jobErr.code, jobErr.message);

    // 기업·교사: 기업/구인/근로/전형만. 기타·방문자·방문일은 관리자만.
    const adminOk = isStaffAdmin(req.user);
    let payloadVal = pl.value || {};
    if (!adminOk) payloadVal = stripAdminPayloadFields(payloadVal);
    const visitorName = adminOk ? (meta.value.visitor_name || null) : null;
    const visitorPhone = adminOk ? (meta.value.visitor_phone || null) : null;
    const visitDate = adminOk ? (meta.value.visit_date || null) : null;

    const ins = await query(
      `INSERT INTO company_visit_cards
         (school_id, company_user_id, job_id, created_by, source, status, payload,
          visitor_name, visitor_phone, visit_date)
       VALUES ($1,$2,$3,$4,$5,'draft',$6::jsonb,$7,$8,$9)
       RETURNING id`,
      [schoolId, companyUserId, body.job_id || null, req.user.id, source, JSON.stringify(payloadVal),
       visitorName, visitorPhone, visitDate]
    );
    const card = await loadCard(ins.rows[0].id);
    res.status(201).json({ card: await withFlags(req, card) });
  } catch (err) {
    console.error('visit card create error:', err);
    return sendError(res, 500, 'INTERNAL', '방문조사카드를 저장하지 못했습니다.');
  }
});

// ─── GET /api/visit-cards/:id ────────────────────────────────
router.get('/:id', auth, authorize('jobs', 'read'), schoolScope, async (req, res) => {
  try {
    const card = await loadCard(req.params.id);
    if (!card) return sendError(res, 404, 'NOT_FOUND', '방문조사카드를 찾을 수 없습니다.');
    if (!(await canView(req, card))) return sendError(res, 403, 'FORBIDDEN', FORBIDDEN);
    res.json({ card: await withFlags(req, card) });
  } catch (err) {
    console.error('visit card get error:', err);
    return sendError(res, 500, 'INTERNAL', '방문조사카드를 불러오지 못했습니다.');
  }
});

// ─── PUT /api/visit-cards/:id ────────────────────────────────
router.put('/:id', auth, authorize('jobs', 'write'), schoolScope, async (req, res) => {
  try {
    const card = await loadCard(req.params.id);
    if (!card) return sendError(res, 404, 'NOT_FOUND', '방문조사카드를 찾을 수 없습니다.');
    const author = isAuthor(req.user, card);
    const adminOk = await canAdminVisitFields(req, card);
    if (!author && !adminOk) return sendError(res, 403, 'FORBIDDEN', FORBIDDEN);

    const body = req.body || {};
    const pl = parsePayload(body.payload);
    if (pl.error) return sendError(res, 400, 'VALIDATION', pl.error);
    const meta = parseMeta(body);
    if (meta.error) return sendError(res, 400, 'VALIDATION', meta.error);

    // 관리자만: 기타·방문자·방문일 갱신 (제출 중에도 가능, 상태 유지)
    if (!author && adminOk) {
      const sets = ['updated_at = CURRENT_TIMESTAMP'];
      const params = [];
      if (pl.provided) {
        const existing = (card.payload && typeof card.payload === 'object') ? { ...card.payload } : {};
        // raw body로 기타만 병합 — 전체 normalize(pl.value)는 기업 필드를 비울 수 있음
        const merged = applyAdminPayloadFields(existing, body.payload);
        params.push(JSON.stringify(normalizeVisitPayload(merged)));
        sets.push(`payload = $${params.length}::jsonb`);
      }
      for (const [k, v] of Object.entries(meta.value)) {
        params.push(v);
        sets.push(`${k} = $${params.length}`);
      }
      if (sets.length === 1) return sendError(res, 400, 'VALIDATION', '수정할 관리자 필드가 없습니다.');
      params.push(card.id);
      await query(`UPDATE company_visit_cards SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
      const updated = await loadCard(card.id);
      return res.json({ card: await withFlags(req, updated) });
    }

    if (card.status === 'submitted') {
      return sendError(res, 409, 'CONFLICT', '심사 중인 카드는 수정할 수 없습니다.');
    }
    if (body.job_id !== undefined && body.job_id !== null) {
      const jobErr = await checkJob(req, body.job_id, card);
      if (jobErr) return sendError(res, jobErr.status, jobErr.code, jobErr.message);
    }

    // 승인 후 수정 → submitted(재승인), 반려 후 수정 → draft
    const nextStatus = card.status === 'approved' ? 'submitted' : 'draft';
    const sets = ['status = $1', 'updated_at = CURRENT_TIMESTAMP'];
    const params = [nextStatus];
    if (pl.provided) {
      let payloadVal = pl.value;
      if (adminOk) {
        // 작성자이자 관리자: 전체 허용
        payloadVal = pl.value;
      } else {
        payloadVal = mergePreserveAdminFields(pl.value, card.payload);
      }
      params.push(JSON.stringify(payloadVal));
      sets.push(`payload = $${params.length}::jsonb`);
    }
    if (adminOk) {
      for (const [k, v] of Object.entries(meta.value)) {
        params.push(v);
        sets.push(`${k} = $${params.length}`);
      }
    }
    // 비관리자 작성자는 visitor/visit_date 무시
    if (body.job_id !== undefined) { params.push(body.job_id || null); sets.push(`job_id = $${params.length}`); }
    if (nextStatus === 'submitted') {
      sets.push('reviewed_by = NULL', 'reviewed_at = NULL', 'rejection_reason = NULL');
    }
    params.push(card.id);
    await query(`UPDATE company_visit_cards SET ${sets.join(', ')} WHERE id = $${params.length}`, params);

    const updated = await loadCard(card.id);
    if (nextStatus === 'submitted') {
      await notifyReviewers(updated, '방문조사카드 재승인 요청', '승인된 방문조사카드가 수정되어 재승인이 필요합니다.');
      await writeAudit({
        actorId: req.user.id, schoolId: updated.school_id, action: 'visit_card.resubmit',
        resource: `company_visit_cards:${card.id}`, payload: { from: card.status }, ip: requestIp(req),
      });
    }
    res.json({ card: await withFlags(req, updated) });
  } catch (err) {
    console.error('visit card update error:', err);
    return sendError(res, 500, 'INTERNAL', '방문조사카드를 수정하지 못했습니다.');
  }
});

// ─── DELETE /api/visit-cards/:id ─────────────────────────────
router.delete('/:id', auth, authorize('jobs', 'write'), schoolScope, async (req, res) => {
  try {
    const card = await loadCard(req.params.id);
    if (!card) return sendError(res, 404, 'NOT_FOUND', '방문조사카드를 찾을 수 없습니다.');
    if (!isAuthor(req.user, card)) return sendError(res, 403, 'FORBIDDEN', FORBIDDEN);
    if (!['draft', 'rejected'].includes(card.status)) {
      return sendError(res, 409, 'CONFLICT', '임시저장·반려 상태의 카드만 삭제할 수 있습니다.');
    }
    await query('DELETE FROM company_visit_cards WHERE id = $1', [card.id]);
    res.json({ message: '방문조사카드가 삭제되었습니다.' });
  } catch (err) {
    console.error('visit card delete error:', err);
    return sendError(res, 500, 'INTERNAL', '방문조사카드를 삭제하지 못했습니다.');
  }
});

// ─── POST /api/visit-cards/:id/submit ────────────────────────
router.post('/:id/submit', auth, authorize('jobs', 'write'), schoolScope, async (req, res) => {
  try {
    const card = await loadCard(req.params.id);
    if (!card) return sendError(res, 404, 'NOT_FOUND', '방문조사카드를 찾을 수 없습니다.');
    if (!isAuthor(req.user, card)) return sendError(res, 403, 'FORBIDDEN', FORBIDDEN);
    if (!['draft', 'rejected'].includes(card.status)) {
      return sendError(res, 409, 'CONFLICT', '임시저장·반려 상태의 카드만 제출할 수 있습니다.');
    }
    if (!companyNameOf(card.payload)) {
      return sendError(res, 400, 'VALIDATION', '사업체명(company.name / company_name)은 제출 시 필수입니다.');
    }
    await query(
      `UPDATE company_visit_cards
       SET status = 'submitted', reviewed_by = NULL, reviewed_at = NULL, rejection_reason = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [card.id]
    );
    const updated = await loadCard(card.id);
    await notifyReviewers(updated, '방문조사카드 승인 요청', `${updated.company_name || '기업'} 방문조사카드가 제출되었습니다.`);
    await writeAudit({
      actorId: req.user.id, schoolId: updated.school_id, action: 'visit_card.submit',
      resource: `company_visit_cards:${card.id}`, payload: { from: card.status }, ip: requestIp(req),
    });
    res.json({ card: await withFlags(req, updated) });
  } catch (err) {
    console.error('visit card submit error:', err);
    return sendError(res, 500, 'INTERNAL', '방문조사카드를 제출하지 못했습니다.');
  }
});

// ─── PATCH /api/visit-cards/:id/review ───────────────────────
router.patch('/:id/review', auth, authorize('company_approval', 'write'), schoolScope, async (req, res) => {
  try {
    const status = String((req.body || {}).status || '').trim();
    const reason = (req.body || {}).rejection_reason != null ? String(req.body.rejection_reason).trim() : '';
    if (!['approved', 'rejected'].includes(status)) {
      return sendError(res, 400, 'VALIDATION', 'status must be approved or rejected');
    }
    if (status === 'rejected' && !reason) {
      return sendError(res, 400, 'VALIDATION', 'rejection_reason is required when rejecting');
    }
    const card = await loadCard(req.params.id);
    if (!card) return sendError(res, 404, 'NOT_FOUND', '방문조사카드를 찾을 수 없습니다.');
    if (!(await canReview(req, card))) return sendError(res, 403, 'FORBIDDEN', FORBIDDEN);
    if (card.status !== 'submitted') {
      return sendError(res, 409, 'CONFLICT', '제출된(submitted) 카드만 심사할 수 있습니다.');
    }
    await query(
      `UPDATE company_visit_cards
       SET status = $1, reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP,
           rejection_reason = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [status, req.user.id, status === 'rejected' ? reason : null, card.id]
    );
    const updated = await loadCard(card.id);
    await writeAudit({
      actorId: req.user.id,
      schoolId: updated.school_id || req.user.school_id,
      action: 'visit_card.review',
      resource: `company_visit_cards:${card.id}`,
      payload: { status, rejection_reason: status === 'rejected' ? reason : null, company_name: updated.company_name },
      ip: requestIp(req),
    });
    await notifyAuthor(updated, status === 'approved', reason);
    res.json({ card: await withFlags(req, updated) });
  } catch (err) {
    console.error('visit card review error:', err);
    return sendError(res, 500, 'INTERNAL', '방문조사카드 심사에 실패했습니다.');
  }
});

// ─── POST /api/visit-cards/:id/pdf ───────────────────────────
router.post('/:id/pdf', auth, authorize('jobs', 'read'), schoolScope, async (req, res) => {
  try {
    const card = await loadCard(req.params.id);
    if (!card) return sendError(res, 404, 'NOT_FOUND', '방문조사카드를 찾을 수 없습니다.');
    if (!(await canView(req, card))) return sendError(res, 403, 'FORBIDDEN', FORBIDDEN);
    // PDF 출력은 관리자(승인자)만
    if (!(await canAdminVisitFields(req, card))) {
      return sendError(res, 403, 'FORBIDDEN', '방문조사카드 PDF는 관리자만 출력할 수 있습니다.');
    }

    let watermark = null;
    if (card.status !== 'approved') {
      if (card.status === 'draft') {
        watermark = '미승인';
      } else {
        return sendError(res, 403, 'VISIT_CARD_NOT_APPROVED', '승인된 방문조사카드만 PDF로 내려받을 수 있습니다.');
      }
    }

    let schoolName = '';
    if (card.school_id != null) {
      const s = await query('SELECT name FROM schools WHERE id = $1', [card.school_id]);
      schoolName = s.rows[0]?.name || '';
    }
    const buffer = await renderVisitCardPdf(card, { schoolName, watermark });
    const name = `기업체방문조사카드-${card.id}${watermark ? '-미승인' : ''}.pdf`;
    const mime = 'application/pdf';
    const file = await saveGeneratedFile({
      buffer,
      mime,
      kind: 'visit_card_pdf',
      schoolId: card.school_id,
      ownerUserId: req.user.id,
      originalName: name,
    });
    const wantsBinary = String(req.headers.accept || '').includes(mime) || req.query.download === '1';
    if (wantsBinary) {
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
      return res.send(buffer);
    }
    return res.status(201).json({ file, card_id: card.id, preview: Boolean(watermark) });
  } catch (err) {
    console.error('visit card pdf error:', err);
    return sendError(res, 500, 'INTERNAL', '방문조사카드 PDF 생성에 실패했습니다.');
  }
});

module.exports = router;
