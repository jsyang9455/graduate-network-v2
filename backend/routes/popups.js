'use strict';

// 팝업 안내문 — REQ-IAM-009, REQ-PLT-002/003/004
const express = require('express');
const multer = require('multer');
const router = express.Router();
const { query } = require('../config/database');
const { auth, optionalAuth } = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const { schoolScope, assertSameSchool, forbidCrossSchool } = require('../middleware/schoolScope');
const { isSystemAdmin, isStaffAdmin } = require('../lib/roles');
const { sendError } = require('../lib/httpErrors');
const { getStorage } = require('../modules/storage');
const { writeAudit, requestIp } = require('../modules/audit');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 20 },
});

const TODAY = `(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date`;
const LIVE = `p.is_active = true
  AND (p.start_date IS NULL OR p.start_date <= ${TODAY})
  AND (p.end_date IS NULL OR p.end_date >= ${TODAY})`;
const COLUMNS = `p.id, p.school_id, s.name AS school_name, p.title, p.body, p.link_url, p.link_label,
  (p.image_key IS NOT NULL) AS has_image, p.image_name,
  to_char(p.start_date, 'YYYY-MM-DD') AS start_date,
  to_char(p.end_date, 'YYYY-MM-DD') AS end_date,
  p.is_active, p.sort_order, p.updated_at,
  CASE WHEN NOT p.is_active THEN 'hidden'
       WHEN p.start_date > ${TODAY} THEN 'scheduled'
       WHEN p.end_date < ${TODAY} THEN 'ended'
       ELSE 'live' END AS status`;
const FROM = 'FROM popups p LEFT JOIN schools s ON s.id = p.school_id';
const ORDER = 'ORDER BY p.sort_order ASC, p.id DESC';

function requireStaff(req, res, next) {
  if (!isStaffAdmin(req.user)) {
    return sendError(res, 403, 'FORBIDDEN', '관리자만 팝업을 관리할 수 있습니다');
  }
  next();
}

function requireScope(req, res, next) {
  if (!isSystemAdmin(req.user) && req.scopedSchoolId == null) return forbidCrossSchool(res);
  next();
}

// 공지사항 관리와 같은 메뉴 권한
const manageGuard = [auth, requireStaff, authorize('field_trips', 'write'), schoolScope, requireScope];

function acceptImage(req, res, next) {
  upload.single('image')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, 413, 'FILE_TOO_LARGE', '이미지는 5MB 이하만 올릴 수 있습니다');
    }
    return sendError(res, 400, 'VALIDATION', '이미지 업로드 요청이 올바르지 않습니다');
  });
}

function parseId(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,9}$/.test(text)) return null;
  const id = Number(text);
  return id > 0 ? id : null;
}

function invalid(message) {
  const err = new Error(message);
  err.code = 'VALIDATION';
  return err;
}

function text(value, max, label) {
  if (value == null) return '';
  if (typeof value !== 'string' && typeof value !== 'number') throw invalid(`${label} 값이 올바르지 않습니다`);
  const out = String(value).replace(/\u0000/g, '').replace(/\r\n/g, '\n').trim();
  if (out.length > max) throw invalid(`${label}은(는) ${max}자 이하로 입력하세요`);
  return out;
}

/** http(s) 주소 또는 사이트 내부 경로만 허용 */
function parseLink(value) {
  const link = text(value, 1000, '링크');
  if (!link) return null;
  const bad = () => invalid('링크는 https://로 시작하는 주소나 jobs.html 같은 사이트 내부 주소로 입력하세요');
  if (/[\s\\\u0000-\u001f\u007f]/.test(link)) throw bad();
  if (/^https?:\/\//i.test(link)) {
    let url;
    try { url = new URL(link); } catch { throw bad(); }
    if (!url.hostname) throw bad();
    return link;
  }
  if (/^\/(?!\/)/.test(link) || /^[A-Za-z0-9_-]+\.html(?:[?#].*)?$/.test(link)) return link;
  throw bad();
}

function parseDate(value, label) {
  const date = text(value, 10, label);
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1900' || Number.isNaN(parsed.getTime())
      || parsed.toISOString().slice(0, 10) !== date) {
    throw invalid(`${label} 날짜가 올바르지 않습니다`);
  }
  return date;
}

function parseBool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return value === true || value === 'true' || value === '1' || value === 'on';
}

/** 확장자·MIME 헤더 대신 파일 내용으로 판별 (SVG 불가) */
function detectImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const head = buf.subarray(0, 6).toString('latin1');
  if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

function parseFields(body) {
  const title = text(body.title, 100, '제목');
  if (!title) throw invalid('제목을 입력하세요');
  const content = text(body.body, 2000, '안내 내용') || null;
  const linkUrl = parseLink(body.link_url);
  const linkLabel = text(body.link_label, 30, '버튼 문구') || null;
  const startDate = parseDate(body.start_date, '시작일');
  const endDate = parseDate(body.end_date, '종료일');
  if (startDate && endDate && startDate > endDate) throw invalid('종료일은 시작일과 같거나 뒤여야 합니다');
  const sortRaw = text(body.sort_order, 5, '순서');
  if (sortRaw && !/^\d{1,4}$/.test(sortRaw)) throw invalid('순서는 0~9999 사이 숫자로 입력하세요');
  return {
    title,
    content,
    linkUrl,
    linkLabel: linkUrl ? linkLabel : null,
    startDate,
    endDate,
    isActive: parseBool(body.is_active, true),
    sortOrder: sortRaw ? Number(sortRaw) : 0,
  };
}

async function resolveSchoolId(req, fallback) {
  if (!isSystemAdmin(req.user)) return req.scopedSchoolId;
  const raw = req.body?.school_id;
  if (raw === undefined) return fallback;
  if (raw === null || raw === '') return null;
  const id = parseId(raw);
  if (!id) throw invalid('노출 대상 학교가 올바르지 않습니다');
  const found = await query('SELECT id FROM schools WHERE id = $1', [id]);
  if (!found.rows.length) throw invalid('노출 대상 학교를 찾을 수 없습니다');
  return id;
}

function checkImage(file) {
  if (!file) return null;
  const mime = detectImageMime(file.buffer);
  if (!mime) throw invalid('이미지는 JPG, PNG, GIF, WEBP 파일만 올릴 수 있습니다');
  return mime;
}

async function storeImage(file, mime, schoolId) {
  // multer는 파일명을 latin1로 읽는다
  const raw = file.originalname || 'image';
  const decoded = Buffer.from(raw, 'latin1').toString('utf8');
  const name = (decoded.includes('\uFFFD') ? raw : decoded).replace(/\u0000/g, '').slice(0, 255);
  const stored = await getStorage().put({ buffer: file.buffer, mime, kind: 'popup', schoolId, originalName: name });
  return { key: stored.bucketKey, mime, size: stored.size, name };
}

async function removeImage(key) {
  if (!key) return;
  try {
    await getStorage().remove(key);
  } catch (err) {
    console.warn('popup image remove failed:', err.message);
  }
}

async function loadPopup(id) {
  const result = await query(`SELECT ${COLUMNS} ${FROM} WHERE p.id = $1`, [id]);
  return result.rows[0] || null;
}

async function loadForManage(req, res) {
  const id = parseId(req.params.id);
  const row = id ? (await query('SELECT * FROM popups WHERE id = $1', [id])).rows[0] : null;
  if (!row) {
    sendError(res, 404, 'NOT_FOUND', '팝업을 찾을 수 없습니다');
    return null;
  }
  if (!assertSameSchool(req, row.school_id)) {
    forbidCrossSchool(res);
    return null;
  }
  return row;
}

function audit(req, action, popup) {
  return writeAudit({
    actorId: req.user.id,
    schoolId: popup.school_id,
    action,
    resource: `popups:${popup.id}`,
    payload: { title: popup.title },
    ip: requestIp(req),
  });
}

function fail(res, err, message) {
  if (err.code === 'VALIDATION') return sendError(res, 400, 'VALIDATION', err.message);
  if (err.code === 'NOT_CONFIGURED') return sendError(res, 503, 'NOT_CONFIGURED', err.message);
  console.error('popup error:', err);
  return sendError(res, 500, 'INTERNAL', message);
}

// 노출 중인 팝업: 전체 공개 + 로그인 사용자의 소속 학교
router.get('/', optionalAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT p.id, p.title, p.body, p.link_url, p.link_label,
              (p.image_key IS NOT NULL) AS has_image, (p.school_id IS NULL) AS is_public, p.updated_at
       FROM popups p
       WHERE ${LIVE} AND (p.school_id IS NULL OR p.school_id = $1)
       ${ORDER} LIMIT 10`,
      [req.user?.school_id ?? null]
    );
    res.set('Cache-Control', 'no-store');
    res.json({ popups: result.rows });
  } catch (err) {
    fail(res, err, '팝업을 불러오지 못했습니다');
  }
});

router.get('/manage', manageGuard, async (req, res) => {
  try {
    const params = [];
    let where = '';
    if (!isSystemAdmin(req.user)) {
      params.push(req.scopedSchoolId);
      where = 'WHERE p.school_id = $1';
    }
    const result = await query(`SELECT ${COLUMNS} ${FROM} ${where} ${ORDER}`, params);
    res.json({ popups: result.rows });
  } catch (err) {
    fail(res, err, '팝업을 불러오지 못했습니다');
  }
});

router.get('/:id/image', optionalAuth, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const row = id ? (await query(
      `SELECT p.school_id, p.image_key, p.image_mime, (${LIVE}) AS live FROM popups p WHERE p.id = $1`,
      [id]
    )).rows[0] : null;
    if (!row || !row.image_key) return sendError(res, 404, 'NOT_FOUND', '이미지를 찾을 수 없습니다');

    const isPublic = row.live && row.school_id == null;
    const sameSchool = req.user && row.school_id != null && Number(req.user.school_id) === Number(row.school_id);
    const canManage = req.user && isStaffAdmin(req.user) && assertSameSchool(req, row.school_id);
    if (!isPublic && !(row.live && sameSchool) && !canManage) {
      return sendError(res, 404, 'NOT_FOUND', '이미지를 찾을 수 없습니다');
    }

    const buffer = await getStorage().get(row.image_key);
    res.set({
      'Content-Type': row.image_mime,
      'Content-Length': String(buffer.length),
      'Cache-Control': isPublic ? 'public, max-age=300' : 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(buffer);
  } catch (err) {
    if (err.code === 'ENOENT') return sendError(res, 404, 'NOT_FOUND', '이미지를 찾을 수 없습니다');
    fail(res, err, '이미지를 불러오지 못했습니다');
  }
});

router.post('/', manageGuard, acceptImage, async (req, res) => {
  let image = null;
  try {
    const f = parseFields(req.body || {});
    const mime = checkImage(req.file);
    if (!f.content && !mime) throw invalid('안내 내용이나 이미지 중 하나는 입력하세요');
    const schoolId = await resolveSchoolId(req, null);
    if (mime) image = await storeImage(req.file, mime, schoolId);

    const result = await query(
      `INSERT INTO popups (school_id, title, body, link_url, link_label, start_date, end_date, is_active,
                           sort_order, image_key, image_mime, image_size, image_name, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [schoolId, f.title, f.content, f.linkUrl, f.linkLabel, f.startDate, f.endDate, f.isActive,
        f.sortOrder, image?.key || null, image?.mime || null, image?.size || null, image?.name || null, req.user.id]
    );
    image = null;
    const popup = await loadPopup(result.rows[0].id);
    await audit(req, 'popup.create', popup);
    res.status(201).json({ popup });
  } catch (err) {
    await removeImage(image?.key);
    fail(res, err, '팝업을 등록하지 못했습니다');
  }
});

router.put('/:id', manageGuard, acceptImage, async (req, res) => {
  let image = null;
  try {
    const current = await loadForManage(req, res);
    if (!current) return;
    const body = req.body || {};
    const f = parseFields(body);
    const mime = checkImage(req.file);
    const keepImage = !mime && !parseBool(body.remove_image, false) && Boolean(current.image_key);
    if (!f.content && !mime && !keepImage) throw invalid('안내 내용이나 이미지 중 하나는 입력하세요');
    const schoolId = await resolveSchoolId(req, current.school_id);
    if (mime) image = await storeImage(req.file, mime, schoolId);
    const next = image || (keepImage
      ? { key: current.image_key, mime: current.image_mime, size: current.image_size, name: current.image_name }
      : { key: null, mime: null, size: null, name: null });

    const result = await query(
      `UPDATE popups SET school_id=$1, title=$2, body=$3, link_url=$4, link_label=$5, start_date=$6, end_date=$7,
              is_active=$8, sort_order=$9, image_key=$10, image_mime=$11, image_size=$12, image_name=$13,
              updated_at=CURRENT_TIMESTAMP
       WHERE id=$14 AND image_key IS NOT DISTINCT FROM $15 RETURNING id`,
      [schoolId, f.title, f.content, f.linkUrl, f.linkLabel, f.startDate, f.endDate, f.isActive, f.sortOrder,
        next.key, next.mime, next.size, next.name, current.id, current.image_key]
    );
    if (!result.rows.length) {
      await removeImage(image?.key);
      return sendError(res, 409, 'CONFLICT', '다른 곳에서 먼저 수정되었습니다. 새로고침 후 다시 시도하세요');
    }
    image = null;
    if (current.image_key && current.image_key !== next.key) await removeImage(current.image_key);
    const popup = await loadPopup(current.id);
    await audit(req, 'popup.update', popup);
    res.json({ popup });
  } catch (err) {
    await removeImage(image?.key);
    fail(res, err, '팝업을 수정하지 못했습니다');
  }
});

router.delete('/:id', manageGuard, async (req, res) => {
  try {
    const current = await loadForManage(req, res);
    if (!current) return;
    const result = await query('DELETE FROM popups WHERE id = $1 RETURNING image_key', [current.id]);
    if (!result.rows.length) return sendError(res, 404, 'NOT_FOUND', '팝업을 찾을 수 없습니다');
    await removeImage(result.rows[0].image_key);
    await audit(req, 'popup.delete', current);
    res.json({ message: '삭제되었습니다', id: current.id });
  } catch (err) {
    fail(res, err, '팝업을 삭제하지 못했습니다');
  }
});

module.exports = router;
