'use strict';

/**
 * REQ-CNS-009 — 상담 양식(섹션/항목) 템플릿 서비스.
 * - school_id NULL = 시스템 기본(is_system, 삭제 불가·숨김만)
 * - 학교별 첫 수정 시 시스템 기본을 학교로 복제(copy-on-write)
 * - 관리자 추가 항목은 소프트 삭제(deleted_at): 과거 일지의 card_payload.custom 값 보존 렌더용
 */

const { query } = require('../../config/database');

const FORM_CODES = ['journal', 'card'];
const FIELD_TYPES = ['text', 'textarea', 'checkbox_group', 'radio', 'date'];
const LIMITS = Object.freeze({
  SECTIONS_PER_SCHOOL: 20,
  ITEMS_PER_SCHOOL: 200,
  LABEL_MAX: 100,
  OPTIONS_MAX: 30,
  OPTION_LEN_MAX: 50,
});

function parseOptions(raw) {
  if (raw == null) return null;
  const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!Array.isArray(arr)) return null;
  return arr;
}

function validateOptions(fieldType, options) {
  if (fieldType !== 'checkbox_group' && fieldType !== 'radio') return { ok: true, value: null };
  if (!Array.isArray(options) || !options.length) {
    return { ok: false, message: 'options는 checkbox_group/radio 에 1개 이상 필요합니다' };
  }
  if (options.length > LIMITS.OPTIONS_MAX) {
    return { ok: false, message: `options는 최대 ${LIMITS.OPTIONS_MAX}개입니다` };
  }
  const clean = [];
  for (const o of options) {
    const s = String(typeof o === 'object' && o ? (o.label ?? o.value ?? '') : o).trim();
    if (!s || s.length > LIMITS.OPTION_LEN_MAX) {
      return { ok: false, message: `option 라벨은 1~${LIMITS.OPTION_LEN_MAX}자입니다` };
    }
    clean.push(s);
  }
  return { ok: true, value: clean };
}

async function schoolHasTemplate(schoolId, formCode) {
  const r = await query(
    `SELECT 1 FROM counseling_form_sections WHERE school_id = $1 AND form_code = $2 LIMIT 1`,
    [schoolId, formCode]
  );
  return r.rows.length > 0;
}

/** 시스템 기본 → 학교 복제 (이미 있으면 no-op). 멱등. */
async function ensureSchoolTemplate(schoolId, formCode) {
  if (await schoolHasTemplate(schoolId, formCode)) return false;
  await query(
    `INSERT INTO counseling_form_sections
       (school_id, form_code, section_key, title, sort_order, is_system, is_active)
     SELECT $1, form_code, section_key, title, sort_order, TRUE, is_active
     FROM counseling_form_sections
     WHERE school_id IS NULL AND form_code = $2 AND deleted_at IS NULL
     ON CONFLICT DO NOTHING`,
    [schoolId, formCode]
  );
  await query(
    `INSERT INTO counseling_form_items
       (section_id, school_id, item_key, label, field_type, options, required, sort_order, is_system, is_active)
     SELECT ns.id, $1, i.item_key, i.label, i.field_type, i.options, i.required, i.sort_order, TRUE, i.is_active
     FROM counseling_form_items i
     JOIN counseling_form_sections os ON os.id = i.section_id AND os.school_id IS NULL AND os.form_code = $2
     JOIN counseling_form_sections ns
       ON ns.school_id = $1 AND ns.form_code = os.form_code AND ns.section_key = os.section_key
     WHERE i.deleted_at IS NULL
     ON CONFLICT DO NOTHING`,
    [schoolId, formCode]
  );
  return true;
}

function shapeTemplate(sections, items, { includeDeleted = false } = {}) {
  const bySection = new Map();
  for (const it of items) {
    if (!includeDeleted && it.deleted_at) continue;
    if (!bySection.has(it.section_id)) bySection.set(it.section_id, []);
    bySection.get(it.section_id).push({
      id: it.id,
      section_id: it.section_id,
      item_key: it.item_key,
      label: it.label,
      field_type: it.field_type,
      options: parseOptions(it.options),
      required: it.required,
      sort_order: it.sort_order,
      is_system: it.is_system,
      is_active: it.is_active,
      deleted_at: it.deleted_at || null,
    });
  }
  return sections
    .filter((s) => includeDeleted || !s.deleted_at)
    .map((s) => ({
      id: s.id,
      school_id: s.school_id,
      form_code: s.form_code,
      section_key: s.section_key,
      title: s.title,
      sort_order: s.sort_order,
      is_system: s.is_system,
      is_active: s.is_active,
      deleted_at: s.deleted_at || null,
      items: (bySection.get(s.id) || []).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
    }))
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
}

/**
 * 학교 템플릿(없으면 시스템 기본). includeDeleted=true 는 PDF 렌더용(삭제 항목 값 보존).
 */
async function loadTemplate(schoolId, formCode, opts = {}) {
  const useSchool = schoolId != null && await schoolHasTemplate(schoolId, formCode);
  const scopeSql = useSchool ? 's.school_id = $1' : 's.school_id IS NULL';
  const params = useSchool ? [schoolId, formCode] : [formCode];
  const fc = useSchool ? '$2' : '$1';
  const sections = await query(
    `SELECT s.* FROM counseling_form_sections s WHERE ${scopeSql} AND s.form_code = ${fc} ORDER BY s.sort_order, s.id`,
    params
  );
  const items = sections.rows.length
    ? await query(
      `SELECT i.* FROM counseling_form_items i WHERE i.section_id = ANY($1::int[]) ORDER BY i.sort_order, i.id`,
      [sections.rows.map((s) => s.id)]
    )
    : { rows: [] };
  return {
    source: useSchool ? 'school' : 'system',
    sections: shapeTemplate(sections.rows, items.rows, opts),
  };
}

/** 해당 id 가 시스템(school_id NULL) 이면 학교 복제 후 학교 쪽 id 로 매핑. */
async function resolveSectionForSchool(sectionId, schoolId) {
  const r = await query('SELECT * FROM counseling_form_sections WHERE id = $1', [sectionId]);
  if (!r.rows.length) return { error: 'NOT_FOUND' };
  const sec = r.rows[0];
  if (sec.school_id == null) {
    if (schoolId == null) return { error: 'NO_SCHOOL' };
    await ensureSchoolTemplate(schoolId, sec.form_code);
    const m = await query(
      `SELECT * FROM counseling_form_sections WHERE school_id = $1 AND form_code = $2 AND section_key = $3`,
      [schoolId, sec.form_code, sec.section_key]
    );
    if (!m.rows.length) return { error: 'NOT_FOUND' };
    return { section: m.rows[0] };
  }
  if (schoolId == null || Number(sec.school_id) !== Number(schoolId)) return { error: 'FORBIDDEN' };
  return { section: sec };
}

async function resolveItemForSchool(itemId, schoolId) {
  const r = await query(
    `SELECT i.*, s.school_id AS sec_school_id, s.form_code, s.section_key
     FROM counseling_form_items i JOIN counseling_form_sections s ON s.id = i.section_id
     WHERE i.id = $1`,
    [itemId]
  );
  if (!r.rows.length) return { error: 'NOT_FOUND' };
  const it = r.rows[0];
  if (it.sec_school_id == null) {
    if (schoolId == null) return { error: 'NO_SCHOOL' };
    await ensureSchoolTemplate(schoolId, it.form_code);
    const m = await query(
      `SELECT i.* FROM counseling_form_items i
       JOIN counseling_form_sections s ON s.id = i.section_id
       WHERE s.school_id = $1 AND s.form_code = $2 AND s.section_key = $3 AND i.item_key = $4`,
      [schoolId, it.form_code, it.section_key, it.item_key]
    );
    if (!m.rows.length) return { error: 'NOT_FOUND' };
    return { item: m.rows[0] };
  }
  if (schoolId == null || Number(it.sec_school_id) !== Number(schoolId)) return { error: 'FORBIDDEN' };
  return { item: it };
}

async function countForSchool(schoolId) {
  const s = await query(
    `SELECT COUNT(*)::int AS n FROM counseling_form_sections WHERE school_id = $1 AND deleted_at IS NULL`,
    [schoolId]
  );
  const i = await query(
    `SELECT COUNT(*)::int AS n FROM counseling_form_items WHERE school_id = $1 AND deleted_at IS NULL`,
    [schoolId]
  );
  return { sections: s.rows[0].n, items: i.rows[0].n };
}

module.exports = {
  FORM_CODES,
  FIELD_TYPES,
  LIMITS,
  validateOptions,
  ensureSchoolTemplate,
  loadTemplate,
  resolveSectionForSchool,
  resolveItemForSchool,
  countForSchool,
};
