'use strict';

const express = require('express');
const router = express.Router();
const { query } = require('../config/database');
const { auth } = require('../middleware/auth');
const { isStaffAdmin } = require('../lib/roles');
const { sendError } = require('../lib/httpErrors');

function cleanText(value, max) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return text.slice(0, max);
}

function requireStaff(req, res) {
  if (!isStaffAdmin(req.user)) {
    sendError(res, 403, 'FORBIDDEN', '관리자만 성공 스토리를 관리할 수 있습니다');
    return false;
  }
  return true;
}

router.get('/', async (req, res) => {
  try {
    const includeHidden = String(req.query.all || '') === '1';
    if (includeHidden) {
      return sendError(res, 403, 'FORBIDDEN', '전체 목록은 관리자 전용입니다');
    }
    const result = await query(
      `SELECT id, display_name, graduation_label, achievement, sort_order
       FROM success_stories
       WHERE is_active = true
       ORDER BY sort_order ASC, id ASC`
    );
    res.json({ stories: result.rows });
  } catch (err) {
    console.error('success stories list error:', err);
    sendError(res, 500, 'INTERNAL', '성공 스토리를 불러오지 못했습니다');
  }
});

router.get('/manage', auth, async (req, res) => {
  try {
    if (!requireStaff(req, res)) return;
    const result = await query(
      `SELECT id, display_name, graduation_label, achievement, sort_order, is_active, updated_at
       FROM success_stories
       WHERE is_active = true
       ORDER BY sort_order ASC, id ASC`
    );
    res.json({ stories: result.rows });
  } catch (err) {
    console.error('success stories manage list error:', err);
    sendError(res, 500, 'INTERNAL', '성공 스토리를 불러오지 못했습니다');
  }
});

router.post('/', auth, async (req, res) => {
  try {
    if (!requireStaff(req, res)) return;
    const displayName = cleanText(req.body?.display_name, 80);
    const graduationLabel = cleanText(req.body?.graduation_label, 40);
    const achievement = cleanText(req.body?.achievement, 200);
    if (!displayName || !achievement) {
      return sendError(res, 400, 'VALIDATION', '이름과 성과를 입력하세요');
    }
    const sort = Number.isFinite(Number(req.body?.sort_order))
      ? Number(req.body.sort_order)
      : null;
    const result = await query(
      `INSERT INTO success_stories (display_name, graduation_label, achievement, sort_order, created_by)
       VALUES ($1, $2, $3, COALESCE($4, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM success_stories)), $5)
       RETURNING id, display_name, graduation_label, achievement, sort_order, is_active`,
      [displayName, graduationLabel || null, achievement, sort, req.user.id]
    );
    res.status(201).json({ story: result.rows[0] });
  } catch (err) {
    console.error('success stories create error:', err);
    sendError(res, 500, 'INTERNAL', '성공 스토리를 등록하지 못했습니다');
  }
});

router.put('/:id', auth, async (req, res) => {
  try {
    if (!requireStaff(req, res)) return;
    const displayName = cleanText(req.body?.display_name, 80);
    const graduationLabel = cleanText(req.body?.graduation_label, 40);
    const achievement = cleanText(req.body?.achievement, 200);
    if (!displayName || !achievement) {
      return sendError(res, 400, 'VALIDATION', '이름과 성과를 입력하세요');
    }
    const sort = Number.isFinite(Number(req.body?.sort_order)) ? Number(req.body.sort_order) : null;
    const result = await query(
      `UPDATE success_stories
       SET display_name = $1,
           graduation_label = $2,
           achievement = $3,
           sort_order = COALESCE($4, sort_order),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5 AND is_active = true
       RETURNING id, display_name, graduation_label, achievement, sort_order, is_active`,
      [displayName, graduationLabel || null, achievement, sort, req.params.id]
    );
    if (!result.rows.length) return sendError(res, 404, 'NOT_FOUND', '성공 스토리를 찾을 수 없습니다');
    res.json({ story: result.rows[0] });
  } catch (err) {
    console.error('success stories update error:', err);
    sendError(res, 500, 'INTERNAL', '성공 스토리를 수정하지 못했습니다');
  }
});

router.delete('/:id', auth, async (req, res) => {
  try {
    if (!requireStaff(req, res)) return;
    const result = await query(
      `UPDATE success_stories
       SET is_active = false, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND is_active = true
       RETURNING id`,
      [req.params.id]
    );
    if (!result.rows.length) return sendError(res, 404, 'NOT_FOUND', '성공 스토리를 찾을 수 없습니다');
    res.json({ message: '삭제되었습니다', id: result.rows[0].id });
  } catch (err) {
    console.error('success stories delete error:', err);
    sendError(res, 500, 'INTERNAL', '성공 스토리를 삭제하지 못했습니다');
  }
});

module.exports = router;
