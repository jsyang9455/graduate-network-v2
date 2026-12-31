# 프론트엔드 정보구조 — jjobb_v2

v1은 다페이지 HTML이다. 라우터 프레임워크 없이 **페이지 파일 + 공통 `js/auth.js`/`js/api.js`**를 유지한다. 권한에 따라 사이드바/메뉴를 숨긴다.

## 1. 페르소나

| 페르소나 | v1 진입 | v2 추가 핵심 화면 |
|----------|---------|-------------------|
| 학생/졸업생 | dashboard, jobs, career, counseling, networking | 이력서 마법사, PDF, 추천, 견학 신청, 커뮤니티 분류 |
| 교사 | dashboard, counseling, counseling-journal | 학생 타임라인, 문서 다운로드, 소속교 범위 |
| 학교관리자 | (없음, admin과 혼재) | 소속 회원/권한, 견학 운영, 커뮤니티 모더레이션 |
| 시스템관리자 | admin-* | 학교 관리, 권한 매트릭스, 워크넷 동기화, 감사 로그 |
| 기업 | job-create, applicant-detail, company-profile | 지원 상태 변경, 이력서 PDF 열람 |

## 2. 사이트맵 (현행 v1 파일 → v2)

### 공개

| 화면 | 파일 | v2 |
|------|------|----|
| 메인 | `index.html` | 학교 선택 불필요(로그인 후 소속). 현황은 `site_stats`. **2026-12-29:** 푸터 「선생님 사용설명서 PDF」 → `manuals/jjobb-teacher-manual.pdf`. 푸터에 「정보보안담당자 김병모 / 연락처: 063-210-9390」. **2026-12-30:** 성공 스토리는 `GET /api/success-stories`만 표시. 등록·수정·삭제는 메인에 두지 않음. **2026-12-31:** 노출 중인 팝업 안내문(`js/popup.js`, `dashboard.html`도 동일) |
| 로그인 | `login.html` | 유지. 「비밀번호 찾기」 → 관리자 요청 안내 펼침 |
| 회원가입 | `register.html` | 학교 목록 `GET /api/schools`. **유형: 졸업생·선생님·기업**. 졸업생: 후속관리(필수)·올케어(선택) 온라인 확인·체크 → 관리자 `consent-print.html` 2장 증빙. |
| 취업상담카드 | `counseling-card.html` | 상담일지에서 진입. 학생 정보 자동기입(교사 수정 가능)·체크·사진 → PDF/DOCX |
| 도움말 | `help.html` | 학생·졸업생/교사/기업/관리자 탭. 로그인 시 자기 유형 탭 먼저 표시, 검색은 전체 탭 대상, `#faq` 자주 묻는 질문 (2026-12-28). **2026-12-11 (REQ-PLT-008): 비로그인 열람 가능** — `requireAuth`·로그인 리다이렉트 금지, 헤더에 로그인/회원가입 노출. **2026-12-29:** 학교 선생님용 PDF 설명서 다운로드. 공개 파일 `manuals/jjobb-teacher-manual.pdf` (`docs/`는 nginx가 막음). 도움말 상단·교사/관리자 탭·메인 푸터에서 `download="JJOBB-학교선생님-사용설명서.pdf"`. 원본 `docs/manual/teacher-manual.html` |

### 학생·졸업생

| 화면 | 파일 | v2 |
|------|------|----|
| 대시보드 | `dashboard.html` | 추천 카드, 지원 현황, 견학, 상담 일정. **2026-12-22:** 취업·지원 통계 (REQ-JOB-006) |
| 채용 | `jobs.html` | 자체/워크넷 뱃지, 추천 정렬. **2026-12-22:** 지원하기는 학생·졸업생만 (REQ-JOB-003) |
| 공고 상세/지원 | jobs 상세 흐름 | **Sprint 2:** 지원 시 이력서 선택 모달 (`resume_id`) |
| 경력/이력 | `career.html` + `js/career.js` | **Sprint 1:** 이력서 마법사(복수·대표·미리보기·PDF). **2026-12-22:** 버전 이력·복구 (REQ-RSM-002). LocalStorage `career_*` 제거. `/api/resumes` |
| 이력서 PDF | (신규 `resume.html` 또는 career 확장) | 미리보기·다운로드 |
| 상담 예약 | `counseling.html` | 유지. **2026-12-30:** 상담교사 목록은 `GET /api/counseling/teachers`. 같은 학교 상담교사가 없으면 안내 문구 |
| 자격/교육/박람회/견학 | `certificates.html`, `education-programs.html`, `job-fair.html`, `industry-visit.html`, `certification-support.html` | Sprint 4: `industry-visit.html`은 `/api/field-trips` 사용. **2026-12-22:** 로그인 시 `auth.isLoggedIn()`/`api.getToken()`으로 인증 호출 (REQ-TRP-001). **2026-12-02:** `certification-support.html` UI 명칭 **청년취업지원**(안내 목적, API type `certification` 유지). 박람회·견학·청년취업지원은 **사이드바 공지사항**에만 두고 상단 네비는 대시보드/채용/밴드/상담/도움말로 통일. **2026-12-18:** 사이드바 없는 페이지(index/help/login/register) 모바일 드로어에 `js/nav.js`가 동일 「공지사항」 3링크를 주입(PC 상단에는 숨김) |
| 네트워킹 | `networking.html` | 유지 + 커뮤니티와 역할 정리 |
| 커뮤니티 | `community.html` | Sprint 6: 분류·태그·스크랩·첨부·내 스크랩 (REQ-COM-002/003) |
| 프로필 | `profile.html` | `/auth/me`만. 하단 「비밀번호 변경」(전 역할 공통) |

로그인 세션: JWT 만료 또는 **30분 무활동** 시 자동 로그아웃 (REQ-NFR-005, `sessionStorage` 활동시각만).

### 교사

| 화면 | 파일 | v2 |
|------|------|----|
| 상담일지 | `counseling-journal.html` | **Sprint 2:** 소속 학생 타임라인 조회. 유형 확장, PDF/DOCX, 통계 바 |
| 대시보드 | `dashboard.html` | 폴백 제거, 소속 학생만 |

### 교사 요청 양식 3종 (구현 2026-12-11 Frontend, [작업 지시서](qa/teacher-forms-work-order-2026-12-11.md))

모든 화면은 `counsel_mode ∈ {online, offline}`(REQ-CNS-008)을 사용한다. 클라이언트 헬퍼: `api.ledger.*`, `api.visitCards.*`, `api.counselingForms.*`, `api.counselingJournals.photos(id, fileIds)`. 업무 데이터 `localStorage` 저장 없음(JWT만). 브라우저 검증: 로컬 정적 서버 + API 모킹으로 교사·학교관리자·기업·비로그인 흐름 확인(실 백엔드 E2E는 QA).

| 화면 | 파일 | 내용 |
|------|------|------|
| 공통 양식 스타일 | `css/form-sheet.css`, `js/form-sheet.js` | 표 테두리·연한 파랑 헤더 `--form-head-bg`(#DCE9F7)·세로 병합 섹션 헤더·사진칸 4·상태 배지·모바일 스택·`@media print`. JS: 토스트·API 오류 문구(404=미배포)·관리자 추가 항목 렌더 (REQ-DOC-001) |
| 상담일지/취업상담카드 | `counseling-card.html` | 섹션 1–7 표 입력폼(자동기입·수정), **온라인/오프라인 라디오(필수, `counsel_mode`)**, **사진 4칸**(칸 클릭 추가·교체·삭제, `POST /api/files kind=attachment` → `PUT /counseling-journals/:id/photos`), 저장(일지 `counsel_mode` PUT)·PDF/DOCX(`counsel_mode`·`photo_file_ids[]` 전달), 관리자 추가 항목(`card.custom`)·「양식 관리」(`counseling:manage`) (REQ-CNS-007/008/009) |
| 상담일지 | `counseling-journal.html`, `js/counseling-journal.js` | 작성·수정 모달에 온라인/오프라인, 목록 배지·**상담방식 필터**, 헤더에 상담대장·취업상담카드·양식 관리 링크, 신규 저장 후 카드 이어쓰기 안내 (REQ-CNS-001/008) |
| 상담 대장 | `counseling-ledger.html`, `js/counseling-ledger.js` | 연도·기간·방식 필터, 10행/쪽 미리보기(빈 행 채움), 행 추가/수정/삭제 모달, 「상담기록에서 생성」(`created/updated/skipped` 토스트), PDF. 상담교사·관리자만(`auth.roleAllowsHref`) (REQ-CNS-010) |
| 기업체방문조사카드 | `visit-card.html`, `js/visit-card.js` | PDF 머리글은 상담카드와 같은 로고 2개. form1 섹션 표(업체현황·구인사항·근로조건·전형사항·기타·방문자), 임시저장·제출, 내 카드 목록·상태 배지·반려 사유, 승인 후 PDF(미승인은 「미승인」 워터마크 미리보기). 기업은 `job-create.html` 상단 버튼으로 진입, 화면 접근은 기업·관리자만(교사는 대시보드로 이동, 2026-12-28) (REQ-JOB-008). `payload` 키: `company.*`, `hiring.*`, `conditions.*`, `process.*`, `etc.note` |
| 카드 승인 | `admin-users.html` 「방문조사카드」 탭(기업 승인 탭 옆), `js/admin-visit-cards.js` | 대기 목록 → 상세 모달(읽기 전용 표) → 승인/반려(사유 필수)/PDF. **새 관리자 사이드바 항목 없음** |
| 방문카드 역할 | `visit-card.html`, `js/visit-card.js` | **기업:** 업체·구인·근로·전형 등록·제출. **관리자:** 기타사항·방문자·방문일 입력 + PDF 출력만 (REQ-JOB-008) |
| 취업상담카드 PDF 로고 | `employment-card.js` + `backend/assets/pdf-logos/` | 좌 푸른등대·우 전주공고 JPG 헤더 (REQ-CNS-004/DOC-001) |
| 양식 관리 | `admin-counseling-forms.html`, `js/admin-counseling-forms.js` (사이드바 비노출) | 일지/카드 섹션·항목 추가·삭제(소프트)·↑↓ 정렬. 시스템 항목은 삭제 비활성·숨김만. 진입: 카드·일지의 「양식 관리」 버튼(`counseling:manage`) (REQ-CNS-009) |
| 도움말(공개) | `help.html`, `js/auth.js` | `requireAuth` 없음. `auth.isPublicPath()`로 help/index/login/register는 역할·권한 메뉴 숨김 대상에서 제외. 헤더 `index.html`·`login.html`에 평문 `도움말` 링크 추가 (REQ-PLT-008) |
| 사이드바 링크 | `js/auth.js` `ensureTeacherFormMenuLinks` | 교사·관리자: 상담대장, **관리자만**: 기업방문카드(2026-12-28 변경) (`ensureJournalMenuLink` 패턴, 역할별 `roleAllowsHref`) |

### 역할별 메뉴 (2026-11-27)
- 로고 옆 문구 고정: `전북 직업계고 졸업생 취업 네트워크` (`js/school-brand.js`)
- 기업: 진로상담·상담일지·경력관리·교육프로그램·청년취업지원·JJOBB 밴드(`networking.html`) 숨김 (사이드바+상단 네비, `auth.roleAllowsHref`)
- **모바일 정합 (2026-12-18):** ≤768px 햄버거 드로어 = 상단 공통 링크 + (사이드바 있으면 embed / 없으면 「공지사항」 3링크 주입). PC 상단 네비에는 공지 비노출 유지
- 알림 벨: 로그인 시 `user-menu`/`user-info` **안** 맨 앞(이름·로그아웃 옆). 공지 상단 메뉴 과다 노출 제거(2026-12-02)
- 상담일지: 전 페이지 `ensureJournalMenuLink` 후 역할/RBAC으로 표시 — 페이지별 깜빡임 제거
- **학생·졸업생 메뉴 라벨:** 사이드 `#journalMenu` → 「내 상담 내역」(열람). 교사·관리자 → 「상담일지」(작성). 페이지 제목·작성 CTA도 역할 분기 (`auth.applyJournalMenuLabel`, `counseling-journal.js`)
- 교육프로그램: 졸업생 신청 + 교사/관리자 「신청자」 이력
- 상담교사로 지정되지 않은 교사: 진로상담·상담일지 메뉴 숨김(사이드바+상단), 직접 접근 시 대시보드로 이동
- 경력 관리(`career.html`) 상단 네비: 다른 업무 페이지와 동일하게 「도움말」 링크 (REQ-PLT-008)
- 관리자 메뉴(`#adminMenuSection`): 모든 페이지에서 `auth.normalizeAdminMenu()`로 같은 목록 후 권한 필터 — admin 8개, school_admin 6개(회원·게시판·코드·공지·성공 스토리·팝업 관리)
- 기업 사이드바: 모든 페이지에서 「공고 등록」「기업 프로필」 동일 표시(`ensureCompanyMenuLinks`), 빈 구분 제목은 숨김

### 기업 가입·공고 (2026-11-27 정책 변경)
- `register.html` 기업 선택 시 비밀번호·비밀번호 확인·학교 칸 숨김, 사업자 등록번호 필수(검증번호 확인) — 이 번호가 로그인 비밀번호. `login.html`에 안내 문구
- `job-create.html`: 기업 공고는 전교 공개(게시 대상 학교 UI 제거). 교사·school_admin API는 자기 학교로 자동
- 교육프로그램 카테고리(2026-11-30): 진로탐색·서류작성·면접준비·채용시험·직무교육·자격취득·기업이해·직장적응
- 헤더 로고 클릭 → `index.html`. 로그인 시 헤더 인앱 알림 벨. 교사 대시보드 「내 교육프로그램」·받은 메시지
- `admin-users.html` 기업 승인 표: 학교 칸 → 사업자번호(`123-45-67890` 형식)
- 승인 안내 문구 「학교 승인」 → 「관리자 승인」

### QA 재검증 (2026-11-27, 브라우저 직접)
- 교육프로그램: 신청 후 버튼이 「신청완료 (접수/승인…)」로 바뀜, 신청자는 표(이름·연락처·이메일·신청일·상태 선택)로 표시·상태 변경, 연락처 형식 검사, 제목·설명 등 HTML 이스케이프·링크는 http(s)만
- 기업 가입 직원 수와 기업 프로필 선택지 통일(`1-10` … `500+`)
- `consent-print.html`: 관리자가 아니면 로그인 화면이 아니라 대시보드로 이동

### 기업

| 화면 | 파일 | v2 |
|------|------|----|
| 공고 등록/수정 | `job-create.html`, `job-edit.html` | 직종·스킬 필드. **공통 헤더·사이드바**(대시보드와 동일, 기업 전용 상단 메뉴 제거). 미승인 기업은 폼 비활성(REQ-JOB-007). 상태값 `active`/`closed`/`draft` |
| 지원자 | `applicant-detail.html` | **Sprint 2:** 상태 머신 UI + `PATCH .../status` |
| 기업 프로필 | `company-profile.html` + `js/company-profile.js` | API만 (`GET/PUT /api/users/company-profile`). 공통 헤더·사이드바. **승인 배너**: pending/rejected 시 안내, 공고 등록 CTA 비활성 |

### 관리

| 화면 | 파일 | v2 |
|------|------|----|
| 회원 | `admin-users.html` | school_admin은 소속만, 전입/전출, 역할 지정. **기업 승인 탭**: pending 목록 → 승인/반려 (`PATCH .../company-approval`). 수정 창 「비밀번호 재설정」 → 임시 비밀번호 1회 표시. 탈퇴 탭: 같은 이메일로 재가입한 회원은 「재가입」 표시, 복구 버튼 없음. v1 `admin` 표시명 → **시스템 관리자**. **2026-12-30:** 유형별 인원, 학교·가입년도·전공 필터 (`GET /api/users/summary`). **2026-12-31:** 활성·탈퇴 회원 목록 「엑셀 다운로드」. 현재 검색·필터 결과 전체를 `.xls`로 저장. 가입년도 옆에 **졸업년도** 필터 추가(함께 선택하면 AND). 가입년도는 `join_year` API, 졸업년도는 불러온 전체 목록의 `graduation_year`(없으면 `gp_graduation_year`)로 거른다. 표와 엑셀에 졸업년도 열 표시 |
| 공고 | `admin-jobs.html` | **Sprint 1:** LocalStorage `jobPostings` 폴백 삭제. `/api/jobs`만 |
| 게시판 | `admin-board.html` | API만. Sprint 5: 블라인드 버튼(`include_blinded`) |
| 공지/행사 | `admin-announcements.html` | 견학 모듈과 정렬. **2026-12-30:** 산업체 견학 탭은 `/api/field-trips` 등록·수정·삭제. 삭제하면 공개 `industry-visit.html`에서도 사라짐 |
| 성공 스토리 | `admin-success-stories.html` | **2026-12-30:** 관리자 메뉴. `GET /api/success-stories/manage`, 등록·수정·삭제. 메인 `index.html`은 목록만 |
| 팝업 관리 | `admin-popups.html` | **2026-12-31:** 관리자 메뉴(`field_trips` write). 제목·내용·이미지·링크·기간·순서·사용 여부로 등록·수정·삭제, 미리보기. 시스템 관리자는 전체 공개 또는 학교 선택, 학교 관리자는 소속 학교만. 표시(`js/popup.js`): 메인·대시보드, 여러 건은 넘겨 보기, 외부 링크는 새 탭. 닫으면 같은 탭에서 다시 안 뜸(sessionStorage), 「오늘 하루 보지 않기」는 쿠키에 팝업 번호만 저장 |
| 코드 | `admin-codes.html` | 학교 등록: **주 담당자 필수** + 로고 업로드(`POST …/logo`). `GET/POST/PATCH /api/schools`. LocalStorage 삭제 |
| (신규) 학교 관리 | `admin-schools.html` | system_admin |
| **권한 매트릭스** | `admin-permissions.html` | system_admin — 역할별 `company_approval` 부여/회수 |
| (신규) 워크넷 | `admin-worknet.html` | 동기화·로그 |
| (신규) 메시지 | `admin-messages.html` | P2 또는 인앱 브로드캐스트 |
| (신규) 감사 로그 | `admin-audit.html` | |
| (신규) 추천 모니터 | `admin-recommendations.html` | 선택 |

개발용 `check-storage.html`, `dashboard-test.html`은 운영 빌드에서 제외.
`setup-test-profile.html`은 Sprint 5에서 `PUT /api/users/company-profile`만 사용(B-LS; `company_profile_*` LocalStorage 제거).

## 3. 공통 UX

- **권한 메뉴:** `GET /api/me/permissions` 로드 전 `#adminMenuSection`/`[data-menu]` 숨김(`.rbac-pending`) — 플리커 방지. 권한 매트릭스=`schools`+`manage`, 코드 관리=`write`. `js/school-brand.js`가 `user.school`로 헤더·대시보드 브랜딩.
- **반응형:** 기존 `css/*.css` 계승, 이력서 마법사·테이블은 모바일 카드 레이아웃.
- **접근성:** 폼 label, 버튼 이름, 포커스. 신규 화면은 키보드 제출 가능.
- **에러:** 403이면 「소속 학교 권한이 없습니다」. 503 NOT_CONFIGURED이면 게이트 안내.
- **비주얼 시스템 (2026-09-15/16):** 로고 정렬 네이비(`--secondary-color`)·리프 그린(`--primary-color`) 토큰. 헤더 로고는 `images/logo.svg`(다크 헤더) / `images/logo-color.svg`(라이트). 랜딩 `index.html` 메인 배너는 `images/main-banner.jpg` 풀블리드. **아이콘:** 랜딩 서비스·사이드바·관리자 메뉴·대시보드 stat 모두 SVG mask(`data-icon`, stroke 1.8, `currentColor`). 메뉴 emoji 사용 금지. 모바일 drawer는 동일 사이드바 DOM을 재사용.
- **비주얼 시스템 v2 (2026-10-20, 원티드 레퍼런스):** 모든 페이지가 마지막에 `css/theme.css`를 로드해 기존 페이지별 CSS를 덮어씀. 원칙: 흰 헤더. **2026-12-28:** 헤더 로고는 그린 워드마크 `images/logo-jjobb.png`(높이 32px, 모바일 28px). 메인 `index.html`만 HTML 텍스트 슬로건 `.logo-tagline`(구분선, 모바일 숨김). 파비콘 `images/logo-symbol.png`는 워드마크의 J. 환영 배너 기본 로고는 흰 pill 배경. 다크 배경 환영 배너에서는 CSS filter로 흰색, 학교 로고는 `.school-branded` 네이비 pill), 1px hairline 카드(radius 12, 그림자·translate hover 없음), 플랫 버튼(radius 10), 회색 칩, `word-break: keep-all`. 토큰은 `css/style.css` `:root` (`--primary-color #00875a`, `--text-dark #171719`, `--border-color #e1e2e4`, `--radius-sm/md/lg`, `--focus-ring`). 랜딩 메인은 3장 배너 캐러셀(`images/banner-career|fair|mentoring.jpg`, `js/main.js` `setupHeroCarousel`, 6초 자동재생·hover/focus 정지·reduced-motion 존중). 로그인 좌측 비주얼은 `images/auth-visual.jpg`. 채용 목록은 그리드 카드(이니셜 로고·D-day 칩·회사/조건·태그), 상세/지원 모달은 `.job-modal*` 클래스. 고용형태 필터 값은 DB 코드(`full-time` 등), 화면 라벨은 `js/jobs.js` `JOB_TYPE_LABELS`. 관리 테이블 `td .btn-sm`은 외곽선 소형 버튼으로 한 줄 배치.

## 4. 핵심 사용자 흐름

### 학생: 이력서 → 추천 → 지원

1. 로그인 → 대시보드 추천 N건 (사유 표시)
2. 이력서 마법사 임시저장 → 대표 지정 → PDF
3. 공고 상세 → **이력서 선택** 첨부 지원 → 내 지원 현황

### 교사: 상담 문서화

1. 학생 검색(소속교) → 일지 작성 → PDF/DOCX 다운로드
2. 후속 일정 → 인앱 리마인드

### 기업: 공고 → 전형

1. `register.html`에서 기업 가입(협력 학교 선택) → 세션 → `company-profile.html` (**승인 대기** 배너)
2. 학교관리자가 `admin-users` 기업 승인 탭에서 승인 → 공고 등록(`job-create.html`) 가능
3. 지원자 목록 → 서류검토/면접/합격 변경 → 학생 알림
4. 대시보드 사이드바에 공고 등록·기업 프로필만 강조, 상담/경력 메뉴 숨김. 미승인이면 공고 등록 안내

### 학교관리자: 멀티스쿨 운영

1. 소속 **기업 승인**/회원·역할 → 견학 공고·명단 → 커뮤니티 신고 처리
2. 타교 기업 승인 시도·URL 조작 시 빈 목록/403

### 시스템관리자

1. 학교 등록 → 학교관리자 지정 → 워크넷 키 설정(게이트) → 동기화

## 5. 구현 규칙 (Frontend 에이전트)

- UI 변경 후 **브라우저에서 해당 페르소나 흐름을 끝까지** 검증한다.
- 페이지를 추가하면 이 문서와 `docs/STATUS.md`를 함께 수정한다.
- `localStorage`는 `token`만. 업무 데이터 setItem 추가 금지.
  - **유일한 예외(개발 설정, 업무 데이터 아님):** `jjobb_api_base` — 로컬 개발에서 API 엔드포인트를 바꾸는 개발자용 오버라이드(`js/api.js`, localhost에서만 적용). 예: `localStorage.setItem('jjobb_api_base','http://localhost:5050/api')`. 운영 사용자는 이 키를 갖지 않는다.
  - 사용자 정보는 **메모리만**(`auth.user`). 매 페이지 로드 시 `GET /api/auth/me`로 채우고, 응답 전에는 JWT 페이로드(`id, email, name, user_type, role, school_id`)를 디코드한 최소 사용자(`_partial: true`)를 `auth.getCurrentUser()`가 동기로 반환한다. `is_counselor`·`phone`·`school` 등 전체 필드가 필요하면 `await auth.whenUserLoaded()`(별칭 `auth.ready`). 갱신은 `auth.setUser()`. 로그아웃/401이면 토큰과 메모리를 비운다. 과거 `graduateNetwork_user(s)` 키는 로드 시 자동 삭제.
- 날짜 표시: API의 DATE/타임스탬프는 UTC ISO(`2026-12-30T15:00:00Z` = KST 12-31)로 오므로 `slice(0,10)` 금지. `js/api.js`의 `formatLocalDate()`(Asia/Seoul)를 쓴다(폼 `<input type="date">` 값 포함).
- 숫자 집계: API의 `COUNT` 값(`applications_count` 등)은 문자열로 올 수 있으므로 `Number()`로 변환 후 합산.
- 모달: `.modal`은 flex 센터링 레이아웃이므로 열 때 `style.display = 'flex'`(not `block`).
- 기존 파일명을 함부로 삭제하지 말고, 이동 시 리다이렉트 링크를 남긴다.

### 2026-11-09 QA 결함 수정 (D5–D11, `docs/qa/comprehensive-test-report-2026-11-09.md`)

- **D5 REQ-PLT-001:** `graduateNetwork_user` 저장 제거 — `js/auth.js` 메모리 사용자 + JWT 디코드 폴백 + `whenUserLoaded()`. `school-brand.js`·`counseling-journal.js`·`counseling.js`·`education-programs.js`·`dashboard.js`·`profile.html`이 `/me` 결과를 기다리거나 `auth.setUser()`로 갱신. `check-storage.html`은 허용 키 점검 도구로 재작성, `setup-test-profile.html` 레거시 키 삭제에 `graduateNetwork_user(s)` 포함.
- **D6 REQ-PLT-007:** 헤더 `backdrop-filter`가 fixed `.nav-drawer`의 containing block이 되어 닫힌 drawer가 문서 폭을 727px로 늘림 → 모바일에서 헤더 `overflow-x: clip`, 닫힘 시 `visibility: hidden`. 열림 시 헤더 z-index를 백드롭(1001) 위 1002로 올려 drawer 링크가 백드롭에 가려지던 문제도 수정. 대시보드 `.job-posting-item/actions` 모바일 세로 배치·줄바꿈 (`css/theme.css`).
- **D7 REQ-IAM-008:** `dashboard.html` `#adminMenuSection`의 정적 `rbac-pending` 클래스가 `display:none !important`로 남아 있었음 → `applyPermissionMenus()`가 권한 판정 후 클래스를 제거.
- **D8:** `profile.html` 프로필 수정·탈퇴 모달 `display:flex`로 가운데 정렬.
- **D9 REQ-JOB-001:** 마감일·지원일·상담일 표시/폼 값을 `formatLocalDate()`로(`dashboard.js`, `jobs.js`, `admin-jobs.html`, `counseling-journal.js`, `counseling.js`).
- **D10 REQ-JOB-006:** 기업 대시보드 총 지원자/조회수 `Number()` 합산.
- **D11:** `auth.updateAuthUI()`가 `#userMenu` 유무와 관계없이 `#userName`을 채움 → 대시보드·채용 헤더에 사용자 이름(JWT로 즉시, `/me` 후 갱신).
- **박람회·자격증 목록 + 전국 지역 (2026-11-09, REQ-IAM-003):** `job-fair.html`·`certification-support.html`이 토큰 없이 `/api/announcements/:type`을 호출해 서버가 비로그인으로 보고 `school_id IS NULL` 공지만 반환 → 관리자가 등록한(학교 지정) 공지가 안 보였음. 로그인 시 `Authorization` 헤더 전송으로 수정. 공용 `js/regions.js`(시/도 17 + 시/군/구 229, 온라인): `admin-announcements.html` 장소를 시/도·시/군/구·상세 장소로 입력(저장 형식 `"시/도 시/군/구 상세"`), `job-fair.html` 지역 필터를 시/도 → 시/군/구 2단계로 교체(기존 자유 입력 장소는 이름으로 추정 매칭). 수정 화면 날짜는 `formatLocalDate`로 채움(ISO 문자열이라 비던 문제).
- **관리자 사이드바 통일 (REQ-IAM-008):** `admin-*.html` 6개 화면의 왼쪽 메뉴가 화면마다 달랐음(권한 매트릭스·공지사항 관리 누락, `data-menu` 없음). 모두 대시보드 `#adminMenuSection`과 같은 항목·순서·`data-menu`/`data-menu-min`으로 통일 — 대시보드, 회원 관리, 권한 매트릭스, 채용공고 관리, 게시판 관리, 코드 관리, 공지사항 관리. **2026-12-30:** 성공 스토리(`admin-success-stories.html`)를 공지사항 관리 다음에 추가. **2026-12-31:** 그 다음에 팝업 관리(`admin-popups.html`) 추가. 새 관리자 화면 추가 시 `admin-*.html` 사이드바와 `auth.normalizeAdminMenu()`를 함께 수정.
