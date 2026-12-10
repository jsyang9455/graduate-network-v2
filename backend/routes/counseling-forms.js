'use strict';

/**
 * REQ-CNS-009 — 상담 양식 관리(섹션·항목). 학교별 copy-on-write, 시스템 항목 삭제 409(숨김만).
 * 읽기: counseling read / 쓰기: counseling manage. 모든 쿼리 school_id 범위.
 */

const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { auth } = require('../middleware/auth');
const { schoolScope } = require('../middleware/schoolScope');
const { requireMenu, resolveSchoolId } = require('../lib/menuAccess');
const { sendError } = require('../lib/httpErrors');
const { writeAudit, requestIp } = require('../modules/audit');
const tpl = require('../modules/documents/form-template');

const KEY_RE = /^[A-Za-z0-9_]{1,60}$/;

function fail(res, r) {
  return sendError(res, r.status, r.code, r.message);
}

function genKey(prefix = 'c') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

function mapResolveError(res, code) {
  if (code === 'FORBIDDEN') return sendError(res, 403, 'FORBIDDEN', '소속 학교 권한이 없습니다');
  if (code === 'NO_SCHOOL') return sendError(res, 400, 'VALIDATION', 'school_id required');
  return sendError(res, 404, 'NOT_FOUND', '대상을 찾을 수 없습니다.');
}

function parseSort(v, fallback) {
  if (v === undefined) return { value: fallback };
  const n = Number(v);
  if (!Number.isInteger(n) || n < -100000 || n > 100000) return { error: 'sort_order must be an integer' };
  return { value: n };
}

function parseLabel(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s || s.length > tpl.LIMITS.LABEL_MAX) return { error: `label required (≤${tpl.LIMITS.LABEL_MAX} chars)` };
  return { value: s };
}

// ─── GET /api/counseling-forms/templates?form_code=journal|card ─────
router.get('/templates', auth, schoolScope, requireMenu('counseling', 'read'), async (req, res) => {
  try {
    const target = resolveSchoolId(req, req.query);
    if (target.status) return fail(res, target);
    const fc = req.query.form_code;
    if (fc && !tpl.FORM_CODES.includes(fc)) {
      return sendError(res, 400, 'VALIDATION', 'form_code must be journal or card');
    }
    if (fc) {
      const t = await tpl.loadTemplate(target.schoolId, fc);
      return res.json({ form_code: fc, school_id: target.schoolId, source: t.source, sections: t.sections });
    }
    const out = {};
    for (const code of tpl.FORM_CODES) {
      const t = await tpl.loadTemplate(target.schoolId, code);
      out[code] = { source: t.source, sections: t.sections };
    }
    return res.json({ school_id: target.schoolId, templates: out });
  } catch (err) {
    console.error('form templates get error:', err);
    return sendError(res, 500, 'INTERNAL', '상담 양식을 불러오지 못했습니다.');
  }
});

// ─── sections ────────────────────────────────────────────────
router.post('/sections', auth, schoolScope, requireMenu('counseling', 'manage'), async (req, res) => {
  try {
    const body = req.body || {};
    const target = resolveSchoolId(req, body);
    if (target.status) return fail(res, target);
    if (!tpl.FORM_CODES.includes(body.form_code)) {
      return sendError(res, 400, 'VALIDATION', 'form_code must be journal or card');
    }
    const title = parseLabel(body.title);
    if (title.error) return sendError(res, 400, 'VALIDATION', title.error.replace('label', 'title'));
    const key = body.section_key == null ? genKey('s') : String(body.section_key);
    if (!KEY_RE.test(key)) return sendError(res, 400, 'VALIDATION', 'section_key must match [A-Za-z0-9_]{1,60}');
    const sort = parseSort(body.sort_order, undefined);
    if (sort.error) return sendError(res, 400, 'VALIDATION', sort.error);

    await tpl.ensureSchoolTemplate(target.schoolId, body.form_code);
    const counts = await tpl.countForSchool(target.schoolId);
    if (counts.sections >= tpl.LIMITS.SECTIONS_PER_SCHOOL) {
      return sendError(res, 400, 'VALIDATION', `섹션은 학교당 최대 ${tpl.LIMITS.SECTIONS_PER_SCHOOL}개입니다.`);
    }
    const dup = await query(
      `SELECT 1 FROM counseling_form_sections WHERE school_id = $1 AND form_code = $2 AND section_key = $3`,
      [target.schoolId, body.form_code, key]
    );
    if (dup.rows.length) return sendError(res, 409, 'CONFLICT', '이미 사용 중인 section_key 입니다.');
    let sortOrder = sort.value;
    if (sortOrder === undefined) {
      const m = await query(
        `SELECT COALESCE(MAX(sort_order), 0) + 10 AS n FROM counseling_form_sections
         WHERE school_id = $1 AND form_code = $2`,
        [target.schoolId, body.form_code]
      );
      sortOrder = m.rows[0].n;
    }
    const ins = await query(
      `INSERT INTO counseling_form_sections (school_id, form_code, section_key, title, sort_order, is_system)
       VALUES ($1,$2,$3,$4,$5,FALSE) RETURNING *`,
      [target.schoolId, body.form_code, key, title.value, sortOrder]
    );
    await writeAudit({
      actorId: req.user.id, schoolId: target.schoolId, action: 'counseling.form.section.create',
      resource: `counseling_form_sections:${ins.rows[0].id}`, payload: { title: title.value }, ip: requestIp(req),
    });
    res.status(201).json({ section: { ...ins.rows[0], items: [] } });
  } catch (err) {
    console.error('form section create error:', err);
    return sendError(res, 500, 'INTERNAL', '섹션을 추가하지 못했습니다.');
  }
});

router.patch('/sections/:id', auth, schoolScope, requireMenu('counseling', 'manage'), async (req, res) => {
  try {
    const body = req.body || {};
    const target = resolveSchoolId(req, { ...req.query, ...body });
    if (target.status) return fail(res, target);
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return sendError(res, 404, 'NOT_FOUND', '섹션을 찾을 수 없습니다.');
    const r = await tpl.resolveSectionForSchool(id, target.schoolId);
    if (r.error) return mapResolveError(res, r.error);
    const sec = r.section;
    if (sec.deleted_at) return sendError(res, 404, 'NOT_FOUND', '섹션을 찾을 수 없습니다.');
    const sets = [];
    const params = [];
    if (body.title !== undefined) {
      const t = parseLabel(body.title);
      if (t.error) return sendError(res, 400, 'VALIDATION', t.error.replace('label', 'title'));
      params.push(t.value); sets.push(`title = $${params.length}`);
    }
    if (body.sort_order !== undefined) {
      const s = parseSort(body.sort_order);
      if (s.error) return sendError(res, 400, 'VALIDATION', s.error);
      params.push(s.value); sets.push(`sort_order = $${params.length}`);
    }
    if (body.is_active !== undefined) {
      params.push(Boolean(body.is_active)); sets.push(`is_active = $${params.length}`);
    }
    if (!sets.length) return sendError(res, 400, 'VALIDATION', 'no fields to update');
    params.push(sec.id, target.schoolId);
    await query(
      `UPDATE counseling_form_sections SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${params.length - 1} AND school_id = $${params.length}`,
      params
    );
    const t = await tpl.loadTemplate(target.schoolId, sec.form_code);
    res.json({ section: t.sections.find((s) => s.id === sec.id) || null });
  } catch (err) {
    console.error('form section patch error:', err);
    return sendError(res, 500, 'INTERNAL', '섹션을 수정하지 못했습니다.');
  }
});

router.delete('/sections/:id', auth, schoolScope, requireMenu('counseling', 'manage'), async (req, res) => {
  try {
    const target = resolveSchoolId(req, { ...req.query, ...(req.body || {}) });
    if (target.status) return fail(res, target);
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return sendError(res, 404, 'NOT_FOUND', '섹션을 찾을 수 없습니다.');
    const raw = await query('SELECT * FROM counseling_form_sections WHERE id = $1', [id]);
    if (!raw.rows.length) return sendError(res, 404, 'NOT_FOUND', '섹션을 찾을 수 없습니다.');
    // 시스템 기본(school_id NULL) 또는 학교 복제본의 시스템 섹션 → 삭제 불가
    if (raw.rows[0].school_id == null) {
      return sendError(res, 409, 'CONFLICT', '시스템 기본 섹션은 삭제할 수 없습니다. 숨김(is_active=false)만 가능합니다.');
    }
    if (Number(raw.rows[0].school_id) !== target.schoolId) {
      return sendError(res, 403, 'FORBIDDEN', '소속 학교 권한이 없습니다');
    }
    if (raw.rows[0].is_system) {
      return sendError(res, 409, 'CONFLICT', '시스템 기본 섹션은 삭제할 수 없습니다. 숨김(is_active=false)만 가능합니다.');
    }
    await query(
      `UPDATE counseling_form_sections SET deleted_at = CURRENT_TIMESTAMP, is_active = FALSE,
         updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND school_id = $2`,
      [id, target.schoolId]
    );
    await query(
      `UPDATE counseling_form_items SET deleted_at = CURRENT_TIMESTAMP, is_active = FALSE,
         updated_at = CURRENT_TIMESTAMP WHERE section_id = $1 AND deleted_at IS NULL`,
      [id]
    );
    await writeAudit({
      actorId: req.user.id, schoolId: target.schoolId, action: 'counseling.form.section.delete',
      resource: `counseling_form_sections:${id}`, payload: null, ip: requestIp(req),
    });
    res.json({ message: '섹션이 삭제되었습니다.' });
  } catch (err) {
    console.error('form section delete error:', err);
    return sendError(res, 500, 'INTERNAL', '섹션을 삭제하지 못했습니다.');
  }
});

// ─── items ───────────────────────────────────────────────────
router.post('/items', auth, schoolScope, requireMenu('counseling', 'manage'), async (req, res) => {
  try {
    const body = req.body || {};
    const target = resolveSchoolId(req, body);
    if (target.status) return fail(res, target);
    const sectionId = Number(body.section_id);
    if (!Number.isInteger(sectionId)) return sendError(res, 400, 'VALIDATION', 'section_id required');
    const label = parseLabel(body.label);
    if (label.error) return sendError(res, 400, 'VALIDATION', label.error);
    const fieldType = body.field_type || 'text';
    if (!tpl.FIELD_TYPES.includes(fieldType)) {
      return sendError(res, 400, 'VALIDATION', `field_type must be one of ${tpl.FIELD_TYPES.join(', ')}`);
    }
    const opts = tpl.validateOptions(fieldType, body.options);
    if (!opts.ok) return sendError(res, 400, 'VALIDATION', opts.message);
    const key = body.item_key == null ? genKey('c') : String(body.item_key);
    if (!KEY_RE.test(key)) return sendError(res, 400, 'VALIDATION', 'item_key must match [A-Za-z0-9_]{1,60}');
    const sort = parseSort(body.sort_order, undefined);
    if (sort.error) return sendError(res, 400, 'VALIDATION', sort.error);

    const r = await tpl.resolveSectionForSchool(sectionId, target.schoolId);
    if (r.error) return mapResolveError(res, r.error);
    const sec = r.section;
    if (sec.deleted_at) return sendError(res, 404, 'NOT_FOUND', '섹션을 찾을 수 없습니다.');

    const counts = await tpl.countForSchool(target.schoolId);
    if (counts.items >= tpl.LIMITS.ITEMS_PER_SCHOOL) {
      return sendError(res, 400, 'VALIDATION', `항목은 학교당 최대 ${tpl.LIMITS.ITEMS_PER_SCHOOL}개입니다.`);
    }
    // item_key 는 card_payload.custom 의 평면 키 → 학교·양식 내 전역 유일
    const dup = await query(
      `SELECT 1 FROM counseling_form_items i
       JOIN counseling_form_sections s ON s.id = i.section_id
       WHERE s.school_id = $1 AND s.form_code = $2 AND i.item_key = $3`,
      [target.schoolId, sec.form_code, key]
    );
    if (dup.rows.length) return sendError(res, 409, 'CONFLICT', '이미 사용 중인 item_key 입니다.');

    let sortOrder = sort.value;
    if (sortOrder === undefined) {
      const m = await query(
        'SELECT COALESCE(MAX(sort_order), 0) + 10 AS n FROM counseling_form_items WHERE section_id = $1',
        [sec.id]
      );
      sortOrder = m.rows[0].n;
    }
    const ins = await query(
      `INSERT INTO counseling_form_items
         (section_id, school_id, item_key, label, field_type, options, required, sort_order, is_system)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,FALSE) RETURNING *`,
      [sec.id, target.schoolId, key, label.value, fieldType,
       opts.value ? JSON.stringify(opts.value) : null, Boolean(body.required), sortOrder]
    );
    await writeAudit({
      actorId: req.user.id, schoolId: target.schoolId, action: 'counseling.form.item.create',
      resource: `counseling_form_items:${ins.rows[0].id}`, payload: { label: label.value, field_type: fieldType },
      ip: requestIp(req),
    });
    res.status(201).json({ item: ins.rows[0] });
  } catch (err) {
    console.error('form item create error:', err);
    return sendError(res, 500, 'INTERNAL', '항목을 추가하지 못했습니다.');
  }
});

router.patch('/items/:id', auth, schoolScope, requireMenu('counseling', 'manage'), async (req, res) => {
  try {
    const body = req.body || {};
    const target = resolveSchoolId(req, { ...req.query, ...body });
    if (target.status) return fail(res, target);
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return sendError(res, 404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    const r = await tpl.resolveItemForSchool(id, target.schoolId);
    if (r.error) return mapResolveError(res, r.error);
    const item = r.item;
    if (item.deleted_at) return sendError(res, 404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    const sets = [];
    const params = [];
    if (body.sort_order !== undefined) {
      const s = parseSort(body.sort_order);
      if (s.error) return sendError(res, 400, 'VALIDATION', s.error);
      params.push(s.value); sets.push(`sort_order = $${params.length}`);
    }
    if (body.is_active !== undefined) {
      params.push(Boolean(body.is_active)); sets.push(`is_active = $${params.length}`);
    }
    if (!item.is_system) {
      if (body.label !== undefined) {
        const l = parseLabel(body.label);
        if (l.error) return sendError(res, 400, 'VALIDATION', l.error);
        params.push(l.value); sets.push(`label = $${params.length}`);
      }
      if (body.required !== undefined) {
        params.push(Boolean(body.required)); sets.push(`required = $${params.length}`);
      }
      if (body.options !== undefined) {
        const o = tpl.validateOptions(item.field_type, body.options);
        if (!o.ok) return sendError(res, 400, 'VALIDATION', o.message);
        params.push(o.value ? JSON.stringify(o.value) : null); sets.push(`options = $${params.length}::jsonb`);
      }
    }
    if (!sets.length) return sendError(res, 400, 'VALIDATION', 'no fields to update');
    params.push(item.id, target.schoolId);
    await query(
      `UPDATE counseling_form_items SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${params.length - 1} AND school_id = $${params.length}`,
      params
    );
    const fresh = await query('SELECT * FROM counseling_form_items WHERE id = $1', [item.id]);
    res.json({ item: fresh.rows[0] });
  } catch (err) {
    console.error('form item patch error:', err);
    return sendError(res, 500, 'INTERNAL', '항목을 수정하지 못했습니다.');
  }
});

router.delete('/items/:id', auth, schoolScope, requireMenu('counseling', 'manage'), async (req, res) => {
  try {
    const target = resolveSchoolId(req, { ...req.query, ...(req.body || {}) });
    if (target.status) return fail(res, target);
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return sendError(res, 404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    const raw = await query(
      `SELECT i.*, s.school_id AS sec_school_id FROM counseling_form_items i
       JOIN counseling_form_sections s ON s.id = i.section_id WHERE i.id = $1`,
      [id]
    );
    if (!raw.rows.length) return sendError(res, 404, 'NOT_FOUND', '항목을 찾을 수 없습니다.');
    const it = raw.rows[0];
    if (it.sec_school_id == null || it.is_system) {
      return sendError(res, 409, 'CONFLICT', '시스템 기본 항목은 삭제할 수 없습니다. 숨김(is_active=false)만 가능합니다.');
    }
    if (Number(it.sec_school_id) !== target.schoolId) {
      return sendError(res, 403, 'FORBIDDEN', '소속 학교 권한이 없습니다');
    }
    await query(
      `UPDATE counseling_form_items SET deleted_at = CURRENT_TIMESTAMP, is_active = FALSE,
         updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [id]
    );
    await writeAudit({
      actorId: req.user.id, schoolId: target.schoolId, action: 'counseling.form.item.delete',
      resource: `counseling_form_items:${id}`, payload: { item_key: it.item_key }, ip: requestIp(req),
    });
    res.json({ message: '항목이 삭제되었습니다.' });
  } catch (err) {
    console.error('form item delete error:', err);
    return sendError(res, 500, 'INTERNAL', '항목을 삭제하지 못했습니다.');
  }
});

module.exports = router;
