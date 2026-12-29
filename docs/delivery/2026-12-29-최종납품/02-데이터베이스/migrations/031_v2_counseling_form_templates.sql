-- 2026-12-11 상담 양식 관리 (REQ-CNS-009)
-- school_id NULL = 시스템 기본(is_system, 삭제 불가·숨김만). 학교별 첫 수정 시 복제(copy-on-write, 앱 레이어).
-- 관리자 추가 항목 값은 counseling_journals.card_payload.custom{item_key:value} 에 저장.
-- Idempotent.

CREATE TABLE IF NOT EXISTS counseling_form_sections (
    id           SERIAL PRIMARY KEY,
    school_id    INTEGER REFERENCES schools(id),
    form_code    VARCHAR(10) NOT NULL CHECK (form_code IN ('journal', 'card')),
    section_key  VARCHAR(60) NOT NULL,
    title        VARCHAR(100) NOT NULL,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    is_system    BOOLEAN NOT NULL DEFAULT FALSE,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    deleted_at   TIMESTAMP,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_form_sections_system
  ON counseling_form_sections(form_code, section_key) WHERE school_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_form_sections_school
  ON counseling_form_sections(school_id, form_code, section_key) WHERE school_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS counseling_form_items (
    id           SERIAL PRIMARY KEY,
    section_id   INTEGER NOT NULL REFERENCES counseling_form_sections(id) ON DELETE CASCADE,
    school_id    INTEGER REFERENCES schools(id),
    item_key     VARCHAR(60) NOT NULL,
    label        VARCHAR(100) NOT NULL,
    field_type   VARCHAR(20) NOT NULL DEFAULT 'text'
                 CHECK (field_type IN ('text', 'textarea', 'checkbox_group', 'radio', 'date')),
    options      JSONB,
    required     BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    is_system    BOOLEAN NOT NULL DEFAULT FALSE,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    deleted_at   TIMESTAMP,
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_form_item_key UNIQUE (section_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_form_sections_school ON counseling_form_sections(school_id, form_code);
CREATE INDEX IF NOT EXISTS idx_form_items_section ON counseling_form_items(section_id, sort_order);

-- ── 시스템 기본 시드: 취업상담카드(card) 섹션 1–7 ───────────────────────
INSERT INTO counseling_form_sections (school_id, form_code, section_key, title, sort_order, is_system)
SELECT NULL, v.form_code, v.section_key, v.title, v.sort_order, TRUE
FROM (VALUES
  ('card', 'basic',    '1. 상담 기본 정보',   10),
  ('card', 'graduate', '2. 졸업생 기본 정보', 20),
  ('card', 'hope',     '3. 희망 취업 조건',   30),
  ('card', 'prep',     '4. 취업 준비 상태',   40),
  ('card', 'content',  '5. 취업상담 주요 내용', 50),
  ('card', 'diagnosis','6. 상담자 진단',      60),
  ('card', 'summary',  '7. 상담자 종합 의견', 70),
  ('journal', 'basic',   '상담 기본 정보', 10),
  ('journal', 'content', '상담 내용',       20)
) AS v(form_code, section_key, title, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM counseling_form_sections s
  WHERE s.school_id IS NULL AND s.form_code = v.form_code AND s.section_key = v.section_key
);

INSERT INTO counseling_form_items (section_id, school_id, item_key, label, field_type, sort_order, is_system)
SELECT s.id, NULL, v.item_key, v.label, v.field_type, v.sort_order, TRUE
FROM (VALUES
  ('card', 'basic', 'school_name',      '학교명',     'text',           10),
  ('card', 'basic', 'counseling_date',  '상담일자',   'date',           20),
  ('card', 'basic', 'counseling_time',  '상담시간',   'text',           30),
  ('card', 'basic', 'counselor_name',   '상담자',     'text',           40),
  ('card', 'basic', 'place',            '상담장소',   'text',           50),
  ('card', 'basic', 'session_round',    '상담회차',   'checkbox_group', 60),
  ('card', 'basic', 'methods',          '상담방식',   'checkbox_group', 70),
  ('card', 'basic', 'counsel_mode',     '온라인/오프라인', 'radio',     80),
  ('card', 'basic', 'types',            '상담유형',   'checkbox_group', 90),
  ('card', 'graduate', 'student_name',  '성명',       'text',           10),
  ('card', 'graduate', 'phone',         '연락처',     'text',           20),
  ('card', 'graduate', 'graduation_year','졸업년도',  'text',           30),
  ('card', 'graduate', 'major',         '전공/학과',  'text',           40),
  ('card', 'graduate', 'region',        '거주지역',   'text',           50),
  ('card', 'graduate', 'status',        '현재 상태',  'checkbox_group', 60),
  ('card', 'graduate', 'privacy',       '동의 확인',  'checkbox_group', 70),
  ('card', 'hope', 'hope_job',          '희망 직종',  'text',           10),
  ('card', 'hope', 'hope_salary_year',  '희망 연봉',  'text',           20),
  ('card', 'hope', 'hope_duty',         '희망 직무',  'text',           30),
  ('card', 'hope', 'hope_salary_month', '희망 월급',  'text',           40),
  ('card', 'hope', 'hope_industry',     '희망 업종',  'text',           50),
  ('card', 'hope', 'employment_type',   '고용형태',   'checkbox_group', 60),
  ('card', 'hope', 'hope_areas',        '희망 지역',  'checkbox_group', 70),
  ('card', 'hope', 'work_form',         '근무형태',   'checkbox_group', 80),
  ('card', 'hope', 'commute',           '출퇴근',     'checkbox_group', 90),
  ('card', 'hope', 'dorm',              '기숙사',     'checkbox_group', 100),
  ('card', 'hope', 'priority',          '우선 조건',  'checkbox_group', 110),
  ('card', 'prep', 'resume',            '이력서',     'checkbox_group', 10),
  ('card', 'prep', 'cover_letter',      '자기소개서', 'checkbox_group', 20),
  ('card', 'prep', 'interview_prep',    '면접 준비',  'checkbox_group', 30),
  ('card', 'prep', 'apply',             '기업 지원',  'radio',          40),
  ('card', 'prep', 'interview_exp',     '면접 경험',  'checkbox_group', 50),
  ('card', 'prep', 'job_search',        '구직활동',   'checkbox_group', 60),
  ('card', 'prep', 'certificates',      '보유 자격증', 'text',          70),
  ('card', 'prep', 'info_channels',     '취업정보 경로', 'checkbox_group', 80),
  ('card', 'content', 'topics',          '상담 주제',      'checkbox_group', 10),
  ('card', 'content', 'request_content', '상담 요청 내용', 'textarea',       20),
  ('card', 'content', 'difficulties',    '현재 어려움',    'textarea',       30),
  ('card', 'content', 'improvements',    '보완 필요사항',  'textarea',       40),
  ('card', 'diagnosis', 'prep_level',     '취업 준비 수준', 'radio',          10),
  ('card', 'diagnosis', 'will_level',     '취업 의지',      'radio',          20),
  ('card', 'diagnosis', 'goal_clarity',   '직무 목표',      'radio',          30),
  ('card', 'diagnosis', 'doc_ready',      '서류 준비도',    'radio',          40),
  ('card', 'diagnosis', 'interview_ready','면접 준비도',    'radio',          50),
  ('card', 'diagnosis', 'realism',        '조건 현실성',    'radio',          60),
  ('card', 'diagnosis', 'match',          '기업 매칭',      'checkbox_group', 70),
  ('card', 'diagnosis', 'type_class',     '유형 분류',      'checkbox_group', 80),
  ('card', 'summary', 'summary',          '종합 판단',      'textarea',       10),
  ('journal', 'basic',   'counseling_date', '상담 일자',  'date',     10),
  ('journal', 'basic',   'type',            '유형',       'text',     20),
  ('journal', 'basic',   'student_name',    '학생',       'text',     30),
  ('journal', 'basic',   'teacher_name',    '담당 교사',  'text',     40),
  ('journal', 'basic',   'counsel_mode',    '온라인/오프라인', 'radio', 50),
  ('journal', 'content', 'title',           '제목',       'text',     10),
  ('journal', 'content', 'content',         '상담 내용',  'textarea', 20),
  ('journal', 'content', 'action_taken',    '조치',       'textarea', 30),
  ('journal', 'content', 'follow_up',       '후속 일정',  'textarea', 40)
) AS v(form_code, section_key, item_key, label, field_type, sort_order)
JOIN counseling_form_sections s
  ON s.school_id IS NULL AND s.form_code = v.form_code AND s.section_key = v.section_key
WHERE NOT EXISTS (
  SELECT 1 FROM counseling_form_items i WHERE i.section_id = s.id AND i.item_key = v.item_key
);
