# Persona UI design audit — 2026-12-15

**Role:** QA  
**Scope:** Logo / slogan / top nav / sidebar / user-menu / theme consistency across guest + 5 DX personas  
**REQ:** REQ-PLT-001 (공통 크롬·브랜딩), REQ-PLT-007 (자산 버전), REQ-PLT-008 (help 공개), REQ-IAM-* (역할 메뉴)  
**Environment:** UI+API proxy `http://127.0.0.1:8098` → static repo root + `/api` → backend `:5050`  
**Accounts:** `*@jjob.com` / `password123`  
**Method:** cursor-ide-browser navigate · snapshot · screenshot · CDP (`Runtime.evaluate`)  
**Screenshots:** [docs/qa/img/persona-ui-2026-12-15/](../img/persona-ui-2026-12-15/)

## Verdict checklist

| Check | Result | Notes |
|-------|--------|-------|
| Logo consistent (`images/logo-jjobb.svg?v=20261215`, loads) | **Pass** | All personas + guest |
| Slogan / brand text | **Pass** | Header: `전북 직업계고 졸업생 취업 네트워크` |
| Nav/menu matches role | **Pass** | Student/graduate: no 공고 등록; teacher: 상담일지·상담대장·기업방문카드; company: 공고 등록·기업 프로필·기업방문카드; admin: 관리자 메뉴 6종 |
| `help.html` without login | **Pass** | 200, 로그인/회원가입 chrome, no redirect |
| No FOUC / missing CSS | **Pass** | `theme.css?v=20261215` + styled layout on all checked pages |
| Asset `?v=20261215` on css/js | **Pass** | CDP link/script hrefs on index/dashboard/login |

## Environment notes

1. Port **8098 was not listening** at audit start. QA started a local Python static+`/api` proxy → `:5050` for this run.
2. First UI login failed with *「서버에 연결할 수 없습니다」* because `js/api.js` on `127.0.0.1` defaults to `http://localhost:5000/api` (AirPlay/5050 mismatch). **Mitigation used:** CDP `localStorage.jjobb_api_base = 'http://127.0.0.1:8098/api'` then reload — login OK. Proxy `/api` and direct `:5050` both return 200 for login.
3. Subsequent persona switches used API login + `localStorage.token` (JWT-only; no resume/school data in storage) while keeping `jjobb_api_base`.

## Guest (no login)

| Page | Logo | Top nav | User chrome | Theme / `?v=` | Issues |
|------|------|---------|-------------|---------------|--------|
| `index.html` | Pass — JJOBB wordmark `logo-jjobb.svg?v=20261215` | 홈 · 채용 정보 · JJOBB 밴드 · 진로 상담 · 도움말 | 로그인 · 회원가입 | Pass | None blocking |
| `help.html` | Pass | Same + 도움말 current | 로그인 · 회원가입 | Pass | Reachable without auth (**REQ-PLT-008**) |
| `login.html` | Pass (header + form brand) | Same | 로그인 · 회원가입 | Pass (`style`+`auth`+`theme`) | Default local API base Warn — see env note |

Screenshot: `guest-help.png`

---

## Per-persona summary table

| Persona | Logo | Top nav | Sidebar highlights (visible) | Issues |
|---------|------|---------|------------------------------|--------|
| **Guest** | Pass JJOBB `?v=20261215` | 홈 / 채용 정보 / JJOBB 밴드 / 진로 상담 / 도움말 | (no sidebar) | None |
| **Student** `김재학` | Pass | 대시보드 / 채용 정보 / JJOBB 밴드 / 진로 상담 / 도움말 | 홈·대시보드·내 프로필·채용 정보·JJOBB 밴드·진로 상담·**상담일지**·경력 관리·교육 프로그램·박람회·견학·청년취업지원. Hidden: 공고 등록·기업 프로필·admin* | **Warn:** 상담일지 visible (read/own path?); company dashboard blocks present in DOM but `ancestorHidden` |
| **Graduate** `이졸업` | Pass | Same as student | Same as student (공고 등록·admin hidden) | Same Warn as student (상담일지) |
| **Teacher** `박선생` | Pass | Same + 도움말 | + **상담일지** · **상담대장** · **기업방문카드**; 경력 관리·공고 등록·admin hidden | Spot-check `counseling-journal.html` Pass (작성 CTA + filters) |
| **Company** `JJOBB채용담당` | Pass | 대시보드 / 채용 정보 / 도움말 (밴드·상담 omitted) | 홈·대시보드·내 프로필·채용 정보·**공고 등록**·**기업 프로필**·**기업방문카드** | Spot-check `job-create.html` Pass; visit-card CTA on form |
| **Admin** `JJOBB관리자` | Pass | Full top nav | Full staff menus + **관리자 메뉴**: 회원 관리·권한 매트릭스·채용공고 관리·게시판 관리·코드 관리·공지사항 관리. Hidden: 공고 등록·기업 프로필 | Spot-check `admin-users.html` Pass (표·탭·관리자 사이드바) |

### User-menu (all logged-in personas)

- Bell (알림) present; badge when count > 0 (teacher 2, company 3, admin 8)
- Display name + **로그아웃** present
- JWT in `localStorage.token` only (+ DX `jjobb_api_base`)

### Spot-checks

| Role | Page | Result |
|------|------|--------|
| Student | `jobs.html` | Pass — logo/theme; no 공고 등록 CTA |
| Student | `career.html` | Pass — 이력서 UI. **Warn:** top nav omits 도움말 on this page |
| Teacher | `counseling-journal.html` | Pass — 상담일지 작성, 유형/온오프 필터, 사이드에 대장·방문카드 |
| Company | `job-create.html` | Pass — form + 방문조사카드 안내, role sidebar |
| Admin | `admin-users.html` | Pass — 활성 회원 표, 관리자 메뉴 섹션 |

---

## Issues detail (non-blocking)

| ID | Severity | Finding |
|----|----------|---------|
| W1 | Warn | Local DX: without `jjobb_api_base`, login targets `:5000` and fails when API is on `:5050` / same-origin proxy. Production/nginx same-origin `/api` unaffected. |
| W2 | Warn | Student/graduate sidebar shows **상담일지** (teacher write tools also exist). Confirm product intent vs teacher-only. |
| W3 | Warn | `career.html` top nav missing **도움말** vs dashboard chrome. |
| N1 | Note | Admin dashboard sidebar is long (staff + admin); admin-users uses compact admin chrome — both show JJOBB logo. |
| N2 | Note | 8098 proxy was QA-started for this audit; document if a permanent `scripts/` helper is desired. |

No Fail on logo broken, role leakage of `jobs:write` to student, help auth wall, or unstyled FOUC.

---

## Final VERDICT: **GO-with-notes**

Role menus, JJOBB wordmark + `?v=20261215`, theme, and help-as-guest all Pass. Notes are DX API base (W1) and minor nav/menu product questions (W2–W3) — not release blockers for branding/layout.

```
Handoff: qa → frontend (optional)
REQ: REQ-PLT-001, REQ-PLT-007, REQ-PLT-008
Need: (optional) clarify student 상담일지 visibility; career.html 도움말 link; document jjobb_api_base for :5050 DX
Done: persona UI design audit 2026-12-15, screenshots under docs/qa/img/persona-ui-2026-12-15/
```
