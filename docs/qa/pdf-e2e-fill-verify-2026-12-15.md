# 웹 입력 → 저장 → PDF 채움 E2E 검증 — 2026-12-15

**VERDICT: GO**

## 시나리오

웹 화면과 동일한 필드·저장 API로 값을 넣은 뒤 PDF를 내려받아, 고유 마커 `E2E검수1515`가 양식에 채워졌는지 확인.

| 흐름 | 결과 |
|------|------|
| 취업상담카드 저장(PUT card) → PDF | Pass |
| 저장 후 본문 없이 재출력(DB `card_payload`) | Pass |
| 상담대장 행 추가 → 연도 PDF | Pass (좁은 칸 줄바꿈 있어도 내용 포함) |
| 방문조사카드 **중첩 웹 payload** → 제출 → 승인 → PDF | Pass |

자동: `teacher-forms-2026-12-11.test.js` **23/23**.

## 수정한 버그 (이번 검증에서 발견)

웹 `visit-card.html`은 `company.name` 등 **중첩** 키로 저장하는데, PDF/제출 가드는 `company_name` **평탄** 키만 보고 있어 웹 입력값이 PDF에 비는 문제가 있었음.

- 추가: `backend/modules/documents/visit-payload.js` 정규화
- 라우트·PDF 렌더에서 적용
- 상담카드「저장」도 `card_payload`를 PUT 하도록 보강

## 산출물 (직접 열람)

폴더: `docs/qa/pdf-e2e-filled-2026-12-15/`

- `01-취업상담카드.pdf` / `01b-저장후재출력.pdf`
- `02-상담대장.pdf`
- `03-기업체방문조사카드.pdf`
- `ref-*.pdf` 원본 양식
- `E2E-검증결과.json`
