# API 설계 — jjobb_v2

베이스: v1 Express `backend/server.js`. 인증: `Authorization: Bearer <JWT>`.
에러 모델은 기존 `{ error: string, detail?: string }`를 유지하고, v2부터 `{ error: { code, message, status } }`를 **추가 필드**로 넣는다 (프론트 점진 대응).

## 1. 공통

| 항목 | 규칙 |
|------|------|
| Prefix | `/api` (호환). 신규도 `/api/...` additive |
| 페이지 | `page`, `limit` (v1 jobs와 동일) |
| 테넌시 | 미들웨어가 `school_id` 주입. 클라이언트가 타교 id를 넣어도 무시/403 |
| 권한 | `authorize(menu, action)` — 메뉴 코드는 `schools`, `users`, `company_approval`, `resumes`, `counseling`, `jobs`, `applications`, `recommendations`, `field_trips`, `community`, `messages`, `stats` |
| 성공 | 기존 키 유지 (`jobs`, `user`, `token` 등) + 필요 시 `data` |

표준 코드: `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `VALIDATION` 400, `CONFLICT` 409, `NOT_CONFIGURED` 503 (워크넷/알림톡 키 없음), `INTERNAL` 500.

## 2. 기존 엔드포인트 (유지·강화)

`auth` 미들웨어 적용 여부는 코드 기준. **강화** = school 가드 + 메뉴 권한 + LocalStorage 우회 제거.

### Auth `/api/auth`

| Method | Path | Auth | v2 |
|--------|------|------|----|
| POST | `/register` | 공개 | `school_id` 필수(학생/**졸업생**/교사/**기업**). 학생·졸업생은 `graduation_year` 필수(재학생=예정). 비밀번호 **최소 8자**. 공개 가입 `user_type`: `student`/`graduate`/`teacher`/`company`만. **admin/school_admin/system_admin 거절**. 기업 가입 시 `company_name` 등 → `company_profiles` upsert(`approval_status=pending`) + `user_roles(company)`. 활성 회원 이메일 중복 → **409 `CONFLICT`** (`error: 'Email already registered'`, 2026-11-09 D13: 400→409). 같은 이메일 동시 요청도 1건만 201, 나머지 409 (2026-12-28) |
| POST | `/login` | 공개 | JWT에 `school_id`, `role` |
| GET | `/me` | 토큰 | 권한 목록 포함. `user.school` `{ id, name, logo_url, … }` additive. `js/api.js` 로컬토큰 skip **삭제** |
| POST | `/change-password` | 토큰 | 새 비밀번호 **최소 8자**. v1 `auth` 미들웨어 누락 → **반드시 보호** |

### Users `/api/users`

| Method | Path | v2 |
|--------|------|----|
| GET | `/stats` | 학교 범위 |
| GET | `/summary` | 관리자만. 유형별 인원, 가입년도·전공 목록. `school_id`·`join_year`·`major` 필터. 학교 관리자는 소속 학교만 (REQ-IAM-009, 2026-12-30). `GET /:id`보다 먼저 등록 |
| POST | `/withdraw` | 유지 + 감사 |
| GET/PUT | `/profile` | PII 암호화 |
| GET | `/:id` | 타교 403. 미승인 기업(`approval_status≠approved`)은 본인 외 **403 `COMPANY_NOT_APPROVED`** (REQ-JOB-007). 연락처 최소화(아래) |
| GET | `/` | 비 system_admin은 소속 학교 + 기업만. 미승인 기업 **403 `COMPANY_NOT_APPROVED`**. `include_withdrawn=true`는 school_admin/system_admin만(그 외 **403 `FORBIDDEN`**). 연락처 최소화(아래) |
| PUT/DELETE/PATCH restore | `/:id` | 매트릭스 |
| POST | `/:id/reset-password` | `users:write` + 같은 학교 관리자 / system. 임시 비밀번호 10자 발급 → `{ user: { id, name }, temporary_password }` (응답에 1회만, `no-store`). 본인 400, 타교·학교 없는 기업·관리자 계정은 system_admin만(그 외 403), 탈퇴 회원 404. 감사 로그 `user.reset_password`(비밀번호 미기록) |
| GET/PUT | `/graduate-profile...` | 유지 |

저장 암호화 (REQ-NFR-003, 2026-12-22): `users.email`·`users.phone`은 AES-256-GCM(`enc:v1:`)으로 저장하고, 조회는 `email_lookup`(HMAC)으로 한다. API 응답은 복호화 후 아래 마스킹을 적용한다.

연락처 최소화 (REQ-NFR-003, 2026-11-09 D2): `GET /api/users`, `GET /api/users/:id` 응답의 `email`, `phone`은 **본인 / school_admin·system_admin / 대상과 같은 학교 교사**에게만 값이 채워진다. 그 외(학생·졸업생·기업·타교 교사)에게는 키는 유지하되 `null`. 예외: 대상이 교사이면 `email`은 유지(상담 연락처, `GET /api/counseling/teachers`와 동일), `phone`은 `null`.

### Jobs `/api/jobs`

| Method | Path | v2 |
|--------|------|----|
| GET | `/` | `status=active`(기본)\|`closed`\|`all`. 목록 진입 시 마감일 지난 active → closed(작성자 무관). `source=internal\|worknet\|all`, 동일 `school_id` **또는** `school_id IS NULL`(기업 전역). 비로그인 비노출. system_admin은 전체 |
| POST | `/` | 가드 | 기업(`user_type=company`)은 `company_profiles.approval_status=approved` 필수. 아니면 **403 `COMPANY_NOT_APPROVED`**. 교사/school_admin/system_admin 대행 등록은 승인 검사 생략 |
| GET/PUT/DELETE | `/:id` | 가드 | 미승인 기업의 PUT/DELETE도 `COMPANY_NOT_APPROVED` |
| POST | `/:id/apply` | `resume_id` 수용 (소유 이력서만). 없으면 대표 이력서 자동 첨부. 중복 지원 → **409 `CONFLICT`**. **2026-12-22 (REQ-JOB-003):** `student`·`graduate`만. 기업·교사·관리자 **403 `FORBIDDEN`**. **2026-12-01 (REQ-JOB-001)**: `status≠active` 또는 `deadline` < 오늘(KST) → **400 `JOB_CLOSED`**. |
| DELETE | `/applications/:id` | **2026-12-01 (REQ-JOB-003)** 지원 취소: **본인만**(타인 403), `pending`·`reviewed`만(그 외 400), 행 삭제 → 재지원 가능, 기업에 `JOB_APPLICATION_WITHDRAWN` 인앱 알림. 응답 `{ message, application_id, status: 'withdrawn' }`. (`job_applications(job_id,user_id)` DB unique 없음 — 중복은 앱 레벨 409) |
| GET | `/:id/applicants` | 기업/관리 |
| GET | `/my/applications` | 워크플로우 상태 |
| POST | `/admin/sync-counts` | 유지 |
| DELETE | `/admin/clear-sample-jobs` | 운영에서 비활성 권장 |

지원 상태 변경 전용 `PATCH /api/jobs/applications/:id/status` 를 **신규**로 둔다 (알림 트리거).

상태 코드: `pending`(접수) → `reviewed`(서류검토) → `interviewed`(면접) → `accepted`/`rejected`. 허용되지 않는 전이는 400.

인앱 알림: `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`. 알림톡/SMS는 키 없으면 `NOT_CONFIGURED` no-op (REQ-MSG-010).

### Counseling

- `/api/counseling` 예약 유지 + school_id. `GET /teachers`, sessions list/get/update는 소속 학교 범위. 타교 403.
- 2026-12-01 (REQ-IAM-009): `GET /counseling/teachers`·`/available-slots`는 **같은 학교 상담자만** (school_id NULL 시스템 관리자 상담자는 학교 사용자에게 미노출, `system_admin`은 전체). 기업(`company`)은 빈 목록. `POST /counseling`에서 상담자 학교≠신청자 학교(또는 NULL 학교 상담자) → 403.
- 2026-12-30: 인증은 JWT가 아니라 DB의 현재 `school_id`를 사용한다. 레거시 상담자는 `school_id`가 비어 있어도 `school_name`이 같으면 같은 학교로 본다.
- 2026-12-01 (REQ-IAM-009): `POST /api/messages` — 학생·졸업생이 교사 또는 상담 담당 관리자(`is_counselor`)에게 보낼 때 **같은 학교만**, 아니면 **403** `같은 학교 소속 교사에게만 메시지를 보낼 수 있습니다.`
- `PUT /api/counseling/:id` (REQ-CNS-006, REQ-IAM-009, 2026-11-09 D1/D3/D4):
  - `counselor_id` 변경 시 POST와 동일 검증: 활성 `user_type=teacher`가 아니면 **404 `NOT_FOUND`**, 세션 `school_id`와 다른 학교면 **403 `FORBIDDEN`**.
  - 담당 교사는 세션과 **같은 학교**일 때만 접근(타교로 배정된 교사 403).
  - `status`, `notes` 변경은 **담당 교사 / 같은 학교 school_admin / system_admin**만. 신청자(학생)는 `status: "cancelled"`만 가능하고 `notes` 작성 불가 → 그 외 **403 `FORBIDDEN`**. 신청자는 `counselor_id`(검증 통과 시)·`session_date`·`duration_minutes` 수정 가능.
  - 담당이 아닌 같은 학교 교사는 PUT 403.
- `/api/counseling-journals` → 문서 생성 액션 추가

### 기타 유지

`/api/networking/*`, `/api/certificates/*`, `/api/posts/*`, `/api/majors`, `/api/stats` (GET 기본은 실집계, `?source=manual`은 site_stats. **2026-12-22 REQ-JOB-006** `GET /api/stats/employment` 로그인·역할별 지원/취업률), `/api/announcements/*`, `/api/education-programs` (+ `POST :id/apply` 졸업생·재학생, 같은 학교만, 중복 409; `GET :id/applications`·`PATCH applications/:appId` 상태 `pending/approved/rejected/cancelled` — **등록한 교사 본인** 또는 같은 학교 school_admin·system만, 그 외 403; `GET my-applications`), `/api/messages/*`, `GET /api/health`

`majors`는 과도기 유지 후 `/api/departments`로 이전.

## 3. 신규 엔드포인트

### Schools & IAM

| Method | Path | 권한 | REQ |
|--------|------|------|-----|
| GET/POST | `/api/schools` | system 관리 / school 읽기 | IAM-001. **POST 시 `primary_admin` 선택** (`{ user_id }` 또는 `{ email, name, password }` — 생략 시 학교만 생성). 응답 `logo_url`, `primary_admin_user_id` |
| GET/PATCH | `/api/schools/:id` | system / 해당 school_admin | IAM-001. 단건에 `primary_admin` 요약 |
| POST/GET | `/api/schools/:id/logo` | write / **공개 GET** | PLT-004 학교 로고 업로드·`<img>` 스트림. GET: 로고 미등록 또는 저장소 파일 유실 시 **204 No Content**(본문 없음), 학교 없음 404. 클라이언트는 `user.school.logo_url`이 `null`이면 요청하지 않고, 204/`<img>` error 시 기본 로고로 폴백 |
| GET/POST | `/api/schools/:id/departments` | school 쓰기 | IAM-002 |
| GET | `/api/me/permissions` | 로그인 | IAM-008 |
| GET/PUT | `/api/roles/:code/permissions` | system 관리 (`schools` manage) | IAM-008 — 기업 승인(`company_approval`) 등 역할별 부여/회수 |
| GET | `/api/roles` | system 관리 | IAM-008 — 역할+권한 요약 |
| GET | `/api/users/:id/privacy-consent` | `users:read` + 같은 학교 관리자 / system | IAM-006, NFR-006 — 고졸자 후속관리(+선택 올케어) 동의 내역. `privacy_consent_items.allcare`. `consent-print.html` 2장 증빙 출력 |
| POST | `/api/auth/register` | 공개 | IAM-006 — graduate: 후속관리 필수(`personal`/`unique_id`/`disadvantage`/`followup_confirmed`) + 선택 `allcare{opt_in,...}`. 버전 `kosaf-2026-v2`. 기업은 `biz_no` 비밀번호·학교 없음·승인 pending. 이름에 `<` `>` 불가(400). 탈퇴한 이메일이면 옛 계정과 무관한 새 계정 생성(옛 계정 `PATCH /api/users/:id/restore`는 409) |
| POST | `/api/users/:id/roles` | 회원 관리 | IAM-007 |
| POST | `/api/users/:id/transfer` | 회원 관리 | IAM-005 |
| GET | `/api/audit-logs` | system/school 관리 | IAM-010 |

### Resumes

| Method | Path | 권한 | REQ |
|--------|------|------|-----|
| GET/POST | `/api/resumes` | 본인 쓰기, 교사 읽기 | RSM-001 |
| GET/PUT/DELETE | `/api/resumes/:id` | 소유자. PUT마다 `resume_versions` 스냅샷·version+1 | RSM-002 |
| GET | `/api/resumes/:id/versions` | 소유자·같은 학교 교사 | RSM-002 |
| POST | `/api/resumes/:id/versions/:versionId/restore` | 소유자 | RSM-002 |
| POST | `/api/resumes/:id/primary` | 소유자 | RSM-002 |
| GET | `/api/resumes/:id/preview` | 소유자 | RSM-003 |
| POST | `/api/resumes/:id/pdf` | 소유자 | RSM-004 |
| GET | `/api/files/:id` | 인가된 열람 | RSM-005 |

### Counseling documents

| Method | Path | REQ |
|--------|------|-----|
| POST | `/api/counseling-journals/:id/pdf` | CNS-004 — body `kind=journal\|confirm\|employment_card`, 카드 시 `card`·`photo_file_id` (자동기입 덮어쓰기·저장) |
| POST | `/api/counseling-journals/:id/docx` | CNS-004 — 동일 |
| GET | `/api/counseling-journals/:id/card-prefill` | CNS-004 — 취업상담카드 자동기입 값(교사 수정용) |
| PUT | `/api/counseling-journals/:id/photos` | **구현 2026-12-11** CNS-007 — `{ file_ids: [≤4] }`(업로드는 `POST /api/files`, PNG/JPEG). 응답 `{ journal_id, photos:[{file_id,sort_order}] }`. 5장↑ **400 `PHOTO_LIMIT`**, 없는 파일 404, 타교 파일 403, 비이미지 400. 작성 교사 또는 같은 학교 관리자만 |
| (변경) | `GET/POST/PUT /api/counseling-journals[/:id]` | CNS-007/008 — 요청 `counsel_mode: "online"\|"offline"`(그 외 400), `card{…, custom{item_key:value}}`, `photo_file_ids[]`(구 `photo_file_id` 단일 호환). 응답 additive: `journal.counsel_mode`, `journal.photos[]`(+최상위 `photos`). 목록 행에도 `photos`. `card-prefill`에 `counsel_mode`·`photos` 포함 |
| (변경) | `POST /api/counseling-journals/:id/pdf\|docx` | `kind=journal\|confirm\|employment_card`. body에 `counsel_mode`·`card`·`photo_file_ids[]` 수용(쓰기 권한자만 저장). 레이아웃은 REQ-DOC-001 `form-sheet.js` 표 양식, 사진 최대 4장, 학교 템플릿(커스텀 항목)·`counsel_mode` 체크 반영 |

| GET | `/api/counseling-journals/stats` | CNS-005 |
| GET | `/api/counseling-journals/timeline/:studentId` | CNS-002 |

### Counseling ledger (상담 대장) — **구현 2026-12-11, REQ-CNS-010/008** (`backend/routes/counseling-ledger.js`)

권한: `counseling` read(조회·PDF) / write(수정·생성). 모든 쿼리 `school_id` 범위. `system_admin`은 `school_id` 쿼리/바디 필수, 그 외는 본인 학교 고정(다른 `school_id` 지정 시 403).

| Method | Path | 설명 |
|--------|------|------|
| GET | `/api/counseling-ledger?year=&from=&to=&counsel_mode=&school_id=` | `{ entries, total, school_id, from, to }` — 순번(`seq_no`, 연도별) 순 |
| POST | `/api/counseling-ledger` | 수동 행 `{ visit_date, student_name, grad_school_scope: own\|other, grad_school_name, graduation_year, major, purposes[], purpose_other?, counsel_mode, note }` → 201 `{ entry }` |
| PUT/DELETE | `/api/counseling-ledger/:id` | 수정·삭제. 타교 행 403 |
| POST | `/api/counseling-ledger/generate` | `{ from, to, overwrite? }` — 일지에서 행 upsert(`journal_id` UNIQUE 멱등). 교사는 본인 일지만, 관리자는 학교 전체. 응답 `{ created, updated, skipped }` |
| GET | `/api/counseling-ledger/pdf?year=\|from=&to=` | `application/pdf` (A4 가로, 10행/쪽, 빈 행 채움) |
| POST | `/api/counseling-ledger/pdf` | 동일 기간. 기본 201 `{ file, rows, school_id }`(`files.kind=counseling_ledger_pdf`), `download=1` 또는 `Accept: application/pdf`이면 바이너리 |

`purposes` 코드: `facility`(시설·공간 이용) `counsel`(취업상담) `interview`(면접지도) `resume`(이력서·자기소개서 지도) `simple`(단순방문).
일지→대장 자동 매핑: 상담유형 취업/진로/진학상담→`counsel`, 그 외→`simple`+`purpose_other`; 상담 주제 면접→`interview`, 이력서·자소서→`resume` 추가; `card.visit_purposes`가 있으면 우선. `grad_school_scope`는 졸업생 학교 = 일지 학교면 `own`.

### Company visit cards (기업체방문조사카드) — **구현 2026-12-11, REQ-JOB-008** (`backend/routes/visit-cards.js`)

작성: `jobs` write(기업·교사; 졸업생 불가). 승인: `company_approval` write — 같은 학교 `school_admin`, `school_id` NULL(전역 기업) 카드는 **system_admin만**, 타교 403 (설계 D-9).
상태: `draft → submitted → approved\|rejected`. `source`=`company\|teacher`.

| Method | Path | 설명 |
|--------|------|------|
| GET | `/api/visit-cards?status=&company_id=` | `{ cards, total }` — 작성자 본인 또는 승인권한자(학교 범위) |
| POST | `/api/visit-cards` | draft 생성 `{ job_id?, payload{…}, visitor_name?, visitor_phone?, visit_date? }` → 201 `{ card }`. **기업·교사**는 payload의 업체·구인·근로·전형만 저장(기타·방문자·방문일은 무시). 관리자만 기타/방문자/방문일 기록 |
| GET | `/api/visit-cards/:id` | `{ card }` (+`permissions`: `edit`, `edit_admin_fields`, `review`, `pdf`). 타교 403 |
| PUT | `/api/visit-cards/:id` | 작성자: draft·rejected(→draft)·approved(→`submitted` 회귀)만 수정, submitted 중 **409**. **관리자(승인자)**: 작성자가 아니어도 기타·방문자·방문일만 submitted 중에도 갱신 가능 |
| DELETE | `/api/visit-cards/:id` | draft·rejected만 |
| POST | `/api/visit-cards/:id/submit` | draft→submitted. 승인권한자 인앱 알림 `VISIT_CARD_SUBMITTED` |
| PATCH | `/api/visit-cards/:id/review` | `{ status: approved\|rejected, rejection_reason? }`. submitted 아니면 **409**, 반려 사유 필수 400. 감사 로그 + 작성자 알림 `VISIT_CARD_APPROVED/REJECTED` |
| POST | `/api/visit-cards/:id/pdf` | **관리자(승인자)만**. 승인 카드 → PDF. 미승인은 **403 `VISIT_CARD_NOT_APPROVED`**. 예외: 관리자의 `draft` 「미승인」 워터마크 미리보기. 기업·교사 PDF **403** |

`payload` 키(form1, 알 수 없는 키는 PDF에서 무시): 업체현황 `company_name ceo_name biz_reg_no homepage address phone fax industry recruiter_name recruiter_phone business_desc employee_count email military_exemption(designated|undesignated)`, 구인사항 `hire_count work_location hire_field employment_form(regular|irregular) job_duty preferences`, 근로조건 `salary work_time weekly_hours daily_basic_hours daily_overtime_hours meal_time ins_national_pension ins_health ins_employment ins_industrial meal_provided dormitory commute_bus welfare_other`, 전형사항 `apply_period apply_method apply_documents interview_date join_date`, 기타 `etc_notes`. PDF는 form1과 같이 A4 1쪽.

### Counseling form templates (상담 양식 관리) — **구현 2026-12-11, REQ-CNS-009** (`backend/routes/counseling-forms.js`)

| Method | Path | 설명 |
|--------|------|------|
| GET | `/api/counseling-forms/templates?form_code=journal\|card&school_id=` | `{ form_code, school_id, source: system\|school, sections:[{id,section_key,title,is_system,is_active,sort_order,items:[{id,item_key,label,field_type,options,required,is_system,is_active,sort_order}]}] }`. `form_code` 생략 시 `{ templates:{journal,card} }`. `counseling` read |
| POST/PATCH/DELETE | `/api/counseling-forms/sections[/:id]` | `counseling` manage(school_admin, system_admin). 클라이언트 `section_key`(`^[A-Za-z0-9_]{1,60}$`, 중복 409) 수용. 시스템 섹션 삭제 **409 `CONFLICT`**(숨김 `is_active=false`만). 커스텀은 소프트 삭제 |
| POST/PATCH/DELETE | `/api/counseling-forms/items[/:id]` | `field_type`: `text\|textarea\|checkbox_group\|radio\|date`. 클라이언트 `item_key` 수용(학교+양식 내 유일, 중복 409). 시스템 항목 삭제 409. 상한: 섹션 20·항목 200/학교, 라벨 100자, 옵션 30개×50자 → 400 |

학교별 copy-on-write: 시스템 기본은 `school_id NULL`; 학교가 처음 수정할 때 복제하며, 시스템 id로 호출해도 해당 학교 복제본으로 해석. 시스템 섹션 `section_key`(card: `basic graduate hope prep content diagnosis summary`, journal: `basic content`)와 시스템 항목 `item_key`(카드 필드명)로 PDF 기본 표의 표시/숨김을 제어. 삭제된 커스텀 항목도 값이 있으면 과거 일지 PDF에 표시(`card.custom[item_key]`).

### Help (REQ-PLT-008)

`help.html`은 정적 공개 페이지 — **신규 API 없음**. 프론트 `requireAuth` 미사용, nginx 공개 경로 유지.

### Recommendations

| Method | Path | REQ |
|--------|------|-----|
| GET | `/api/recommendations/me` | REC-004 |
| GET | `/api/recommendations/associated` | REC-002 |
| POST | `/api/recommendations/recompute` (admin/cron) | REC-005 |
| POST | `/api/recommendations/feedback` | REC-006 |

### Worknet

| Method | Path | 조건 | REQ |
|--------|------|------|-----|
| GET | `/api/worknet/status` | 항상 (configured: false 가능) | WN-010 |
| POST | `/api/worknet/sync` | 키 없으면 503 NOT_CONFIGURED | WN-004 |
| GET | `/api/worknet/logs` | 관리 | WN-004 |

### Success stories

| Method | Path | 조건 | REQ |
|--------|------|------|-----|
| GET | `/api/success-stories` | 공개. 활성 스토리 | 메인 성공 스토리 |
| GET | `/api/success-stories/manage` | 관리자 | `admin-success-stories.html` |
| POST | `/api/success-stories` | 관리자 | `admin-success-stories.html` |
| PUT/DELETE | `/api/success-stories/:id` | 관리자. DELETE는 소프트 삭제 | `admin-success-stories.html` |

### Popups (2026-12-31)

| Method | Path | 조건 | REQ |
|--------|------|------|-----|
| GET | `/api/popups` | 공개(토큰 선택). 사용 중이고 오늘(KST)이 기간 안인 전체 공개 팝업 + 로그인 사용자의 소속 학교 팝업. 최대 10건 | IAM-009 |
| GET | `/api/popups/:id/image` | 노출 중인 전체 공개 이미지는 공개. 학교 팝업은 같은 학교 회원, 숨김·기간 외는 관리 가능한 관리자만. 그 외 404 | PLT-004 |
| GET | `/api/popups/manage` | 관리자 + `field_trips` write. 학교 관리자는 소속 학교만 | IAM-009, PLT-003 |
| POST | `/api/popups` | 위와 같음. `multipart/form-data` 또는 JSON | PLT-002~004 |
| PUT/DELETE | `/api/popups/:id` | 위와 같음. 다른 학교·전체 공개 팝업은 학교 관리자에게 403. DELETE는 행과 이미지를 지운다 | IAM-009, PLT-003 |

- 필드: `title`(필수, 100자), `body`(2000자), `image`(JPG·PNG·GIF·WEBP, 5MB, 파일 내용으로 판별), `remove_image`, `link_url`(http(s) 또는 `/경로`·`jobs.html`), `link_label`(30자), `start_date`, `end_date`, `is_active`, `sort_order`(0~9999). `body`와 이미지 중 하나는 필수
- `school_id`는 시스템 관리자만 지정(빈 값 = 전체 공개). 학교 관리자는 항상 소속 학교
- PUT은 전체 교체. 이미지를 보내지 않으면 기존 이미지 유지
- 오류: 400 `VALIDATION`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `CONFLICT`, 413 `FILE_TOO_LARGE`. 등록·수정·삭제는 감사 로그(`popup.*`)

### Field trips

| Method | Path | REQ |
|--------|------|-----|
| GET/POST | `/api/field-trips` | TRP-001 |
| GET/PUT/DELETE | `/api/field-trips/:id` | TRP-001. DELETE는 관리자 소프트 삭제. 연결된 산업체견학 공지도 함께 비활성 |
| POST | `/api/field-trips/:id/apply` | TRP-002 |
| PATCH | `/api/field-trips/applications/:id` | TRP-002 |
| GET | `/api/field-trips/:id/roster` | TRP-003 |
| PATCH | `/api/field-trips/:id/attendance` | TRP-003 |
| GET/PUT | `/api/field-trips/:id/report` | TRP-003 사후 보고 |

### Community extras

| Method | Path | REQ |
|--------|------|-----|
| GET | `/api/posts/categories` | COM-001 |
| GET | `/api/posts?sort=popular` | COM-004 |
| GET | `/api/posts?tag=` | COM-002 |
| GET | `/api/posts/scraps/me` | COM-003 |
| POST/DELETE | `/api/posts/:id/scrap` | COM-003 |
| POST | `/api/posts/:id/report` | COM-005 |
| GET | `/api/posts/reports` | COM-005 운영자 |
| POST/DELETE | `/api/posts/:id/blind` | COM-005 운영자 |
| GET/PUT | `/api/users/company-profile` | PLT-001 / B-LS — 응답에 `approval_status` 포함. PUT은 프로필 필드만(승인 상태 변경 불가) |
| GET | `/api/users/companies` | JOB-007 — `?approval_status=pending\|approved\|rejected`. `authorize(company_approval,read)` + school scope |
| PATCH | `/api/users/:id/company-approval` | JOB-007 — body `{ status: approved\|rejected\|pending, rejection_reason? }`. `authorize(company_approval,write)` + 동일교만(타교 403). 감사 로그. 기본 부여: school_admin/system_admin; 시스템 관리자가 역할별 설정 |
| POST | `/api/auth/register` (`user_type=company`) | IAM-006 / JOB-007 — 기업 가입·프로필(`pending`)·학교 바인딩 |
| POST | `/api/files` (multipart `file`) | COM-002/003 첨부. 최대 8MB, 초과 **413 `FILE_TOO_LARGE`** |
| GET | `/api/jobs/scraps/me` | REC-002 |
| POST/DELETE | `/api/jobs/:id/scrap` | REC-002 |

게시글 생성 시 `category`는 `employment_review`/`interview_review`/`job_qa`/`mentoring`/`news`. `is_anonymous`·`tags[]`·`file_ids[]` 지원. 블라인드된 글은 일반 목록·상세에서 제외(운영자 `include_blinded=true`).

### Notify (P2 실발송)

| Method | Path | REQ |
|--------|------|-----|
| GET/POST | `/api/message-templates` | MSG-003 |
| POST | `/api/messages/broadcast` | MSG-003 |
| GET | `/api/message-logs` | MSG-003 |
| PUT | `/api/me/consents` | MSG-004 |

미설정 시 브로드캐스트는 인앱만 수행하고 `channel_skipped: alimtalk`을 반환.

## 4. 프론트 호환 주의

- `js/api.js` `API_BASE_URL`: **localhost → :5000/api**; 그 외(공인 IP·도메인) → **`/api`** (Nginx 프록시).
- 목록 응답 키(`jobs`, `journals`) 유지.
- JWT `user_type` 필드 유지 (`school_admin` 추가). `role`, `school_id` 클레임 추가.
- `test_token_` / `user_token_` 우회 **제거**.
- Wave 1 구현: `GET/POST /api/schools`, `GET/PATCH /api/schools/:id`, `GET/POST /api/schools/:id/departments`, `GET /api/me/permissions`, `GET /api/audit-logs`, `POST /api/users/:id/roles`, `POST /api/users/:id/transfer`. OpenAPI 초안: `docs/openapi.yaml`.
- Sprint 1 구현: `GET/POST /api/resumes`, `GET/PUT/DELETE /api/resumes/:id`, `POST /api/resumes/:id/primary`, `GET /api/resumes/:id/preview`, `POST /api/resumes/:id/pdf`, `GET /api/files/:id`, `POST /api/jobs/:id/apply` `resume_id`, `POST /api/counseling-journals/:id/pdf|docx`, `GET /api/counseling-journals/stats`, `GET /api/counseling-journals/timeline/:studentId`.
- Sprint 2 구현: jobs list/get/update school 가드, `PATCH /api/jobs/applications/:id/status`, `GET /api/jobs/applications/:id`, `GET /api/notifications`, counseling teachers/sessions school 가드. 워크넷·알림톡 실연동 없음 (`NOT_CONFIGURED`).
- Sprint 3 구현: `GET/POST /api/posts*`, `GET /api/announcements/*`, `GET /api/certificates/:id`, `GET /api/education-programs*` school 범위(optionalAuth 목록·403 타교). `GET /api/files/:id` 동일교 타 사용자 이력서 PDF 403.
- Sprint 4 구현: `GET /api/recommendations/me`, `POST /api/recommendations/recompute`, `POST /api/recommendations/feedback`; `GET/POST /api/field-trips`, `GET/PUT /api/field-trips/:id`, `POST /api/field-trips/:id/apply`, `PATCH /api/field-trips/applications/:id`, `GET /api/field-trips/:id/roster`, `PATCH /api/field-trips/:id/attendance`; networking mentors/connect schoolScope. 워크넷·알림톡 실연동 없음.
- Sprint 5 구현: `GET /api/posts/categories`, `GET /api/posts?sort=popular`, scrap/report/blind, `GET/PUT /api/users/company-profile`. 워크넷·알림톡 실연동 없음.
- Sprint 6 구현: `GET /api/recommendations/associated` (REC-002), `POST/DELETE /api/jobs/:id/scrap`, posts `tags`/`file_ids` + `?tag=`, `POST /api/files`, `GET/PUT /api/field-trips/:id/report`, `GET /api/worknet/status` 스텁. 워크넷·알림톡 실연동 없음.
- 기업 승인(REQ-JOB-007): register → `company_profiles.approval_status=pending`; `GET /api/users/companies`, `PATCH /api/users/:id/company-approval` (`company_approval` 메뉴); `POST /api/jobs` 미승인 시 `COMPANY_NOT_APPROVED`. **기업 공고 `school_id` null = 전역** — 로그인 학교 사용자 목록·상세에 노출. 레거시 null-school 기업은 전주공고 자동 바인딩하지 않음(마이그레이션 018 개정 + 019).
- 기업 가입·공고 (2026-11-27 + 2026-11-30, REQ-IAM-006·REQ-JOB-007·REQ-PLT-002): 기업은 가입 시 **학교 없음**. **`biz_no` 필수**(10자리 검증번호). 학교 없는 기업 승인은 **system_admin만**. `POST /api/jobs`: 기업·system_admin은 `school_id` 생략 시 **전역 공고**(null). 선택적으로 학교 지정 가능. 교사·school_admin은 자기 학교 필수. `GET /api/users/companies` 응답에 `biz_no` 포함.
- 상담교사 (2026-11-30): `is_counselor`는 teacher·admin·system_admin·school_admin에 지정 가능. `GET /counseling/teachers`·예약 검증에 포함. 메시지 `POST /messages` 시 수신자 인앱 알림(`MSG_RECEIVED`).
- QA 2026-12-01: 기업 공고 `school_id` null 전역(마이그레이션 `024`). 상담 `PUT` 상태변경 → 신청자 `CNS_STATUS` 알림. 학생↔상담교사 메시지·상담은 **같은 `school_id`만**. `DELETE /jobs/applications/:id` 지원취소(pending/reviewed). `POST /jobs/:id/apply` 마감·비active → `JOB_CLOSED`.

## 5. OpenAPI

구현 착수 시 `docs/openapi.yaml`을 API 에이전트가 소유한다. 본 문서가 인벤토리, OpenAPI가 스키마 진실 공급원.

### 추천 스코어링 요인 (REQ-REC-001/003)

| code | 설명 | 가중(대략) |
|------|------|-----------|
| skill_overlap | 이력–공고 키워드 오버랩 | 0–0.55 |
| location_match | 지역 | +0.15 |
| deadline_boost | 마감 7일 | +0.12 |
| major_fit | 학과 | +0.10 |
| freshness | 신규 14일 | +0.08 |

### 연관 추천 요인 (REQ-REC-002)

| code | 설명 |
|------|------|
| also_applied | 동일교 동료가 시드 공고와 함께 지원 |
| also_scraped | 동일교 동료가 시드 공고와 함께 관심(스크랩) |
