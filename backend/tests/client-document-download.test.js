'use strict';

/**
 * REQ-CNS-010 / REQ-JOB-008 / RSM-004 / CNS-004: 화면(js/api.js)의 문서 다운로드 계약.
 * 서버는 download=1 이 없으면 { file } JSON 을 돌려주므로, 빠지면 열리지 않는 .pdf 가 저장된다.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'api.js'), 'utf8');

function loadClient(contentType) {
  const calls = [];
  const saved = [];
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const sandbox = {
    console,
    URLSearchParams,
    localStorage: storage,
    sessionStorage: storage,
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
    document: {
      addEventListener() {},
      body: { appendChild() {} },
      createElement: () => ({ click() { saved.push(this.download); }, remove() {} }),
    },
    fetch: async (url) => {
      calls.push(url);
      return {
        ok: true,
        headers: { get: () => contentType },
        blob: async () => ({}),
      };
    },
  };
  sandbox.window = sandbox;
  sandbox.location = { hostname: 'jjobb.kr' };
  vm.createContext(sandbox);
  const client = vm.runInContext(`${SOURCE}\n;api;`, sandbox);
  return { client, calls, saved };
}

const DOCUMENTS = [
  ['상담대장', (c) => c.ledger.pdf({ year: 2026 })],
  ['기업체방문조사카드', (c) => c.visitCards.pdf(1)],
  ['이력서', (c) => c.resumes.pdf(1)],
  ['상담일지 PDF', (c) => c.counselingJournals.pdf(1)],
  ['상담일지 DOCX', (c) => c.counselingJournals.docx(1)],
];

for (const [name, run] of DOCUMENTS) {
  test(`${name}: download=1 로 파일 본문을 요청하고 저장한다`, async () => {
    const { client, calls, saved } = loadClient('application/pdf');
    await run(client);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /[?&]download=1(&|$)/);
    assert.equal(saved.length, 1);
  });

  test(`${name}: JSON 응답은 문서로 저장하지 않고 오류로 알린다`, async () => {
    const { client, saved } = loadClient('application/json; charset=utf-8');
    await assert.rejects(run(client), /파일 대신/);
    assert.equal(saved.length, 0);
  });
}
