-- 2026-12-01 QA: 기업 공고 전역화 + 교육 카테고리/유형 정규화 + QA 잔여 정리
-- REQ-JOB-007 / REQ-PLT-002

-- 1) 기업(user_type=company)이 작성한 공고는 school_id NULL (전교 공개)
UPDATE jobs j
SET school_id = NULL,
    updated_at = CURRENT_TIMESTAMP
FROM users u
WHERE j.company_id = u.id
  AND u.user_type = 'company'
  AND j.school_id IS NOT NULL;

-- 2) DEMO 교육프로그램 카테고리·유형 한글 통일
UPDATE education_programs
SET category = CASE
      WHEN title LIKE '%진로%' OR category IN ('진로', 'IT') THEN '진로탐색'
      WHEN title LIKE '%이력서%' OR category IN ('취업준비', '서류') THEN '서류작성'
      WHEN title LIKE '%면접%' THEN '면접준비'
      WHEN title LIKE '%자격%' OR category IN ('자격증') THEN '자격취득'
      WHEN category IN ('제조', '전기전자', '건축') THEN '직무교육'
      ELSE category
    END,
    type = CASE lower(coalesce(type, ''))
      WHEN 'offline' THEN '오프라인'
      WHEN 'online' THEN '온라인'
      WHEN 'hybrid' THEN '혼합'
      ELSE type
    END,
    updated_at = CURRENT_TIMESTAMP
WHERE title LIKE '[DEMO]%'
   OR lower(coalesce(type, '')) IN ('offline', 'online', 'hybrid')
   OR category IN ('진로', '취업준비', '자격증', 'IT', '제조', '전기전자', '건축');

-- 명시 매핑 (시드 3건)
UPDATE education_programs SET category = '진로탐색', type = '오프라인', updated_at = CURRENT_TIMESTAMP
WHERE title = '[DEMO] 3월 진로·취업 오리엔테이션';
UPDATE education_programs SET category = '서류작성', type = '오프라인', updated_at = CURRENT_TIMESTAMP
WHERE title = '[DEMO] 이력서·면접 클리닉';
UPDATE education_programs SET category = '자격취득', type = '혼합', updated_at = CURRENT_TIMESTAMP
WHERE title = '[DEMO] 자격증 로드맵 설명회';

-- 3) QA 잔여: [QA테스트] 상담 세션 hard delete (cancelled 잔존 제거)
DELETE FROM counseling_sessions
WHERE topic LIKE '[QA테스트]%' OR topic LIKE '%[QA테스트]%';
