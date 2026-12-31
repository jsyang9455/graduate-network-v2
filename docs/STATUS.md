# STATUS — jjobb_v2 (living)

최종 갱신: 2026-12-31  
현재 단계: **Sprint 7+ / 요구사항 수정 반영**  
전체 P0 구현: **약 94%** (교사 양식 P0 7건 구현·QA Q-1~14 Pass. **워크넷·알림톡 실연동 0%** — 게이트 `unknown`)  
**2026-12-22 수정:** 자체검증 Fail 1·2·3과 RSM-002 / PLT-006 / NFR-005 / JOB-006 반영. 자동 **212/212**. 남은 P0는 HTTPS·견학 운영 UI·커뮤니티 상호작용·IAM 일부·파기·워크넷 화면.

## 2026-12-31 — 팝업 안내문 관리 (REQ-IAM-009, REQ-PLT-001~004, REQ-PLT-007)

- 관리자 메뉴에 **팝업 관리** (`admin-popups.html`) 추가. 제목·내용·이미지·링크·기간·순서·사용 여부로 등록·수정·삭제하고 미리보기
- 팝업은 메인 `index.html`과 `dashboard.html`에 뜬다(`js/popup.js`). 여러 건은 넘겨 보기, 「오늘 하루 보지 않기」 지원. 닫은 기록은 팝업 번호만 쿠키·sessionStorage에 둔다
- 권한: 관리자 + `field_trips` write(공지사항 관리와 동일). 학교 관리자는 소속 학교 팝업만 관리하고 그 학교 회원에게만 보인다. 시스템 관리자는 전체 공개(비로그인 포함) 또는 학교 선택
- DB `035_v2_popups.sql`, API `/api/popups`. 이미지는 기존 파일 스토리지에 저장
- 검증: `backend/tests/popups-2026-12-31.test.js` 5건 포함 `npm test` 217/217
- 브라우저: 로컬 시스템 관리자로 입력 검증, 이미지 첨부, 미리보기, 등록·수정·이미지 제거·숨김, 대시보드·메인 노출, 넘겨 보기, 닫기·오늘 하루 보지 않기 확인. 비로그인 상태에서 노출과 링크 이동 확인. 학교 관리자로 소속 학교 팝업 등록·노출·삭제 확인. 데스크톱·375px, 다른 화면의 관리자 메뉴, 도움말 확인. 학생·교사의 관리 화면 차단은 권한 함수와 API 테스트로 확인. 운영 사이트는 배포 전
- 운영 반영은 `git pull` 후 `docker compose up -d --build backend`. 마이그레이션 `035`가 시작 시 적용된다
- 추가 요청 사항이라 진척 % 변동 없음

## 2026-12-31 — 회원 관리 가입년도·졸업년도 필터 (REQ-IAM-004, REQ-IAM-009)

- `admin-users.html` 가입년도 옆에 졸업년도 필터 추가. 각각 또는 함께(AND) 쓸 수 있고 활성·탈퇴 회원 탭에 적용
- 졸업년도는 `GET /api/users`가 돌려주는 `graduation_year`(없으면 `gp_graduation_year`)로 화면에서 거른다. API의 `graduation_year` 조건은 `graduate_profiles`만 보므로 쓰지 않음. 학교 범위는 기존 목록 API를 따른다
- 유형별 인원, 표, 엑셀 다운로드에 졸업년도 반영. 탭 전환·회원 수정 뒤에도 유형·검색어 필터 유지
- 브라우저: 로컬 관리자 계정으로 가입년도 단독, 졸업년도 단독, 둘 다 선택(2026년 가입 + 2022년 졸업 38명), 결과 없음, 탈퇴 탭, 페이지 이동, 엑셀, 수정 창, 도움말, 데스크톱·375px 확인. 로컬 가입년도는 2026년뿐이라 다른 가입년도는 선택값을 임시로 넣어 확인. 학교 관리자 계정 로그인은 하지 않음. 운영 사이트는 배포 전
- API·DB 변경 없음. 진척 % 변동 없음

## 2026-12-31 — 회원 관리 목록 엑셀 다운로드 (REQ-IAM-009)

- `admin-users.html` 활성·탈퇴 회원 탭에 「엑셀 다운로드」 추가
- 현재 검색·유형·학교·가입년도·전공 필터가 적용된 목록 전체를 `.xls`로 저장. 화면 페이지(20명)만이 아님
- 학교 관리자는 기존과 같이 소속 학교 회원만 내려받음. API 변경 없음
- 브라우저: 로컬 관리자 회원 관리에서 활성 576명 엑셀 저장(화면 20명 아님), 졸업생 필터 70명, 탈퇴 449명, 기업 승인·방문조사카드 탭에서 버튼 숨김, 빈 목록 안내, 학생 계정은 회원 관리 접근 시 대시보드로 이동. 데스크톱·375px, `help.html` 안내 확인. 학교 관리자 전용 테스트 계정은 로컬 목록에 없어 기존 `GET /api/users` 학교 범위로 본다. 운영 사이트는 배포 전
- 진척 % 변동 없음

## 2026-12-30 — 성공 스토리 관리를 관리자 메뉴로 이동

- 메인 `index.html`은 성공 스토리 목록만 보여 준다. 등록·수정·삭제 버튼과 입력 창은 메인에서 제거
- 관리자 메뉴에 **성공 스토리** (`admin-success-stories.html`) 추가. 학교 관리자·시스템 관리자가 등록·수정·삭제
- API 변경 없음. 기존 `GET /api/success-stories/manage`, `POST/PUT/DELETE /api/success-stories`
- 브라우저: 로컬 메인에서 등록·수정·삭제 버튼 없음. 관리자 메뉴에서 등록·수정·삭제 후 메인 반영, 학생 계정은 관리 화면 접근 시 대시보드로 이동. 데스크톱·375px 확인. 운영 사이트는 아직 반영 전
- 진척 % 변동 없음

## 2026-12-30 — 상담교사 목록, 성공 스토리, 회원 분류, 견학 삭제 (REQ-IAM-009, REQ-CNS, REQ-TRP-001)

- **상담교사:** 로그인 뒤 매 요청에서 DB의 현재 학교·역할을 다시 읽는다. 학생 상담 신청 목록은 같은 학교 상담교사만 보여 준다. 상담교사 지정 시 학교가 비어 있으면 관리자 학교로 채운다. 학교가 없는 시스템 상담자는 학교 사용자에게 숨기고 예약은 403
- **성공 스토리:** 메인 화면 목록을 `success_stories`에서 읽는다. 등록·수정·삭제는 이후 관리자 메뉴 `admin-success-stories.html`로 옮김
- **회원 현황:** 회원 관리에서 유형별 인원과 학교·가입년도·전공 필터를 제공한다. 학교 관리자는 소속 학교만 본다
- **산업체 견학:** 관리자 견학 탭이 `/api/field-trips`를 관리하고, 삭제 시 공개 견학 목록에서도 사라진다. 예전 공지 삭제 시에도 연결된 견학을 내린다
- 검증: `backend/tests/fixes-2026-12-30.test.js` 포함 `npm test` 212/212. 로컬 브라우저에서 학생 상담교사 목록, 관리자 성공 스토리 등록·수정·삭제, 회원 필터, 데모 견학 삭제 후 공개 목록 미노출 확인. 운영 계정으로 로그인하지 않음
- 운영 반영은 `git pull` 후 API 재시작. 마이그레이션 `033`, `034`가 시작 시 적용된다

## 2026-12-29 — 메인 푸터 정보보안담당자 (REQ-PLT-007)

- `index.html` 하단 푸터에 「정보보안담당자 김병모 / 연락처: 063-210-9390」 추가
- API·DB 변경 없음. 진척 % 변동 없음
- 브라우저: 로컬 메인 푸터에서 데스크톱·375px 확인. 운영 사이트는 배포 전이라 아직 반영되지 않음

## 2026-12-29 — 변경 화면 문서에서 서버 주소 삭제

- `10-기존대비-변경화면.pdf`와 원본 HTML, 납품목록 HTML에서 기존 서버 주소와 사이트 주소를 삭제. 화면 비교 내용은 그대로
- 사이트 화면·API·DB 변경 없음. 진척 % 변동 없음

## 2026-12-29 — 납품 ERD·변경 화면·역할별 매뉴얼

- 스키마 ERD PDF를 학교·권한, 채용, 상담, 견학, 소통의 관계 그림과 관계 테이블 설명으로 다시 작성
- 기존 서버 `http://43.201.53.205/` 와 현재 `https://jjobb.kr` 공개 화면을 비교하고, 취업상담카드·상담대장·방문조사카드 화면을 캡처해 `10-기존대비-변경화면.pdf`로 추가
- 학생·졸업생, 교사, 기업, 관리자 매뉴얼을 버튼 이름·순서·FAQ·체크리스트 기준으로 다시 작성. 상담 메뉴는 상담교사 지정 후 재로그인, 박람회 신청 버튼 없음, 기업 첫 비밀번호는 사업자등록번호
- 사이트 화면·API·DB 변경 없음. 진척 % 변동 없음
- 화면 캡처는 공개 화면과 로컬 확인 화면. 운영 계정으로 로그인하지 않음. 이메일·전화번호가 보이는 이력서 그림은 넣지 않음

## 2026-12-29 — 최종 납품 폴더 (과업지시서 9.2, Ⅵ)

- 학교 제출용 폴더 `docs/delivery/2026-12-29-최종납품/`. 납품 목록, 소스 안내, DB 스키마·ERD, 관리자 매뉴얼, 학생·기업 가이드, 디자인 파일, API 문서, 배포·운영 가이드, 선생님 설명서를 PDF로 넣음
- 스키마 SQL과 마이그레이션, HTML/CSS/이미지를 함께 복사. 개발용 `seed.sql`, `.env`, 운영 DB 백업은 제외
- PSD 원본 없음. 디자인 산출은 HTML/CSS. 워크넷·알림톡 실연동은 미설정으로 명시
- 사이트 화면·API·DB 변경 없음. 진척 % 변동 없음
- PDF 본문에서 한글·경로·매뉴얼 문구를 확인

## 2026-12-29 — 학교 선생님 사용설명서 PDF 다운로드 (REQ-PLT-008)

- 학교 선생님·상담교사·학교 관리자용 사용설명서 PDF. 원본 `docs/manual/teacher-manual.html`, 내려받기 파일 `manuals/jjobb-teacher-manual.pdf`
- `docs/`는 운영 nginx가 404로 막으므로 공개 경로에 복사. 저장 파일명 `JJOBB-학교선생님-사용설명서.pdf`
- `help.html` 상단과 교사·관리자 탭, `index.html` 푸터에 다운로드 링크
- API·DB 변경 없음. 진척 % 변동 없음
- 브라우저: `help.html` 상단 버튼·교사/관리자 탭·검색 `PDF`, `index.html` 푸터 링크 확인. 데스크톱·375px. PDF 주소 200, `application/pdf`, 10쪽. 운영 `https://jjobb.kr/manuals/jjobb-teacher-manual.pdf`는 아직 404 — 배포 후 확인

## 2026-12-29 — 학교 선생님 사용설명서 PDF (REQ-PLT-008)

- 학교 선생님·상담교사·학교 관리자용 사용설명서를 PDF로 작성. 파일: `docs/manual/JJOBB-학교선생님-사용설명서.pdf`
- 원본 HTML: `docs/manual/teacher-manual.html`. 가입·로그인 공개 화면 그림을 넣고, 버튼 이름·상담교사 지정 후 재로그인·상담일지·취업상담카드·상담대장·교육 프로그램·견학 사후 보고·학교 관리자 업무를 순서대로 안내
- 사이트 화면·API·DB 변경 없음. 진척 % 변동 없음
- PDF 10쪽을 페이지 그림으로 확인. 로그인 후 교사 화면은 운영 계정으로 열지 않았고, 설명은 현재 화면 코드와 공개 도움말 기준

## 2026-12-28 — 화면 출력 이스케이프·탈퇴 이메일 재가입 (REQ-NFR-002, REQ-NFR-003, REQ-IAM-006)

- **출력 이스케이프:** `js/api.js`에 공용 `escapeHtml`·`jsArg`·`safeUrl` 추가. 회원·지원자·메시지·상담·공지·견학·교육·게시판 화면에 적용. **새 화면은 서버 값을 `innerHTML`에 넣을 때 반드시 사용**
- **이름 규칙:** 가입·프로필·기업 프로필·회원 수정에서 이름에 `<` `>`가 있으면 400 `VALIDATION`
- **탈퇴 이메일 재가입:** 옛 계정을 되살리지 않고 새 계정을 만든다. 옛 자료는 옛 계정에 남고, 옛 계정 이메일은 `withdrawn-<id>__` 표식이 붙는다. 이 계정의 복구는 409. 재가입 전이면 종전처럼 복구 가능
- **회원 수정 API:** 이메일·전화 수정 시 암호화와 `email_lookup`을 함께 갱신, 중복 이메일 409
- DB 마이그레이션 없음. 백엔드 재빌드 필요
- 검증: `backend/tests/account-safety-2026-12-28.test.js` 5건, `npm test` 205/205. 임시 DB에 태그가 든 값을 저장하고 비로그인·학생·교사·기업·관리자 화면을 브라우저로 확인, 실행 0건
- `ux-batch-2026-11-27` 테스트의 가입 이름을 새 이름 규칙에 맞게 변경

## 2026-12-28 — 도움말 전면 갱신 (REQ-PLT-008)

- `help.html`을 현재 화면 기준으로 재작성: 기업 가이드 신설, 비밀번호 재설정·변경, 이력서 버전, 취업상담카드, 상담대장, 방문조사카드, 기업 승인, 30분 자동 로그아웃, 8MB 첨부 추가
- 실제와 다른 안내 제거: 비밀번호 6자, 교사 공고 등록, 회원 삭제 시 데이터 삭제, 박람회·견학 「참가 신청」 버튼
- 문의처 `admin@jjobb.kr` 제거: 도메인에 메일(MX) 설정이 없음. 소속 학교 관리자 문의로 안내
- 검색이 모든 탭을 찾도록 수정, 메인 「자주 묻는 질문」 링크(`#faq`)가 숨은 탭을 가리키던 문제 수정
- 확인된 화면 공백: `job-fair.html`·`industry-visit.html`에 신청 양식은 있으나 여는 버튼이 없음 (REQ-TRP-002 Partial 유지)
- 브라우저: 비로그인·학생·교사·기업·관리자, 375px Pass

## 2026-12-28 — 오픈 전 보완: 비밀번호 재설정·동시 가입·회원 목록 (REQ-IAM-006, REQ-IAM-009, REQ-NFR-002)

- **비밀번호 재설정:** `POST /api/users/:id/reset-password`. 회원 관리 수정 창에서 임시 비밀번호 발급(1회 표시, 감사 로그). 학교 관리자는 소속 회원만, 기업·관리자 계정은 시스템 관리자만. `profile.html`에 비밀번호 변경 추가, `login.html` 「비밀번호 찾기」 안내
- **동시 가입:** 같은 이메일 동시 요청 500 → 409
- **회원 목록:** `api.users.listAll`이 끝 페이지까지 조회(회원 관리·상담일지 학생 선택·JJOBB 밴드). 정렬에 `id` 추가로 페이지 간 누락·중복 방지
- DB 마이그레이션 없음. 임시 비밀번호의 강제 변경은 없음(안내만)
- 검증: `backend/tests/launch-readiness-2026-12-28.test.js` 5건, `npm test` 200/200. 브라우저(임시 DB, 회원 1,253명)로 재설정 → 로그인 → 변경 확인
- 오픈 전 추가 보안 보완 항목은 사용자에게 별도 전달

## 2026-12-28 — 방문조사카드 PDF 로고·첨부 8MB·HTTPS (REQ-JOB-008, REQ-DOC-001, REQ-NFR-001)

- 방문조사카드 PDF 머리글에 취업상담카드와 같은 로고 2개(좌 푸른등대 한국장학재단, 우 전주공고) 추가. 공용 모듈 `backend/modules/documents/pdf-logos.js`
- 첨부 업로드: nginx 기본 1MB 제한 → `client_max_body_size 10m`(앱 한도 8MB). 초과 시 **413 `FILE_TOO_LARGE`** 와 안내 문구
- HTTPS: `jjobb.kr`·`www` Let's Encrypt 적용, http → https 301, 자동 갱신 점검 성공. **`:8090` HTTP가 아직 외부에 열려 있어 NFR-001은 Partial** — 보안 그룹에서 8090 삭제 시 완료
- 검증: `npm test` 195/195. 빈 양식·긴 내용·미승인 PDF 모두 1쪽·로고 2개. 임시 API에서 0.5/1.5/7.9MB 업로드 201, 9MB 413. nginx를 거친 업로드는 서버 반영 후 확인 필요

## 2026-12-28 — 기업방문카드 메뉴 관리자 전용 (REQ-JOB-008)

- 사이드바 「기업방문카드」: 관리자(학교·시스템)만 표시. 교사·기업 숨김
- `visit-card.html` 직접 접근: 교사는 대시보드로 이동. 기업은 `job-create.html` 작성 버튼으로 계속 사용(작성·제출 → 관리자 승인 흐름 유지)
- 화면 규칙(`js/auth.js` `roleAllowsHref`)만 변경. API 권한은 그대로라 교사의 API 작성 권한은 남아 있음

## 2026-12-28 — 상담대장·기업체방문조사카드 PDF가 열리지 않는 문제 수정 (REQ-CNS-010, REQ-JOB-008)

- 증상: 상담대장 「PDF 다운로드」 파일이 PC에서 열리지 않음. 실제 내용은 PDF가 아니라 `{ file, rows }` JSON
- 원인: `js/api.js`의 `ledger.pdf`·`visitCards.pdf`가 `download=1` 없이 요청. 서버 계약(`docs/04-api-design.md`)은 정상, 변경 없음
- 조치: 두 요청에 `download=1` 추가. 문서 대신 JSON이 오면 저장하지 않고 오류 표시
- 검증: `backend/tests/client-document-download.test.js` 추가. Chrome에서 상담대장 버튼 클릭 → 정상 PDF, 방문조사카드 → 정상 PDF

## 2026-12-28 — 메인 푸터 학교 홈페이지 링크 변경

- `index.html` 빠른 링크 「학교 홈페이지」: `https://www.jjth.hs.kr/` → `https://school.jbedu.kr/jt/index.do` (응답 200, 제목 「전주공업고등학교」 확인)
- 링크만 변경. DB·API 변경 없음, 진척 % 변동 없음

## 2026-12-28 — 웹 루트 내부 파일 노출 차단 (REQ-PLT-006, REQ-NFR-010)

- 원인: compose가 저장소 루트를 웹 루트로 마운트하는데 `nginx.conf` 차단 목록이 일부 폴더뿐이라 `backups/*.sql`, `TEST-ACCOUNTS.md`, `docker-compose.yml`, `scripts/`, `.cursor/` 등이 외부에서 200
- 조치: `nginx.conf`에서 dotfile(`.well-known` 제외)·`backups`·`scripts`·`tmp-*`·루트의 문서/SQL/스크립트/빌드 파일을 404 처리. 패턴은 웹 루트 기준이라 `/api/`에 영향 없음
- 검증: 규칙을 저장소 전체 파일·API 경로와 정규식 대조. **실제 nginx 문법 검사와 운영 반영 확인은 서버에서 필요** (`docs/deploy-aws.md` 백업 절)

## 2026-12-28 — 전주공업고등학교 주소 정정

- `index.html` 푸터, `education-programs.html` 학교 안내: 「산정동 101」 → 「전북특별자치도 전주시 덕진구 여산로 101」
- 표시 문구만 변경. DB·API 변경 없음, 진척 % 변동 없음

## 2026-12-28 — JJOBB 그린 워드마크 로고

- 헤더·모바일 바·학교 브랜딩 기본값: `images/logo-jjobb.png?v=20261228`
- 파비콘: `images/logo-symbol.png?v=20261228` (워드마크 J)
- 브라우저: index 데스크톱·390px, login, student dashboard 헤더·환영 배너, jobs Pass
- 문서: `docs/05-frontend-ia.md`

## 2026-12-22 — 요구사항 수정 반영 (TRP-001, JOB-003, NFR-003, RSM-002, PLT-006, NFR-005, JOB-006)

- 환경: API `:5050` · 정적 `:8099` · DX `@jjob.com`. `npm test` **185/185**. `scripts/smoke-tenancy-dx.cjs` **Pass**.
- 게이트: 워크넷·알림톡 **미변경** (`NOT_CONFIGURED`). 실연동 없음(정상).
- **REQ-TRP-001:** `industry-visit.html`이 `auth.isLoggedIn()`/`api.getToken()`으로 `GET /api/field-trips` 호출. 교사 로그인 목록 69건.
- **REQ-JOB-003:** `POST /api/jobs/:id/apply`는 학생·졸업생만. 기업·교사 **403**. UI 지원 버튼도 동일.
- **REQ-NFR-003:** `users.email`/`phone` AES-256-GCM(`enc:v1:`), 조회 `email_lookup`. 로그인·`/me`는 평문. 로컬 760명 이메일 암호문, 평문 이메일 0.
- **REQ-RSM-002:** `resume_versions` + `career.html` 버전 이력·복구. 이력 없으면 현재본을 기준 버전으로 저장.
- **REQ-PLT-006:** `./scripts/backup-db.sh` / `restore-db.sh`, 7일 보관, cron 03:00. 로컬 embedded Postgres는 `pg_dump`가 없어 Node 논리 덤프·복구로 폴백. 덤프→임시 DB 복구 737 users 확인 후 임시 DB 삭제.
- **REQ-NFR-005:** JWT 만료 + 30분 무활동 자동 로그아웃 (`sessionStorage` 활동시각).
- **REQ-JOB-006:** `GET /api/stats` 실집계, `GET /api/stats/employment` 역할별. 메인 1.3%, 교사 대시보드 2.0% (2/101), 학생 내 지원 1.
- 사이드바: 경력 관리는 학생·졸업생만. 기업 채용 화면에서 상담·경력 숨김 확인. 로컬 DX `:8099`→`:5050` CORP `cross-origin`.
- 브라우저: Puppeteer `tmp-qa/verify-2026-12-22/`.

### 이번 반영 후 남은 항목

| ID | 판정 | 메모 |
|----|------|------|
| REQ-TRP-002/003 | **Partial** | 승인·명단·출결 UI 없음 |
| REQ-COM-003/004/005 | **Partial** | 댓글·좋아요·검색·인기·신고 UI 없음. `커뮤니티` 메뉴는 `community.html`에만 있음 |
| REQ-IAM-002 | **Partial** | 반 테이블 없음. 가입 전공은 전역 majors |
| REQ-IAM-005 | **Partial** | 전입/전출 API만, 화면 없음 |
| REQ-WN-010 | **Fail** | `admin-worknet.html` 404. status는 `NOT_CONFIGURED` |
| REQ-NFR-001 | **Partial** | 2026-12-28 `https://jjobb.kr` 적용·http 리다이렉트. 외부 `:8090` HTTP 차단 남음 |
| REQ-NFR-006 | **Partial** | 14세 미만 법정대리인 동의 UI/API 없음 |
| REQ-NFR-007 | **Fail** | 장기 미접속 파기 배치 없음 |
| REQ-CNS-009 | **Partial** | 카드 고정 HTML 섹션 미동기(기존 W-D) |
| REQ-PLT-004 | **Partial** | S3 SDK 미포함, 로컬 디스크 기본 |

비로그인 `GET /api/field-trips`는 전역(`school_id IS NULL`)만 보여 현재 0건. 로그인 후 소속 학교 목록은 정상.

```
Handoff: backend/frontend → qa
REQ: REQ-TRP-001, REQ-JOB-003, REQ-NFR-003, REQ-RSM-002, REQ-PLT-006, REQ-NFR-005, REQ-JOB-006
Need: 남은 Partial/Fail 운영 UI·HTTPS·파기
Done: Fail 1·2·3 수정, 버전·백업·자동로그아웃·취업률 반영, 185/185, 브라우저 Pass
```

## QA 2026-12-22 — 요구사항 자체검증 — **GO-with-blockers**

- 환경: API `:5050` · 정적 `:8099` · DX `@jjob.com`. `npm test` **180/180**. `scripts/smoke-tenancy-dx.cjs` **Pass**.
- 게이트: 워크넷·알림톡 **미변경** (`NOT_CONFIGURED`). 실연동 없음(정상).
- 브라우저: help 비로그인, 모바일 공지사항, 학생 드로어, 커뮤니티 모달, 기업 채용 목록, 견학 목록, career.
- 산출: `tmp-qa/req-audit-2026-12-22/`.

### Fail / Partial (P0)

| ID | 판정 | 재현 | 기대 | 실제 |
|----|------|------|------|------|
| REQ-TRP-001 | **Fail** | 교사 로그인 → `industry-visit.html` | 소속 학교 견학 목록 | 0건. `auth.getToken` 없음 → 비로그인 `GET /field-trips` → `school_id IS NULL`만 |
| REQ-TRP-002/003 | **Partial** | 견학 상세 | 승인·명단·출결 UI | API만. 화면은 신청·사후보고(목록이 비어 도달 어려움). 출결은 사후보고 합계만 |
| REQ-COM-003/004/005 | **Partial** | `community.html` 글 상세 | 댓글·좋아요·검색·인기·신고 | 분류·태그·스크랩·익명·첨부만. 댓글/좋아요/검색/인기/신고 버튼 없음(API는 일부 존재) |
| REQ-JOB-003 | **Fail** | 기업·교사 `POST /jobs/:id/apply` | 학생·졸업생만 지원 | **201**. `jobs.html` 기업에게 「지원하기」 14개 |
| REQ-IAM-002 | **Partial** | `/api/majors`, 반 테이블 | 학교별 학과·반 관리 | `departments` API만. 반 테이블 없음. 가입 전공은 전역 majors. admin-codes는 전역 학과 |
| REQ-IAM-005 | **Partial** | `admin-users.html` | 전입/전출 UI | `POST /users/:id/transfer`만, 화면 없음 |
| REQ-RSM-002 | **Partial** | `career.html` | 버전 이력 UI | DB `version` 증가, 화면 버전 목록 없음 |
| REQ-WN-010 | **Fail** | `admin-worknet.html` | 연동 설정·스텁 화면 | **404**. `/api/worknet/status`는 `NOT_CONFIGURED` |
| REQ-NFR-001 | **Fail** | `nginx.conf` / compose | HTTPS 강제 | `:8090` HTTP만 |
| REQ-NFR-003 | **Fail** | `users.phone` | AES-256 저장 | 평문 `010-3333-3333`. 응답 마스킹만(D2) |
| REQ-NFR-005 | **Partial** | JWT 7일 | 자동 로그아웃 | 만료·401 시 세션 삭제. idle 타이머 없음 |
| REQ-NFR-006 | **Partial** | `register.html` | 14세 미만 법정대리인 동의 | 처리방침 문구만. 연령·대리인 동의 UI/API 없음 |
| REQ-NFR-007 | **Fail** | cron | 장기 미접속 파기 | 배치 없음 |
| REQ-PLT-006 | **Partial** | deploy-aws | 매일 백업·7일 복구 | 수동 `pg_dump` 안내만. cron·7일 보관 자동화 없음 |
| REQ-CNS-009 | **Partial** | 카드 시스템 항목 숨김 | 웹 표에도 숨김 | PDF·API OK. 카드 고정 HTML 섹션 미동기(기존 W-D) |
| REQ-JOB-006 | **Partial** | 메인 취업률 | 지원·취업 통계 | 관리자 수동 `site_stats`. 지원 현황은 프로필/대시보드 |
| REQ-PLT-004 | **Partial** | S3 | 스토리지 어댑터 | 로컬 디스크 기본. `@aws-sdk/client-s3` 미포함 |

### Pass (이번 확인)

- REQ-IAM-009 타교 일지/PDF/방문카드 403. REQ-PLT-001 JWT(+로컬 `jjobb_api_base`)만. REQ-PLT-008 help 비로그인. REQ-PLT-007 모바일 공지·학생 드로어.
- REQ-IAM-004 비밀번호 8자 API 400. bcrypt. REQ-REC-004 추천 사유. REQ-CNS-005 일지 통계 바. REQ-CNS-001 유형 확장.
- REQ-MSG-010 / WN 스텁 `NOT_CONFIGURED`. 가짜 실연동 없음.

```
Handoff: qa → frontend / backend / architect
REQ: REQ-TRP-001/002/003, REQ-COM-003/004/005, REQ-JOB-003, REQ-IAM-002/005, REQ-RSM-002, REQ-WN-010, REQ-NFR-001/003/005/006/007, REQ-PLT-004/006, REQ-CNS-009, REQ-JOB-006
Need: 견학 목록 인증 호출 수정; 지원 역할 가드; 커뮤니티·견학 운영 UI; NFR 암호화·HTTPS·파기·백업은 범위/일정 확정
Done: 요구사항 자체검증 GO-with-blockers, 180/180, 스모크 Pass
```

## 2026-12-18 — 모바일 「공지사항」 누락 수정 (REQ-PLT-001/007)

## 2026-12-18 — 모바일 「공지사항」 누락 수정 (REQ-PLT-001/007)

- 증상: 모바일 햄버거 메뉴에 공지사항(박람회·견학·청년취업지원) 미표시 — 랜딩 등 사이드바 없는 페이지는 상단 `.nav-links`만 드로어에 옮겨져 IA상 사이드바 전용 공지가 빠짐.
- 수정: `js/nav.js`가 사이드바 없을 때 모바일 드로어에 「공지사항」 블록 주입; 사이드바 페이지는 기존 embed 유지·중복 제거. `css/style.css`로 PC 상단에는 숨김.
- 검증(Puppeteer 390px): index/help/login 드로어에 공지 3링크 Pass; PC index 상단 비노출 Pass; jobs 모바일은 사이드바「공지사항」 embed Pass. 산출 `tmp-qa/mobile-notice-2026-12-18/`.
- 캐시: `nav.js`·`style.css` `?v=20261218`. 문서: `docs/05-frontend-ia.md`.

```
Handoff: frontend → qa (optional)
REQ: REQ-PLT-001, REQ-PLT-007
Need: (optional) 로그인 페르소나별 모바일 드로어 회귀
Done: mobile notice drawer + PC/mobile nav consistency
```

## 2026-12-15 — 취업상담카드 로고 + 방문카드 역할 분리

- 취업상담카드 PDF: 좌 `pureun-deungdae.jpg`(푸른등대), 우 `jeonju-technical.jpg`(전주공고) — `backend/assets/pdf-logos/`.
- 방문카드: 기업·교사는 업체·구인·근로·전형만. 관리자만 기타·방문자·방문일·PDF (`permissions.edit_admin_fields` / `pdf`).
- 테스트: `teacher-forms-2026-12-11.test.js` 재통과 목표. REQ-CNS-004, REQ-DOC-001, REQ-JOB-008.
- 문서: `docs/04-api-design.md`, `docs/05-frontend-ia.md`.

## QA 2026-12-15 — 교사 우선 워크플로 감사 (T1–T5) — **GO-with-notes**

- 환경: API `:5050` · UI proxy `:8098`. 마커 `TWF1515`. 타교: `qa.teacher.b@jjob.test` (school 8).
- **Pass:** T1 일지→상담카드→PDF(+saved `card_payload`, 사진4) · T2 대장 2026(10행/쪽·방식열·마커) · T3 중첩 payload 방문카드→제출 403 `VISIT_CARD_NOT_APPROVED`→승인 PDF(세로헤더) · T5 타교 403·교사 승인불가·school_admin 승인.
- **Warn (비차단):** T4 student/graduate 사이드바「상담일지」노출 — 작성 403·본인 열람만(read-own). teacher-only 메뉴 의도면 Architect 확인.
- 보고: [docs/qa/teacher-workflow-audit-2026-12-15.md](qa/teacher-workflow-audit-2026-12-15.md). 산출 `tmp-qa/teacher-workflow-audit-2026-12-15/`. 코드 수정·커밋 없음.
- 게이트 미변경 (`NOT_CONFIGURED`).

```
Handoff: qa → architect (optional)
REQ: REQ-CNS-004/006/007/008/010, REQ-DOC-001, REQ-JOB-008, REQ-IAM-009
Need: (optional) T4 상담일지 메뉴 의도 확정
Done: teacher workflow audit GO-with-notes
```

## QA 2026-12-15 — 페르소나 로그인 UI (로고·메뉴·테마) — **GO-with-notes**

- 대상: guest(`index`/`help`/`login`) + student·graduate·teacher·company·admin (`*@jjob.com`).
- 환경: proxy `http://127.0.0.1:8098` → API `:5050`. 로그인 전 CDP로 `jjobb_api_base=…/8098/api` (로컬 기본 `:5000` 실패 회피).
- 결과: JJOBB `logo-jjobb.svg?v=20261215`·slogan·`theme.css`·역할 사이드바 Pass. help 비로그인 Pass. student에 공고 등록 없음 / teacher 상담·대장·방문카드 / company 공고등록·방문카드 / admin 관리자 메뉴 Pass.
- 비차단: DX API base(W1), student·graduate 상담일지 노출(W2), `career.html` 상단 도움말 누락(W3).
- 보고: [docs/qa/persona-ui-design-audit-2026-12-15.md](qa/persona-ui-design-audit-2026-12-15.md) — **VERDICT: GO-with-notes**. 스크린샷 `docs/qa/img/persona-ui-2026-12-15/`.
- REQ: REQ-PLT-001, REQ-PLT-007, REQ-PLT-008. 게이트 미변경 (`NOT_CONFIGURED`).

```
Handoff: qa → frontend (optional)
REQ: REQ-PLT-001, REQ-PLT-007, REQ-PLT-008
Need: (optional) student 상담일지 의도 확인; career 도움말; DX jjobb_api_base 문서
Done: persona UI design audit GO-with-notes
```

## QA 2026-12-15 — 캐시/스테일 UI (페이지 전환·배포 후 옛 CSS/JS) — **GO**

- 증상: 페이지 이동 후 CSS·카피·로고가 이전 배포처럼 보임 (AWS 사용자 보고).
- 수정: `nginx.conf` no-store(`/`·html·js/css/svg) + etag off + 이미지 1h; 전 HTML `?v=20261215` + meta; `auth.js` pageshow reload; `school-brand.js` DEFAULT_LOGO 버전.
- 검증서: [docs/qa/cache-stale-ui-verification-2026-12-15.md](qa/cache-stale-ui-verification-2026-12-15.md) — **VERDICT: GO**
- REQ: REQ-PLT-001, REQ-PLT-007. Browser @8099: index→login→dashboard→jobs→help(guest)→back Pass; 미버전 css/js 0; JWT-only.
- 노트: 로컬 docker/nginx 없어 응답 헤더 live curl은 N/A(설정 정적 리뷰 Pass). 배포 후 compose nginx 헤더 1회 확인 권장.
- 게이트: 워크넷·알림톡 **미변경** (`NOT_CONFIGURED`)

```
Handoff: qa → architect / deploy
REQ: REQ-PLT-001, REQ-PLT-007
Need: (optional) AWS/compose nginx Cache-Control live curl
Done: cache-stale UI verification GO
```

## PDF 양식 다운로드 재검수 (2026-12-15) — **GO**

- 실 API: 취업상담카드·상담대장·방문조사카드 `%PDF` 다운로드 OK. 미승인 방문카드 403 `VISIT_CARD_NOT_APPROVED`.
- 자동: `teacher-forms-2026-12-11.test.js` **23/23** 재통과.
- 시각·텍스트 대조: [docs/qa/pdf-form-recheck-2026-12-15.md](qa/pdf-form-recheck-2026-12-15.md), 이미지 `docs/qa/img/pdf-recheck-2026-12-15/`.
- 비차단: 원본 로고·진한 헤더 톤 차이(공통 연한 파랑 `#DCE9F7` 유지). 게이트 미변경.

## Punch P1–P4 수정·재검수 (2026-12-15) — **Pass**

- P1 학생「내 상담 내역」·P4 career 도움말: [docs/qa/punch-p1-p4-retest-2026-12-15.md](qa/punch-p1-p4-retest-2026-12-15.md) **Pass** (Puppeteer).
- P2 DX 타교 스모크 `scripts/smoke-tenancy-dx.cjs` Pass. P3 세로헤더 PDF + teacher-forms 23/23 Pass.
- 커밋/푸시: 미실시(지시 대기).

## 교사 업무 우선순위 검수 (2026-12-15) — **GO-with-notes** → punch 수정 후 Pass

- 보고: [docs/qa/teacher-workflow-audit-2026-12-15.md](qa/teacher-workflow-audit-2026-12-15.md).

## 웹 입력→저장→PDF 채움 E2E (2026-12-15) — **GO**

- 마커 `E2E검수1515`로 상담카드·대장·방문카드 저장 후 PDF 채움 확인. 산출: `docs/qa/pdf-e2e-filled-2026-12-15/`.
- **수정:** 방문카드 웹 중첩 payload → PDF 평탄키 정규화(`visit-payload.js`). 상담카드 저장 시 `card_payload` PUT.
- 보고: [docs/qa/pdf-e2e-fill-verify-2026-12-15.md](qa/pdf-e2e-fill-verify-2026-12-15.md). 테스트 23/23.

## Active work order (2026-12-11 교사 요청 양식 3종) — QA Go

- 지시서: [docs/qa/teacher-forms-work-order-2026-12-11.md](qa/teacher-forms-work-order-2026-12-11.md) — Backend B-1~12 / API A-1~8 / Frontend F-1~10 / QA Q-1~14
- 검증서: [docs/qa/teacher-forms-verification-2026-12-11.md](qa/teacher-forms-verification-2026-12-11.md) — **Q-1~Q-14 Pass**, **VERDICT: GO**
- 신규 REQ: **REQ-CNS-007/008/009/010**, **REQ-DOC-001**, **REQ-JOB-008**, **REQ-PLT-008**. 재사용: REQ-CNS-004/006, REQ-JOB-007, REQ-IAM-008/009, REQ-PLT-001/002
- 참조 양식: `tmp-qa/forms/form1.pdf` · `form2.pdf` · `new-form.pdf`
- 게이트: 워크넷·알림톡 **미변경** (`NOT_CONFIGURED`)

### QA 결과 (2026-12-11) — Q-1~14 Pass / GO

- 재실행: `teacher-forms-2026-12-11.test.js` **23/23**, `npm test` **180/180** (테스트 약화 없음).
- Live API @5050: counsel_mode·PHOTO_LIMIT·ledger 멱등·visit 승인 상태머신·승인 후 수정→submitted 확인. PDF `%PDF` + 사진 4 Image + #DCE9F7.
- Browser @8099: help 비로그인 200(리다이렉트 없음), 교사 일지/카드/대장/방문카드 UI + JWT-only(`token` + 개발용 `jjobb_api_base`).
- 시각: `docs/qa/img/teacher-forms-2026-12-11/` (`qlmanage`; `pdftoppm` 미설치). 원본 대비 **기관 로고 없음**은 비차단 노트.
- **잔여(비차단):** 시스템 항목 `is_active=false`가 카드 **고정 HTML 섹션**에는 아직 미반영(PDF·관리 API는 OK) — known W-D frontend gap.

```
Handoff: qa → architect / frontend
REQ: REQ-CNS-007/008/009/010, REQ-DOC-001, REQ-JOB-008, REQ-PLT-008
Need: (optional) counseling-card 시스템 항목 숨김 UI 동기화; 종이 양식 로고 필요 여부(§9)
Done: Q-1~14 Pass, verification doc, STATUS, 23/23 + 180/180, live API+browser
```

- Role Verifier: **PASS** (DoD §8). `docs/01` REQ-CNS-007/008/009/010·DOC-001·JOB-008·PLT-008 → **done**. 커밋 `a4a4909` push 완료(`tmp-qa/` 제외).

### Frontend 진행 (2026-12-11) — F-1~F-10 구현 (프론트 약 95%)

- 완료: F-1~F-10. QA가 실 API로 help·일지·카드·대장·방문카드 브라우저 확인.
- 남은 갭(비차단): 시스템 항목 숨김 → 카드 표 기본 섹션 표시 동기화(선택).

### Backend/API 진행 (2026-12-11) — B-1~B-12 / A-1~A-8 완료 (100%)

- 마이그레이션 **028–031**, form-sheet, 라우트 3종+photos, docs 04/03/openapi.
- 테스트·실 API QA 통과. 워크넷·알림톡 실연동 없음.

| Wave | 내용 | P | Owner | % |
|------|------|---|-------|---|
| W-A | help 공개(PLT-008) · 공통 PDF 레이아웃(DOC-001) · 일지 표 폼 · 온/오프(CNS-008) · 사진 ≤4(CNS-007) | P0 | frontend/backend/api | 100 |
| W-B | 상담 대장 생성·편집·PDF(CNS-010) | P0 | backend/api/frontend | 100 |
| W-C | 방문조사카드 작성→관리자 승인→PDF(JOB-008) | P0 | backend/api/frontend | 100 |
| W-D | 관리자 상담 양식 섹션·항목 추가/삭제(CNS-009, 범위 제한) | P0 | backend/api/frontend | 98 (FE hide UI gap) |
| QA | Q-1~14 + 2학교 격리 + PDF 시각 비교 | P0 | qa | 100 |

- 마이그레이션 **028–031 적용**(idempotent). 스택·`school_id` 테넌시·JWT-only 유지. 게이트: 워크넷·알림톡 **미변경** (`NOT_CONFIGURED`).
- 교사 확인 열린 질문 Q1–Q5: 지시서 §9 (기본값으로 구현·QA 통과; 로고 등 시각은 선택 확인).

```
Handoff: architect → backend / api / frontend / qa
REQ: REQ-CNS-007/008/009/010, REQ-DOC-001, REQ-JOB-008, REQ-PLT-008
Need: 지시서 §3–§7 번호대로. 선행 B-2(form-sheet)·F-8(help 공개)은 즉시 착수 가능
Done: 요구 분석, REQ 신설(01), API/IA/데이터모델 아웃라인(04/05/03), 설계 결정 D-1~D-12
```

## UX 2026-12-07 (교사 요청) — 동의·상담카드

- 졸업생 가입: 고졸자 후속관리(**필수**, 전문 확인 후 체크) + 올케어(**선택**, 전문 확인 후 체크) — 온라인 보험형 UX
- 관리자 `consent-print.html` 2장 증빙 출력, 회원목록「동의증빙」
- 상담일지 → `counseling-card.html` 취업상담카드: 자동기입(학교·연락처·이름·졸업년도·전공) + 교사 수정/체크/사진 → PDF·DOCX (`027` card_payload)
- REQ: REQ-IAM-006, REQ-NFR-006, REQ-CNS-004
- 게이트: 워크넷·알림톡 **미변경**

## UX 2026-12-02 (홈 요청) — Frontend

- 홈「현재 주요 현황」아래 관리자 안내 문구 삭제
- `자격증 지원` → **청년취업지원** (사이드바·홈 카드·도움말·관리자 탭 표시명; API type `certification` 유지)
- 박람회/견학/청년취업지원 **상단 네비 제거** → 공통(대시보드·채용·밴드·상담·도움말). 공지는 사이드바에만
- 알림 벨을 유저명·로그아웃 **바로 옆**(`user-menu` 내부)
- REQ: REQ-PLT-002 / REQ-IAM-008
- 게이트: 워크넷·알림톡 **미변경**

## QA 2026-12-01 2차 (남은 6건) — 구현 완료

- REQ-CNS: `session_date` → `TIMESTAMPTZ`(`026`) + 서버 `Date` 파싱(오프셋 유지). 10:00+09:00 → DB 01:00Z.
- REQ-JOB-001: 목록 `status=all|active|closed` 클라이언트 전달; 마감일 지난 **전** 공고 `closeExpiredJobs`(작성자 무관); 마감 배지/비활성 지원.
- REQ-PLT: `register.html` 홈 로고, nginx `*.html` `Cache-Control: no-cache`, admin/community 알림 벨, community 사이드바 정렬, 추천 공고 빈 문구 분기, QA cancelled 세션 hard delete(`026`).
- 테스트: `qa-2026-12-01-fixes.test.js` 타임존·만료마감 추가, `npm test` **153/153**.
- 게이트: 워크넷·알림톡 **미변경**

```
Handoff: frontend/backend → qa
REQ: REQ-CNS, REQ-JOB-001, REQ-PLT
Need: AWS `git pull` + `./scripts/aws-up.sh` (nginx html no-cache 반영), 브라우저: 상담 10:00→오전 10:00 / 마감 공고 목록 / register 로고
Done: QA 2차 6건 코드·마이그레이션·테스트
```

## QA 2026-12-01 P1 (Frontend/API 병행) — 구현 완료

- REQ-JOB-001/003, REQ-IAM-009, REQ-CNS: 마감 공고 지원 400 `JOB_CLOSED`·추천 제외, 지원 취소, 메시지·상담교사 동일 학교, 상담 KST, 등.
- 테스트: `qa-2026-12-01-fixes.test.js` (1차).

## Active work order (2026-12-01 QA fixes) — P2 follow-up — done

- P0–P1: done (`d34d899` / `5fd1b43`)
- P2 + 2차: `026` timestamptz·전공고 마감·HTML no-cache 등
- 게이트: 워크넷·알림톡 **미변경**

## Active work order (2026-11-30 UX batch) — **done / QA Go**

- **로고→홈 / 기업 공고 전역 / 관리자 상담교사 / 메시지 수신함 / 교사 내 교육프로그램 / 인앱 알림 벨 / 교육 카테고리 8종**
- REQ: REQ-PLT-002, REQ-JOB-007, REQ-IAM-008/009, REQ-JOB-004, REQ-MSG (인앱), REQ-CNS
- 구현: `jobAccess` null=전역, messages→`MSG_RECEIVED`, counseling 메시지 탭 API 로드, 헤더 알림 벨, admin `is_counselor`, 교사 대시보드 교육프로그램
- QA: API+브라우저 1–7 **Pass**, `npm test` **145/145** (ux-batch-2026-11-30 5건 포함)
- 게이트: 워크넷·알림톡 **미변경** (`NOT_CONFIGURED`)

```
Handoff: frontend/backend/api → qa → done
REQ: REQ-PLT-002, REQ-JOB-007, REQ-IAM-008/009, REQ-MSG, REQ-CNS
Need: AWS deploy 시 프론트 정적+API 동일 출처 확인
Done: UX batch 2026-11-30 구현·테스트·문서
```

- **QA 수용 (2026-11-30):** 항목 1–7 **Pass** · `npm test` **145/145** · 브라우저(8080)+API(5050) 검증 · **Go** for commit. 로컬 브라우저 API는 `jjobb_api_base=http://localhost:5050/api` 필요(기본 :5000)

## Active work order (2026-09-16)

- [docs/qa/school-tenant-branding-work-order.md](qa/school-tenant-branding-work-order.md) — REQ-IAM-001/003/008/009, REQ-PLT-002/004
- 구현: 마이그레이션 `020`, `POST /schools` 주 담당자 필수, `…/logo`, `/auth/me.school`, RBAC 플리커 수정, `admin-codes`·`school-brand.js`
- 검증: [docs/qa/school-tenant-branding-verification.md](qa/school-tenant-branding-verification.md) — **STB 5/5** + curl me.school
- **DX 데모 시드:** `database/demo-seed.sql` + `./scripts/load-demo-data.sh` + `scripts/verify-demo-data.cjs` — [docs/qa/demo-data-report.md](qa/demo-data-report.md) **5/5 Pass**; 공지 9·상담 세션/일지 5·edu 3·teacher `is_counselor`; JJTH 로고 바이트 + CORP/`school-brand` relative URL
- **메뉴 아이콘:** 사이드바·어드민·대시보드 통계 이모지 → 공유 `data-icon` 라인 SVG — [docs/qa/menu-icons-note.md](qa/menu-icons-note.md)
- 게이트: 워크넷·알림톡 **미변경** (`NOT_CONFIGURED`)
- **RBAC 메뉴 fix (2026-10-20):** `js/auth.js` — `job-create`/`job-edit`/`company-profile` 사이드바 링크는 `jobs:write` 필요, `company-profile`은 추가로 company 또는 staff admin만. 이전에는 `jobs:read`만으로 학생·졸업생에게 노출됨. 브라우저 검증: student/graduate 둘 다 숨김, company/admin 둘 다 표시, teacher 공고 등록만 표시
- **디자인 리프레시 v2 (2026-10-20, 원티드 레퍼런스):** 신규 `css/theme.css`(28개 페이지 마지막 로드) + `css/style.css` 토큰 교체, 흰 헤더·hairline 카드·플랫 버튼. 랜딩 3장 배너 캐러셀, 로그인 비주얼, 채용 목록 카드/모달 재작성. 기존 버그 동시 수정: `displayJobs`가 헤더·필터까지 지우던 문제(`#jobsList`에만 렌더), 검색 버튼·유형/상태 필터 미연결, 유형 필터 값이 한글이라 DB 코드(`full-time`)와 불일치. 브라우저 검증: index/login/student 대시보드/jobs(student·company·admin, 390px 모바일)/admin-jobs. `npm test` 101/101. 상세: [docs/05-frontend-ia.md](05-frontend-ia.md) §3. 미해결: 데모 시드 `requirements`에 리터럴 `\n` 표시(database 역할), 기업 계정에도 공고 `지원하기` 버튼 노출(기존 동작, 정책 확인 필요)
- **로고 워드마크 (2026-10-28):** 헤더 로고를 아이콘 없는 네이버식 그린 워드마크 `images/logo-wordmark.svg`(SVG path, 폰트 비의존)로 교체 — 20개 HTML + `js/nav.js` + `js/school-brand.js` 기본값. 환영 배너(다크)에서는 흰색 처리. 브라우저 검증: index, student dashboard. 이후 로고 축소(SVG 여백 제거, 헤더 20px) + 네이버 N식 단독 심볼 `images/logo-symbol.svg`를 28개 페이지 파비콘으로 적용
- **로고 전문직 톤 리디자인 (2026-10-29):** "유아틱하다" 피드백 반영 — 둥근 그라데이션 소문자 로고(시안 1·2·4 테스트) 대신 네이비 심볼(흰 J + 그린 포인트) + 대문자 JJOBB 워드마크 `images/logo-jjobb.svg`를 전 페이지·`js/nav.js`·`js/school-brand.js`에 적용. 메인은 HTML 슬로건 "전북 직업계고 졸업생 취업 네트워크"(모바일 숨김). 파비콘 `logo-symbol.svg`도 같은 심볼로 교체. 브라우저 검증: index, student dashboard
- **종합 테스트 (2026-11-09, QA):** 계정 생성부터 전 흐름 — 자동 101/101, API 시나리오 214/226 (실패 8, SKIP 4), 브라우저 24/36 (실패 11, SKIP 1). 핵심 흐름·학교 간 격리 정상. 높음 2건(상담 담당자 타교 변경, 승인 대기 기업 학생 PII 열람) 포함 D1–D13 **같은 날 수정·재검증 완료** — `npm test` 114/114, API 재검증 64/64, 브라우저 D5–D11 통과. 보고서: [docs/qa/comprehensive-test-report-2026-11-09.md](qa/comprehensive-test-report-2026-11-09.md)
- **관리자 사이드바 통일 (2026-11-09, REQ-IAM-008):** `admin-*.html` 6개 화면 왼쪽 메뉴를 같은 7개 항목으로 통일(화면마다 권한 매트릭스·공지사항 관리 누락). 브라우저 검증: admin 계정으로 6개 화면 모두 동일 메뉴·현재 화면만 강조
- **UX 일괄 수정 (2026-11-27):** ①로고 옆 문구 고정「전북 직업계고 졸업생 취업 네트워크」(`js/school-brand.js`) ②학교 등록 주 담당자 선택화(API+admin-codes, STB TC-01 갱신) ③역할별 메뉴(`auth.js` company 숨김: 진로상담·일지·경력·교육·자격증) ④상담일지 메뉴 페이지마다 깜빡임 → `ensureJournalMenuLink` ⑤교육프로그램 신청·신청자 API(`022`+education-programs) ⑥기업 가입 원티드형(사업자번호·산업·직원수) ⑦고졸자 후속관리 동의서 가입 수집+`consent-print.html` ⑧회원가입 재학생 유형 제거(졸업생+졸업년도)
- **UX 일괄 수정 QA 재검증 (2026-11-27, QA, REQ-IAM-006/008/009, REQ-NFR-006):** API 테스트 `backend/tests/ux-batch-2026-11-27.test.js` 25건 추가(수정 전 라우트로 돌리면 9건 실패 확인) → `npm test` **139/139**. 브라우저로 7개 역할 × 15개 페이지 메뉴, 가입 3종 실제 제출, 동의서 출력, 교육 신청→신청자 승인, 학교 등록을 직접 실행. 발견·수정:
  - 동의서 출력: 동의 컬럼이 없는 `GET /users/:id`를 불러 항상 「동의 기록 없음」 → `GET /api/users/:id/privacy-consent`(같은 학교 관리자·system만), `consent-print.html` 이스케이프
  - 보안: 교육프로그램 제목·설명 등 HTML 미이스케이프(교사가 스크립트 삽입 가능) → 이스케이프, 링크 http(s)만 / 등록하지 않은 교사도 신청자 조회·상태 변경 가능 → 등록 교사 본인만
  - API: 학교 주 담당자 일부만 입력 시 학교만 생성되던 문제 → 400 / 졸업생 동의 항목 일부 false도 통과 → 400 / 교육 중복 신청 경합 시 500 → 409
  - 메뉴: 졸업생·재학생 진로상담 메뉴가 페이지마다 사라짐 → `023` 마이그레이션(counseling apply) / 관리자 메뉴가 페이지마다 4·5·6개로 다름 → `normalizeAdminMenu` / 기업 사이드바 페이지마다 다름 → `ensureCompanyMenuLinks` / 상담교사 아닌 교사에게 진로상담·상담일지 노출 → 숨김+리다이렉트 / 상담교사 상담일지 접근 시 사용자 정보 로딩 전 리다이렉트되던 경쟁 상태
  - 화면: 로고 옆 문구가 학교 로고 교체로 사라지던 페이지 → 헤더 문구 고정 / 기업 가입 직원 수(`11-50`)가 기업 프로필 선택지에 없어 빈칸 → 선택지 통일 / 교육 신청 후 상태 표시 없음 → 「신청완료 (상태)」, 신청자 alert → 표+상태 변경 / 테스트가 만든 학교 40개가 가입 화면 학교 목록에 노출 → 테스트 정리 시 비활성화
  - 남은 것(정책 확인 필요): 교사는 `job-create.html`이 숨김·리다이렉트되지만 API는 교사 공고 등록을 허용(2026-10-20 기록과 다름)
  - 남은 것: API는 기존 호환을 위해 `user_type=student` 가입을 여전히 허용(화면에서만 제거). `job-fair`·`industry-visit`·`certification-support` 상단 메뉴는 다른 페이지와 구성이 다름(기존 디자인)
- **기업 프로필 폼 미표시 수정 (2026-11-27, Frontend):** `js/company-profile.js` DOMContentLoaded `});` 누락으로 스크립트 파싱 실패 → AWS에서도 제목만 보이던 문제. AWS는 compose `DB_HOST=postgres`(서버 로컬 Docker DB) 사용 — 프론트는 `/api` 동일 출처
- **기업 공고/프로필 메뉴 일관성 (2026-11-27, Frontend, REQ-IAM-008):** `job-create`·`job-edit`·`company-profile`·`profile`을 대시보드와 같은 헤더·사이드바로 통일. `company-profile.js`의 부분 메뉴 숨김 제거(auth만 사용)
- **기업 메뉴: JJOBB 밴드 숨김 (2026-11-27, Frontend, REQ-IAM-008):** `auth.roleAllowsHref` 기업 숨김에 `networking.html` 추가 — 상단·사이드바에서 제거, 직접 URL 접근 시 대시보드로 이동
- **기업 가입 정책 변경 (2026-11-27, REQ-IAM-006/009, REQ-JOB-007, REQ-PLT-002):** 기업은 별도 비밀번호 없이 **사업자등록번호(10자리, 검증번호 확인)가 비밀번호**, 가입 시 **협력 학교 없음**. 공고 등록 시 게시 대상 학교 선택(학교별 공개 범위 유지 — 학교 없는 공고는 여전히 만들지 않음). 학교 없는 기업 승인은 system_admin만. 테스트 갱신(company-signup·company-approval·persona-e2e·ux-batch) → `npm test` **140/140**, 수정 전 라우트로는 14건 실패 확인. 브라우저: 기업 가입(빈 번호·틀린 번호 차단, 정상 가입 school null) → `login.html` 하이픈 번호 로그인 200·틀린 번호 401 → 대시보드 승인 대기 → school_admin 승인 목록에 없음·admin 승인 → 공고 등록 학교 미선택 차단·선택 후 등록 → 해당 학교 졸업생 목록 노출·비로그인 비노출. 보안 주의: 사업자등록번호는 공개 정보라 이메일+번호를 아는 사람은 로그인 가능
- **공지 등록 칩 삭제 버튼 (2026-11-10, Frontend):** `admin-announcements.html` 혜택·준비사항·태그 칩의 × 가 `dashboard.css`의 `.tag-remove { position:absolute }` 때문에 칩 밖(팝업 가장자리)으로 밀려 안 보여 삭제 불가 → 페이지에서 `.tag-item .tag-remove` 재정의, `<button type="button">`·`aria-label`로 변경, 칩 텍스트 이스케이프. 브라우저 검증: × 표시, 클릭 시 해당 항목만 삭제·팝업 유지
- **취업 박람회 목록 누락 + 전국 지역 (2026-11-09, Frontend, REQ-IAM-003):** 관리자가 등록한 박람회가 학생·관리자 목록에 안 보이던 문제(목록 요청에 토큰 미전송 → 학교 지정 공지 제외) 수정 — `job-fair.html`, `certification-support.html`. `js/regions.js` 전국 시/도·시/군/구로 공지 등록 장소 선택 + 박람회 2단계 지역 필터. 브라우저 검증: admin 등록 → 박람회 목록 표시(0 → 6건), 전북/전주 4건·군산/서울 0건, 자격증 3건. 상세: [05-frontend-ia.md](05-frontend-ia.md)
- **매뉴얼 v2.1 갱신 (2026-11-09, Architect/PM):** v1(전주공고·단일 학교) 내용을 v2로 교체. `scripts/capture-screenshots.js` 재작성(`@jjob.com` 계정, JWT만 저장) → `manual-screenshots/` 29장(학생 11·교사 3·기업 3·관리자 8·모바일). 사용자 매뉴얼(`scripts/generate-manual.py` → `전북지역_졸업생네트워크_사용자매뉴얼.docx`, `MANUAL.md`): 회원가입·학교 선택·기업 승인, 이력서·지원 상태, 상담일지, 견학, 관리자 7개 메뉴. 개발자 매뉴얼(`scripts/generate-dev-manual.py` → `…_개발자매뉴얼.docx`): 멀티스쿨·마이그레이션 010–021, RBAC·schoolScope, v2 API, JWT-only 저장, `npm test` 114, `aws-up.sh`/8090 배포
- **브랜드 표기 JJOB → JJOBB (2026-10-28):** 표시 이름 오타 수정 — `021_v2_brand_name_jjobb.sql`(users.name `JJOBB채용담당`/`JJOBB관리자`, company_name `JJOBB채용`, 교육 강사명), 시드 `database/test-accounts.sql`·`create-test-accounts.sql`·`database/demo-seed.sql`, `TEST-ACCOUNTS.md`. 로그인 이메일 `@jjob.com`은 유지. 적용된 `018`은 이력 보존 위해 미수정(021이 덮어씀). 로컬 migrate 적용, `npm test` 101/101, 대시보드 추천 공고 표기 확인

```
Handoff: frontend → qa
REQ: REQ-PLT-002 (UI tone / menu icons)
Need: optional logged-in persona screenshot; mobile drawer inherits sidebar
Done: data-icon masks; menu/stat chrome; RBAC attrs preserved
```

```
Handoff: frontend/backend → qa
REQ: REQ-IAM-009 / REQ-PLT-004 (JJTH logo display)
Need: AWS `./scripts/load-demo-data.sh` 후 curl /api/schools/:id/logo + dashboard header
Done: SVG bytes in uploads; logo GET CORP cross-origin; school-brand relative /api + onerror
```


## Gates (학교 제공물)

| 게이트 | 상태 | 영향 |
|--------|------|------|
| 워크넷(고용24) OpenAPI 키 | `unknown` | REQ-WN-* 실연동 보류 |
| SMS/알림톡 유료 계정 | `unknown` | REQ-MSG-* 실발송 보류 |

Architect가 확인 후 `ready` / `blocked`로 바꾼다. **게이트 전 실연동 금지.**

## Open P0 / gated REQ (정직 목록)

| ID | 상태 | 메모 |
|----|------|------|
| REQ-WN-* | gated stub | `/worknet/status` `NOT_CONFIGURED` only |
| REQ-MSG-* | gated stub | 인앱 경로 위주; 실 SMS/알림톡 없음 |
| REQ-NFR-010 | **done (Sprint 7)** | compose JWT → env / `.env.example` |
| Playwright 풀 E2E | optional | persona smoke + Puppeteer 스모크만 |
| Phase 1 착수보고 | todo | 게이트 확인과 묶음 |
| Phase 5 이관·교육 | todo | |

## Phases

| Phase | 내용 | Owner | % | 상태 |
|-------|------|-------|---|------|
| 0 | 비전/요구/아키텍처/역할, v2 저장소 | architect | 100 | done |
| 1 | 착수 보고·게이트 확인·현행 이슈 목록 | architect | 0 | todo |
| 2 | ERD 확정, OpenAPI, 화면 확정 | architect + api | 95 | in-progress (COM/REC + 기업 signup/승인 문서화) |
| 3 | 멀티스쿨·RBAC·스토리지·가드 | backend + api + frontend | 95 | in-progress (메시지/워크넷 잔여; **기업 가입·승인 done**) |
| Sprint 1 | 이력서·상담 문서 | backend + frontend | 95 | done |
| Sprint 2 | 채용 워크플로우·워크넷 | api + backend + frontend | 82 | in-progress (**기업 승인 게이트**; 워크넷 스텁만) |
| Sprint 3 | 커뮤니티·공지 테넌시·B-LS | backend + api + frontend | 70 | done-ish |
| Sprint 4 | 추천·견학·networking | backend + api + frontend | 85 | done-ish |
| Sprint 5 | COM P0·B-LS·persona smoke | backend + api + frontend + qa | 85 | done-ish |
| Sprint 6 | REC-002·COM-002·스크랩 UI·사후보고 | backend + api + frontend + qa | 85 | done-ish (브라우저 DoD → Sprint7) |
| Sprint 7 | QA hardening · NFR-010 · UAT | qa (+ nfr) | 90 | done-ish |
| 4 | 테스트·UAT·보안 | qa | 98 | in-progress (정책 Q1–Q7 + persona E2E; 2026-11-09 종합 테스트 D1–D13 수정·재검증 완료) |
| 5 | 이관·교육·오픈 | architect | 0 | todo |

## Workstreams

| 스트림 | Owner | % | 메모 |
|--------|-------|---|------|
| 멀티스쿨 스키마/가드 | backend | 98 | 020 logo + primary_admin; 기업 null-school 공고=전역 |
| IAM API·OpenAPI | api | 97 | roles permissions + company_approval + PW8 |
| 권한 메뉴·schools UI | frontend | 99 | STB + **menu line SVG icons** (data-icon); RBAC attrs unchanged |
| 이력서 PDF | backend/frontend | 90 | |
| 상담 문서 | backend/frontend | 95 | |
| 채용 워크플로우 알림 | api/frontend | 82 | 미승인 공고 등록 차단 |
| 워크넷 | backend | 10 | status/sync stub `NOT_CONFIGURED` only |
| 추천 엔진 | backend | 85 | REC-002 associated P0 |
| 견학 모듈 | backend/frontend | 80 | 사후 보고 API+industry-visit UI |
| 커뮤니티 고도화 | api/frontend | 75 | COM-002 태그·첨부·스크랩 UI |
| 알림톡/SMS | backend | 15 | NOT_CONFIGURED |
| QA 스위트 | qa | 99 | policy-decisions + persona; teacher-forms Q-1~14 **Go** (23/23 + 180/180); demo-data 5/5 |
| NFR compose secrets | qa/ops | 85 | JWT env 이전 (NFR-010). 운영 시크릿 로테이션은 배포 시 |
| AWS EC2 배포 문서 | architect | — | deploy-aws + aws-up **8090**. nginx host-only `/api`. **bcrypt password123 해시 수정** + `verify-login.sh` |

## Blockers

| ID | 내용 | 영향 | Owner |
|----|------|------|-------|
| B-GATE | 학교 측 워크넷 키·알림톡 계정 미확인 | Sprint 2/4 실연동·P0 잔여 | architect |
해소: **B-PORT** — 프론트 `js/api.js` 로컬 API를 **5000**으로 통일. `localStorage.jjobb_api_base`로 5050 오버라이드.  
해소: **B-LS career/admin-jobs** — API만.  
해소: **B-LS company_profile_*** — `GET/PUT /api/users/company-profile` + `setup-test-profile.html` API 전환.  
해소: **REQ-NFR-010** — compose JWT 평문 제거 (Sprint 7).  
해소: **기업 공개 가입 공백** — `register.html` 기업 유형 + `/api/auth/register` school/role/profile (2026-09-15).  
해소: **기업 승인 플래그(P1)** — REQ-JOB-007 (2026-09-15).  
해소: **B-QA1–3 (2026-11-09)** — 상담 담당자 검증·학생 자가 승인 차단(REQ-IAM-009/CNS-006), 승인 대기 기업 차단·연락처 마스킹(REQ-JOB-007/NFR-003), localStorage 토큰 전용·375px 폭·관리자 메뉴(REQ-PLT-001/007, IAM-008). 재검증: [보고서 §6](qa/comprehensive-test-report-2026-11-09.md).

로컬 백엔드: 기본 `PORT=5000`. macOS AirPlay가 5000을 쓰면 `PORT=5050 npm start` 후  
`localStorage.setItem('jjobb_api_base','http://localhost:5050/api')`.

## 에이전트 갱신 규칙

- 구현 완료 시 해당 행 %와 메모만 수정하고 날짜를 올린다.
- 범위 변경은 Architect만 `00`/`01`과 함께 수정한다.
- Progress Monitor는 매주 %의 합이 git 실제 진척과 맞는지 검사한다.

## Ops note (2026-09-16)

- v2 AWS: [docs/deploy-aws.md](deploy-aws.md) + **`./scripts/aws-up.sh`** + **`./scripts/init-env.sh`** (`.env` JWT/DB 부트스트랩, REQ-NFR-010). `AWS-DEPLOYMENT.md`/`deploy-aws.sh`는 v1 지향.
- **해소: health 200 + login 404** — `nginx.conf` 변수 `proxy_pass …/api/` 가 URI를 `/api/`로 잘라 Express `NOT_FOUND`. 수정: host-only `proxy_pass http://$api_upstream`. `nginx.conf`는 이미지 bake-in + **bind-mount** (restart만으로도 반영).
- **해소: health 200 + login 401** — `seed.sql`/`test-accounts.sql` 구 bcrypt 해시(`rZ0HwKnI…`)가 `password123`과 불일치. 수정 해시 + `load-test-accounts.sh`가 backend bcrypt로 재해시 후 `./scripts/verify-login.sh`로 curl 검증.
- **DX 계정:** `seed.sql` ≠ `@jjob.com`. `aws-up` 비-prod 기본으로 `load-test-accounts.sh`. prod: `--no-test-accounts` / `DEPLOY_ENV=production`.
- **해소: load-test-accounts FK** — `test-accounts.sql`이 DX `users` DELETE 시 `audit_logs.actor_id` 등 non-CASCADE FK로 실패. email **UPSERT**로 전환(idempotent·FK-safe).
- `js/api.js`: 공인 IP/:8090 → `/api` (localhost 오버라이드만). 로그인 UI: 네트워크 vs 401 vs 404 구분.
- **`nginx=000` + `backend:5000=200`:** 호스트 frontend publish 실패(보통 :80 점유 → Created/PORTS empty). **기본 `FRONTEND_PORT=8090`**(SG 8090). §11.2b/§11.2c.
- **aws-up 폴링:** curl 실패 시 `nginx=000000` 오표기 수정; 상태 변경/~30초만 출력; backend healthcheck의 `GET /api/health 200` 반복은 정상(deploy-aws §8).
- 502 / `dependency backend failed to start` 완화: staged `aws-up` 기동, `./database` 마운트, `scripts/healthcheck.js`, backend `start_period: 180s`, migrate idempotent(initdb 010)·DB connect retry.
- Compose postgres: `POSTGRES_*` ← `.env`의 `DB_*`, healthcheck `start_period: 90s`, `shm_size: 256mb`.
- `error .env incomplete: set JWT_SECRET` → §11.0 / `init-env.sh` (예제 플레이스홀더 교체).
- `dependency backend failed to start` → [deploy-aws.md §11.2](deploy-aws.md).
- **init abort / migrate 013:** `majors` partial unique vs `ON CONFLICT (name)` → schema mid-abort → no `announcements`. Fixed INSERT + 013/014 guards. Recovery: `docker compose down -v && ./scripts/aws-up.sh`.

## Persona E2E 캠페인 (2026-09-15)

- 전 페르소나 API 캠페인: `backend/tests/persona-e2e-campaign.test.js`
- 정책 회귀: `backend/tests/policy-decisions.test.js`
- 보고서: [docs/qa/persona-e2e-report.md](qa/persona-e2e-report.md) — **§5 Q1–Q7 해결됨**
- 마이그레이션 **019** (`company_approval` + 전주공고 일괄 바인딩 되돌림). **018**은 DX만
- Puppeteer UI는 Chrome 미설치로 스킵

## 정책 결정 구현 (2026-09-15)

| 항목 | 결정 | 구현 |
|------|------|------|
| 기업 승인 권한 | system_admin 설정 가능 | 메뉴 `company_approval`, `GET/PUT /api/roles`, `admin-permissions.html` |
| 졸업생 학교 | 고등학교 필수 | register API+UI |
| 재학생 졸업년도 | 예정 필수 | register API+UI |
| 비밀번호 | 최소 8자 | auth register/change-password |
| 레거시 null school | 전주공고 자동 바인딩 **금지** | 018 개정 + 019 |
| null-school 공고 | 기업 전역 공고로 **로그인 사용자 노출** (2026-11-30) | `jobAccess` |
| v1 `admin` 표기 | 시스템 관리자 | `js/role-labels.js` + badges |

```
Handoff: backend+api+frontend+qa → architect
REQ: REQ-IAM-004/006/008, REQ-JOB-007, REQ-PLT-002
Need: optional OpenAPI yaml sync; Chrome Puppeteer
Done: Q1–Q7 code+docs+tests, push
```

## Company approval 완료 기록 (2026-09-15)

- REQ-JOB-007 / REQ-IAM-009 / REQ-PLT-002: `company_profiles.approval_status` (`pending`/`approved`/`rejected`)
- 가입 기본 `pending`; 기존 행 마이그레이션 `017`에서 `approved` 백필
- 승인자: `company_approval` 권한(기본 `school_admin` / `system_admin`). 타교 403. 시스템 관리자가 역할별 설정 가능
- 제품 규칙: pending/rejected 로그인·프로필 OK, **공고 CRUD 403 `COMPANY_NOT_APPROVED`**
- API: `GET /users/companies`, `PATCH /users/:id/company-approval`, jobs 가드
- UI: company-profile/dashboard 배너, job-create 폼 비활성, `admin-users` 기업 승인 탭
- QA: `company-approval.test.js` + signup 갱신 → 전체 **73/73**
- 브라우저: register 화면 로드·기업 유형 UI 확인; 로그인 폼 자동 입력은 자격증명 정책으로 차단 → **API UAT로 동일 흐름 검증** (pending 403 → 승인 200 → POST job 201 @5050)

```
Handoff: backend+api+frontend+qa → architect
REQ: REQ-JOB-007, REQ-IAM-009, REQ-PLT-002
Need: optional Playwright persona for approval UI; OpenAPI yaml sync
Done: schema 017, approval APIs, UI gates/admin tab, 73/73 tests, API browser-path UAT
```

## Company signup 완료 기록 (2026-09-15)

- REQ-IAM-006 / REQ-JOB-001 / REQ-PLT-002: 기업 공개 가입 → `user_roles(company)` + `company_profiles` + `school_id` 바인딩
- 공개 register에서 `admin`/`school_admin`/`system_admin` 거절
- 프론트: `register.html` 기업 필드, `js/company-profile.js`, job-create/edit/applicant 내비
- QA: `backend/tests/company-signup.test.js` (승인 게이트와 정렬)
- 브라우저: 기업 가입 → company-profile → (승인 후) job-create

## Sprint 7 완료 기록 (QA · NFR-010 · browser UAT)

- Persona smoke 확장: associated / job scrap / COM tags+scrap / trip report
- Puppeteer: login → jobs「관심」·community scrap·industry-visit report UI ([docs/qa/sprint7-browser-uat.md](qa/sprint7-browser-uat.md))
- REQ-NFR-010: `docker-compose.yml` `JWT_SECRET=${JWT_SECRET:?…}` + 루트 `.env.example`
- 워크넷·알림톡 **실연동 안 함**

## Sprint 6 완료 기록 (REQ-REC-002, REQ-COM-002, scrap UI, REQ-TRP-003 사후보고)

- 마이그레이션 `database/migrations/016_v2_sprint6_associated_com_trip.sql`
- API: associated, job scrap, posts tags/`file_ids`, field-trip report, worknet stub
- 프론트: community/dashboard scrap, jobs「관심」, industry-visit 사후 보고
- QA: [docs/qa/sprint6-verification.md](qa/sprint6-verification.md) → **59/59** @ `28bc73c`
- 브라우저 DoD는 Sprint 7에서 보완

## Sprint 5 완료 기록 (요약)

COM scrap/report/blind/categories/popular, company-profile B-LS, persona smoke. 상세는 이전 STATUS/커밋 `6a0c418`.

## Sprint 4 완료 기록 (요약)

networking 가드, recommendations P0, field_trips P0. 상세: [docs/qa/sprint4-verification.md](qa/sprint4-verification.md).

## Sprint 3 완료 기록 (요약)

posts/announcements/certificates/education-programs school 가드, files 동일교 프라이버시, admin-board/profile API.

## Frontend visual pass (2026-09-15)

- Tone: 로고 정렬 네이비·리프그린, 보라 그라데이션 제거 (`css/style.css` 토큰)
- Assets: `images/main-banner.jpg` (랜딩·대시보드 hero), `images/empty-state-career.png`
- Logo: `images/logo.svg` (헤더 워드마크·다크 헤더용), `images/logo-color.svg` (라이트용), `images/logo-mark.svg` (마크) — JJOBB 워드마크 자간 타이트화
- Nav label: `JOB밴드` → `JJOBB 밴드` (헤더/사이드바/도움말 등)
- Surfaces: `index.html` 풀블리드 메인 배너, `dashboard.html` welcome 배너 톤, 주요 페이지 헤더 로고 SVG 교체
- REQ: PLT/UI 공통 크롬 (IA §3). RBAC·API·JWT-only 미변경

## UI/CSS QA fix (2026-09-15)

- 기업 프로필: 누락 CSS(`auth.css`/`dashboard.css`) 연결 — 미스타일 폼 수정
- 공유 `.status-banner*`, `.content-header`, `.admin-tabs`, `.btn:disabled`, job-form disabled 톤
- `admin-users` 탭 블루 인라인 → 네이비/리프그린 토큰 클래스
- 상세: [docs/qa/ui-css-review.md](qa/ui-css-review.md)

## Mobile nav (2026-09-15)

- ≤768px 햄버거 + 드로어 (`js/nav.js`); 헤더/사이드바 공유 크롬 페이지
- 브라우저 375px: index / dashboard / community / login 열기·닫기·Esc 확인
- 상세: [docs/qa/mobile-nav.md](qa/mobile-nav.md)

```
Handoff: frontend → qa
REQ: PLT/UI chrome (mobile nav)
Need: optional staff-session check on admin sidebar-only pages
Done: hamburger drawer, sidebar embed, a11y Esc/backdrop, docs
```

## Phase 0 / Wave 1 / Sprint 1–2 verification

이전 검증 절은 `docs/qa/*-verification.md` 참고.
