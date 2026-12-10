-- 2026-12-11 기업체방문조사카드 (REQ-JOB-008). Idempotent.
-- school_id NULL = 전역 기업(승인은 system_admin만, REQ-JOB-007 정책과 동일)

CREATE TABLE IF NOT EXISTS company_visit_cards (
    id               SERIAL PRIMARY KEY,
    school_id        INTEGER REFERENCES schools(id),
    company_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    job_id           INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
    source           VARCHAR(10) NOT NULL DEFAULT 'company' CHECK (source IN ('company', 'teacher')),
    status           VARCHAR(15) NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft', 'submitted', 'approved', 'rejected')),
    payload          JSONB NOT NULL DEFAULT '{}'::jsonb,
    visitor_name     VARCHAR(100),
    visitor_phone    VARCHAR(40),
    visit_date       DATE,
    reviewed_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at      TIMESTAMP,
    rejection_reason TEXT,
    created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_visit_cards_school_status ON company_visit_cards(school_id, status);
CREATE INDEX IF NOT EXISTS idx_visit_cards_company ON company_visit_cards(company_user_id);
CREATE INDEX IF NOT EXISTS idx_visit_cards_creator ON company_visit_cards(created_by);
CREATE INDEX IF NOT EXISTS idx_visit_cards_job ON company_visit_cards(job_id);
