-- 2026-12-01 QA2: counseling session_date timestamptz + expire all past-deadline jobs

-- 1) session_date → timestamptz (naive 값은 UTC wall-clock으로 해석)
ALTER TABLE counseling_sessions
  ALTER COLUMN session_date TYPE TIMESTAMPTZ
  USING session_date AT TIME ZONE 'UTC';

-- 2) 버그 보정: KST 벽시계가 UTC로 저장된 경우(표시가 +9h 밀림 → KST 저녁 18–23시)
--    DEMO 시드(절대시각)는 제외
UPDATE counseling_sessions
SET session_date = session_date - INTERVAL '9 hours'
WHERE COALESCE(topic, '') NOT LIKE '[DEMO]%'
  AND EXTRACT(HOUR FROM (session_date AT TIME ZONE 'Asia/Seoul')) BETWEEN 18 AND 23;

-- 3) 마감일 지난 모든 active 공고 → closed (작성자 유형 무관)
UPDATE jobs
SET status = 'closed', updated_at = CURRENT_TIMESTAMP
WHERE status = 'active'
  AND deadline IS NOT NULL
  AND deadline < (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date;

-- 4) QA/취소 잔여 상담 세션 hard delete
DELETE FROM counseling_sessions
WHERE status = 'cancelled'
  AND (
    topic LIKE '%QA%'
    OR topic LIKE '[QA테스트]%'
    OR topic LIKE 'QA1201%'
    OR COALESCE(notes, '') LIKE '%QA%'
  );
