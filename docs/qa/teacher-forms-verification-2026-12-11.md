# Teacher forms verification — 2026-12-11

역할: QA / Test  
지시서: [teacher-forms-work-order-2026-12-11.md](teacher-forms-work-order-2026-12-11.md) §7–§8  
환경: `PATH=~/.local/node/bin:$PATH`, API `http://127.0.0.1:5050`, static `http://127.0.0.1:8099`  
DX 계정: `teacher@jjob.com` / `company@jjob.com` / `admin@jjob.com` (`password123`)

## Summary

| Suite | Result |
|-------|--------|
| `backend/tests/teacher-forms-2026-12-11.test.js` | **23/23 pass** (재실행 확인) |
| `cd backend && npm test` | **180/180 pass** (재실행 확인) |
| Live API @5050 (DX) | journal/photos/ledger/visit-card 시나리오 OK |
| Browser @8099 | help guest, teacher journal/card/ledger/visit-card UI OK |
| Gates | worknet `NOT_CONFIGURED`; alimtalk stub unchanged |

**VERDICT: GO**

잔여(비차단): W-D 프론트 시스템 항목 숨김이 카드 고정 섹션 UI에 미반영; PDF 시각은 종이 양식 로고 없음(규격 #DCE9F7·표 구조는 충족).

## Q-1 … Q-14

| # | Case | REQ | Result | Evidence |
|---|------|-----|--------|----------|
| Q-1 | `counsel_mode` save/PDF | CNS-008 | **Pass** | 테스트: invalid `hybrid`→400 `VALIDATION`; create/update `online`/`offline` 200. Live: journal id=193 `counsel_mode=online`. PDF trace/체크(온라인) + pypdf 텍스트「온라인/오프라인」 |
| Q-2 | photos ≤4, 5th `PHOTO_LIMIT`, cross-school file 403, PDF 4 images | CNS-007 | **Pass** | 테스트: 5장→400 `PHOTO_LIMIT`, 타교 file→403, 담당 PDF Image XObject=4. Live: photo5=`PHOTO_LIMIT`, photo4 n=4, live PDF images=4 (`tmp-qa/teacher-forms-out/live-employment-card.pdf`) |
| Q-3 | PDF `%PDF` + section titles + `#DCE9F7` fill | DOC-001 / CNS-004 | **Pass** | `%PDF` 시그니처; inflated stream에 `0.86… 0.91… 0.96… sc`; pypdf「상담 기본 정보」등. 시각: `docs/qa/img/teacher-forms-2026-12-11/gen-employment-card.png` |
| Q-4 | cross-school journal 403 | CNS-006 | **Pass** | 테스트: teacherB / 미담당 teacherA2 → photos·PDF 403 |
| Q-5 | ledger generate idempotent | CNS-010 | **Pass** | 테스트: created 11 → 재호출 skipped 11. Live: gen1 `{created:1}` → gen2 `{skipped:1}` |
| Q-6 | ledger PDF 10 rows/page + mode column | CNS-010/008 | **Pass** | 모듈: 10행=1쪽, 11행=2쪽. 열「방식(온/오프)」. 시각: `gen-ledger.png` (10행·온라인/오프라인). 타교 PDF 403 |
| Q-7 | visit card state machine + `VISIT_CARD_NOT_APPROVED` | JOB-008 | **Pass** | draft 미리보기 200(워터마크) → submit 후 PDF 403 `VISIT_CARD_NOT_APPROVED` → approve → PDF 200. 반려 사유 필수. Live card id=13 동일 |
| Q-8 | approval tenancy | JOB-007 / IAM-009 | **Pass** | 같은 학교 admin OK; 타교 403; null-school 카드 school_admin 403·system_admin OK; teacher 403 |
| Q-9 | approved edit → submitted | JOB-008 | **Pass** | 테스트+Live: approve 후 PUT → `submitted`, PDF 다시 403 |
| Q-10 | form templates system delete 409, custom in PDF | CNS-009 | **Pass** | 시스템 항목/섹션 DELETE 409; 커스텀 값 PDF 표시; soft-delete 후 과거 값 보존; 타교 403; 상한 400. PDF는 `is_active=false` 시스템 항목 제외 |
| Q-11 | `help.html` guest (browser) | PLT-008 | **Pass** | `http://127.0.0.1:8099/help.html` 200, URL 유지(로그인 리다이렉트 없음), 헤더「로그인/회원가입」, `localStorage` 빈 배열. `auth.isPublicPath`에 `help.html` 포함 |
| Q-12 | visual PDF vs form refs → `docs/qa/img/` | DOC-001 | **Pass** (visual notes) | `pdftoppm` 미설치 → `qlmanage -t`로 PNG 저장. ref vs gen: 표·연한 파랑 헤더·체크·사진칸/방식열 일치. **노트:** 원본 PDF의 기관 로고·진한 섹션 바는 생성본에 없음(구현 기본값·비차단) |
| Q-13 | localStorage JWT-only + full npm test | PLT-001 | **Pass** | 신규 teacher-forms JS/HTML에 `localStorage.setItem` 업무키 없음. 브라우저 세션 키=`token`(+개발용 `jjobb_api_base`만). `npm test` **180/180** |
| Q-14 | browser scenarios if backend reachable | all | **Pass** | Backend 5050 도달. 교사: 상담일지(방식 필터·카드 링크)·취업상담카드(온/오프·사진칸)·대장(생성·PDF)·방문카드(작성·PDF 비활성). Live API로 기업 제출→관리자 승인→PDF 완료 |

## Frontend gap (W-D) — judgment

`counseling-card.html`의 `loadCustomTemplate()`는 **비시스템·활성** 항목만 동적 행으로 추가한다. 기본 섹션 1–7(예: `place`)은 HTML 고정이라 관리자가 시스템 항목을 `is_active=false`로 숨겨도 **카드 UI에는 남을 수 있다**.  
백엔드 PDF는 템플릿 `is_active`를 존중한다(테스트 Q-10).

**판정: 비차단(known W-D limitation).** REQ-CNS-009 P0 수용은 API·PDF·관리 화면(숨김/삭제 409)으로 충족. UI 동기화는 frontend 후속 핸드오프.

## Gates

| Gate | Status |
|------|--------|
| Worknet | unchanged — `/api/worknet/status` `configured:false` / `NOT_CONFIGURED` |
| Alimtalk/SMS | unchanged — `backend/modules/notify` stub `NOT_CONFIGURED` |

## Artifacts

- Tests: `backend/tests/teacher-forms-2026-12-11.test.js`
- Live report: `tmp-qa/teacher-forms-live-report.json`
- PDFs: `tmp-qa/teacher-forms-out/{gen,live}-*.pdf`
- Images: `docs/qa/img/teacher-forms-2026-12-11/` (+ README)

## Handoff

```
Handoff: qa → architect / frontend
REQ: REQ-CNS-007/008/009/010, REQ-DOC-001, REQ-JOB-008, REQ-PLT-008
Need: (optional) counseling-card 시스템 항목 is_active=false 시 고정 필드 숨김; 종이 양식 로고 필요 여부 교사 확인(§9)
Done: Q-1~14 verification doc, STATUS 갱신, 23/23 + 180/180 재확인, live API+browser
```

No commit/push (per request).
