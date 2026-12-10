'use strict';

const rbac = require('../modules/rbac');
const { isSystemAdmin } = require('./roles');
const { sendError } = require('./httpErrors');

/**
 * 메뉴 권한 미들웨어. system_admin 은 학교 업무 메뉴(counseling 등)에 DB 매트릭스가 read 뿐이어도
 * 운영/지원 목적으로 항상 통과(학교 범위는 resolveSchoolId 가 별도로 강제).
 */
function requireMenu(menu, action) {
  return async (req, res, next) => {
    if (!req.user) return sendError(res, 401, 'UNAUTHENTICATED', 'Authentication required');
    if (isSystemAdmin(req.user)) return next();
    try {
      if (await rbac.can(req.user, menu, action)) return next();
      return sendError(res, 403, 'FORBIDDEN', '소속 학교 권한이 없습니다');
    } catch (err) {
      console.error('requireMenu error:', err);
      return sendError(res, 500, 'INTERNAL', 'Authorization failed');
    }
  };
}

/**
 * 요청의 대상 school_id 결정.
 * - system_admin: source.school_id → 본인 school_id. 없으면 400.
 * - 그 외: 본인 school_id 고정. source.school_id 가 다르면 403(타교).
 * 반환 { schoolId } | { status, code, message }
 */
function resolveSchoolId(req, source = {}) {
  const asked = source.school_id != null && source.school_id !== '' ? Number(source.school_id) : null;
  if (asked != null && !Number.isInteger(asked)) {
    return { status: 400, code: 'VALIDATION', message: 'school_id invalid' };
  }
  if (isSystemAdmin(req.user)) {
    const id = asked != null ? asked : (req.user.school_id != null ? Number(req.user.school_id) : null);
    if (id == null) return { status: 400, code: 'VALIDATION', message: 'school_id required' };
    return { schoolId: id };
  }
  if (req.user.school_id == null) {
    return { status: 403, code: 'FORBIDDEN', message: '소속 학교 권한이 없습니다' };
  }
  if (asked != null && asked !== Number(req.user.school_id)) {
    return { status: 403, code: 'FORBIDDEN', message: '소속 학교 권한이 없습니다' };
  }
  return { schoolId: Number(req.user.school_id) };
}

module.exports = { requireMenu, resolveSchoolId };
