# PDF 양식 다운로드 재검수 — 2026-12-15

역할: QA / Test  
범위: REQ-CNS-004/007/008/010, REQ-DOC-001, REQ-JOB-008  
환경: API `http://127.0.0.1:5050`, DX `teacher@`/`company@`/`admin@jjob.com`  
자동 테스트: `teacher-forms-2026-12-11.test.js` **23/23 pass** (재실행)

## Summary

| 양식 | 다운로드 | 웹 입력값 반영 | 참조 양식 구조 일치 | 판정 |
|------|----------|----------------|---------------------|------|
| 취업상담카드 (form2) | OK (`?download=1` / `Accept: application/pdf` → `%PDF`) | OK (성명·연락처·전공·온라인 체크·사진 4칸) | **Pass** (표·섹션1–4+, 연한 파랑 헤더). 원본은 진한 파란 헤더·장학재단 로고 | **Pass** (알려진 시각 차이 비차단) |
| 상담 대장 (new-form) | OK | OK (일자·성명·본교/목적/온오프 체크, 10행/쪽) | **Pass** (+「방식(온/오프)」열 = 설계 D/Q2 기본값) | **Pass** |
| 기업체방문조사카드 (form1) | OK (승인 후). 미승인 → 403 `VISIT_CARD_NOT_APPROVED` | OK (사업체명·대표·주소·전화·채용인원·급여·방문자·방문일) | **Pass** (업체현황~기타·세로 섹션·1쪽). 원본 로고·연두 테두리 톤 차이 | **Pass** |

**VERDICT: GO** — 실 API로 PDF 바이너리 다운로드·내용 기입·참조 양식 구성 충족.  
게이트: 워크넷·알림톡 미변경.

## 다운로드 계약 (재확인)

| 엔드포인트 | 바이너리 조건 | 비고 |
|------------|---------------|------|
| `POST /api/counseling-journals/:id/pdf?download=1` body `{kind:employment_card}` | `Accept: application/pdf` 또는 `download=1` | 없으면 201 JSON `{file,document}` (스토리지 저장) — `js/api.js`는 `download=1` 사용 |
| `POST /api/counseling-ledger/pdf` `{year}` | Accept/download | 실측 200 `%PDF` 17KB |
| `POST /api/visit-cards/:id/pdf` | 승인 후 | 미승인 403 `VISIT_CARD_NOT_APPROVED` 재확인 |

## 구조·텍스트 체크

### 취업상담카드
- pages=2, Image XObject≈4(사진칸), `#DCE9F7` 계열 fill 스트림 존재
- 키워드: 상담 기본 / 졸업생 / 희망 / 취업 준비 / 상담자 진단 / 종합 / 온라인·오프라인 / 입력값「PDF검수학생」

### 상담 대장
- pages=1(≤10행), 제목「{학교} 고졸자 후속관리 상담 대장」+연도
- 열: 순·방문일자·성명·졸업학교(본교/타교)·졸업연도·전공·방문목적·**방식(온/오프)**·비고
- 빈 행 7–10 유지(양식과 동일 10행)

### 방문조사카드
- pages=1, 섹션: 업체현황·구인사항·근로조건·전형사항·기타·방문자
- 입력값: PDF검수기업, 김대표, 전주시, 063-111-2222, 채용인원 2, 급여 250만원, 방문자 홍길동, 2026년 12월 15일
- 체크박스 키는 API 계약 `employment_form=regular|irregular` (테스트 시 잘못된 키를 넣으면 미체크 — 계약 준수 시 정상)

## 시각 산출물

`docs/qa/img/pdf-recheck-2026-12-15/`

| 파일 | 내용 |
|------|------|
| `live-employment-card.png` | 생성본 |
| `ref-form2-card.png` | 원본 form2 |
| `live-ledger.png` | 생성본 |
| `ref-new-form-ledger.png` | 원본 new-form |
| `live-visit-card.png` | 생성본 |
| `ref-form1-visit.png` | 원본 form1 |

원본 PDF: `tmp-qa/forms/{form1,form2,new-form}.pdf`  
생성 PDF: `tmp-qa/pdf-recheck-2026-12-15/live-*.pdf`

## 원본 대비 차이 (비차단, 기존 설계)

1. 헤더색: 생성본은 REQ-DOC-001 **연한 파랑 `#DCE9F7`**(이력서식 공통). form2 원본은 진한 파란 바.
2. 기관 로고(장학재단 등) 미삽입 — 2026-12-11 QA와 동일 노트.
3. 대장에 **온라인/오프라인 열** 추가 — 작업지시서 §9 Q2 기본값.
4. 상담카드에 **사진 최대 4칸**·`counsel_mode` 행 — 교사 요구(CNS-007/008).

## Handoff

```
Handoff: qa → (none blocking)
REQ: REQ-CNS-004/007/008/010, REQ-DOC-001, REQ-JOB-008
Need: (optional) 종이 양식 로고·진한 헤더 톤을 생성 PDF에 맞출지 교사 확인
Done: 2026-12-15 live PDF 재다운로드·텍스트/시각 대조·23/23 재확인
```
