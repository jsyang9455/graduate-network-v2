# QA — 캐시/스테일 UI 수정 검증 (2026-12-15)

**이슈:** 페이지 바뀔 때(또는 배포 후) 기본 디자인·글자가 이전 데이터로 남음 (stale CSS/JS/HTML).  
**REQ 매핑:** REQ-PLT-007 (반응형·브라우저), REQ-PLT-001 (JWT-only localStorage), 운영 NFR(배포 후 정적 자산 최신성).  
**환경:** `python3 -m http.server 8099` (정적), API `http://127.0.0.1:5050`. 로컬에 `docker`/`nginx` 바이너리 없음.  
**계정:** `graduate@jjob.com` / `password123` (DX 시드). API base: `jjobb_api_base=http://127.0.0.1:5050/api`.

## 변경 요약 (검증 대상)

| # | 변경 | 기대 |
|---|------|------|
| 1 | `nginx.conf` | `/`·`*.html`·js/css/svg/fonts `no-store`, etag off; raster images `max-age=3600` (immutable 1y 제거); location별 보안 헤더 |
| 2 | 전 `*.html` | css/js/svg `?v=20261215` + Cache-Control/Pragma meta |
| 3 | `js/auth.js` | `pageshow` + `event.persisted` → `location.reload()` |
| 4 | `js/school-brand.js` | `DEFAULT_LOGO` 버전 쿼리 |

---

## Pass / Fail

| ID | 항목 | 결과 | 근거 |
|----|------|------|------|
| A-1 | nginx.conf 정책 (정적 리뷰) | **Pass** | `location = /`, `~* \.html$`, `~* \.(js\|css\|svg\|…)$` → `Cache-Control: no-store…`, `etag off`; jpg/png/… → `max-age=3600, must-revalidate`; 보안 헤더 동봉 |
| A-2 | Live nginx 헤더 curl (`/`, html, js, css, svg) | **N/A (documented)** | 로컬 `docker`/`nginx` 미설치. python `SimpleHTTP/0.6`만 기동 → Cache-Control 헤더 미전송(예상). 운영은 compose nginx 배포 시 A-1 정책 적용 |
| A-3 | Optional `nginx -t` (docker alpine) | **N/A** | docker 없음 — 스킵 (실패 아님) |
| B-1 | Browser: index → login → dashboard | **Pass** | `graduate@jjob.com` UI 로그인 → `dashboard.html`. css/js 전부 `?v=20261215` |
| B-2 | Browser: jobs → help → back | **Pass** | jobs 테마·목록 OK → help → `history.back()` → jobs. 테마 `theme.css?v=20261215` 유지, unversioned 0 |
| B-3 | help 게스트(비로그인) | **Pass** | help에서 로그아웃 후에도 `help.html` 유지(리다이렉트 없음). 로그인/회원가입 링크 표시 |
| B-4 | `pageshow` / bfcache path in `auth.js` | **Pass** | 브라우저 fetch: `addEventListener('pageshow')` + `e.persisted` + `location.reload()` 존재 |
| C-1 | HTML: unversioned `href="css/"` / `src="js/"` | **Pass** | 전 `*.html` (35) `?v=20261215`. 미버전 css/js 링크 0. (의도: index 배너 JPG는 버전 쿼리 없음 — nginx raster 1h) |
| C-2 | Cache-Control / Pragma meta | **Pass** | 35/35 HTML에 `no-store…` + `Pragma: no-cache` |
| C-3 | SVG / DEFAULT_LOGO | **Pass** | HTML SVG refs 버전화; `DEFAULT_LOGO = 'images/logo-jjobb.svg?v=20261215'` |
| D-1 | 워크넷 미변경 | **Pass** | diff에 worknet 파일 없음. `GET /api/worknet/status` → `NOT_CONFIGURED` |
| D-2 | 알림톡 미변경 | **Pass** | diff에 alimtalk/notifications 라우트 변경 없음 |
| D-3 | localStorage 업무 키 추가 없음 | **Pass** | 로그인 후 키: `token`, `jjobb_api_base`만. 이력서·학교코드·공고 폴백 키 없음 |

---

## 재현 / 비고

- **A-2/A-3:** 운영 배포 전 AWS/compose에서 nginx 컨테이너로 `Cache-Control: no-store` 헤더 1회 curl 확인 권장 (로컬 블로커 아님).
- bfcache `persisted` 실제 reload는 자동화 환경에서 재현 제한; 코드 경로 존재로 Pass. 수동: 페이지 전환 후 뒤로가기 시 옛 DOM이면 강제 새로고침되어야 함.

---

## VERDICT

# **GO**

캐시 스테일 UI 수정은 정적 자산 버전(`?v=20261215`), HTML meta no-store, auth bfcache reload, school-brand 로고 버전, nginx.conf 정책이 요구대로 반영되었고, 브라우저 네비게이션에서 테마/스크립트 잔존이 관찰되지 않음. 워크넷·알림톡·JWT-only 불변 유지.

```
Handoff: qa → architect / frontend (deploy note)
REQ: REQ-PLT-001, REQ-PLT-007 (+ 배포 정적 캐시)
Need: (optional) compose/AWS에서 nginx 응답 헤더 live curl
Done: cache-stale verification 2026-12-15 — GO
```
