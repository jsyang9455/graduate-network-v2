-- 2026-12-11 상담 대장 (REQ-CNS-010/008) — 일지에서 생성 + 수동 행. Idempotent.

CREATE TABLE IF NOT EXISTS counseling_ledger_entries (
    id                SERIAL PRIMARY KEY,
    school_id         INTEGER NOT NULL REFERENCES schools(id),
    journal_id        INTEGER UNIQUE REFERENCES counseling_journals(id) ON DELETE SET NULL,
    seq_no            INTEGER,
    visit_date        DATE NOT NULL,
    graduate_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    student_name      VARCHAR(100) NOT NULL,
    grad_school_scope VARCHAR(10) CHECK (grad_school_scope IS NULL OR grad_school_scope IN ('own', 'other')),
    grad_school_name  VARCHAR(150),
    graduation_year   INTEGER,
    major             VARCHAR(150),
    -- facility 시설·공간 이용 / counsel 취업상담 / interview 면접지도 / resume 이력서·자기소개서 지도 / simple 단순방문
    purposes          TEXT[] NOT NULL DEFAULT '{}',
    purpose_other     VARCHAR(200),
    counsel_mode      VARCHAR(10) CHECK (counsel_mode IS NULL OR counsel_mode IN ('online', 'offline')),
    note              TEXT,
    created_by        INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ledger_school_date ON counseling_ledger_entries(school_id, visit_date);
CREATE INDEX IF NOT EXISTS idx_ledger_journal ON counseling_ledger_entries(journal_id);
