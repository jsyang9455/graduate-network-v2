-- Counselors and members with only school_name could not appear in same-school lists.
UPDATE users u
SET school_id = s.id
FROM schools s
WHERE u.school_id IS NULL
  AND u.school_name IS NOT NULL
  AND TRIM(u.school_name) <> ''
  AND u.school_name = s.name
  AND u.is_active = true;
