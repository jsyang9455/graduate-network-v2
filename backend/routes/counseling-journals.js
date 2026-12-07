const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { auth, checkRole } = require('../middleware/auth');
const { schoolScope, assertSameSchool, forbidCrossSchool } = require('../middleware/schoolScope');
const { isSystemAdmin, isSchoolAdmin } = require('../lib/roles');
const { sendError } = require('../lib/httpErrors');
const path = require('path');
const { saveGeneratedFile } = require('../modules/documents/store');
const { renderCounselingPdf, renderCounselingDocx } = require('../modules/documents/counseling');
const {
  buildCardView,
  renderEmploymentCardPdf,
  renderEmploymentCardDocx,
} = require('../modules/documents/employment-card');
const notify = require('../modules/notify');
const { isValidCounselingType } = require('../lib/counselingTypes');

async function loadStudentForCard(journal) {
  if (!journal?.student_id) {
    return {
      name: journal?.student_name || null,
      phone: null,
      school_name: null,
      graduation_year: null,
      major: null,
      department_name: null,
      desired_job: null,
      privacy_consent_at: null,
    };
  }
  const r = await query(
    `SELECT u.id, u.name, u.phone, u.school_name, u.graduation_year, u.major, u.department_name,
            u.desired_job, u.privacy_consent_at, u.profile_image,
            s.name AS school_table_name
     FROM users u
     LEFT JOIN schools s ON s.id = u.school_id
     WHERE u.id = $1`,
    [journal.student_id]
  );
  if (!r.rows.length) return { name: journal.student_name };
  const row = r.rows[0];
  return {
    ...row,
    school_name: row.school_table_name || row.school_name || null,
  };
}

async function resolvePhotoPath(fileId) {
  if (!fileId) return null;
  const f = await query('SELECT id, bucket_key FROM files WHERE id = $1', [fileId]);
  if (!f.rows.length || !f.rows[0].bucket_key) return null;
  try {
    const { getStorage } = require('../modules/storage');
    const storage = getStorage();
    if (storage.root) return path.join(storage.root, f.rows[0].bucket_key);
  } catch (_) { /* fall through */ }
  return null;
}

async function notifyFollowUp(journal) {
    if (!journal || !journal.follow_up_at || !journal.student_id) return;
    await notify.emit('CNS_FOLLOW_UP', {
        userId: journal.student_id,
        type: 'counseling_followup',
        title: '후속 상담 일정이 등록되었습니다',
        message: `${journal.counseling_date ? '' : ''}「${journal.title || '상담'}」 후속 상담이 ${String(journal.follow_up_at).substring(0, 10)}에 예정되어 있습니다.`,
        link: '/counseling.html',
        schoolId: journal.school_id,
        payload: { journal_id: journal.id, follow_up_at: journal.follow_up_at },
    });
}

function canStaffReadJournal(user, journal) {
  if (isSystemAdmin(user)) return true;
  if (isSchoolAdmin(user)) return assertSameSchool({ user }, journal.school_id);
  if (user.user_type === 'teacher' || user.role === 'teacher') {
    return Number(journal.teacher_id) === Number(user.id);
  }
  return Number(journal.student_id) === Number(user.id) && journal.is_private === false;
}

// ─── GET /api/counseling-journals ────────────────────────────
router.get('/', auth, schoolScope, async (req, res) => {
    try {
        const { user_type, id: userId } = req.user;
        let result;

        if (isSystemAdmin(req.user)) {
            result = await query(
                `SELECT * FROM counseling_journals ORDER BY counseling_date DESC, created_at DESC`
            );
        } else if (isSchoolAdmin(req.user)) {
            result = await query(
                `SELECT * FROM counseling_journals
                 WHERE school_id = $1
                 ORDER BY counseling_date DESC, created_at DESC`,
                [req.user.school_id]
            );
        } else if (user_type === 'teacher') {
            result = await query(
                `SELECT * FROM counseling_journals
                 WHERE teacher_id = $1
                 ORDER BY counseling_date DESC, created_at DESC`,
                [userId]
            );
        } else {
            result = await query(
                `SELECT * FROM counseling_journals
                 WHERE student_id = $1 AND is_private = FALSE
                 ORDER BY counseling_date DESC, created_at DESC`,
                [userId]
            );
        }

        res.json({ journals: result.rows });
    } catch (error) {
        console.error('Get journals error:', error);
        res.status(500).json({ error: '상담일지를 불러오지 못했습니다.' });
    }
});

// ─── GET /api/counseling-journals/stats (before /:id) ────────
router.get('/stats', auth, schoolScope, async (req, res) => {
    try {
        const from = req.query.from || '1970-01-01';
        const to = req.query.to || '2999-12-31';
        const params = [from, to];
        let where = `counseling_date BETWEEN $1 AND $2`;

        if (isSystemAdmin(req.user)) {
            if (req.query.school_id) {
                params.push(req.query.school_id);
                where += ` AND school_id = $${params.length}`;
            }
        } else if (isSchoolAdmin(req.user)) {
            params.push(req.user.school_id);
            where += ` AND school_id = $${params.length}`;
        } else if (req.user.user_type === 'teacher' || req.user.role === 'teacher') {
            params.push(req.user.id);
            where += ` AND teacher_id = $${params.length}`;
        } else {
            params.push(req.user.id);
            where += ` AND student_id = $${params.length} AND is_private = FALSE`;
        }

        const byType = await query(
            `SELECT type, COUNT(*)::int AS count
             FROM counseling_journals
             WHERE ${where}
             GROUP BY type
             ORDER BY count DESC`,
            params
        );
        const total = byType.rows.reduce((sum, row) => sum + row.count, 0);
        res.json({ stats: { total, from, to, by_type: byType.rows } });
    } catch (error) {
        console.error('Journal stats error:', error);
        return sendError(res, 500, 'INTERNAL', '상담 통계를 불러오지 못했습니다.');
    }
});

// ─── GET /api/counseling-journals/timeline/:studentId ────────
router.get('/timeline/:studentId', auth, schoolScope, async (req, res) => {
    try {
        const studentId = Number(req.params.studentId);
        const student = await query('SELECT id, school_id, name FROM users WHERE id = $1', [studentId]);
        if (!student.rows.length) {
            return sendError(res, 404, 'NOT_FOUND', '학생을 찾을 수 없습니다.');
        }
        if (!isSystemAdmin(req.user) && !assertSameSchool(req, student.rows[0].school_id)) {
            return forbidCrossSchool(res);
        }

        let sql = `SELECT * FROM counseling_journals WHERE student_id = $1`;
        const params = [studentId];
        if (req.user.user_type === 'teacher' || req.user.role === 'teacher') {
            sql += ` AND teacher_id = $2`;
            params.push(req.user.id);
        } else if (!isSystemAdmin(req.user) && !isSchoolAdmin(req.user)) {
            sql += ` AND is_private = FALSE`;
            if (Number(req.user.id) !== studentId) return forbidCrossSchool(res);
        }
        sql += ` ORDER BY counseling_date DESC, created_at DESC`;
        const result = await query(sql, params);
        res.json({ student: student.rows[0], journals: result.rows });
    } catch (error) {
        console.error('Journal timeline error:', error);
        return sendError(res, 500, 'INTERNAL', '상담 타임라인을 불러오지 못했습니다.');
    }
});

async function persistCounselingExport(req, res, format) {
    const result = await query(`SELECT * FROM counseling_journals WHERE id = $1`, [req.params.id]);
    if (!result.rows.length) {
        return sendError(res, 404, 'NOT_FOUND', '상담일지를 찾을 수 없습니다.');
    }
    const journal = result.rows[0];
    if (!canStaffReadJournal(req.user, journal)) {
        return forbidCrossSchool(res);
    }

    // enrich teacher/student display names when missing
    if (!journal.teacher_name && journal.teacher_id) {
      const t = await query('SELECT name FROM users WHERE id = $1', [journal.teacher_id]);
      journal.teacher_name = t.rows[0]?.name || null;
    }

    const kindRaw = req.body?.kind || 'journal';
    const kind = kindRaw === 'confirm' ? 'confirm'
      : (kindRaw === 'employment_card' || kindRaw === 'card' ? 'employment_card' : 'journal');
    const isPdf = format === 'pdf';
    let buffer;
    let originalName;

    if (kind === 'employment_card') {
      const student = await loadStudentForCard(journal);
      const cardBody = (req.body && typeof req.body.card === 'object') ? req.body.card : {};
      const mergedCard = {
        ...(journal.card_payload && typeof journal.card_payload === 'object' ? journal.card_payload : {}),
        ...cardBody,
      };
      const photoFileId = req.body?.photo_file_id || journal.card_photo_file_id || null;
      if (photoFileId) {
        mergedCard.photo_path = await resolvePhotoPath(photoFileId);
      }
      // persist teacher edits for next export
      try {
        await query(
          `UPDATE counseling_journals
           SET card_payload = $1::jsonb,
               card_photo_file_id = COALESCE($2, card_photo_file_id),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3`,
          [JSON.stringify(mergedCard), photoFileId || null, journal.id]
        );
      } catch (err) {
        if (err.code !== '42703') console.warn('card_payload save:', err.message);
      }
      buffer = isPdf
        ? await renderEmploymentCardPdf(journal, student, mergedCard)
        : await renderEmploymentCardDocx(journal, student, mergedCard);
      originalName = `졸업생취업상담카드-${journal.id}.${isPdf ? 'pdf' : 'docx'}`;
    } else {
      buffer = isPdf
        ? await renderCounselingPdf(journal, { kind })
        : await renderCounselingDocx(journal, { kind });
      originalName = `${kind === 'confirm' ? '상담확인서' : '상담일지'}-${journal.id}.${isPdf ? 'pdf' : 'docx'}`;
    }

    const mime = isPdf
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const ext = isPdf ? 'pdf' : 'docx';
    const file = await saveGeneratedFile({
        buffer,
        mime,
        kind: isPdf ? 'counseling_pdf' : 'counseling_docx',
        schoolId: journal.school_id,
        ownerUserId: journal.teacher_id || req.user.id,
        originalName,
    });
    await query(
        `INSERT INTO counseling_documents (journal_id, file_id, format) VALUES ($1, $2, $3)`,
        [journal.id, file.id, ext]
    );

    const wantsBinary = String(req.headers.accept || '').includes(mime) || req.query.download === '1';
    if (wantsBinary) {
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(originalName)}`);
        return res.send(buffer);
    }
    return res.status(201).json({ file, document: { journal_id: journal.id, file_id: file.id, format: ext, kind } });
}

router.post('/:id/pdf', auth, schoolScope, async (req, res) => {
    try {
        await persistCounselingExport(req, res, 'pdf');
    } catch (error) {
        console.error('Counseling PDF error:', error);
        return sendError(res, 500, 'INTERNAL', '상담 PDF 생성에 실패했습니다.');
    }
});

router.post('/:id/docx', auth, schoolScope, async (req, res) => {
    try {
        await persistCounselingExport(req, res, 'docx');
    } catch (error) {
        console.error('Counseling DOCX error:', error);
        return sendError(res, 500, 'INTERNAL', '상담 DOCX 생성에 실패했습니다.');
    }
});

// GET /api/counseling-journals/:id/card-prefill — 취업상담카드 자동기입 값
router.get('/:id/card-prefill', auth, schoolScope, async (req, res) => {
  try {
    const result = await query(`SELECT * FROM counseling_journals WHERE id = $1`, [req.params.id]);
    if (!result.rows.length) return sendError(res, 404, 'NOT_FOUND', '상담일지를 찾을 수 없습니다.');
    const journal = result.rows[0];
    if (!canStaffReadJournal(req.user, journal)) return forbidCrossSchool(res);
    if (!journal.teacher_name && journal.teacher_id) {
      const t = await query('SELECT name FROM users WHERE id = $1', [journal.teacher_id]);
      journal.teacher_name = t.rows[0]?.name || null;
    }
    const student = await loadStudentForCard(journal);
    const saved = journal.card_payload && typeof journal.card_payload === 'object' ? journal.card_payload : {};
    const card = buildCardView(journal, student, saved);
    delete card.photo_path;
    res.json({
      journal: {
        id: journal.id,
        title: journal.title,
        type: journal.type,
        counseling_date: journal.counseling_date,
        student_id: journal.student_id,
        teacher_id: journal.teacher_id,
        card_photo_file_id: journal.card_photo_file_id || null,
      },
      student: {
        id: student.id || journal.student_id || null,
        name: student.name || journal.student_name,
        phone: student.phone,
        school_name: student.school_name,
        graduation_year: student.graduation_year,
        major: student.major || student.department_name,
        desired_job: student.desired_job,
        privacy_consent_at: student.privacy_consent_at,
      },
      card,
    });
  } catch (error) {
    console.error('card-prefill error:', error);
    return sendError(res, 500, 'INTERNAL', '취업상담카드 정보를 불러오지 못했습니다.');
  }
});

// ─── GET /api/counseling-journals/:id ────────────────────────
router.get('/:id', auth, schoolScope, async (req, res) => {
    try {
        const result = await query(
            `SELECT * FROM counseling_journals WHERE id = $1`,
            [req.params.id]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: '상담일지를 찾을 수 없습니다.' });
        }
        const journal = result.rows[0];

        if (!canStaffReadJournal(req.user, journal)) {
            return forbidCrossSchool(res);
        }

        res.json({ journal });
    } catch (error) {
        console.error('Get journal error:', error);
        res.status(500).json({ error: '상담일지를 불러오지 못했습니다.' });
    }
});

// ─── POST /api/counseling-journals ───────────────────────────
router.post('/', auth, checkRole('teacher', 'admin', 'school_admin'), async (req, res) => {
    try {
        const { id: teacherId, name: jwtName } = req.user;

        let teacherName = jwtName;
        if (!teacherName) {
            const userResult = await query('SELECT name FROM users WHERE id = $1', [teacherId]);
            teacherName = userResult.rows[0]?.name || '';
        }

        const {
            student_id = null,
            student_name,
            counseling_date,
            type,
            title,
            content,
            follow_up = null,
            action_taken = null,
            follow_up_at = null,
            is_private = false,
        } = req.body;

        if (!student_name || !counseling_date || !type || !title || !content) {
            return res.status(400).json({ error: '필수 항목이 누락되었습니다.' });
        }
        if (!isValidCounselingType(type)) {
            return sendError(res, 400, 'VALIDATION', '지원하지 않는 상담 유형입니다.');
        }

        if (student_id) {
            const student = await query('SELECT id, school_id FROM users WHERE id = $1', [student_id]);
            if (student.rows.length === 0) {
                return res.status(404).json({ error: '학생을 찾을 수 없습니다.' });
            }
            if (!isSystemAdmin(req.user) && !assertSameSchool(req, student.rows[0].school_id)) {
                return forbidCrossSchool(res);
            }
        }

        const result = await query(
            `INSERT INTO counseling_journals
             (teacher_id, teacher_name, student_id, student_name,
              counseling_date, type, title, content, follow_up, action_taken, follow_up_at, is_private, school_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
             RETURNING *`,
            [teacherId, teacherName || '', student_id, student_name,
             counseling_date, type, title, content, follow_up, action_taken, follow_up_at, is_private,
             req.user.school_id || null]
        );

        const created = result.rows[0];
        await notifyFollowUp(created);
        res.status(201).json({ journal: created });
    } catch (error) {
        console.error('Create journal error:', error);
        res.status(500).json({ error: '상담일지 작성에 실패했습니다.' });
    }
});

// ─── PUT /api/counseling-journals/:id ────────────────────────
router.put('/:id', auth, checkRole('teacher', 'admin', 'school_admin'), async (req, res) => {
    try {
        const { id: userId } = req.user;

        const existing = await query(
            `SELECT * FROM counseling_journals WHERE id = $1`,
            [req.params.id]
        );
        if (existing.rows.length === 0) {
            return res.status(404).json({ error: '상담일지를 찾을 수 없습니다.' });
        }
        const journal = existing.rows[0];

        const isOwner = Number(journal.teacher_id) === Number(userId);
        const staffOk = isSystemAdmin(req.user) || (isSchoolAdmin(req.user) && assertSameSchool(req, journal.school_id));
        if (!isOwner && !staffOk) {
            return forbidCrossSchool(res);
        }

        const {
            student_id   = journal.student_id,
            student_name = journal.student_name,
            counseling_date = journal.counseling_date,
            type         = journal.type,
            title        = journal.title,
            content      = journal.content,
            follow_up    = journal.follow_up,
            action_taken = journal.action_taken,
            follow_up_at = journal.follow_up_at,
            is_private   = journal.is_private,
        } = req.body;

        if (type && !isValidCounselingType(type)) {
            return sendError(res, 400, 'VALIDATION', '지원하지 않는 상담 유형입니다.');
        }

        const result = await query(
            `UPDATE counseling_journals SET
               student_id = $1, student_name = $2,
               counseling_date = $3, type = $4,
               title = $5, content = $6,
               follow_up = $7, action_taken = $8, follow_up_at = $9, is_private = $10
             WHERE id = $11
             RETURNING *`,
            [student_id, student_name, counseling_date, type,
             title, content, follow_up, action_taken, follow_up_at, is_private, req.params.id]
        );

        const updated = result.rows[0];
        const followUpChanged = String(journal.follow_up_at || '') !== String(updated.follow_up_at || '');
        if (followUpChanged || (updated.follow_up_at && !journal.follow_up_at)) {
            await notifyFollowUp(updated);
        }
        res.json({ journal: updated });
    } catch (error) {
        console.error('Update journal error:', error);
        res.status(500).json({ error: '상담일지 수정에 실패했습니다.' });
    }
});

// ─── DELETE /api/counseling-journals/:id ─────────────────────
router.delete('/:id', auth, checkRole('teacher', 'admin', 'school_admin'), async (req, res) => {
    try {
        const { id: userId } = req.user;

        const existing = await query(
            `SELECT * FROM counseling_journals WHERE id = $1`,
            [req.params.id]
        );
        if (existing.rows.length === 0) {
            return res.status(404).json({ error: '상담일지를 찾을 수 없습니다.' });
        }

        const journal = existing.rows[0];
        const isOwner = Number(journal.teacher_id) === Number(userId);
        const staffOk = isSystemAdmin(req.user) || (isSchoolAdmin(req.user) && assertSameSchool(req, journal.school_id));
        if (!isOwner && !staffOk) {
            return forbidCrossSchool(res);
        }

        await query(`DELETE FROM counseling_journals WHERE id = $1`, [req.params.id]);
        res.json({ message: '상담일지가 삭제되었습니다.' });
    } catch (error) {
        console.error('Delete journal error:', error);
        res.status(500).json({ error: '상담일지 삭제에 실패했습니다.' });
    }
});

module.exports = router;
