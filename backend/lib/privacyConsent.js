'use strict';

/** 고졸자 후속관리(필수) + 청년고용올케어(선택) 동의 항목 검증·정규화 */

const CONSENT_VERSION = 'kosaf-2026-v2';

function asBool(v) {
  return v === true || v === 'true' || v === 1 || v === '1';
}

function normalizeConsentItems(raw) {
  const items = raw && typeof raw === 'object' ? raw : {};
  const followup = {
    personal: asBool(items.personal),
    unique_id: asBool(items.unique_id),
    disadvantage: asBool(items.disadvantage),
  };
  const acIn = items.allcare && typeof items.allcare === 'object' ? items.allcare : {};
  const optIn = asBool(acIn.opt_in) || asBool(items.allcare_opt_in);
  const allcare = {
    opt_in: optIn,
    personal: asBool(acIn.personal),
    unique_id: asBool(acIn.unique_id),
    third_party: asBool(acIn.third_party),
    disadvantage: asBool(acIn.disadvantage),
  };
  return {
    ...followup,
    followup_confirmed: asBool(items.followup_confirmed) || (followup.personal && followup.unique_id && followup.disadvantage),
    allcare,
  };
}

function validateGraduateConsent(privacy_consent, privacy_consent_items) {
  if (!privacy_consent) {
    return { ok: false, message: '고졸자 후속관리 개인정보 동의는 필수입니다' };
  }
  const items = normalizeConsentItems(privacy_consent_items);
  if (!items.personal || !items.unique_id || !items.disadvantage) {
    return { ok: false, message: '고졸자 후속관리 동의서의 필수 항목에 모두 동의해 주세요' };
  }
  if (!items.followup_confirmed) {
    return { ok: false, message: '고졸자 후속관리 동의서 전문을 확인한 뒤 동의해 주세요' };
  }
  if (items.allcare.opt_in) {
    const a = items.allcare;
    if (!a.personal || !a.unique_id || !a.third_party || !a.disadvantage) {
      return { ok: false, message: '올케어 서비스에 동의하려면 선택 동의 항목을 모두 체크해 주세요' };
    }
  } else {
    items.allcare = {
      opt_in: false,
      personal: false,
      unique_id: false,
      third_party: false,
      disadvantage: false,
    };
  }
  return { ok: true, items, version: CONSENT_VERSION };
}

module.exports = {
  CONSENT_VERSION,
  normalizeConsentItems,
  validateGraduateConsent,
};
