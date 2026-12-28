'use strict';

/**
 * 양식 PDF 머리글 로고 (REQ-DOC-001): 좌 푸른등대 한국장학재단 · 우 전주공업고등학교.
 * 취업상담카드와 기업체방문조사카드가 같은 파일을 쓴다.
 */
const fs = require('fs');
const path = require('path');

const PDF_LOGO_DIR = path.join(__dirname, '../../assets/pdf-logos');
const LOGO_LEFT = path.join(PDF_LOGO_DIR, 'pureun-deungdae.jpg');
const LOGO_RIGHT = path.join(PDF_LOGO_DIR, 'jeonju-technical.jpg');

/** 파일이 없으면 null — 로고 없이도 PDF 는 생성된다 */
function resolvePdfLogo(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) return filePath;
  } catch (_) { /* ignore */ }
  return null;
}

function headerLogos(opts = {}) {
  return {
    leftLogo: opts.leftLogo || resolvePdfLogo(LOGO_LEFT),
    rightLogo: opts.rightLogo || resolvePdfLogo(LOGO_RIGHT),
  };
}

module.exports = { headerLogos };
