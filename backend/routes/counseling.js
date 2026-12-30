const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { auth } = require('../middleware/auth');
const { schoolScope, assertSameSchool, forbidCrossSchool } = require('../middleware/schoolScope');
const { isSystemAdmin, isStaffAdmin } = require('../lib/roles');
const { sendError } = require('../lib/httpErrors');
const notify = require('../modules/notify');

async function ensureIsCounselorColumn() {
  try {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_counselor BOOLEAN DEFAULT false`);
  } catch (err) {
    console.warn('is_counselor 컬럼 마이그레이션 경고:', err.message);
  }
}
ensureIsCounselorColumn();

const OWNER_ALLOWED_STATUSES = ['cancelled'];

function isOwner(req, session) {
  return Number(session.user_id) === Number(req.user.id);
}

function isAssignedCounselor(req, session) {
  if (session.counselor_id == null || Number(session.counselor_id) !== Number(req.user.id)) return false;
  return session.school_id == null || assertSameSchool(req, session.school_id);
}

/** REQ-CNS-006: status/notes are managed by the assigned counselor or staff admins of the session's school. */
function canManageSession(req, session) {
  if (isSystemAdmin(req.user)) return true;
  if (isAssignedCounselor(req, session)) return true;
  return isStaffAdmin(req.user) && assertSameSchool(req, session.school_id);
}

function canAccessSession(req, session) {
  if (!session) return false;
  if (isSystemAdmin(req.user)) return true;
  if (isOwner(req, session)) return true;
  if (isAssignedCounselor(req, session)) return true;
  if ((isStaffAdmin(req.user) || req.user.user_type === 'teacher') && assertSameSchool(req, session.school_id)) {
    return true;
  }
  return false;
}

const COUNSELOR_TYPES = `('teacher','admin','system_admin','school_admin')`;

/** ISO(+09:00 등)를 Date로 파싱. pg에 Date를 넘기면 timestamptz에 UTC 절대시각으로 저장됨. */
function parseSessionDate(input) {
  if (input == null || input === '') return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  const d = new Date(String(input).trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

function counselorBelongsToSchool(counselor, school) {
  if (!counselor || !school) return false;
  if (counselor.school_id != null) {
    return Number(counselor.school_id) === Number(school.id);
  }
  const counselorName = String(counselor.school_name || '').trim();
  const schoolName = String(school.name || '').trim();
  return Boolean(counselorName && schoolName && counselorName === schoolName);
}

/** Active counselor (teacher or admin with is_counselor), same school when scoped. */
async function validateCounselorForSession(res, counselorId, schoolId) {
  const counselor = await query(
    `SELECT id, school_id, school_name, name FROM users
     WHERE id = $1 AND is_active = true
       AND user_type IN ${COUNSELOR_TYPES}
       AND COALESCE(is_counselor, false) = true`,
    [counselorId]
  );
  if (!counselor.rows.length) {
    sendError(res, 404, 'NOT_FOUND', '상담교사를 찾을 수 없습니다');
    return false;
  }
  // NULL-school counselors are hidden from school users unless school_name matches.
  if (schoolId != null) {
    const school = await query('SELECT id, name FROM schools WHERE id = $1', [schoolId]);
    if (!counselorBelongsToSchool(counselor.rows[0], school.rows[0] || { id: schoolId, name: null })) {
      forbidCrossSchool(res);
      return false;
    }
  }
  return true;
}

function denySession(res, session, req) {
  if (session && session.school_id != null && !isSystemAdmin(req.user) && !assertSameSchool(req, session.school_id)
      && Number(session.user_id) !== Number(req.user.id)) {
    return forbidCrossSchool(res);
  }
  return sendError(res, 404, 'NOT_FOUND', 'Session not found');
}

async function resolveRequesterSchool(user) {
  if (user.school_id) {
    const school = await query('SELECT id, name FROM schools WHERE id = $1', [user.school_id]);
    return school.rows[0] || { id: user.school_id, name: user.school_name || null };
  }
  const schoolName = String(user.school_name || '').trim();
  if (!schoolName) return null;
  const school = await query(
    'SELECT id, name FROM schools WHERE name = $1 ORDER BY id LIMIT 1',
    [schoolName]
  );
  return school.rows[0] || null;
}

router.get('/teachers', auth, schoolScope, async (req, res) => {
  try {
    const colCheck = await query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'users' AND column_name = 'school_name'`
    );
    const hasSchoolName = colCheck.rows.length > 0;
    const params = [];
    let sql = `
      SELECT u.id, u.name, u.email, u.school_id, u.user_type,
             COALESCE(s.name, ${hasSchoolName ? 'u.school_name' : 'null'}) AS school_name
      FROM users u
      LEFT JOIN schools s ON s.id = u.school_id
      WHERE u.is_active = true
        AND COALESCE(u.is_counselor, false) = true
        AND u.user_type IN ${COUNSELOR_TYPES}
    `;
    if (!isSystemAdmin(req.user)) {
      if (req.user.user_type === 'company') {
        return res.json({ teachers: [] });
      }
      const school = await resolveRequesterSchool(req.user);
      if (!school) {
        return res.json({ teachers: [] });
      }
      params.push(school.id);
      // Same-school counselors. Legacy rows may have school_name only.
      if (hasSchoolName && school.name) {
        params.push(school.name);
        sql += ` AND (u.school_id = $1 OR (u.school_id IS NULL AND u.school_name = $2))`;
      } else {
        sql += ` AND u.school_id = $1`;
      }
    }
    sql += ' ORDER BY u.name';
    const result = await query(sql, params);
    res.json({ teachers: result.rows });
  } catch (error) {
    console.error('Get teachers error:', error);
    res.status(500).json({ error: 'Failed to get teachers' });
  }
});

router.get('/available-slots', auth, schoolScope, async (req, res) => {
  try {
    const { date } = req.query;

    if (!date) {
      return res.status(400).json({ error: 'Date is required' });
    }

    const counselorParams = [];
    let counselorSql = `SELECT id, name FROM users
      WHERE is_active = true AND COALESCE(is_counselor, false) = true
        AND user_type IN ${COUNSELOR_TYPES}`;
    if (!isSystemAdmin(req.user)) {
      if (req.user.user_type === 'company') {
        return res.json({ date, counselors: [], slots: [], bookedSessions: [] });
      }
      const school = await resolveRequesterSchool(req.user);
      if (!school) {
        return res.json({ date, counselors: [], slots: [], bookedSessions: [] });
      }
      counselorParams.push(school.id);
      if (school.name) {
        counselorParams.push(school.name);
        counselorSql += ` AND (school_id = $1 OR (school_id IS NULL AND school_name = $2))`;
      } else {
        counselorSql += ` AND school_id = $1`;
      }
    }
    const counselors = await query(counselorSql, counselorParams);

    const bookedSessions = await query(
      `SELECT counselor_id, session_date, duration_minutes
       FROM counseling_sessions
       WHERE DATE(session_date) = $1 AND status = 'scheduled'
         ${(!isSystemAdmin(req.user) && req.user.school_id) ? 'AND (school_id = $2 OR school_id IS NULL)' : ''}`,
      (!isSystemAdmin(req.user) && req.user.school_id) ? [date, req.user.school_id] : [date]
    );

    const slots = [];
    for (let hour = 9; hour <= 17; hour++) {
      slots.push({
        time: `${hour.toString().padStart(2, '0')}:00`,
        available: true,
      });
    }

    res.json({
      date,
      counselors: counselors.rows,
      slots,
      bookedSessions: bookedSessions.rows,
    });
  } catch (error) {
    console.error('Get slots error:', error);
    res.status(500).json({ error: 'Failed to get available slots' });
  }
});

router.get('/', auth, schoolScope, async (req, res) => {
  try {
    const colCheck = await query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'counseling_sessions' AND column_name = 'counselor_id'`
    );
    const hasCounselorId = colCheck.rows.length > 0;

    const params = [];
    let where;
    if (isSystemAdmin(req.user)) {
      where = '1=1';
    } else if (isStaffAdmin(req.user) && req.user.school_id) {
      params.push(req.user.school_id);
      where = 'cs.school_id = $1';
    } else if (hasCounselorId) {
      params.push(req.user.id);
      where = '(cs.user_id = $1 OR cs.counselor_id = $1)';
      if (req.user.school_id) {
        params.push(req.user.school_id);
        where += ` AND (cs.school_id = $${params.length} OR cs.school_id IS NULL)`;
      }
    } else {
      params.push(req.user.id);
      where = 'cs.user_id = $1';
    }

    const counselorJoin = hasCounselorId
      ? 'LEFT JOIN users u2 ON cs.counselor_id = u2.id'
      : '';
    const counselorSel = hasCounselorId ? 'u2.name as counselor_name' : 'null as counselor_name';

    const result = await query(
      `SELECT cs.*,
              u1.name as user_name, u1.email as user_email,
              ${counselorSel}
       FROM counseling_sessions cs
       JOIN users u1 ON cs.user_id = u1.id
       ${counselorJoin}
       WHERE ${where}
       ORDER BY cs.session_date DESC`,
      params
    );

    res.json({ sessions: result.rows });
  } catch (error) {
    console.error('Get sessions error:', error);
    res.status(500).json({ error: 'Failed to get sessions' });
  }
});

router.post('/', auth, async (req, res) => {
  try {
    const {
      session_type,
      session_date,
      duration_minutes = 60,
      topic,
      counselor_id,
    } = req.body;

    if (!session_date) {
      return res.status(400).json({ error: 'Session date is required' });
    }
    const parsedSessionDate = parseSessionDate(session_date);
    if (!parsedSessionDate) {
      return sendError(res, 400, 'VALIDATION', '상담 일시 형식이 올바르지 않습니다');
    }

    if (counselor_id) {
      const counselor = await query(
        `SELECT id, school_id, school_name, name FROM users
         WHERE id = $1 AND is_active = true
           AND user_type IN ${COUNSELOR_TYPES}
           AND COALESCE(is_counselor, false) = true`,
        [counselor_id]
      );
      if (!counselor.rows.length) {
        return sendError(res, 404, 'NOT_FOUND', '상담교사를 찾을 수 없습니다');
      }
      if (!isSystemAdmin(req.user)) {
        const school = await resolveRequesterSchool(req.user);
        if (req.user.user_type === 'company' || !counselorBelongsToSchool(counselor.rows[0], school)) {
          return forbidCrossSchool(res);
        }
      }
    }

    const colCheck = await query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'counseling_sessions' AND column_name = 'counselor_id'`
    );
    const hasCounselorId = colCheck.rows.length > 0;

    const statusCheck = await query(
      `SELECT pg_get_constraintdef(c.oid) as def
       FROM pg_constraint c
       JOIN pg_class t ON c.conrelid = t.oid
       WHERE t.relname = 'counseling_sessions' AND c.contype = 'c'
         AND c.conname LIKE '%status%'`
    );
    const allowsPending = !statusCheck.rows.length
      || statusCheck.rows.some((r) => r.def && r.def.includes('pending'));
    const insertStatus = allowsPending ? 'pending' : 'scheduled';
    const schoolId = req.user.school_id || null;

    let result;
    if (hasCounselorId) {
      result = await query(
        `INSERT INTO counseling_sessions
         (user_id, counselor_id, session_type, session_date, duration_minutes, topic, status, school_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [req.user.id, counselor_id || null, session_type, parsedSessionDate, duration_minutes, topic, insertStatus, schoolId]
      );
    } else {
      result = await query(
        `INSERT INTO counseling_sessions
         (user_id, session_type, session_date, duration_minutes, topic, status, school_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [req.user.id, session_type, parsedSessionDate, duration_minutes, topic, insertStatus, schoolId]
      );
    }

    const session = result.rows[0];
    if (session.counselor_id) {
      await notify.emit('CNS_RESERVATION', {
        userId: session.counselor_id,
        type: 'counseling',
        title: '새 상담 예약이 있습니다',
        message: `${req.user.name || '학생'}님이 상담을 신청했습니다.`,
        link: '/counseling.html',
        schoolId,
        payload: { session_id: session.id },
      });
    }

    res.status(201).json({
      message: 'Counseling session booked successfully',
      session,
    });
  } catch (error) {
    console.error('Book session error:', error);
    res.status(500).json({ error: 'Failed to book session' });
  }
});

router.put('/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      counselor_id,
      session_date,
      duration_minutes,
      status,
      notes,
    } = req.body;

    const sessionCheck = await query(
      'SELECT * FROM counseling_sessions WHERE id = $1',
      [id]
    );

    if (sessionCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const session = sessionCheck.rows[0];
    if (!canAccessSession(req, session)) {
      return denySession(res, session, req);
    }

    const manager = canManageSession(req, session);
    if (!manager && !isOwner(req, session)) {
      return sendError(res, 403, 'FORBIDDEN', '담당 상담교사 또는 학교 관리자만 수정할 수 있습니다');
    }
    if (!manager) {
      if (status != null && !OWNER_ALLOWED_STATUSES.includes(status)) {
        return sendError(res, 403, 'FORBIDDEN', '신청자는 상담을 취소만 할 수 있습니다');
      }
      if (notes != null) {
        return sendError(res, 403, 'FORBIDDEN', '상담 메모는 담당 상담교사만 작성할 수 있습니다');
      }
    }

    if (counselor_id != null && Number(counselor_id) !== Number(session.counselor_id)) {
      const schoolId = session.school_id != null ? session.school_id : (req.user.school_id || null);
      if (!(await validateCounselorForSession(res, counselor_id, schoolId))) return;
    }

    let parsedSessionDate = null;
    if (session_date != null && session_date !== '') {
      parsedSessionDate = parseSessionDate(session_date);
      if (!parsedSessionDate) {
        return sendError(res, 400, 'VALIDATION', '상담 일시 형식이 올바르지 않습니다');
      }
    }

    const result = await query(
      `UPDATE counseling_sessions
       SET counselor_id = COALESCE($1, counselor_id),
           session_date = COALESCE($2, session_date),
           duration_minutes = COALESCE($3, duration_minutes),
           status = COALESCE($4, status),
           notes = COALESCE($5, notes),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6
       RETURNING *`,
      [counselor_id, parsedSessionDate, duration_minutes, status, notes, id]
    );

    const updated = result.rows[0];
    if (status != null && String(status) !== String(session.status) && updated.user_id) {
      const statusLabel = {
        pending: '대기중',
        approved: '승인됨',
        rejected: '거절됨',
        scheduled: '예약확정',
        completed: '완료',
        cancelled: '취소',
        'no-show': '미참석',
      }[status] || status;
      try {
        await notify.emit('CNS_STATUS', {
          userId: updated.user_id,
          type: 'counseling',
          title: '상담 신청 상태가 변경되었습니다',
          message: notes
            ? `상태가 「${statusLabel}」로 변경되었습니다. ${String(notes).slice(0, 120)}`
            : `상태가 「${statusLabel}」로 변경되었습니다.`,
          link: '/counseling.html',
          schoolId: updated.school_id || req.user.school_id || null,
          payload: { session_id: updated.id, status, notes: notes || null },
        });
      } catch (notifyErr) {
        console.warn('CNS_STATUS notify failed:', notifyErr.message);
      }
    }

    res.json({
      message: 'Session updated successfully',
      session: updated,
    });
  } catch (error) {
    console.error('Update session error:', error);
    res.status(500).json({ error: 'Failed to update session' });
  }
});

router.delete('/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;

    const sessionCheck = await query(
      'SELECT * FROM counseling_sessions WHERE id = $1',
      [id]
    );

    if (sessionCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const session = sessionCheck.rows[0];
    if (Number(session.user_id) !== Number(req.user.id) && !isSystemAdmin(req.user)
        && !(isStaffAdmin(req.user) && assertSameSchool(req, session.school_id))) {
      if (session.school_id != null && !assertSameSchool(req, session.school_id)) {
        return forbidCrossSchool(res);
      }
      return sendError(res, 403, 'FORBIDDEN', 'Not authorized');
    }

    await query(
      `UPDATE counseling_sessions
       SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id]
    );

    res.json({ message: 'Session cancelled successfully' });
  } catch (error) {
    console.error('Cancel session error:', error);
    res.status(500).json({ error: 'Failed to cancel session' });
  }
});

module.exports = router;
