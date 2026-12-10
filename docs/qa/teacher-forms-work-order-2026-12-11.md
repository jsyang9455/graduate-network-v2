# 작업 지시서 — 교사 요청 양식 3종 (상담일지·상담대장·기업체방문조사카드)

작성: 2026-12-11 · 역할: Architect/PM (문서만, 제품 코드 변경 없음)  
상태: **ready for implementation** (Backend → API → Frontend → QA 순서, §6 의존 그래프)  
게이트: 워크넷·알림톡 **미변경** (`NOT_CONFIGURED`). 이번 작업 범위 밖(OUT-04/05).

## 0. 교사 요구 → REQ 매핑

| # | 교사 요구 (원문 요약) | REQ | 우선 |
|---|------------------------|-----|------|
| 1 | 상담일지가 첨부 양식(표·연한 파랑 헤더·사진칸)과 다름. 웹에서 칸을 채우고 PDF는 종이 양식처럼. **사진 최대 4장, PDF 포함** | REQ-CNS-007, REQ-CNS-004(갱신), REQ-DOC-001 | P0 |
| 2 | 관리자가 상담 부분(섹션·항목) 추가·삭제 | REQ-CNS-009 | P0 (W-D, 범위 제한) |
| 3 | `help.html` 비로그인 열람 | REQ-PLT-008 | P0 |
| 4 | 상담일지·상담대장·기업체방문조사카드 **동일 PDF 스타일** | REQ-DOC-001 | P0 |
| 5 | 구인희망/기업 방문 등록 시 기업체방문조사카드 형태로 작성 → 관리자 승인 → 이후 같은 양식 PDF 다운로드 | REQ-JOB-008 (+ REQ-JOB-007, REQ-IAM-009 재사용) | P0 |
| 6 | 상담일지·상담대장에 **온라인/오프라인** 체크 | REQ-CNS-008 | P0 |
| 7 | 상담대장 PDF를 **상담 기록에서 생성** | REQ-CNS-010, REQ-DOC-001 | P0 |

재사용 REQ: REQ-CNS-001(일지 입력), REQ-CNS-004(문서 생성), REQ-CNS-006(열람 제한), REQ-JOB-007(기업 승인·`company_approval` 메뉴), REQ-PLT-001/002/003/004(JWT-only·school_id·가드·스토리지), REQ-IAM-008/009(메뉴 권한·학교 범위).

## 1. 참조 양식 분석 (pypdf 추출 결과 요약)

| 파일 | 양식 | 구조 요점 |
|------|------|-----------|
| `tmp-qa/forms/form1.pdf` (1p) | 기업 방문 조사 카드 | 섹션 6개(세로 병합 헤더 셀): **업체현황**(사업체명·대표자·사업자등록번호·홈페이지·주소·전화/FAX·업종·채용담당자 직/성명·전화·이메일·사업내용·종업원수·병역특례 지정/미지정) / **구인사항**(채용인원·근무예정지·채용분야·근무형태 정규/비정규·직무내용·우대사항/전공학과) / **근로조건**(급여액·근무시간·주 근로시간·일 기본/연장·식사/휴게·복리후생 4대보험·중식/기숙사/통근버스/그 외) / **전형사항**(접수기간·접수방법·접수서류·면접예정일·입사예정일) / **기타사항** / 하단 **방문자 성명·연락처·방문일(YYYY년 월 일)** |
| `tmp-qa/forms/form2.pdf` (2p) | 졸업생 취업상담카드 (= 현 `counseling-card.html`·`employment-card.js`) | 1 상담 기본(학교·일자·시간·상담자·장소·회차·사후관리·**상담방식 대면/전화/온라인/문자/기타**·유형) 2 졸업생 기본 3 희망 취업조건 4 취업 준비 상태 5 상담 주요 내용 6 상담자 진단 7 종합 의견 |
| `tmp-qa/forms/new-form.pdf` (1p) | 전주공업고등학교 고졸자 후속관리 **상담 대장** | 연도 제목 + 표(순·방문일자·성명·졸업학교[본교/타교 + 학교명]·졸업연도·전공학과·방문목적[시설·공간 이용, 취업상담, 면접지도, 이력서·자소서 지도, 단순방문]·비고), **1쪽 10행** |
| (첨부 이미지) 이력서 스타일 | 표 테두리 + **연한 파랑 헤더 셀** + **사진칸** | 3종 공통 시각 규격의 기준 |
| `form3.pdf` | 개인신용정보 동의서 | 이번 범위 아님(`consent-print.html`, 2026-12-07 완료) |

공통 스타일 토큰(REQ-DOC-001, 구현 시 단일 상수 모듈 + CSS 변수로 공유):

- 헤더 셀 배경 연한 파랑 `#DCE9F7`(PDF) = CSS `--form-head-bg`, 테두리 1px `#222`, 본문 9–10pt, 제목 16–18pt 가운데 굵게
- 체크박스 `☐/☑`(PDF 폰트 임베드 확인 필수), 섹션 세로 병합 헤더(form1 방식)
- 사진칸: 고정 비율 박스 최대 4칸(2×2 또는 1×4), 비어 있으면 빈 박스 + 「사진」 라벨
- A4 세로, 여백 12–15mm, 학교명·로고(있으면) 머리글. 한글 폰트 임베드(`backend/modules/documents/fonts`)

## 2. 설계 결정 (Architect)

| ID | 결정 | 근거 |
|----|------|------|
| D-1 | 상담일지는 기존 `counseling_journals` + `card_payload`(027) **확장**. 새 상담 테이블로 갈아엎지 않음 | 스택·마이그레이션 계승 |
| D-2 | 「상담일지 양식」 = 현 취업상담카드(form2) 레이아웃을 웹 입력 = PDF 동일 표 구조로 정렬. 별도 종이 양식이 더 있으면 교사 확인(§9 Q1) | 첨부가 form2 계열 |
| D-3 | 온라인/오프라인은 신규 컬럼 `counsel_mode ∈ {online, offline}`(일지·대장). form2의 `methods[]`(대면/전화/온라인/문자)는 유지하되 `counsel_mode`가 진실; 대면↔offline, 온라인↔online 동기화 | 대장 필터·통계 단순화 |
| D-4 | 사진은 `counseling_journal_photos(journal_id, file_id, sort_order 1..4)` + DB CHECK/UNIQUE로 **최대 4장** 강제. `card_photo_file_id`(027)는 호환 읽기만(첫 칸으로 이관) | 4장 상한 서버 보장 |
| D-5 | 양식 커스터마이즈(관리자 추가·삭제)는 **학교별 템플릿 테이블** `counseling_form_sections/items`. 시스템 기본 항목(시드)은 **삭제 불가·숨김만**, 관리자 추가 항목은 삭제(소프트 삭제) 가능. 값은 `card_payload.custom{item_key: value}`에 저장, 삭제된 항목 값은 과거 일지 PDF에 보존 | 감사·과거 문서 재현 |
| D-6 | 항목 타입은 `text`·`textarea`·`checkbox_group`·`radio`·`date`만 (P0). 드래그 재정렬·조건부 로직은 OUT | 범위 통제 |
| D-7 | 상담대장은 `counseling_ledger_entries` 신규. **상담 기록(일지)에서 생성**: `POST /api/counseling-ledger/generate`가 기간 내 일지를 대장 행으로 upsert(`journal_id` UNIQUE로 멱등). 수동 행 추가·수정도 허용(방문 학생이 일지 없는 단순방문 등) | 요구 7 + 현실 운영 |
| D-8 | 방문조사카드는 `company_visit_cards` 신규(`payload JSONB` = form1 섹션). 작성자: **기업**(구인희망 등록 시) 또는 **교사**(기업 방문 후, 방문자 칸). 상태 `draft → submitted → approved/rejected`. **승인 후에만 PDF 다운로드**(작성자 본인은 draft 미리보기 허용) | 요구 5 |
| D-9 | 카드 승인 권한은 기존 메뉴 `company_approval`(write) 재사용 — 학교 있는 카드는 같은 학교 관리자, `school_id` null(전역 기업) 카드는 **system_admin만** (REQ-JOB-007 정책과 동일). 신규 메뉴 코드 추가 안 함 | 권한 매트릭스 팽창 방지 |
| D-10 | 카드 승인은 공고 게시를 **막지 않음**(기존 기업 승인·`COMPANY_NOT_APPROVED` 게이트 유지). 카드는 `job_id` 선택 연결. 공고 게시를 카드 승인에 묶을지는 §9 Q3 | 기존 흐름 회귀 방지 |
| D-11 | 상담대장·카드 PDF·일지 PDF는 **하나의 레이아웃 모듈**(`backend/modules/documents/form-sheet.js`, 신규)을 쓰고 `employment-card.js`·`counseling.js`는 이를 호출하도록 리팩터. DOCX는 일지만 현행 유지(대장·카드 DOCX는 P1) | 요구 4 |
| D-12 | `help.html`은 정적 공개 페이지. API 호출 없이 동작하거나 비로그인 허용 API만 사용. 로그인 시에만 역할별 섹션 강조 | 요구 3 |

## 3. Backend (owner=`backend`, 경로: `backend/`, `database/`)

| # | 작업 | REQ | 산출 | P |
|---|------|-----|------|---|
| B-1 | 마이그레이션 `028_v2_counseling_form_sheet.sql`: `counseling_journals.counsel_mode`(CHECK online/offline, NULL 허용·기본 NULL), `counseling_journal_photos`(`journal_id`, `file_id`, `sort_order SMALLINT CHECK 1..4`, UNIQUE(journal_id, sort_order), UNIQUE(journal_id, file_id), `school_id`), 기존 `card_photo_file_id` → sort_order 1 백필 | CNS-007/008 | `database/migrations/028_…sql` (재실행 가능) | P0 |
| B-2 | 공통 레이아웃 `backend/modules/documents/form-sheet.js`: 헤더 셀 파랑·테두리·세로 병합 섹션·체크박스·사진칸(≤4)·머리글/바닥글·한글 폰트. `pdf.js` 헬퍼 재사용·확장 | DOC-001 | 모듈 + 단위 테스트(PDF 시그니처·텍스트 추출) | P0 |
| B-3 | `employment-card.js`(및 일지 PDF)를 `form-sheet`로 이관. 사진 최대 4장 삽입, `counsel_mode` 체크 렌더. `buildCardView`에 `counsel_mode`·`photos[]`·`custom` 추가 | CNS-004/007/008 | 수정 모듈 | P0 |
| B-4 | 일지 저장 가드: 사진 5번째 → 400 `VALIDATION`(`PHOTO_LIMIT`). 사진 파일은 같은 `school_id` 파일만 연결(타교 `file_id` 403). 열람은 REQ-CNS-006 규칙 유지 | CNS-006/007 | `counseling-journals.js` 가드 | P0 |
| B-5 | 마이그레이션 `029_v2_counseling_ledger.sql`: `counseling_ledger_entries`(`school_id NOT NULL`, `journal_id` UNIQUE NULL, `seq_no`, `visit_date`, `graduate_user_id` NULL, `student_name`, `grad_school_scope` CHECK own/other, `grad_school_name`, `graduation_year`, `major`, `purposes TEXT[]`(`facility`,`counsel`,`interview`,`resume`,`simple`), `purpose_other`, `counsel_mode`, `note`, `created_by`) + 인덱스 `(school_id, visit_date)` | CNS-010 | migration | P0 |
| B-6 | 대장 생성 서비스: 일지 → 행 매핑(`counseling_type`→`purposes` 규칙표는 코드 상수+문서화, 학생 프로필에서 졸업학교·졸업연도·전공 자동기입, 본교/타교는 `schools.name` 비교), 멱등 upsert, `seq_no`는 학교·연도별 정렬 재부여 | CNS-010 | 모듈 | P0 |
| B-7 | 대장 PDF: 제목 `「{학교명} 고졸자 후속관리 상담 대장」`+연도, **10행/쪽** 페이지네이션, 빈 행 채움(new-form.pdf와 동일 외관), 온라인/오프라인 열(양식에 없으면 비고 앞 좁은 열 추가 — 교사 확인 §9 Q2) | CNS-008/010, DOC-001 | 모듈 | P0 |
| B-8 | 마이그레이션 `030_v2_company_visit_cards.sql`: `company_visit_cards`(`id`, `school_id` NULL 허용(전역 기업), `company_user_id` NULL, `job_id` NULL FK, `created_by`, `source` company/teacher, `status` draft/submitted/approved/rejected, `payload JSONB`, `visitor_name`, `visitor_phone`, `visit_date`, `reviewed_by`, `reviewed_at`, `rejection_reason`, 타임스탬프) | JOB-008 | migration | P0 |
| B-9 | 카드 도메인: 상태 머신·승인 가드(D-9)·감사 로그·승인 알림(`VISIT_CARD_APPROVED/REJECTED` 인앱)·승인 후 payload 수정 시 `submitted`로 되돌림(재승인). PDF는 승인(또는 작성자 draft 미리보기 워터마크 「미승인」)만 | JOB-008, JOB-007 | 모듈 | P0 |
| B-10 | 마이그레이션 `031_v2_counseling_form_templates.sql`: `counseling_form_sections`(`school_id` NULL=시스템 기본, `form_code` journal/card, `section_key`, `title`, `sort_order`, `is_system`, `is_active`), `counseling_form_items`(`section_id`, `item_key`, `label`, `field_type`, `options JSONB`, `required`, `sort_order`, `is_system`, `is_active`). 시드: 현 form2 섹션 1–7. 학교별 첫 수정 시 시스템 기본을 학교로 복제(copy-on-write) | CNS-009 | migration + 시드 | P0 (W-D) |
| B-11 | 템플릿 서비스: 섹션/항목 추가·소프트삭제(`is_system` 삭제 시도 → 409 `CONFLICT`), 최대 개수 상한(섹션 20·항목 200/학교), 라벨 길이·타입 화이트리스트 검증, PDF가 템플릿 순서로 렌더(삭제 항목 값은 과거 일지에서 보존) | CNS-009 | 모듈 | P0 (W-D) |
| B-12 | 메뉴 권한 시드 점검: 대장·템플릿 편집 = `counseling` (`teacher` write, `school_admin`/`system_admin` manage), 카드 작성 = `jobs` write(기업·교사), 카드 승인 = `company_approval` write. 신규 메뉴 코드 없음 → 시드 변경 불필요 확인 | IAM-008 | 확인 보고(STATUS) | P0 |

테넌시 필수: 모든 신규 쿼리 `school_id` 필터. 타교 `journal_id`/`file_id`/`card_id` 접근은 **403**(존재 은닉이 필요한 곳은 404, API 문서에 명시). 일지 접근은 담당 교사·같은 학교 관리자(REQ-CNS-006) 유지.

## 4. API (owner=`api`, 경로: `backend/routes/`, `docs/04-api-design.md`, `docs/openapi.yaml`)

초안 계약은 `docs/04-api-design.md` §3 「Counseling documents」 / 「Counseling ledger」 / 「Company visit cards」 / 「Counseling form templates」에 기재. 구현 중 변경 시 **같은 변경 묶음**에서 문서 갱신.

| # | 작업 | REQ | P |
|---|------|-----|---|
| A-1 | 일지 `POST/PUT /api/counseling-journals`에 `counsel_mode`, `card.custom`, 사진 순서 수용. 응답 additive(`counsel_mode`, `photos[{file_id,sort_order}]`). v1 키(`journals` 등) 유지 | CNS-007/008 | P0 |
| A-2 | 사진: `PUT /api/counseling-journals/:id/photos` body `{ file_ids: [≤4] }`(업로드는 기존 `POST /api/files`). 5장 이상 400 `VALIDATION`/`PHOTO_LIMIT`. `POST /:id/pdf|docx`는 `photo_file_ids[]` 수용, 기존 `photo_file_id` 호환 | CNS-004/007 | P0 |
| A-3 | `POST /:id/pdf` body `kind=journal\|confirm\|employment_card` 유지 + 레이아웃 신버전. 오류 코드 표(401/403/404/400) 문서화 | CNS-004 | P0 |
| A-4 | **Ledger**: `GET /api/counseling-ledger?year=&from=&to=&counsel_mode=`, `POST /api/counseling-ledger`, `PUT/DELETE /api/counseling-ledger/:id`, `POST /api/counseling-ledger/generate` (`{from,to,overwrite?}` → `{created,updated,skipped}`), `GET|POST /api/counseling-ledger/pdf` (`year` 또는 `from/to`) | CNS-010 | P0 |
| A-5 | **Visit cards**: `GET/POST /api/visit-cards`, `GET/PUT/DELETE /api/visit-cards/:id`(draft·rejected만 수정/삭제), `POST /:id/submit`, `PATCH /:id/review` `{status: approved\|rejected, rejection_reason?}`, `POST /:id/pdf` (승인된 것 또는 작성자 미리보기). 에러: `VISIT_CARD_NOT_APPROVED` 403 | JOB-008 | P0 |
| A-6 | **Form templates**: `GET /api/counseling-forms/templates?form_code=` (읽기=`counseling` read), `POST/PATCH/DELETE /api/counseling-forms/sections[/:id]`, `POST/PATCH/DELETE /api/counseling-forms/items[/:id]` (`counseling` manage). 시스템 항목 삭제 409 | CNS-009 | P0 (W-D) |
| A-7 | `help.html` 공개: 프론트 정적. 필요 시 `GET /api/health`만 사용. **API 변경 없음**, nginx·`auth.js` 비로그인 라우팅 확인 결과를 STATUS에 기록 | PLT-008 | P0 |
| A-8 | `docs/openapi.yaml` 반영, `js/api.js` 클라이언트 헬퍼(`api.ledger.*`, `api.visitCards.*`, `api.counselingForms.*`) 이름 합의 후 Frontend에 changelog 핸드오프 | all | P0 |

## 5. Frontend (owner=`frontend`, 경로: `*.html`, `js/`, `css/`)

| # | 작업 | REQ | P |
|---|------|-----|---|
| F-1 | `css/form-sheet.css` 신규: PDF와 같은 표 규격(연한 파랑 헤더 `--form-head-bg`, 1px 테두리, 세로 병합 섹션 헤더, 사진칸). `theme.css` 이후 로드. 인쇄 `@media print`도 동일 | DOC-001 | P0 |
| F-2 | `counseling-card.html`(상담일지/취업상담카드)를 **표 형태 입력폼**으로 재구성: 섹션 1–7을 종이 양식과 같은 칸 배치. 학생 자동기입 유지·교사 수정. **온라인/오프라인 체크**(상호배타) 추가. 모바일은 표→카드 스택 | CNS-007/008 | P0 |
| F-3 | 사진 업로드 UI: 최대 4칸(1–4번), 5번째 시도 시 안내·차단, 삭제·교체, `PUT …/photos`로 저장. 미리보기=PDF 위치와 동일 | CNS-007 | P0 |
| F-4 | `counseling-journal.html`: 목록에 `상담방식(온라인/오프라인)` 컬럼·필터, 「카드/PDF」 진입 유지, 기존 일지 폼과 카드의 중복 입력 정리(일지 저장 → 카드로 이동) | CNS-001/008 | P0 |
| F-5 | 신규 `counseling-ledger.html`: 연도·기간 필터, 표(10행 페이지 단위 미리보기), 행 추가/수정/삭제, **「상담기록에서 생성」** 버튼(결과 `created/updated/skipped` 표시), 온라인/오프라인 체크, 「PDF 다운로드」. 교사·관리자 메뉴(`counseling`)로만 노출, 사이드바 링크는 `ensureJournalMenuLink` 패턴 재사용 | CNS-010/008 | P0 |
| F-6 | 신규 `visit-card.html`(작성·보기): form1 섹션 표 그대로 입력(업체현황/구인사항/근로조건/전형사항/기타/방문자). 기업은 `job-create.html`에서 「기업체방문조사카드 작성」 진입(공고 등록 흐름에 연결, 임시저장·제출), 교사는 방문 후 작성. 상태 배지, 반려 사유 표시, **승인 후 PDF 버튼 활성** | JOB-008 | P0 |
| F-7 | 승인 UI: `admin-users.html` 「기업 승인」 탭 옆 **「방문조사카드」 탭**(pending 목록 → 상세 → 승인/반려). 새 관리자 사이드바 항목 추가 금지(6개 admin 파일 동기 부담 회피). system_admin은 전역 기업 카드 포함 | JOB-008 | P0 |
| F-8 | `help.html` 비로그인 열람: `requireAuth`/자동 리다이렉트 제거, 헤더 로그인/회원가입 버튼 표시, 역할별 섹션 모두 공개(민감 정보 없음). 로그인 사용자는 기존 메뉴 유지. `auth.roleAllowsHref`·`navigateToService` 영향 확인 | PLT-008 | P0 |
| F-9 | 상담 양식 관리 화면 `admin-counseling-forms.html`(진입은 `counseling-card.html`/`counseling-journal.html` 「양식 관리」 버튼, `counseling:manage`만): 섹션/항목 추가·삭제·정렬 버튼(↑↓), 시스템 항목은 삭제 비활성(숨김만). 사이드바 신규 항목 없음 | CNS-009 | P0 (W-D) |
| F-10 | 업무 데이터 `localStorage` 추가 금지 점검(JWT만), 날짜는 `formatLocalDate()`, 모달 `display:flex`. UI 변경 후 **브라우저에서 페르소나 흐름 검증**(교사·학교관리자·기업·system_admin·비로그인) 결과를 STATUS에 기록 | PLT-001 | P0 |

## 6. 구현 순서·의존

```
W-A (소형·독립)      : A-7/F-8 help 공개  ‖  B-1 + B-2 + B-3 + B-4 + A-1~A-3 + F-1~F-4  (일지 양식·온라인/오프라인·사진4)
W-B (대장)           : B-5~B-7 → A-4 → F-5
W-C (방문조사카드)   : B-8~B-9 → A-5 → F-6/F-7
W-D (양식 관리)      : B-10~B-11 → A-6 → F-9   ← W-A 완료 후 (템플릿이 일지 PDF에 반영되어야 함)
QA                   : 각 W 종료 시 즉시 검증 + 마지막 회귀 (§7)
```

- `B-2`(form-sheet)가 W-A/B/C 전부의 선행. 가장 먼저 병합.
- 마이그레이션 번호 028–031은 예약. 충돌 시 Backend가 다음 번호로 올리고 STATUS에 기록.

## 7. QA / Test (owner=`qa`, 파일: `backend/tests/teacher-forms-2026-12-11.test.js` + 체크리스트)

학교 2곳 이상 픽스처(타교 교사·기업 포함). `docs/08-test-strategy.md` 규칙대로 REQ 매핑.

| # | 케이스 | REQ | 기대 |
|---|--------|-----|------|
| Q-1 | 일지에 `counsel_mode=online/offline` 저장·조회·PDF 체크 표시. 잘못된 값 → 400 | CNS-008 | pass |
| Q-2 | 사진 4장 정상, **5장 → 400 `PHOTO_LIMIT`**, 타교 `file_id` → 403, PDF 사진 4개 포함(이미지 XObject 수) | CNS-007 | pass |
| Q-3 | 일지 PDF `%PDF` 시그니처 + pypdf 텍스트에 섹션 제목(「상담 기본 정보」 등)·학생명, **연한 파랑 `#DCE9F7` 채움 연산자 존재** | DOC-001/CNS-004 | pass |
| Q-4 | 타교 교사·미담당 교사가 일지/PDF 접근 → 403 | CNS-006 | pass |
| Q-5 | 대장 generate: 기간 내 일지 → 행 생성, **재호출 멱등**(중복 0), 타교 일지 제외, 학생 프로필 자동기입 | CNS-010 | pass |
| Q-6 | 대장 PDF 10행/쪽(11행 → 2쪽), 제목 학교명·연도, 온라인/오프라인 표시, 타교 대장 접근 403 | CNS-010/008 | pass |
| Q-7 | 방문조사카드 상태 머신: 기업 draft→submit→관리자 approve → PDF 200. **미승인 PDF → 403 `VISIT_CARD_NOT_APPROVED`**(작성자 draft 미리보기는 워터마크). 반려 사유 필수 | JOB-008 | pass |
| Q-8 | 카드 승인 권한: 같은 학교 school_admin OK, **타교 403**, 전역(null school) 기업 카드는 school_admin 403·system_admin OK, 승인 권한 없는 teacher 403 | JOB-007/IAM-009 | pass |
| Q-9 | 승인 후 payload 수정 → `submitted`로 회귀(재승인 필요) | JOB-008 | pass |
| Q-10 | 템플릿: 항목 추가→일지 입력→PDF에 표시, 삭제(소프트) 후 과거 일지 PDF에 값 보존, **시스템 항목 삭제 409**, 타교 템플릿 변경 403, 상한 초과 400 | CNS-009 | pass |
| Q-11 | `help.html` **비로그인** 브라우저 200·로그인 화면으로 리다이렉트 없음, 로그인 후에도 정상 (브라우저 검증 스크린샷) | PLT-008 | pass |
| Q-12 | 시각 비교: PDF → PNG(`pdftoppm`) 변환 후 `tmp-qa/forms/*.pdf`와 나란히 `docs/qa/img/` 저장 — 헤더 파랑·테두리·사진칸·체크박스 육안 판정. 한글 깨짐(□□) 없음 | DOC-001 | pass |
| Q-13 | JWT 외 `localStorage` 키 0건(`check-storage.html` 기준), 기존 `npm test` 전체 회귀 | PLT-001 | pass |
| Q-14 | 사용자 시나리오(브라우저): 교사 일지 작성→사진 4→PDF / 교사 대장 생성→PDF / 기업 카드 작성→제출→관리자 승인→기업 PDF 다운로드 | all | pass |

실패는 STATUS 블로커로 구현 역할에 REQ ID·재현 단계와 함께 반환.

## 8. 완료 기준 (DoD)

- [x] REQ-CNS-007/008/009/010, REQ-DOC-001, REQ-JOB-008, REQ-PLT-008 구현·문서 반영
- [x] 마이그레이션 028–031 재실행 가능, `school_id` 가드, 시크릿 없음
- [x] `docs/04-api-design.md`·`docs/openapi.yaml`·`docs/05-frontend-ia.md`·`docs/03-data-model.md` 실제 구현과 일치
- [x] Q-1~Q-14 결과를 `docs/qa/teacher-forms-verification-2026-12-11.md`(QA가 작성)와 STATUS에 기록 — **2026-12-11 Pass / GO**
- [x] UI 변경은 브라우저 검증 명시, `STATUS.md` % 갱신 (Role Verifier는 별도 세션)
- [x] 워크넷·알림톡 **미변경**

## 9. 교사 확인이 필요한 열린 질문 (Architect 에스컬레이션, 구현 비차단 기본값 명시)

| ID | 질문 | 기본값(구현은 이대로 진행) |
|----|------|---------------------------|
| Q1 | 「상담일지」 종이 양식은 form2(졸업생 취업상담카드)가 전부인가, 별도 일지 양식이 따로 있는가 | form2 + 이력서식 시각 규격 |
| Q2 | 상담 대장(new-form.pdf)에 **온라인/오프라인 열이 원본에 없음** — 양식에 열을 추가해도 되는가 | 비고 앞에 좁은 「방식(온라인/오프라인)」 열 추가 |
| Q3 | 기업이 구인희망을 올릴 때 **카드 승인 전에는 공고를 게시하지 않을 것인가** | 아니오(D-10): 공고는 기존 기업 승인 정책만, 카드는 별도 승인·PDF용 |
| Q4 | 방문조사카드 작성 주체 — 기업 본인 + 교사(방문 후) 둘 다 허용? | 둘 다 허용(D-8) |
| Q5 | 상담 대장 방문목적과 일지 유형 매핑(진로/취업/…→취업상담·면접지도 등) | B-6 상수표 초안 후 교사 검수 |

## 10. 핸드오프

```
Handoff: architect → backend
REQ: REQ-DOC-001, REQ-CNS-007/008/009/010, REQ-JOB-008
Need: §3 B-1~B-12 (우선 B-2 form-sheet, 028 마이그레이션, 사진 ≤4 가드), 마이그레이션 번호 028–031 예약
Done: 요구 분석·설계 결정 D-1~D-12·테이블 개요 문서화
```

```
Handoff: architect → api
REQ: REQ-CNS-004/007/008/009/010, REQ-JOB-008
Need: §4 A-1~A-8, docs/04-api-design.md 초안 계약 확정·openapi.yaml·js/api.js 헬퍼 이름
Done: 엔드포인트 아웃라인을 04 문서에 기재
```

```
Handoff: architect → frontend
REQ: REQ-DOC-001, REQ-CNS-007/008/010, REQ-JOB-008, REQ-PLT-008
Need: §5 F-1~F-10 (help 공개는 독립 선행 가능). API 완료 전에도 F-1/F-8은 시작 가능
Done: 화면 목록·파일명을 docs/05-frontend-ia.md에 기재
```

```
Handoff: architect → qa
REQ: 위 전체
Need: §7 Q-1~Q-14, 2학교 픽스처, PDF 시각 비교 산출물
Done: 수용 기준 표 확정
```
