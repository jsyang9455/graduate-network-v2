'use strict';

/** 이름·기업명에 HTML 태그 문자를 받지 않는다. 화면 이스케이프와 별개의 2차 방어 (REQ-NFR-002). */
const NAME_RULE_MESSAGE = '이름에는 < 또는 > 문자를 사용할 수 없습니다';

function hasMarkupChars(...values) {
  return values.some((v) => /[<>]/.test(String(v ?? '')));
}

module.exports = { hasMarkupChars, NAME_RULE_MESSAGE };
