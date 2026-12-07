-- 2026-12-07: 올케어 선택동의는 privacy_consent_items JSON에 저장.
-- 상담일지 취업상담카드 출력용 페이로드·사진 파일 참조.

ALTER TABLE counseling_journals
  ADD COLUMN IF NOT EXISTS card_payload JSONB;

ALTER TABLE counseling_journals
  ADD COLUMN IF NOT EXISTS card_photo_file_id INTEGER REFERENCES files(id) ON DELETE SET NULL;

COMMENT ON COLUMN counseling_journals.card_payload IS '졸업생 취업상담카드 체크·기입 값 (교사 수정본 포함)';
COMMENT ON COLUMN counseling_journals.card_photo_file_id IS '취업상담카드 사진(files.id)';

COMMENT ON COLUMN users.privacy_consent_items IS '동의 항목 JSON: personal/unique_id/disadvantage + optional allcare{opt_in,personal,unique_id,third_party,disadvantage}';
