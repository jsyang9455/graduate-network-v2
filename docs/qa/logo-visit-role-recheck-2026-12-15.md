# 취업상담카드 로고 + 방문카드 역할 재검수 — 2026-12-15

**VERDICT: Pass**  
환경: API `http://127.0.0.1:5050` · 자동 `teacher-forms` 23/23 · 라이브 API 스크립트

## 취업상담카드 PDF 로고

| 체크 | 결과 |
|------|------|
| 로고 파일 존재 | Pass (`pureun-deungdae.jpg`, `jeonju-technical.jpg`) |
| PDF `%PDF` 다운로드 | Pass |
| Image XObject ≥2 (헤더 로고) | Pass (사진 없을 때 2) |
| 제목·학생명 텍스트 | Pass |
| 단위 테스트 이미지 수(사진4+로고2=6) | Pass (23/23) |

산출: `tmp-qa/logo-visit-recheck-2026-12-15/employment-card-logos.pdf`

## 방문카드 역할

| 체크 | 결과 |
|------|------|
| 기업 생성 시 방문자·기타 무시 | Pass |
| 기업 PDF 403 | Pass |
| 관리자 draft 미리보기 PDF | Pass |
| 관리자 기타·방문자·방문일 저장 | Pass |
| 승인 후 기업 PDF 여전히 403 | Pass |
| 관리자 승인 PDF + 마커 | Pass (업체명·방문자·기타·방문일) |

산출: `tmp-qa/logo-visit-recheck-2026-12-15/visit-approved-admin.pdf` · `results.json`

## 노트

- 취업상담카드 PDF **1쪽 고정** 압축 반영(로고·여백·행·체크 간격). 검증: `emp1p-full.pdf` pages=1, tests 23/23.
- 브라우저 UI 클릭 스모크는 이번 라운드 생략(API·권한·PDF 텍스트로 대체).
