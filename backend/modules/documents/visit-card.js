'use strict';

/**
 * 기업 방문 조사 카드 PDF (REQ-JOB-008, DOC-001) — tmp-qa/forms/form1.pdf 구성.
 * payload 키(문서: docs/04-api-design.md "Company visit cards"):
 *  업체현황: company_name, ceo_name, biz_reg_no, homepage, address, phone, fax, industry,
 *            recruiter_name, recruiter_phone, business_desc, employee_count, email,
 *            military_exemption(designated|undesignated)
 *  구인사항: hire_count, work_location, hire_field, employment_form(regular|irregular), job_duty, preferences
 *  근로조건: salary, work_time, weekly_hours, daily_basic_hours, daily_overtime_hours, meal_time,
 *            ins_national_pension, ins_health, ins_employment, ins_industrial (bool),
 *            meal_provided, dormitory, commute_bus (bool), welfare_other
 *  전형사항: apply_period, apply_method, apply_documents, interview_date, join_date
 *  기타사항: etc_notes
 *  하단(컬럼): visitor_name, visitor_phone, visit_date
 */

const {
  H, T, C, TOKENS, drawTable, drawTitle, createSheetPdf, contentBox,
} = require('./form-sheet');
const { normalizeVisitPayload } = require('./visit-payload');
const { headerLogos } = require('./pdf-logos');

function s(v) {
  if (v == null) return '';
  return String(v);
}

function ymdKo(v) {
  if (!v) return '        년      월      일';
  const str = v instanceof Date
    ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
    : String(v).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!m) return str;
  return `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일`;
}

/**
 * @param {object} card  { payload, visitor_name, visitor_phone, visit_date, company_name? }
 * @param {{ schoolName?:string, watermark?:string, trace?:Array }} [opts]
 */
async function renderVisitCardPdf(card, opts = {}) {
  const p = normalizeVisitPayload(
    (card && card.payload && typeof card.payload === 'object') ? card.payload : {}
  );
  const trace = opts.trace || null;
  const { leftLogo, rightLogo } = headerLogos(opts);

  return createSheetPdf((doc, fonts) => {
    const box = contentBox(doc);
    const sideW = 28; // 세로 섹션 헤더(업체현황 등) — 글자 중앙 정렬 여유
    const lw = 76;
    const vw = (box.width - sideW - lw * 2) / 2;
    const colWidths = [sideW, lw, vw, lw, vw];

    // 취업상담카드와 같은 머리글: 좌 푸른등대 · 우 전주공고 로고 + 중앙 제목
    drawTitle(doc, fonts, '기업 방문 조사 카드', {
      leftLogo,
      rightLogo,
      logoHeight: 26,
      logoMaxW: 112,
      afterGap: 5,
      topText: opts.schoolName || '',
    });

    const rows = [];
    // 섹션: 첫 행에 세로 병합 헤더(rowSpan) 부착
    function section(title, sectionRows) {
      sectionRows.forEach((cells, i) => {
        const arr = Array.isArray(cells) ? cells : cells.cells;
        const minH = Array.isArray(cells) ? undefined : cells.minH;
        const full = i === 0
          ? [H(title, { rowSpan: sectionRows.length, stack: true, align: 'center', valign: 'middle', size: 9 }), ...arr]
          : arr;
        rows.push(minH ? { cells: full, minH } : full);
      });
    }
    const kv = (label, text, o = {}) => [H(label), T(s(text), o)];
    const kvWide = (label, text, o = {}) => [H(label), T(s(text), { colSpan: 3, ...o })];
    const checks = (label, items, o = {}) => [H(label), C(items, { colSpan: 3, ...o })];
    const two = (a, b) => [...a, ...b];

    section('업체현황', [
      two(kv('사업체명', p.company_name || card.company_name), kv('대표자성명', p.ceo_name)),
      two(kv('사업자\n등록번호', p.biz_reg_no), kv('홈페이지', p.homepage)),
      kvWide('주    소', p.address),
      two(kv('전화번호', p.phone), kv('FAX', p.fax)),
      two(kv('업    종', p.industry), kv('채용담당자\n직·성명', p.recruiter_name)),
      two(kv('사업내용', p.business_desc, { minH: 24 }), kv('전화번호', p.recruiter_phone)),
      two(kv('종업원수', p.employee_count), kv('이메일', p.email)),
      checks('병역특례', [
        { label: '지정', checked: p.military_exemption === 'designated' },
        { label: '미지정', checked: p.military_exemption === 'undesignated' },
      ]),
    ]);

    section('구인사항', [
      two(kv('채용인원', p.hire_count), kv('근무예정지', p.work_location)),
      two(kv('채용분야', p.hire_field), [H('근무형태'), C([
        { label: '정규직', checked: p.employment_form === 'regular' },
        { label: '비정규직', checked: p.employment_form === 'irregular' },
      ])]),
      { cells: kvWide('직무내용', p.job_duty), minH: 36 },
      { cells: kvWide('우대사항/\n전공학과', p.preferences), minH: 32 },
    ]);

    section('근로조건', [
      kvWide('급 여 액', p.salary),
      two(kv('근무시간', p.work_time), kv('식사시간\n(휴게시간 포함)', p.meal_time)),
      two(kv('주 근로시간', p.weekly_hours ? `${p.weekly_hours} 시간` : ''), kv('일 기본·연장\n근로시간', [
        p.daily_basic_hours ? `기본 ${p.daily_basic_hours}시간` : '',
        p.daily_overtime_hours ? `연장 ${p.daily_overtime_hours}시간` : '',
      ].filter(Boolean).join(' / '))),
      checks('복리후생\n(4대보험)', [
        { label: '국민연금', checked: !!p.ins_national_pension },
        { label: '건강보험', checked: !!p.ins_health },
        { label: '고용보험', checked: !!p.ins_employment },
        { label: '산재보험', checked: !!p.ins_industrial },
      ]),
      checks('복리후생\n(기타)', [
        { label: '중식제공', checked: !!p.meal_provided },
        { label: '기숙사제공', checked: !!p.dormitory },
        { label: '통근버스', checked: !!p.commute_bus },
        { label: `그 외: ${s(p.welfare_other) || '________'}`, checked: !!s(p.welfare_other) },
      ]),
    ]);

    section('전형사항', [
      two(kv('접수기간', p.apply_period), kv('접수방법', p.apply_method)),
      kvWide('접수서류', p.apply_documents),
      two(kv('면접예정일', p.interview_date), kv('입사예정일', p.join_date)),
    ]);

    section('기타사항', [
      { cells: kvWide('기타', p.etc_notes), minH: 44 },
    ]);

    // 하단: 방문자 (세로 섹션 열을 쓰지 않으므로 colSpan 로 전체 폭)
    rows.push([
      H('방문자 성명', { colSpan: 2 }), T(s(card.visitor_name), {}),
      H('연락처'), T(s(card.visitor_phone)),
    ]);
    rows.push([
      H('방 문 일', { colSpan: 2 }), T(ymdKo(card.visit_date), { colSpan: 3 }),
    ]);

    // form1 은 1쪽 양식 — 행 높이를 낮춰 한 장에 맞춘다
    drawTable(doc, fonts, { colWidths, rows, size: 8.5, trace, minRowH: 17 });
  }, {
    margin: 34,
    footer: opts.schoolName || '기업 방문 조사 카드',
    title: '기업 방문 조사 카드',
    watermark: opts.watermark || null,
  });
}

module.exports = { renderVisitCardPdf };
