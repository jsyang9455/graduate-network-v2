'use strict';

const fs = require('fs');
const path = require('path');
const { createPdfBuffer, ensurePageSpace } = require('./pdf');
const { packDocx, p, h1, h2, kvTable } = require('./docx');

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

function buildCardView(journal, student, cardIn = {}) {
  const s = student || {};
  const j = journal || {};
  const card = { ...cardIn };
  // 프로필(학생) 자동기입 우선, 없으면 일지 스냅샷. card 덮어쓰기는 교사 수정본.
  return {
    school_name: val(card, 'school_name', s.school_name || j.school_name || ''),
    counseling_date: val(card, 'counseling_date', j.counseling_date ? String(j.counseling_date).slice(0, 10) : ''),
    counseling_time: val(card, 'counseling_time', ''),
    counselor_name: val(card, 'counselor_name', j.teacher_name || ''),
    place: val(card, 'place', ''),
    session_round: card.session_round || [],
    aftercare: !!card.aftercare,
    methods: card.methods || [],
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
    photo_path: card.photo_path || null,
  };
}

function drawSection(doc, fonts, title) {
  ensurePageSpace(doc, 28);
  doc.font(fonts.bold).fontSize(11).fillColor('#0f2b4c').text(title);
  doc.moveDown(0.25);
  doc.fillColor('#111827');
}

function line(doc, fonts, text) {
  ensurePageSpace(doc, 16);
  doc.font(fonts.regular).fontSize(9).fillColor('#111827').text(text, { lineGap: 2 });
}

async function renderEmploymentCardPdf(journal, student, cardIn) {
  const c = buildCardView(journal, student, cardIn);
  return createPdfBuffer(async (doc, fonts) => {
    doc.font(fonts.bold).fontSize(16).fillColor('#0f2b4c')
      .text('졸업생 취업상담카드', { align: 'center' });
    doc.moveDown(0.6);

    // photo box top-right
    const photoX = doc.page.width - doc.page.margins.right - 90;
    const photoY = doc.y;
    doc.rect(photoX, photoY, 85, 110).strokeColor('#94a3b8').stroke();
    doc.font(fonts.regular).fontSize(8).fillColor('#64748b')
      .text('사진', photoX, photoY + 48, { width: 85, align: 'center' });
    if (c.photo_path && fs.existsSync(c.photo_path)) {
      try {
        doc.image(c.photo_path, photoX + 2, photoY + 2, { fit: [81, 106], align: 'center', valign: 'center' });
      } catch (_) { /* ignore bad image */ }
    }

    drawSection(doc, fonts, '1. 상담 기본 정보');
    line(doc, fonts, `학교명: ${c.school_name || '-'}    상담일자: ${c.counseling_date || '-'}    상담시간: ${c.counseling_time || '-'}`);
    line(doc, fonts, `상담자: ${c.counselor_name || '-'}    상담장소: ${c.place || '-'}`);
    line(doc, fonts, `상담회차: ${listMarks([
      { value: '1', label: '1회차' }, { value: '2', label: '2회차' }, { value: '3plus', label: '3회차 이상' },
    ], c.session_round)}  ${mark(c.aftercare)} 사후관리`);
    line(doc, fonts, `상담방식: ${listMarks([
      { value: 'face', label: '대면' }, { value: 'phone', label: '전화' },
      { value: 'online', label: '온라인' }, { value: 'sms', label: '문자' },
      { value: 'other', label: `기타 ${c.method_other || ''}` },
    ], c.methods)}`);
    line(doc, fonts, `상담유형: ${listMarks([
      { value: 'new', label: '신규상담' }, { value: 're', label: '재상담' },
      { value: 'company', label: '기업추천' }, { value: 'change', label: '이직상담' },
      { value: 'after', label: '취업 후 관리' },
    ], c.types)}`);

    drawSection(doc, fonts, '2. 졸업생 기본 정보');
    line(doc, fonts, `성명: ${c.student_name || '-'}    연락처: ${c.phone || '-'}`);
    line(doc, fonts, `졸업년도: ${c.graduation_year || '-'}    졸업학교: ${c.school_name || '-'}    전공/학과: ${c.major || '-'}`);
    line(doc, fonts, `거주지역: ${c.region || '-'}`);
    line(doc, fonts, `현재 상태: ${listMarks([
      { value: 'unemployed', label: '미취업' }, { value: 'employed', label: '재직 중' },
      { value: 'change_hope', label: '이직 희망' }, { value: 'parttime', label: '아르바이트 중' },
      { value: 'study', label: '진학 준비' }, { value: 'cert', label: '자격증 준비' },
      { value: 'military', label: '군입대 예정' }, { value: 'other', label: `기타 ${c.status_other || ''}` },
    ], c.status)}`);
    line(doc, fonts, `동의 확인: ${mark(c.privacy_done)} 개인정보 동의 완료  ${mark(c.privacy_later)} 추후 확인`);

    drawSection(doc, fonts, '3. 희망 취업 조건');
    line(doc, fonts, `희망 직종: ${c.hope_job || '-'}    희망 연봉: ${c.hope_salary_year || '-'}원`);
    line(doc, fonts, `희망 직무: ${c.hope_duty || '-'}    희망 월급: ${c.hope_salary_month || '-'}원`);
    line(doc, fonts, `희망 업종: ${c.hope_industry || '-'}    고용형태: ${listMarks([
      { value: 'full', label: '정규직' }, { value: 'contract', label: '계약직' },
      { value: 'intern', label: '인턴' }, { value: 'any', label: '무관' },
    ], c.employment_type)}`);
    line(doc, fonts, `희망 지역: ${listMarks([
      { value: 'jb', label: '전북' }, { value: 'jj', label: '전주' }, { value: 'ik', label: '익산' },
      { value: 'gs', label: '군산' }, { value: 'wj', label: '완주' }, { value: 'sudo', label: '수도권' },
      { value: 'chung', label: '충청권' }, { value: 'gyeong', label: '경상권' }, { value: 'all', label: '전국 가능' },
      { value: 'other', label: `기타 ${c.hope_area_other || ''}` },
    ], c.hope_areas)}`);
    line(doc, fonts, `근무형태: ${listMarks([
      { value: 'day', label: '주간' }, { value: 'shift', label: '교대 가능' },
      { value: 'night', label: '야간 가능' }, { value: 'weekend', label: '주말 가능' },
    ], c.work_form)}`);
    line(doc, fonts, `출퇴근: ${listMarks([
      { value: 'car', label: '자차' }, { value: 'transit', label: '대중교통' },
      { value: 'bus', label: '통근버스 필요' }, { value: 'dorm_need', label: '기숙사 필요' },
    ], c.commute)}  기숙사: ${listMarks([
      { value: 'need', label: '필요' }, { value: 'no', label: '불필요' }, { value: 'ok', label: '있으면 가능' },
    ], c.dorm)}`);
    line(doc, fonts, `우선 조건: ${listMarks([
      { value: 'pay', label: '연봉' }, { value: 'stable', label: '안정성' }, { value: 'welfare', label: '복지' },
      { value: 'area', label: '근무지역' }, { value: 'fit', label: '직무 적성' }, { value: 'size', label: '회사 규모' },
      { value: 'hours', label: '근무시간' }, { value: 'long', label: '장기근속' },
    ], c.priority)}`);

    drawSection(doc, fonts, '4. 취업 준비 상태');
    line(doc, fonts, `이력서: ${listMarks([
      { value: 'done', label: '작성 완료' }, { value: 'ing', label: '작성 중' },
      { value: 'none', label: '미작성' }, { value: 'fix', label: '수정 필요' },
    ], c.resume)}  자기소개서: ${listMarks([
      { value: 'done', label: '작성 완료' }, { value: 'ing', label: '작성 중' },
      { value: 'none', label: '미작성' }, { value: 'fix', label: '수정 필요' },
    ], c.cover_letter)}`);
    line(doc, fonts, `면접 준비: ${listMarks([
      { value: 'done', label: '준비 완료' }, { value: 'basic', label: '기본답변 준비 중' },
      { value: 'lack', label: '준비 부족' }, { value: 'none', label: '경험 없음' },
    ], c.interview_prep)}`);
    line(doc, fonts, `기업 지원: ${mark(c.apply_has === true)} 있음  ${mark(c.apply_has === false)} 없음    최근 지원: ${c.apply_count || '-'}곳`);
    line(doc, fonts, `면접 경험: ${listMarks([
      { value: 'yes', label: '있음' }, { value: 'no', label: '없음' }, { value: 'soon', label: '면접 예정' },
    ], c.interview_exp)}  구직활동: ${listMarks([
      { value: 'active', label: '적극적' }, { value: 'mid', label: '보통' },
      { value: 'low', label: '소극적' }, { value: 'none', label: '거의 없음' },
    ], c.job_search)}`);
    const certs = (c.certificates || []).filter(Boolean);
    line(doc, fonts, `보유 자격증: ${certs.length ? certs.map((x, i) => `${i + 1}. ${x}`).join(' / ') : '-'}`);
    line(doc, fonts, `취업정보 경로: ${listMarks([
      { value: 'school', label: '학교' }, { value: 'worknet', label: '워크넷' },
      { value: 'saramin', label: '사람인' }, { value: 'jjobb', label: 'JJOBB' },
      { value: 'jobkorea', label: '잡코리아' }, { value: 'homepage', label: '기업 홈페이지' },
      { value: 'acquaintance', label: '지인 소개' }, { value: 'sns', label: `SNS/기타 ${c.info_other || ''}` },
    ], c.info_channels)}`);

    doc.addPage();
    drawSection(doc, fonts, '5. 취업상담 주요 내용');
    line(doc, fonts, `상담 주제: ${listMarks([
      { value: 'direction', label: '취업 방향 설정' }, { value: 'duty', label: '희망 직무 상담' },
      { value: 'resume', label: '이력서' }, { value: 'cover', label: '자기소개서' },
      { value: 'interview', label: '면접 준비' }, { value: 'company', label: '기업 추천' },
      { value: 'cert', label: '자격증' }, { value: 'condition', label: '근무조건 조정' },
      { value: 'change', label: '이직' }, { value: 'adapt', label: '취업 후 적응' },
      { value: 'other', label: `기타 ${c.topic_other || ''}` },
    ], c.topics)}`);
    line(doc, fonts, `상담 요청 내용: ${c.request_content || '-'}`);
    line(doc, fonts, `현재 어려움: ${c.difficulties || '-'}`);
    line(doc, fonts, `보완 필요사항: ${c.improvements || '-'}`);

    drawSection(doc, fonts, '6. 상담자 진단');
    line(doc, fonts, `취업 준비 수준: ${listMarks([
      { value: 'high', label: '상' }, { value: 'mid', label: '중' }, { value: 'low', label: '하' },
    ], c.prep_level ? [c.prep_level] : [])}  취업 의지: ${listMarks([
      { value: 'high', label: '높음' }, { value: 'mid', label: '보통' },
      { value: 'low', label: '낮음' }, { value: 'check', label: '확인 필요' },
    ], c.will_level ? [c.will_level] : [])}`);
    line(doc, fonts, `직무 목표: ${listMarks([
      { value: 'clear', label: '명확함' }, { value: 'mid', label: '보통' }, { value: 'unclear', label: '불명확함' },
    ], c.goal_clarity ? [c.goal_clarity] : [])}  서류 준비도: ${listMarks([
      { value: 'good', label: '우수' }, { value: 'mid', label: '보통' },
      { value: 'poor', label: '미흡' }, { value: 'none', label: '미작성' },
    ], c.doc_ready ? [c.doc_ready] : [])}`);
    line(doc, fonts, `면접 준비도: ${listMarks([
      { value: 'good', label: '우수' }, { value: 'mid', label: '보통' },
      { value: 'poor', label: '미흡' }, { value: 'none', label: '경험 없음' },
    ], c.interview_ready ? [c.interview_ready] : [])}  조건 현실성: ${listMarks([
      { value: 'ok', label: '현실적' }, { value: 'part', label: '일부 조정 필요' }, { value: 'need', label: '조정 필요' },
    ], c.realism ? [c.realism] : [])}`);
    line(doc, fonts, `기업 매칭: ${listMarks([
      { value: 'now', label: '즉시 추천 가능' }, { value: 'docs', label: '서류 보완 후 추천' },
      { value: 'interview', label: '면접 준비 후 추천' }, { value: 'career', label: '진로상담 후 추천' },
      { value: 'long', label: '장기 관리 필요' },
    ], c.match)}`);
    line(doc, fonts, `유형 분류: ${listMarks([
      { value: 'ready', label: '즉시 취업 가능형' }, { value: 'docs', label: '서류 보완형' },
      { value: 'interview', label: '면접 준비형' }, { value: 'cert', label: '자격증 보완형' },
      { value: 'undecided', label: '진로 미결정형' }, { value: 'long_unemp', label: '장기 미취업형' },
      { value: 'change', label: '이직 희망형' }, { value: 'retain', label: '취업 후 유지관리형' },
    ], c.type_class)}`);

    drawSection(doc, fonts, '7. 상담자 종합 의견');
    line(doc, fonts, c.summary || '-');
    doc.moveDown(1);
    line(doc, fonts, `작성일: ${new Date().toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}`);
    line(doc, fonts, '본 문서는 JJOBB 전북지역 졸업생 취업지원플랫폼에서 생성되었습니다.');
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
      ['상담방식', listMarks([
        { value: 'face', label: '대면' }, { value: 'phone', label: '전화' },
        { value: 'online', label: '온라인' }, { value: 'sms', label: '문자' },
      ], c.methods)],
      ['상담유형', listMarks([
        { value: 'new', label: '신규상담' }, { value: 're', label: '재상담' },
        { value: 'company', label: '기업추천' }, { value: 'change', label: '이직상담' },
        { value: 'after', label: '취업 후 관리' },
      ], c.types)],
    ]),
    h2('2. 졸업생 기본 정보'),
    kvTable([
      ['성명', c.student_name || '-'],
      ['연락처', c.phone || '-'],
      ['졸업년도', c.graduation_year || '-'],
      ['졸업학교', c.school_name || '-'],
      ['전공/학과', c.major || '-'],
      ['거주지역', c.region || '-'],
      ['현재 상태', listMarks([
        { value: 'unemployed', label: '미취업' }, { value: 'employed', label: '재직 중' },
        { value: 'change_hope', label: '이직 희망' }, { value: 'parttime', label: '아르바이트 중' },
        { value: 'study', label: '진학 준비' }, { value: 'cert', label: '자격증 준비' },
        { value: 'military', label: '군입대 예정' },
      ], c.status)],
      ['동의 확인', `${mark(c.privacy_done)} 개인정보 동의 완료  ${mark(c.privacy_later)} 추후 확인`],
    ]),
    h2('3. 희망 취업 조건'),
    kvTable([
      ['희망 직종', c.hope_job || '-'],
      ['희망 직무', c.hope_duty || '-'],
      ['희망 업종', c.hope_industry || '-'],
      ['희망 연봉', c.hope_salary_year ? `${c.hope_salary_year}원` : '-'],
      ['희망 월급', c.hope_salary_month ? `${c.hope_salary_month}원` : '-'],
      ['고용형태', listMarks([
        { value: 'full', label: '정규직' }, { value: 'contract', label: '계약직' },
        { value: 'intern', label: '인턴' }, { value: 'any', label: '무관' },
      ], c.employment_type)],
      ['희망 지역', listMarks([
        { value: 'jb', label: '전북' }, { value: 'jj', label: '전주' }, { value: 'ik', label: '익산' },
        { value: 'gs', label: '군산' }, { value: 'wj', label: '완주' }, { value: 'sudo', label: '수도권' },
        { value: 'chung', label: '충청권' }, { value: 'gyeong', label: '경상권' }, { value: 'all', label: '전국 가능' },
      ], c.hope_areas)],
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
  buildCardView,
  renderEmploymentCardPdf,
  renderEmploymentCardDocx,
};
