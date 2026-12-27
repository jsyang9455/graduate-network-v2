'use strict';

/**
 * REQ-JOB-006: employment / application stats from live rows.
 * Employment rate = student·graduate with ≥1 accepted application / active student·graduate.
 */
const { query } = require('../config/database');
const { isSystemAdmin, isSchoolAdmin } = require('./roles');

function pct(numer, denom) {
  if (!denom) return '0%';
  return `${((Number(numer) / Number(denom)) * 100).toFixed(1)}%`;
}

async function computePublicStats() {
  const students = await query(
    `SELECT COUNT(*)::int AS n FROM users
     WHERE is_active = true AND user_type IN ('student', 'graduate')`
  );
  const seekers = await query(
    `SELECT COUNT(*)::int AS n FROM users
     WHERE is_active = true AND user_type IN ('student', 'graduate')`
  );
  const employed = await query(
    `SELECT COUNT(DISTINCT ja.user_id)::int AS n
     FROM job_applications ja
     JOIN users u ON u.id = ja.user_id
     WHERE ja.status = 'accepted'
       AND u.is_active = true
       AND u.user_type IN ('student', 'graduate')`
  );
  const members = await query(
    `SELECT COUNT(*)::int AS n FROM users WHERE is_active = true`
  );
  const labels = await query(
    `SELECT key, label FROM site_stats`
  );
  const labelMap = {};
  labels.rows.forEach((r) => { labelMap[r.key] = r.label; });

  return {
    total_students: {
      value: String(students.rows[0].n),
      label: labelMap.total_students || '등록 학생',
    },
    employment_rate: {
      value: pct(employed.rows[0].n, seekers.rows[0].n),
      label: labelMap.employment_rate || '취업률',
    },
    active_members: {
      value: String(members.rows[0].n),
      label: labelMap.active_members || '활동 회원',
    },
    computed: true,
    formula: 'accepted_student_or_graduate / active_student_or_graduate',
  };
}

function schoolFilter(user, aliasUser = 'u', aliasJob = 'j') {
  if (!user || isSystemAdmin(user)) return { sql: '', params: [] };
  const schoolId = user.school_id;
  if (!schoolId) return { sql: ' AND 1=0', params: [] };
  return {
    sql: ` AND (${aliasUser}.school_id = $1 OR ${aliasJob}.school_id = $1 OR ${aliasJob}.school_id IS NULL)`,
    params: [schoolId],
  };
}

async function computeScopedStats(user) {
  const staff = user && (
    isSystemAdmin(user) || isSchoolAdmin(user)
    || user.user_type === 'teacher' || user.role === 'teacher'
    || user.user_type === 'company'
  );

  if (user && (user.user_type === 'student' || user.user_type === 'graduate')) {
    const mine = await query(
      `SELECT status, COUNT(*)::int AS n
       FROM job_applications WHERE user_id = $1
       GROUP BY status`,
      [user.id]
    );
    const byStatus = { pending: 0, reviewed: 0, interviewed: 0, accepted: 0, rejected: 0 };
    mine.rows.forEach((r) => { byStatus[r.status] = r.n; });
    const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
    return {
      scope: 'self',
      applications_total: total,
      by_status: byStatus,
      employed: byStatus.accepted > 0,
    };
  }

  const filter = schoolFilter(user);
  const params = filter.params;
  const seekers = await query(
    `SELECT COUNT(*)::int AS n FROM users u
     WHERE u.is_active = true AND u.user_type IN ('student', 'graduate')
       ${isSystemAdmin(user) ? '' : 'AND u.school_id = $1'}`,
    isSystemAdmin(user) ? [] : [user.school_id]
  );
  const employed = await query(
    `SELECT COUNT(DISTINCT ja.user_id)::int AS n
     FROM job_applications ja
     JOIN users u ON u.id = ja.user_id
     JOIN jobs j ON j.id = ja.job_id
     WHERE ja.status = 'accepted' AND u.user_type IN ('student', 'graduate') AND u.is_active = true
       ${filter.sql}`,
    params
  );
  const apps = await query(
    `SELECT ja.status, COUNT(*)::int AS n
     FROM job_applications ja
     JOIN users u ON u.id = ja.user_id
     JOIN jobs j ON j.id = ja.job_id
     WHERE 1=1 ${filter.sql}
     GROUP BY ja.status`,
    params
  );
  const byStatus = { pending: 0, reviewed: 0, interviewed: 0, accepted: 0, rejected: 0 };
  apps.rows.forEach((r) => { byStatus[r.status] = r.n; });
  const applicationsTotal = Object.values(byStatus).reduce((a, b) => a + b, 0);

  return {
    scope: staff ? (isSystemAdmin(user) ? 'global' : 'school') : 'school',
    school_id: isSystemAdmin(user) ? null : user.school_id,
    seekers: seekers.rows[0].n,
    graduates: seekers.rows[0].n,
    employed_graduates: employed.rows[0].n,
    employed_seekers: employed.rows[0].n,
    employment_rate: pct(employed.rows[0].n, seekers.rows[0].n),
    applications_total: applicationsTotal,
    by_status: byStatus,
  };
}

module.exports = { computePublicStats, computeScopedStats, pct };
