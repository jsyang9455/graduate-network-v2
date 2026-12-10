-- 2026-12-11 교사 양식 (REQ-CNS-007/008, REQ-DOC-001)
-- 상담일지: counsel_mode(online|offline) + 사진 최대 4장(counseling_journal_photos) + files.kind 확장
-- Idempotent.

ALTER TABLE counseling_journals
  ADD COLUMN IF NOT EXISTS counsel_mode VARCHAR(10);

ALTER TABLE counseling_journals DROP CONSTRAINT IF EXISTS counseling_journals_counsel_mode_check;
ALTER TABLE counseling_journals
  ADD CONSTRAINT counseling_journals_counsel_mode_check
  CHECK (counsel_mode IS NULL OR counsel_mode IN ('online', 'offline'));

COMMENT ON COLUMN counseling_journals.counsel_mode IS '상담 방식 online|offline (REQ-CNS-008). NULL=미지정';

-- 사진: 일지당 1..4 슬롯 (UNIQUE + CHECK 로 서버가 최대 4장 보장)
CREATE TABLE IF NOT EXISTS counseling_journal_photos (
    id          SERIAL PRIMARY KEY,
    journal_id  INTEGER NOT NULL REFERENCES counseling_journals(id) ON DELETE CASCADE,
    file_id     INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    sort_order  SMALLINT NOT NULL CHECK (sort_order BETWEEN 1 AND 4),
    school_id   INTEGER REFERENCES schools(id),
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_journal_photo_slot UNIQUE (journal_id, sort_order),
    CONSTRAINT uq_journal_photo_file UNIQUE (journal_id, file_id)
);

CREATE INDEX IF NOT EXISTS idx_journal_photos_journal ON counseling_journal_photos(journal_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_journal_photos_school ON counseling_journal_photos(school_id);

-- 027 card_photo_file_id → 첫 칸으로 백필 (호환 읽기용 컬럼은 유지)
INSERT INTO counseling_journal_photos (journal_id, file_id, sort_order, school_id)
SELECT j.id, j.card_photo_file_id, 1, j.school_id
FROM counseling_journals j
WHERE j.card_photo_file_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM counseling_journal_photos p WHERE p.journal_id = j.id)
ON CONFLICT DO NOTHING;

-- files.kind: 상담대장 PDF, 방문조사카드 PDF 추가
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
ALTER TABLE files
  ADD CONSTRAINT files_kind_check
  CHECK (kind IN (
    'resume_pdf',
    'counseling_pdf',
    'counseling_docx',
    'attachment',
    'school_logo',
    'counseling_ledger_pdf',
    'visit_card_pdf'
  ));
