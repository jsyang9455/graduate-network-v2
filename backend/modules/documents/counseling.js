'use strict';

const { packDocx, p, h1, h2, kvTable } = require('./docx');
const {
  H, T, C, P, TOKENS, checkItems, drawTable, drawTitle, createSheetPdf, normalizePhotos, contentBox,
} = require('./form-sheet');

function formatDate(value) {
  if (!value) return '-';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function journalKindTitle(kind) {
  return kind === 'confirm' ? '상담확인서' : '상담일지';
}

const MODE_OPTIONS = [{ value: 'online', label: '온라인' }, { value: 'offline', label: '오프라인' }];

function modeLabel(mode) {
  const f = MODE_OPTIONS.find((o) => o.value === mode);
  return f ? f.label : '-';
}

function customRowsFor(template, custom, sectionKey, helpers) {
  // template 은 form-template.loadTemplate(..., {includeDeleted:true}) 결과(journal)
  const out = [];
  const hidden = new Set();
  for (const sec of (template && template.sections) || []) {
    for (const it of sec.items || []) {
      if (it.is_system && !it.is_active) hidden.add(it.item_key);
    }
  }
  const extra = [];
  for (const sec of (template && template.sections) || []) {
    if (sec.deleted_at && !sec.is_system) continue;
    for (const it of sec.items || []) {
      if (it.is_system) continue;
      const v = custom ? custom[it.item_key] : undefined;
      const has = Array.isArray(v) ? v.length > 0 : (v != null && String(v).trim() !== '');
      if (it.deleted_at && !has) continue;
      if (!it.deleted_at && !it.is_active) continue;
      if (sectionKey === 'content' && sec.is_system && sec.section_key === 'content') out.push({ it, v });
      else if (sectionKey === 'basic' && sec.is_system && sec.section_key === 'basic') out.push({ it, v });
      else if (sectionKey === 'extra' && !sec.is_system) extra.push({ it, v, section: sec });
    }
  }
  return { hidden, rows: sectionKey === 'extra' ? extra : out, helpers };
}

/**
 * 상담일지/상담확인서 PDF — 공통 표형 레이아웃 (REQ-DOC-001, CNS-004/007/008)
 * opts: { kind, photos: Buffer[≤4], schoolName, template(journal), trace }
 */
async function renderCounselingPdf(journal, opts = {}) {
  const kind = opts.kind || 'journal';
  const trace = opts.trace || null;
  const customVals = (journal.card_payload && journal.card_payload.custom) || {};
  const { customValueCells } = require('./employment-card');

  return createSheetPdf((doc, fonts) => {
    const box = contentBox(doc);
    const colWidths = [78, (box.width - 156) / 2, 78, (box.width - 156) / 2];
    drawTitle(doc, fonts, journalKindTitle(kind), { topText: opts.schoolName || '' });

    const hiddenInfo = customRowsFor(opts.template, customVals, 'none');
    const vis = (k) => !hiddenInfo.hidden.has(k);
    const rows = [];
    const secHead = (t) => ({ cells: [H(t, { colSpan: 4, align: 'left', valign: 'middle' })], minH: 20 });
    const pair = (key, label, text, span = 1, extra = {}) => (vis(key)
      ? [H(label), T(text, { colSpan: span, ...extra })]
      : [H(''), T('', { colSpan: span })]);

    rows.push(secHead('상담 기본 정보'));
    rows.push([...pair('counseling_date', '상담 일자', formatDate(journal.counseling_date)), ...pair('type', '유형', journal.type || '-')]);
    rows.push([...pair('student_name', '학생', journal.student_name || '-'), ...pair('teacher_name', '담당 교사', journal.teacher_name || '-')]);
    if (vis('counsel_mode')) {
      rows.push([H('온라인/오프라인'), C(checkItems(MODE_OPTIONS, journal.counsel_mode), { colSpan: 3 })]);
    }
    for (const { it, v } of customRowsFor(opts.template, customVals, 'basic').rows) {
      rows.push([H(it.label), customValueCells(it, v)]);
    }
    rows.push({ cells: [H('사진\n(최대 4장)'), P(normalizePhotos(opts.photos), { colSpan: 3 })] });

    rows.push(secHead('상담 내용'));
    if (vis('title')) rows.push([H('제목'), T(journal.title || '', { colSpan: 3 })]);
    if (vis('content')) rows.push({ cells: [H('상담 내용'), T(journal.content || '', { colSpan: 3, minH: 150 })] });
    if (vis('action_taken') && journal.action_taken) {
      rows.push({ cells: [H('조치'), T(journal.action_taken, { colSpan: 3, minH: 44 })] });
    }
    if (vis('follow_up') && (journal.follow_up || journal.follow_up_at)) {
      const fu = [journal.follow_up_at ? `일자: ${formatDate(journal.follow_up_at)}` : '', journal.follow_up || '']
        .filter(Boolean).join('\n');
      rows.push({ cells: [H('후속 일정'), T(fu, { colSpan: 3, minH: 32 })] });
    }
    for (const { it, v } of customRowsFor(opts.template, customVals, 'content').rows) {
      rows.push([H(it.label), customValueCells(it, v)]);
    }
    const extras = customRowsFor(opts.template, customVals, 'extra').rows;
    const bySec = new Map();
    extras.forEach((e) => {
      if (!bySec.has(e.section.id)) bySec.set(e.section.id, { section: e.section, list: [] });
      bySec.get(e.section.id).list.push(e);
    });
    for (const { section, list } of bySec.values()) {
      rows.push(secHead(section.title));
      list.forEach(({ it, v }) => rows.push([H(it.label), customValueCells(it, v)]));
    }
    if (kind === 'confirm') {
      rows.push({ cells: [H('확인 서명'), T('', { colSpan: 3, minH: 40 })] });
    }

    drawTable(doc, fonts, { colWidths, rows, size: TOKENS.BODY_SIZE, trace });

    doc.font(fonts.regular).fontSize(8).fillColor(TOKENS.MUTED);
    const y = Math.min(doc.y + 8, box.bottom - 12);
    doc.text(
      `작성일: ${formatDate(journal.created_at || new Date())}   |   JJOBB 전북지역 졸업생 취업지원플랫폼에서 발급`,
      box.left, y, { width: box.width, height: 12, align: 'right' }
    );
  }, { footer: opts.schoolName || journalKindTitle(kind), title: journalKindTitle(kind) });
}

async function renderCounselingDocx(journal, { kind = 'journal' } = {}) {
  const children = [
    h1(journalKindTitle(kind)),
    h2('기본 정보'),
    kvTable([
      ['상담 일자', formatDate(journal.counseling_date)],
      ['유형', journal.type || '-'],
      ['학생', journal.student_name || '-'],
      ['담당 교사', journal.teacher_name || '-'],
      ['온라인/오프라인', modeLabel(journal.counsel_mode)],
      ['제목', journal.title || '-'],
    ]),
    h2('상담 내용'),
    p(journal.content || ''),
  ];
  if (journal.action_taken) {
    children.push(h2('조치'), p(journal.action_taken));
  }
  if (journal.follow_up || journal.follow_up_at) {
    children.push(h2('후속 일정'));
    if (journal.follow_up_at) children.push(p(`일자: ${formatDate(journal.follow_up_at)}`));
    if (journal.follow_up) children.push(p(journal.follow_up));
  }
  children.push(p(`작성일: ${formatDate(journal.created_at || new Date())}`));
  children.push(p('본 문서는 전북지역 졸업생 취업지원플랫폼에서 발급되었습니다.'));
  return packDocx(children);
}

module.exports = { renderCounselingPdf, renderCounselingDocx, formatDate };
