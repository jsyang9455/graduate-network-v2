# Punch P1·P4 재검수 — 2026-12-15

**VERDICT: Pass**  
환경: API `:5050` · UI proxy `:8098` · Puppeteer(Chrome) + API

## P1 — 학생·졸업생 「내 상담 내역」

| 체크 | 결과 | 증거 |
|------|------|------|
| 학생 사이드 메뉴 | **Pass** | `#journalMenu` = `내 상담 내역` |
| 페이지 제목·부제 | **Pass** | h1/title `내 상담 내역`, 부제 열람 안내 |
| 작성 CTA | **Pass** | `#addJournalBtn` `display:none` |
| 행 액션 | **Pass** | `PDF`만 (취업상담카드·DOCX 링크 0) |
| 교사 메뉴 | **Pass** | 대시보드 `#journalMenu` = `상담일지` |
| API 작성 차단 | **Pass** | student POST journal **403** |
| API 목록 범위 | **Pass** | 본인 4건, 타 마커 누수 없음 |
| 스크립트 bust | **Pass** | `auth.js` / `counseling-journal.js` `?v=20261215b` |

## P4 — career 도움말

| 체크 | 결과 | 증거 |
|------|------|------|
| 상단 네비 「도움말」 | **Pass** | `help.html`, visible |
| HTML 정적 | **Pass** | `<a href="help.html">도움말</a>` |

REQ: REQ-CNS-006, REQ-PLT-008
