# Teacher workflow audit — 2026-12-15

**VERDICT: GO-with-notes**  
**Role:** QA (audit only — no code fixes)  
**Env:** API `http://127.0.0.1:5050` · UI proxy `http://127.0.0.1:8098` (`jjobb_api_base=http://127.0.0.1:8098/api`)  
**Accounts:** `teacher@` / `student@` / `graduate@` / `company@` / `admin@jjob.com` · DX password `password123`  
**Tenancy B:** `qa.teacher.b@jjob.test` (school_id **8**, 군산기계공업고) vs teacher A school_id **1**  
**Marker:** `TWF1515`  
**Mobile:** not required this round  
**Artifacts:** `tmp-qa/teacher-workflow-audit-2026-12-15/` (PDFs, extracted text, `results.json`)

REQ map: REQ-CNS-004/006/007/008/010, REQ-DOC-001, REQ-JOB-008, REQ-IAM-008/009, REQ-PLT-002/003

---

## Summary

| Case | Result | One-line |
|------|--------|----------|
| **T1** 일지 → 취업상담카드 → PDF | **Pass** | Marker fields + 4 photos in PDF; saved `card_payload` re-PDF OK |
| **T2** 상담대장 PDF 2026 | **Pass** | 10 rows/page, mode column, marker present |
| **T3** 방문조사카드 nested → 승인 → PDF | **Pass** | Unapproved 403 `VISIT_CARD_NOT_APPROVED`; vertical headers + filled fields |
| **T5** 학교·권한 (before T4) | **Pass** | Cross-school 403; teacher cannot approve; school_admin can |
| **T4** 학생/졸업생 상담일지 노출 | **Warn** | Sidebar shows 상담일지; read-own OK; create blocked — vs strict teacher-only menu intent |

---

## T1 — 상담일지 → 취업상담카드 → PDF — **Pass**

| Step | Result | Evidence |
|------|--------|----------|
| Create journal + card (`counsel_mode` online) | Pass | `POST /api/counseling-journals` **201**, `journal_id=260` |
| Photos ≤4 | Pass | Upload 4 PNG → `PUT …/photos` **200** `file_ids=[358..361]` |
| Update mode offline→online + card fields | Pass | `PUT` **200** / **200**, `counsel_mode=online` |
| PDF with body (`?download=1`) | Pass | **200** `%PDF`, size 38733, **4** `/Subtype /Image`; text has `상담_TWF1515`, `010-1515-1515`, `전공_TWF1515`, `희망_TWF1515`, summary marker |
| PDF without resending card body | Pass | `POST …/pdf` body `{kind:employment_card}` only → **200** `%PDF` same markers from saved `card_payload` |

Files: `T1-employment-card.pdf`, `T1-employment-card-saved.pdf`

---

## T2 — 상담대장 — **Pass**

| Step | Result | Evidence |
|------|--------|----------|
| Generate from journals | Pass | `POST /counseling-ledger/generate` **200** `{created:1, updated:8, skipped:0}` |
| Manual row with marker | Pass | `POST /counseling-ledger` **201** `student_name=대장_TWF1515`, `note=수동행 TWF1515` |
| PDF year 2026 | Pass | `GET/POST …/pdf?year=2026&download=1` **200** `%PDF` size 21884 |
| 10 rows/page | Pass | Page1 row nums **1–10**, page2 **11–12** (12 data rows → 2 pages; `ROWS_PER_PAGE=10` in `ledger.js`) |
| Mode column | Pass | Header `방식 (온/오프)`; body shows 온라인/오프라인 |
| Marker (whitespace-tolerant) | Pass | `TWF1515` / `전공_TWF1515` / `수동행 TWF1515` in extracted text |

File: `T2-ledger-2026.pdf`

---

## T3 — 기업방문조사카드 — **Pass**

| Step | Result | Evidence |
|------|--------|----------|
| Teacher create nested web payload | Pass | `POST /visit-cards` **201** `card_id=30`, payload `company.name=방문업체_TWF1515` etc. |
| Company create nested (smoke) | Pass | `company@` `POST` **201** `card_id=31` `source=company` |
| Draft PDF | Pass (preview) | Draft `POST …/pdf` **200** (watermark preview allowed per API) |
| Submit → unapproved PDF | Pass | After submit **200**, PDF **403** `code: VISIT_CARD_NOT_APPROVED` |
| Approve + PDF | Pass | school_admin approve **200** → teacher PDF **200** `%PDF` 23525 |
| Vertical section headers | Pass | Text extract: 업체현황 / 구인사항 / 근로조건 / 전형사항 / 기타사항 (stacked glyphs) |
| Filled fields | Pass | `방문업체_TWF1515`, `주소_TWF1515`, `업종_TWF1515`, `방문자_TWF1515` present |

File: `T3-visit-card.pdf`

---

## T5 — 학교·권한 범위 — **Pass** (run before T4)

| Step | Result | Evidence |
|------|--------|----------|
| Teacher B cannot read A journal | Pass | school 8 → `GET /counseling-journals/260` **403** `FORBIDDEN` |
| Teacher B ledger isolation | Pass | Own list **200** `total=0` (no A marker leak); `?school_id=1` **403** |
| Teacher B cannot read A visit card | Pass | `GET /visit-cards/30` **403** |
| Teacher cannot approve visit | Pass | `PATCH …/review` as teacher **403** |
| school_admin can approve | Pass | `qa.pe2e.sadmin.…@jjob.test` school 1 → **200** `status=approved` |
| system_admin can approve | Pass (capability) | `admin@jjob.com` has `company_approval` write; school_admin path used for live approve |

---

## T4 — 학생/졸업생 상담일지 노출 — **Warn**

### Browser (@8098)

| Check | student@ | graduate@ |
|-------|----------|-----------|
| Sidebar「상담일지」 | **Visible** (`#journalMenu` `display:flex`) | **Visible** |
| Open `counseling-journal.html` | **200** — subtitle「나의 상담 내용을 확인합니다.」 | Same |
| 「+ 상담일지 작성」 button | `display:none` | `display:none` |
| Write modal `#journalModal` | `display:none` | `display:none` |
| Own journals listed | 4 DEMO rows (김재학) | Includes `일지_TWF1515` + DEMO |
| 취업상담카드 links | Shown for own rows | Shown for own rows |

### API

| Check | student@ | graduate@ |
|-------|----------|-----------|
| `GET /counseling-journals` | **200** — own only (4) | **200** — own only (2) |
| `POST` create journal | **403** `Access denied` | **403** |
| `GET` other’s journal (260) | **403** | **200** (260 is own `student_id=67`) |
| `GET` own journal | **200** (id 7) | **200** |

### Actual vs teacher-only intent

- **Write:** teacher/admin only — matches teacher-only intent (API + UI create button hidden).
- **Read:** student/graduate **read-own** — matches `auth.js` comment (“본인 일지 열람 가능 → 표시 유지”) and REQ-CNS-006 note (학생 공개/본인 열람).
- **Warn:** If product intent were **menu teacher-only** (no sidebar entry for student/graduate), current UI **intentionally exposes** 상담일지. Same non-blocking note as persona UI W2.

---

## VERDICT: **GO-with-notes**

Teacher P0 paths (T1–T3 + T5 tenancy/approval) all **Pass** with live API + PDF text evidence.  
Only open note: **T4** student/graduate journal **menu exposure** (read-own by design; confirm with Architect if teacher-only menu is desired).

Gates unchanged: Worknet / Alimtalk **`NOT_CONFIGURED`**.

---

## Punch list (do not implement in this QA session)

### Architect / PM
1. Confirm product intent for student/graduate「상담일지」sidebar: **keep read-own** vs **hide menu (teacher-only)**.
2. If hide: update REQ-CNS-006 / IA (`docs/05`) and hand to Frontend.

### Frontend
1. (If Architect chooses teacher-only menu) Hide `#journalMenu` for student/graduate; keep deep-link/API read-own if still required.
2. Optional: student/graduate「취업상담카드」link — confirm read-only UX (no write affordances).

### Backend
1. No blocking defects found this round for T1–T3/T5.
2. Optional hardening: document draft visit PDF preview vs submitted 403 in client copy (behavior already correct).

```
Handoff: qa → architect (optional) / frontend (optional)
REQ: REQ-CNS-004/006/007/008/010, REQ-DOC-001, REQ-JOB-008, REQ-IAM-009
Need: confirm T4 menu intent (read-own vs teacher-only)
Done: teacher workflow audit 2026-12-15 — GO-with-notes; no code changes
```
