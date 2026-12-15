'use strict';

const fs = require('fs');
const path = require('path');
const { packDocx, p, h1, h2, kvTable } = require('./docx');
const {
  H, T, C, P, TOKENS, checkItems, drawTable, drawTitle, createSheetPdf, normalizePhotos, contentBox,
} = require('./form-sheet');

const PDF_LOGO_DIR = path.join(__dirname, '../../assets/pdf-logos');
const LOGO_LEFT = path.join(PDF_LOGO_DIR, 'pureun-deungdae.jpg');   // 푸른등대 한국장학재단
const LOGO_RIGHT = path.join(PDF_LOGO_DIR, 'jeonju-technical.jpg'); // 전주공업고등학교

function resolvePdfLogo(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) return filePath;
  } catch (_) { /* ignore */ }
  return null;
}

function mark(on) {
  return on ? '☑' : '☐';
}

function listMarks(options, selected) {
  const set = new Set(Array.isArray(selected) ? selected : (selected ? [selected] : []));
  return options.map((o) => `${mark(set.has(o.value || o))} ${o.label || o}`).join('  ');
}

function val(card, key, fallback = '') {
  const v = card && card[key];
  if (v == null || v === '') return fallback;
  return String(v);
}

const COUNSEL_MODES = ['online', 'offline'];

/** DATE 컬럼(pg → 로컬 Date) 또는 문자열 → YYYY-MM-DD */
function ymd(v) {
  if (!v) return '';
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v).slice(0, 10);
}

/** methods[](대면/온라인) → counsel_mode. 둘 다/없음이면 null. */
function deriveCounselMode(methods) {
  const m = Array.isArray(methods) ? methods : [];
  const on = m.includes('online');
  const off = m.includes('face');
  if (on && !off) return 'online';
  if (off && !on) return 'offline';
  return null;
}

function syncMethods(methods, mode) {
  const m = Array.isArray(methods) ? [...methods] : [];
  if (mode === 'online' && !m.includes('online')) m.push('online');
  if (mode === 'offline' && !m.includes('face')) m.push('face');
  return m;
}

function buildCardView(journal, student, cardIn = {}) {
  const s = student || {};
  const j = journal || {};
  const card = { ...cardIn };
  // counsel_mode 가 진실(D-3). 없으면 methods 에서 유도.
  const counselMode = COUNSEL_MODES.includes(j.counsel_mode)
    ? j.counsel_mode
    : (COUNSEL_MODES.includes(card.counsel_mode) ? card.counsel_mode : deriveCounselMode(card.methods));
  // 프로필(학생) 자동기입 우선, 없으면 일지 스냅샷. card 덮어쓰기는 교사 수정본.
  return {
    school_name: val(card, 'school_name', s.school_name || j.school_name || ''),
    counseling_date: val(card, 'counseling_date', ymd(j.counseling_date)),
    counseling_time: val(card, 'counseling_time', ''),
    counselor_name: val(card, 'counselor_name', j.teacher_name || ''),
    place: val(card, 'place', ''),
    session_round: card.session_round || [],
    aftercare: !!card.aftercare,
    counsel_mode: counselMode,
    methods: syncMethods(card.methods, counselMode),
    method_other: val(card, 'method_other', ''),
    types: card.types || [],
    student_name: val(card, 'student_name', s.name || j.student_name || ''),
    phone: val(card, 'phone', s.phone || ''),
    graduation_year: val(card, 'graduation_year', s.graduation_year != null ? String(s.graduation_year) : ''),
    major: val(card, 'major', s.major || s.department_name || ''),
    region: val(card, 'region', ''),
    status: card.status || [],
    status_other: val(card, 'status_other', ''),
    privacy_done: card.privacy_done != null ? !!card.privacy_done : !!s.privacy_consent_at,
    privacy_later: !!card.privacy_later,
    hope_job: val(card, 'hope_job', s.desired_job || ''),
    hope_duty: val(card, 'hope_duty', ''),
    hope_industry: val(card, 'hope_industry', ''),
    hope_salary_year: val(card, 'hope_salary_year', ''),
    hope_salary_month: val(card, 'hope_salary_month', ''),
    employment_type: card.employment_type || [],
    hope_areas: card.hope_areas || [],
    hope_area_other: val(card, 'hope_area_other', ''),
    work_form: card.work_form || [],
    commute: card.commute || [],
    dorm: card.dorm || [],
    priority: card.priority || [],
    resume: card.resume || [],
    cover_letter: card.cover_letter || [],
    interview_prep: card.interview_prep || [],
    apply_has: card.apply_has,
    apply_count: val(card, 'apply_count', ''),
    interview_exp: card.interview_exp || [],
    job_search: card.job_search || [],
    certificates: Array.isArray(card.certificates) ? card.certificates : [],
    info_channels: card.info_channels || [],
    info_other: val(card, 'info_other', ''),
    topics: card.topics || [],
    topic_other: val(card, 'topic_other', ''),
    request_content: val(card, 'request_content', j.content || ''),
    difficulties: val(card, 'difficulties', ''),
    improvements: val(card, 'improvements', j.action_taken || ''),
    prep_level: card.prep_level || '',
    will_level: card.will_level || '',
    goal_clarity: card.goal_clarity || '',
    doc_ready: card.doc_ready || '',
    interview_ready: card.interview_ready || '',
    realism: card.realism || '',
    match: card.match || [],
    type_class: card.type_class || [],
    summary: val(card, 'summary', j.follow_up || ''),
    custom: card.custom && typeof card.custom === 'object' && !Array.isArray(card.custom) ? card.custom : {},
    photo_path: card.photo_path || null,
  };
}

// ── 옵션 정의 (form2 원본과 동일) ─────────────────────────────
const OPT = {
  session_round: [{ value: '1', label: '1회차' }, { value: '2', label: '2회차' }, { value: '3plus', label: '3회차 이상' }],
  methods: [
    { value: 'face', label: '대면' }, { value: 'phone', label: '전화' },
    { value: 'online', label: '온라인' }, { value: 'sms', label: '문자' },
  ],
  counsel_mode: [{ value: 'online', label: '온라인' }, { value: 'offline', label: '오프라인' }],
  types: [
    { value: 'new', label: '신규상담' }, { value: 're', label: '재상담' },
    { value: 'company', label: '기업추천' }, { value: 'change', label: '이직상담' },
    { value: 'after', label: '취업 후 관리' },
  ],
  status: [
    { value: 'unemployed', label: '미취업' }, { value: 'employed', label: '재직 중' },
    { value: 'change_hope', label: '이직 희망' }, { value: 'parttime', label: '아르바이트 중' },
    { value: 'study', label: '진학 준비' }, { value: 'cert', label: '자격증 준비' },
    { value: 'military', label: '군입대 예정' },
  ],
  employment_type: [
    { value: 'full', label: '정규직' }, { value: 'contract', label: '계약직' },
    { value: 'intern', label: '인턴' }, { value: 'any', label: '무관' },
  ],
  hope_areas: [
    { value: 'jb', label: '전북' }, { value: 'jj', label: '전주' }, { value: 'ik', label: '익산' },
    { value: 'gs', label: '군산' }, { value: 'wj', label: '완주' }, { value: 'sudo', label: '수도권' },
    { value: 'chung', label: '충청권' }, { value: 'gyeong', label: '경상권' }, { value: 'all', label: '전국 가능' },
  ],
  work_form: [
    { value: 'day', label: '주간' }, { value: 'shift', label: '교대 가능' },
    { value: 'night', label: '야간 가능' }, { value: 'weekend', label: '주말 가능' },
  ],
  commute: [
    { value: 'car', label: '자차' }, { value: 'transit', label: '대중교통' },
    { value: 'bus', label: '통근버스 필요' }, { value: 'dorm_need', label: '기숙사 필요' },
  ],
  dorm: [{ value: 'need', label: '필요' }, { value: 'no', label: '불필요' }, { value: 'ok', label: '있으면 가능' }],
  priority: [
    { value: 'pay', label: '연봉' }, { value: 'stable', label: '안정성' }, { value: 'welfare', label: '복지' },
    { value: 'area', label: '근무지역' }, { value: 'fit', label: '직무 적성' }, { value: 'size', label: '회사 규모' },
    { value: 'hours', label: '근무시간' }, { value: 'long', label: '장기근속' },
  ],
  doc4: [
    { value: 'done', label: '작성 완료' }, { value: 'ing', label: '작성 중' },
    { value: 'none', label: '미작성' }, { value: 'fix', label: '수정 필요' },
  ],
  interview_prep: [
    { value: 'done', label: '준비 완료' }, { value: 'basic', label: '기본답변 준비 중' },
    { value: 'lack', label: '준비 부족' }, { value: 'none', label: '경험 없음' },
  ],
  interview_exp: [{ value: 'yes', label: '있음' }, { value: 'no', label: '없음' }, { value: 'soon', label: '면접 예정' }],
  job_search: [
    { value: 'active', label: '적극적' }, { value: 'mid', label: '보통' },
    { value: 'low', label: '소극적' }, { value: 'none', label: '거의 없음' },
  ],
  info_channels: [
    { value: 'school', label: '학교' }, { value: 'worknet', label: '워크넷' },
    { value: 'saramin', label: '사람인' }, { value: 'jjobb', label: 'JJOBB' },
    { value: 'jobkorea', label: '잡코리아' }, { value: 'homepage', label: '기업 홈페이지' },
    { value: 'acquaintance', label: '지인 소개' }, { value: 'sns', label: 'SNS/기타' },
  ],
  topics: [
    { value: 'direction', label: '취업 방향 설정' }, { value: 'duty', label: '희망 직무 상담' },
    { value: 'resume', label: '이력서' }, { value: 'cover', label: '자기소개서' },
    { value: 'interview', label: '면접 준비' }, { value: 'company', label: '기업 추천' },
    { value: 'cert', label: '자격증' }, { value: 'condition', label: '근무조건 조정' },
    { value: 'change', label: '이직' }, { value: 'adapt', label: '취업 후 적응' },
  ],
  prep_level: [{ value: 'high', label: '상' }, { value: 'mid', label: '중' }, { value: 'low', label: '하' }],
  will_level: [
    { value: 'high', label: '높음' }, { value: 'mid', label: '보통' },
    { value: 'low', label: '낮음' }, { value: 'check', label: '확인 필요' },
  ],
  goal_clarity: [{ value: 'clear', label: '명확함' }, { value: 'mid', label: '보통' }, { value: 'unclear', label: '불명확함' }],
  doc_ready: [
    { value: 'good', label: '우수' }, { value: 'mid', label: '보통' },
    { value: 'poor', label: '미흡' }, { value: 'none', label: '미작성' },
  ],
  interview_ready: [
    { value: 'good', label: '우수' }, { value: 'mid', label: '보통' },
    { value: 'poor', label: '미흡' }, { value: 'none', label: '경험 없음' },
  ],
  realism: [{ value: 'ok', label: '현실적' }, { value: 'part', label: '일부 조정 필요' }, { value: 'need', label: '조정 필요' }],
  match: [
    { value: 'now', label: '즉시 추천 가능' }, { value: 'docs', label: '서류 보완 후 추천' },
    { value: 'interview', label: '면접 준비 후 추천' }, { value: 'career', label: '진로상담 후 추천' },
    { value: 'long', label: '장기 관리 필요' },
  ],
  type_class: [
    { value: 'ready', label: '즉시 취업 가능형' }, { value: 'docs', label: '서류 보완형' },
    { value: 'interview', label: '면접 준비형' }, { value: 'cert', label: '자격증 보완형' },
    { value: 'undecided', label: '진로 미결정형' }, { value: 'long_unemp', label: '장기 미취업형' },
    { value: 'change', label: '이직 희망형' }, { value: 'retain', label: '취업 후 유지관리형' },
  ],
};

const OTHER = (label) => ({ label, plain: true });

function withOther(items, text, label = '기타') {
  return [...items, { label: `${label}: ${text || '________'}`, checked: !!text }];
}

function customValueCells(item, value) {
  const type = item.field_type;
  if (type === 'checkbox_group' || type === 'radio') {
    const opts = Array.isArray(item.options) ? item.options : [];
    return C(checkItems(opts, value), { colSpan: 3 });
  }
  if (Array.isArray(value)) return T(value.join(', '), { colSpan: 3 });
  return T(value == null ? '' : String(value), { colSpan: 3, minH: type === 'textarea' ? 24 : 0 });
}

function hasCustomValue(v) {
  if (v == null) return false;
  if (Array.isArray(v)) return v.length > 0;
  return String(v).trim() !== '';
}

/** 템플릿 → { hidden:Set(system 숨김 key), titles:Map(section_key→title), skip:Set(비활성 섹션), customBySection, extraSections } */
function interpretTemplate(template, custom) {
  const hidden = new Set();
  const titles = new Map();
  const skip = new Set();
  const customBySection = new Map();
  const extraSections = [];
  const systemKeys = new Set();
  for (const sec of (template && template.sections) || []) {
    if (sec.is_system) {
      systemKeys.add(sec.section_key);
      titles.set(sec.section_key, sec.title);
      if (!sec.is_active || sec.deleted_at) skip.add(sec.section_key);
    }
    const customItems = [];
    for (const it of sec.items || []) {
      if (it.is_system) {
        if (!it.is_active) hidden.add(it.item_key);
        continue;
      }
      const v = custom ? custom[it.item_key] : undefined;
      if (it.deleted_at) {
        if (!hasCustomValue(v)) continue; // 삭제 항목은 값이 있을 때만 (과거 일지 보존)
      } else if (!it.is_active) {
        continue;
      }
      customItems.push({ item: it, value: v });
    }
    if (sec.is_system) {
      if (customItems.length) customBySection.set(sec.section_key, customItems);
    } else if ((!sec.deleted_at && sec.is_active) || customItems.some((c) => hasCustomValue(c.value))) {
      if (customItems.length || !sec.deleted_at) extraSections.push({ title: sec.title, items: customItems });
    }
  }
  return { hidden, titles, skip, customBySection, extraSections };
}

/**
 * 취업상담카드 PDF (REQ-CNS-004/007/008, DOC-001)
 * opts: { photos: Buffer[≤4], template, schoolName, trace }
 */
async function renderEmploymentCardPdf(journal, student, cardIn, opts = {}) {
  const c = buildCardView(journal, student, cardIn);
  const tpl = interpretTemplate(opts.template, c.custom);
  const trace = opts.trace || null;
  const leftLogo = opts.leftLogo || resolvePdfLogo(LOGO_LEFT);
  const rightLogo = opts.rightLogo || resolvePdfLogo(LOGO_RIGHT);

  // 1쪽 고정: 여백·로고·행·사진 압축
  return createSheetPdf((doc, fonts) => {
    const box = contentBox(doc);
    const half = (box.width - 64 * 2) / 2;
    const colWidths = [64, half, 64, half];

    // 원본 양식: 좌 푸른등대 · 우 전주공고 로고 + 중앙 제목
    drawTitle(doc, fonts, '졸업생 취업상담카드', {
      leftLogo,
      rightLogo,
      size: 13,
      logoHeight: 16,
      logoMaxW: 88,
      afterGap: 2,
      bottomGap: 1,
      topText: (leftLogo || rightLogo) ? null : (opts.schoolName || c.school_name || ''),
    });

    const rows = [];
    const sectionHead = (key, fallback) => ({
      cells: [H(tpl.titles.get(key) || fallback, { colSpan: 4, align: 'left', valign: 'middle', size: 7.5 })],
      minH: 12,
    });
    const vis = (k) => !tpl.hidden.has(k);

    // def: { key, label, content: string | {checks}, span?, minH? }
    function line(...defs) {
      if (defs.every((d) => !vis(d.key))) return;
      const cells = [];
      for (const d of defs) {
        const span = d.span || 1;
        if (!vis(d.key)) {
          cells.push(H(''), T('', { colSpan: span }));
          continue;
        }
        cells.push(H(d.label));
        if (d.checks) cells.push(C(d.checks, { colSpan: span, minH: d.minH }));
        else cells.push(T(d.text, { colSpan: span, minH: d.minH }));
      }
      // 한 줄 정의가 1개이고 span=1 이면 우측 쌍을 빈 칸으로 채움
      if (defs.length === 1 && (defs[0].span || 1) === 1) cells.push(H(''), T(''));
      rows.push(cells);
    }

    function customRows(sectionKey) {
      for (const { item, value } of tpl.customBySection.get(sectionKey) || []) {
        rows.push([H(item.label), customValueCells(item, value)]);
      }
    }

    function section(key, fallbackTitle, fn) {
      if (tpl.skip.has(key)) return;
      rows.push(sectionHead(key, fallbackTitle));
      fn();
      customRows(key);
    }

    section('basic', '1. 상담 기본 정보', () => {
      line(
        { key: 'school_name', label: '학교명', text: c.school_name },
        { key: 'counseling_date', label: '상담일자', text: c.counseling_date },
      );
      line(
        { key: 'counseling_time', label: '상담시간', text: c.counseling_time },
        { key: 'counselor_name', label: '상담자', text: c.counselor_name },
      );
      line(
        { key: 'place', label: '상담장소', text: c.place },
        {
          key: 'session_round',
          label: '상담회차',
          checks: [...checkItems(OPT.session_round, c.session_round), { label: '사후관리', checked: c.aftercare }],
        },
      );
      line({
        key: 'methods',
        label: '상담방식',
        span: 3,
        checks: withOther(checkItems(OPT.methods, c.methods), c.method_other),
      });
      line({
        key: 'counsel_mode',
        label: '온라인/오프라인',
        span: 3,
        checks: checkItems(OPT.counsel_mode, c.counsel_mode),
      });
      line({ key: 'types', label: '상담유형', span: 3, checks: checkItems(OPT.types, c.types) });
      // 사진칸 (최대 4장)
      rows.push({
        cells: [H('사진\n(최대 4장)'), P(normalizePhotos(opts.photos), { colSpan: 3, minH: 36 })],
      });
    });

    section('graduate', '2. 졸업생 기본 정보', () => {
      line(
        { key: 'student_name', label: '성명', text: c.student_name },
        { key: 'phone', label: '연락처', text: c.phone },
      );
      line(
        { key: 'graduation_year', label: '졸업년도', text: c.graduation_year },
        { key: 'school_name', label: '졸업학교', text: c.school_name },
      );
      line(
        { key: 'major', label: '전공/학과', text: c.major },
        { key: 'region', label: '거주지역', text: c.region },
      );
      line({
        key: 'status', label: '현재 상태', span: 3, checks: withOther(checkItems(OPT.status, c.status), c.status_other),
      });
      line({
        key: 'privacy',
        label: '동의 확인',
        span: 3,
        checks: [
          { label: '개인정보 동의 완료', checked: c.privacy_done },
          { label: '추후 확인', checked: c.privacy_later },
        ],
      });
    });

    section('hope', '3. 희망 취업 조건', () => {
      line(
        { key: 'hope_job', label: '희망 직종', text: c.hope_job },
        { key: 'hope_salary_year', label: '희망 연봉', text: c.hope_salary_year ? `${c.hope_salary_year} 원` : '' },
      );
      line(
        { key: 'hope_duty', label: '희망 직무', text: c.hope_duty },
        { key: 'hope_salary_month', label: '희망 월급', text: c.hope_salary_month ? `${c.hope_salary_month} 원` : '' },
      );
      line(
        { key: 'hope_industry', label: '희망 업종', text: c.hope_industry },
        { key: 'employment_type', label: '고용형태', checks: checkItems(OPT.employment_type, c.employment_type) },
      );
      line({
        key: 'hope_areas',
        label: '희망 지역',
        span: 3,
        checks: withOther(checkItems(OPT.hope_areas, c.hope_areas), c.hope_area_other),
      });
      line({ key: 'work_form', label: '근무형태', span: 3, checks: checkItems(OPT.work_form, c.work_form) });
      line({ key: 'commute', label: '출퇴근', span: 3, checks: checkItems(OPT.commute, c.commute) });
      line({ key: 'dorm', label: '기숙사', span: 3, checks: checkItems(OPT.dorm, c.dorm) });
      line({ key: 'priority', label: '우선 조건', span: 3, checks: checkItems(OPT.priority, c.priority) });
    });

    section('prep', '4. 취업 준비 상태', () => {
      line(
        { key: 'resume', label: '이력서', checks: checkItems(OPT.doc4, c.resume) },
        { key: 'cover_letter', label: '자기소개서', checks: checkItems(OPT.doc4, c.cover_letter) },
      );
      line({ key: 'interview_prep', label: '면접 준비', span: 3, checks: checkItems(OPT.interview_prep, c.interview_prep) });
      line({
        key: 'apply',
        label: '기업 지원',
        span: 3,
        checks: [
          { label: '있음', checked: c.apply_has === true },
          { label: '없음', checked: c.apply_has === false },
          { label: `최근 지원: ${c.apply_count || '-'}곳`, plain: true },
        ],
      });
      line(
        { key: 'interview_exp', label: '면접 경험', checks: checkItems(OPT.interview_exp, c.interview_exp) },
        { key: 'job_search', label: '구직활동', checks: checkItems(OPT.job_search, c.job_search) },
      );
      const certs = (c.certificates || []).filter(Boolean);
      line({
        key: 'certificates',
        label: '보유 자격증',
        span: 3,
        text: certs.length ? certs.map((x, i) => `${i + 1}. ${x}`).join('   ') : '',
      });
      line({
        key: 'info_channels',
        label: '취업정보 경로',
        span: 3,
        checks: withOther(checkItems(OPT.info_channels, c.info_channels), c.info_other, 'SNS/기타'),
      });
    });

    section('content', '5. 취업상담 주요 내용', () => {
      line({
        key: 'topics', label: '상담 주제', span: 3, checks: withOther(checkItems(OPT.topics, c.topics), c.topic_other),
      });
      line({ key: 'request_content', label: '상담 요청 내용', span: 3, text: c.request_content, minH: 22 });
      line({ key: 'difficulties', label: '현재 어려움', span: 3, text: c.difficulties, minH: 18 });
      line({ key: 'improvements', label: '보완 필요사항', span: 3, text: c.improvements, minH: 18 });
    });

    section('diagnosis', '6. 상담자 진단', () => {
      line(
        { key: 'prep_level', label: '취업 준비 수준', checks: checkItems(OPT.prep_level, c.prep_level) },
        { key: 'will_level', label: '취업 의지', checks: checkItems(OPT.will_level, c.will_level) },
      );
      line(
        { key: 'goal_clarity', label: '직무 목표', checks: checkItems(OPT.goal_clarity, c.goal_clarity) },
        { key: 'doc_ready', label: '서류 준비도', checks: checkItems(OPT.doc_ready, c.doc_ready) },
      );
      line(
        { key: 'interview_ready', label: '면접 준비도', checks: checkItems(OPT.interview_ready, c.interview_ready) },
        { key: 'realism', label: '조건 현실성', checks: checkItems(OPT.realism, c.realism) },
      );
      line({ key: 'match', label: '기업 매칭', span: 3, checks: checkItems(OPT.match, c.match) });
      line({ key: 'type_class', label: '유형 분류', span: 3, checks: checkItems(OPT.type_class, c.type_class) });
    });

    section('summary', '7. 상담자 종합 의견', () => {
      line({ key: 'summary', label: '종합 판단', span: 3, text: c.summary, minH: 28 });
    });

    for (const extra of tpl.extraSections) {
      rows.push({ cells: [H(extra.title, { colSpan: 4, align: 'left', valign: 'middle' })], minH: 12 });
      for (const { item, value } of extra.items) {
        rows.push([H(item.label), customValueCells(item, value)]);
      }
    }

    // 쪽 나눔 여유: bottom을 살짝 넓혀 마지막 행이 넘어가지 않게
    drawTable(doc, fonts, {
      colWidths,
      rows,
      size: 7,
      minRowH: 11,
      bottom: box.bottom + 6,
      trace,
    });

    doc.font(fonts.regular).fontSize(6.5).fillColor(TOKENS.MUTED);
    const y = Math.min(doc.y + 2, doc.page.height - doc.page.margins.bottom - 8);
    doc.text(
      `작성일: ${new Date().toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}   |   JJOBB 전북지역 졸업생 취업지원플랫폼에서 생성`,
      box.left, y, { width: box.width, height: 9, align: 'right' }
    );
  }, {
    margin: 20,
    footer: opts.schoolName || '졸업생 취업상담카드',
    title: '졸업생 취업상담카드',
  });
}

async function renderEmploymentCardDocx(journal, student, cardIn) {
  const c = buildCardView(journal, student, cardIn);
  const children = [
    h1('졸업생 취업상담카드'),
    h2('1. 상담 기본 정보'),
    kvTable([
      ['학교명', c.school_name || '-'],
      ['상담일자', c.counseling_date || '-'],
      ['상담시간', c.counseling_time || '-'],
      ['상담자', c.counselor_name || '-'],
      ['상담장소', c.place || '-'],
      ['상담회차', listMarks([
        { value: '1', label: '1회차' }, { value: '2', label: '2회차' }, { value: '3plus', label: '3회차 이상' },
      ], c.session_round) + (c.aftercare ? '  ☑ 사후관리' : '')],
      ['상담방식', listMarks(OPT.methods, c.methods)],
      ['온라인/오프라인', listMarks(OPT.counsel_mode, c.counsel_mode ? [c.counsel_mode] : [])],
      ['상담유형', listMarks(OPT.types, c.types)],
    ]),
    h2('2. 졸업생 기본 정보'),
    kvTable([
      ['성명', c.student_name || '-'],
      ['연락처', c.phone || '-'],
      ['졸업년도', c.graduation_year || '-'],
      ['졸업학교', c.school_name || '-'],
      ['전공/학과', c.major || '-'],
      ['거주지역', c.region || '-'],
      ['현재 상태', listMarks(OPT.status, c.status)],
      ['동의 확인', `${mark(c.privacy_done)} 개인정보 동의 완료  ${mark(c.privacy_later)} 추후 확인`],
    ]),
    h2('3. 희망 취업 조건'),
    kvTable([
      ['희망 직종', c.hope_job || '-'],
      ['희망 직무', c.hope_duty || '-'],
      ['희망 업종', c.hope_industry || '-'],
      ['희망 연봉', c.hope_salary_year ? `${c.hope_salary_year}원` : '-'],
      ['희망 월급', c.hope_salary_month ? `${c.hope_salary_month}원` : '-'],
      ['고용형태', listMarks(OPT.employment_type, c.employment_type)],
      ['희망 지역', listMarks(OPT.hope_areas, c.hope_areas)],
    ]),
    h2('4~7. 상담 내용·진단·종합'),
    p(`상담 요청: ${c.request_content || '-'}`),
    p(`어려움: ${c.difficulties || '-'}`),
    p(`보완: ${c.improvements || '-'}`),
    p(`종합 의견: ${c.summary || '-'}`),
    p(`작성일: ${new Date().toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}`),
  ];
  return packDocx(children);
}

module.exports = {
  COUNSEL_MODES,
  deriveCounselMode,
  buildCardView,
  renderEmploymentCardPdf,
  renderEmploymentCardDocx,
  customValueCells,
  interpretTemplate,
};
