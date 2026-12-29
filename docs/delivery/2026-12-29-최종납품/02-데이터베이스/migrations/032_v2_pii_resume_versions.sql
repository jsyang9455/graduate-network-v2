-- REQ-NFR-003 AES-256 PII columns + REQ-RSM-002 resume version snapshots.
-- Idempotent.

ALTER TABLE users ALTER COLUMN email TYPE TEXT;
ALTER TABLE users ALTER COLUMN phone TYPE TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_lookup VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lookup_uidx
  ON users (email_lookup)
  WHERE email_lookup IS NOT NULL;

CREATE TABLE IF NOT EXISTS resume_versions (
  id            SERIAL PRIMARY KEY,
  resume_id     INTEGER NOT NULL REFERENCES resumes(id) ON DELETE CASCADE,
  school_id     INTEGER NOT NULL REFERENCES schools(id),
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version       INTEGER NOT NULL,
  title         VARCHAR(200),
  status        VARCHAR(20),
  template_code VARCHAR(50),
  basic_info    JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary       TEXT,
  items         JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_resume_versions_resume
  ON resume_versions (resume_id, version DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_resume_versions_school
  ON resume_versions (school_id, id);
