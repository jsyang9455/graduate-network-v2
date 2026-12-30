-- Main-page success stories managed by staff admins.
CREATE TABLE IF NOT EXISTS success_stories (
    id SERIAL PRIMARY KEY,
    display_name VARCHAR(80) NOT NULL,
    graduation_label VARCHAR(40),
    achievement VARCHAR(200) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_success_stories_active_sort
    ON success_stories (is_active, sort_order, id);

INSERT INTO success_stories (display_name, graduation_label, achievement, sort_order)
SELECT v.display_name, v.graduation_label, v.achievement, v.sort_order
FROM (VALUES
    ('강0구', '''18년 졸업', '현대자동차 취업', 1),
    ('장0진', '''21년 졸업', '기아자동차 취업', 2),
    ('이0희', '''21년 졸업', '기아자동차 취업', 3),
    ('김0준', '''21년 졸업', '기아자동차 취업', 4),
    ('서0현', '''20년 졸업', '기아자동차 취업', 5),
    ('하0우', '''22년 졸업', '롯데건설 취업', 6),
    ('최0민', '''18년 졸업', 'SK하이닉스 취업', 7),
    ('이0재', '''25년 졸업', '전북특별자치도청 합격', 8),
    ('이0연', '''25년 졸업', '전북특별자치도청 합격', 9),
    ('유0', '''25년 졸업', '전북특별자치도청 합격', 10),
    ('김0한', '''23년 졸업', '㈜덕산에테르시티 취업', 11),
    ('최0', '''23년 졸업', '코웨이 취업', 12),
    ('하0우', '''22년 졸업', '교육행정직 합격', 13),
    ('홍0욱', '''24년 졸업', '한국철도공사 합격', 14)
) AS v(display_name, graduation_label, achievement, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM success_stories);
