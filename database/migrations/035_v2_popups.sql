-- 팝업 안내문 (REQ-PLT-002, REQ-PLT-004). school_id NULL = 전체 공개.
-- 이미지 본문은 스토리지에 두고 DB에는 메타만 저장한다.
CREATE TABLE IF NOT EXISTS popups (
    id SERIAL PRIMARY KEY,
    school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
    title VARCHAR(100) NOT NULL,
    body TEXT,
    link_url VARCHAR(1000),
    link_label VARCHAR(30),
    image_key TEXT,
    image_mime VARCHAR(40),
    image_size INTEGER,
    image_name VARCHAR(255),
    start_date DATE,
    end_date DATE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT popups_period_check CHECK (start_date IS NULL OR end_date IS NULL OR start_date <= end_date)
);

CREATE INDEX IF NOT EXISTS idx_popups_school_active ON popups (school_id, is_active, sort_order, id);
