-- 2026-12-01 QA P2: 의미 없는 테스트/잔여 데이터 정리

-- 무의미 제목 공고 (예: ㅁㅇㄹ…)
DELETE FROM job_applications
WHERE job_id IN (
  SELECT id FROM jobs
  WHERE title ~ '[ㄱ-ㅎㅏ-ㅣ]{2,}'
     OR title IN ('ㅁㅇㄹㅁㅇㄹㅁ')
     OR length(trim(title)) < 2
);

DELETE FROM jobs
WHERE title ~ '[ㄱ-ㅎㅏ-ㅣ]{2,}'
   OR title IN ('ㅁㅇㄹㅁㅇㄹㅁ')
   OR (title LIKE '%테스트%' AND description ~ '[ㄱ-ㅎㅏ-ㅣ]{3,}');

-- 설명/제목이 자모 난타로만 된 교육프로그램
DELETE FROM education_program_applications
WHERE program_id IN (
  SELECT id FROM education_programs
  WHERE description ~ '^[ㄱ-ㅎㅏ-ㅣㅁㄴㅇㄹ\s]{4,}$'
     OR (title = '지게차 실기교육' AND coalesce(description, '') ~ '[ㄱ-ㅎㅏ-ㅣ]{3,}')
);

DELETE FROM education_programs
WHERE description ~ '^[ㄱ-ㅎㅏ-ㅣㅁㄴㅇㄹ\s]{4,}$'
   OR (title = '지게차 실기교육' AND coalesce(description, '') ~ '[ㄱ-ㅎㅏ-ㅣ]{3,}');

-- QA 상담 세션 잔여 (cancelled 포함 hard delete)
DELETE FROM counseling_sessions
WHERE topic LIKE '[QA테스트]%'
   OR topic LIKE '%[QA테스트]%'
   OR topic LIKE 'QA1201%';

-- 마감일 지난 active 기업 공고는 closed로 표시용 정리 (선택적)
UPDATE jobs
SET status = 'closed', updated_at = CURRENT_TIMESTAMP
WHERE status = 'active'
  AND deadline IS NOT NULL
  AND deadline < (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date
  AND company_id IN (SELECT id FROM users WHERE user_type = 'company');
