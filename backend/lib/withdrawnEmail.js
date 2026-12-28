'use strict';

/**
 * 탈퇴 계정의 이메일로 새로 가입하면, 옛 계정은 이메일을 내주고 표식이 붙은 주소로 남는다.
 * 가입 시 이메일 소유 확인을 하지 않으므로 옛 계정의 자료를 새 가입자에게 넘기지 않는다 (REQ-IAM-006).
 */
function releasedEmail(userId, email) {
  return `withdrawn-${userId}__${email}`;
}

function isReleasedEmail(userId, email) {
  return String(email || '').startsWith(`withdrawn-${userId}__`);
}

module.exports = { releasedEmail, isReleasedEmail };
