'use strict';

/**
 * 상담 대장 PDF (REQ-CNS-010/008, DOC-001) — new-form.pdf(고졸자 후속관리 상담 대장) 외관.
 * A4 가로, 10행/쪽, 빈 행 채움. 열: 순 / 방문일자 / 성명 / 졸업학교(본교·타교) / 졸업연도 / 전공(학과) / 방문목적 / 방식 / 비고
 */

const {
  H, T, C, TOKENS, checkItems, drawTable, drawTitle, createSheetPdf, contentBox,
} = require('./form-sheet');

const ROWS_PER_PAGE = 10;

const PURPOSES = [
  { value: 'facility', label: '시설·공간 이용' },
  { value: 'counsel', label: '취업상담' },
  { value: 'interview', label: '면접지도' },
  { value: 'resume', label: '이력서·자기소개서 지도' },
  { value: 'simple', label: '단순방문' },
];

const PURPOSE_CODES = PURPOSES.map((p) => p.value);

const MODES = [{ value: 'online', label: '온라인' }, { value: 'offline', label: '오프라인' }];

function fmtDate(v) {
  if (!v) return '';
  if (typeof v === 'string') return v.slice(0, 10);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function entryRow(e, seq) {
  const scope = e ? e.grad_school_scope : null;
  const purposeSel = e && Array.isArray(e.purposes) ? e.purposes : [];
  const purposeChecks = checkItems(PURPOSES, purposeSel);
  if (e && e.purpose_other) purposeChecks.push({ label: `기타: ${e.purpose_other}`, checked: true });
  return {
    cells: [
      T(e && e.seq_no != null ? e.seq_no : seq, { align: 'center', valign: 'middle' }),
      T(e ? fmtDate(e.visit_date) : '', { align: 'center', valign: 'middle' }),
      T(e ? e.student_name : '', { align: 'center', valign: 'middle' }),
      {
        text: e ? (e.grad_school_name || '') : '',
        checks: [{ label: '본교', checked: scope === 'own' }, { label: '타교', checked: scope === 'other' }],
        valign: 'middle',
      },
      T(e && e.graduation_year ? e.graduation_year : '', { align: 'center', valign: 'middle' }),
      T(e ? (e.major || '') : '', { valign: 'middle' }),
      C(purposeChecks, { size: 8 }),
      C(checkItems(MODES, e ? e.counsel_mode : null), { size: 8 }),
      T(e ? (e.note || '') : '', { valign: 'middle', size: 8 }),
    ],
    minH: 43,
  };
}

/**
 * @param {{ schoolName:string, periodLabel:string, entries:Array, trace?:Array }} p
 */
async function renderLedgerPdf({ schoolName, periodLabel, entries, trace }) {
  const list = Array.isArray(entries) ? entries : [];
  const pages = Math.max(1, Math.ceil(list.length / ROWS_PER_PAGE));
  const title = `${schoolName || ''} 고졸자 후속관리 상담 대장`.trim();

  return createSheetPdf((doc, fonts) => {
    const box = contentBox(doc);
    const colWidths = [28, 62, 58, 150, 46, 90, 190, 62, 96];
    const scale = box.width / colWidths.reduce((a, b) => a + b, 0);
    const cols = colWidths.map((w) => w * scale);
    const head = [
      H('순'), H('방문일자'), H('성명'), H('졸업학교\n(본교/타교)'), H('졸업\n연도'),
      H('전공\n(학과)'), H('방문목적'), H('방식\n(온/오프)'), H('비고'),
    ];

    for (let pg = 0; pg < pages; pg += 1) {
      if (pg > 0) doc.addPage();
      const y = drawTitle(doc, fonts, title, { size: 16, rightText: periodLabel || '' });
      const rows = [{ cells: head.map((c) => ({ ...c })), minH: 26 }];
      for (let i = 0; i < ROWS_PER_PAGE; i += 1) {
        const idx = pg * ROWS_PER_PAGE + i;
        rows.push(entryRow(list[idx] || null, idx + 1));
      }
      drawTable(doc, fonts, {
        x: box.left, y, colWidths: cols, rows, size: 9, trace, bottom: box.bottom + 18,
      });
    }
  }, { layout: 'landscape', margin: 30, footer: title, title });
}

module.exports = { renderLedgerPdf, PURPOSES, PURPOSE_CODES, ROWS_PER_PAGE, MODES };
