'use strict';

/**
 * 상담일지 사진(최대 4장) — REQ-CNS-007. counseling_journal_photos + files(bucket_key) → Buffer.
 */

const { query } = require('../../config/database');
const { getStorage } = require('../storage');

const MAX_PHOTOS = 4;
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg']);

/**
 * file_ids 검증. 반환 { ok:true, ids } | { ok:false, status, code, message }
 * - 최대 4장, 중복 제거, 이미지(PNG/JPEG)만, 일지와 같은 school_id 파일만(타교 403)
 */
async function validatePhotoFileIds(rawIds, journalSchoolId) {
  if (rawIds == null) return { ok: true, ids: [] };
  if (!Array.isArray(rawIds)) {
    return { ok: false, status: 400, code: 'VALIDATION', message: 'file_ids must be an array' };
  }
  const ids = [];
  for (const raw of rawIds) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) {
      return { ok: false, status: 400, code: 'VALIDATION', message: 'file_ids must be positive integers' };
    }
    if (!ids.includes(n)) ids.push(n);
  }
  if (ids.length > MAX_PHOTOS) {
    return { ok: false, status: 400, code: 'PHOTO_LIMIT', message: `사진은 최대 ${MAX_PHOTOS}장까지 등록할 수 있습니다.` };
  }
  if (!ids.length) return { ok: true, ids };
  const r = await query('SELECT id, school_id, mime FROM files WHERE id = ANY($1::int[])', [ids]);
  const byId = new Map(r.rows.map((f) => [Number(f.id), f]));
  for (const id of ids) {
    const f = byId.get(id);
    if (!f) return { ok: false, status: 404, code: 'NOT_FOUND', message: `파일 ${id}을(를) 찾을 수 없습니다.` };
    const sameSchool = (f.school_id == null && journalSchoolId == null)
      || (f.school_id != null && journalSchoolId != null && Number(f.school_id) === Number(journalSchoolId));
    if (!sameSchool) {
      return { ok: false, status: 403, code: 'FORBIDDEN', message: '소속 학교 권한이 없습니다' };
    }
    if (!IMAGE_MIMES.has(String(f.mime || '').toLowerCase())) {
      return { ok: false, status: 400, code: 'VALIDATION', message: '사진은 PNG/JPEG 이미지여야 합니다.' };
    }
  }
  return { ok: true, ids };
}

/** 일지의 사진 슬롯을 통째로 교체(트랜잭션 없이 delete+insert; UNIQUE 로 4장 상한 보장). */
async function replaceJournalPhotos(journalId, schoolId, fileIds) {
  await query('DELETE FROM counseling_journal_photos WHERE journal_id = $1', [journalId]);
  for (let i = 0; i < fileIds.length; i += 1) {
    await query(
      `INSERT INTO counseling_journal_photos (journal_id, file_id, sort_order, school_id)
       VALUES ($1, $2, $3, $4)`,
      [journalId, fileIds[i], i + 1, schoolId || null]
    );
  }
  // 호환 컬럼: 첫 칸을 card_photo_file_id 에도 반영
  await query(
    'UPDATE counseling_journals SET card_photo_file_id = $1 WHERE id = $2',
    [fileIds[0] || null, journalId]
  );
  return listJournalPhotos(journalId);
}

async function listJournalPhotos(journalId) {
  const r = await query(
    `SELECT file_id, sort_order FROM counseling_journal_photos WHERE journal_id = $1 ORDER BY sort_order`,
    [journalId]
  );
  if (r.rows.length) return r.rows;
  // 027 호환: 백필 전 데이터
  const j = await query('SELECT card_photo_file_id FROM counseling_journals WHERE id = $1', [journalId]);
  if (j.rows[0] && j.rows[0].card_photo_file_id) {
    return [{ file_id: j.rows[0].card_photo_file_id, sort_order: 1 }];
  }
  return [];
}

async function loadFileBuffer(fileId) {
  const f = await query('SELECT id, bucket_key FROM files WHERE id = $1', [fileId]);
  if (!f.rows.length || !f.rows[0].bucket_key) return null;
  try {
    return await getStorage().get(f.rows[0].bucket_key);
  } catch (_) {
    return null;
  }
}

/** 슬롯 순서대로 Buffer|null 배열 (최대 4) */
async function loadJournalPhotoBuffers(journalId) {
  const photos = await listJournalPhotos(journalId);
  const out = [];
  for (const ph of photos.slice(0, MAX_PHOTOS)) {
    out.push(await loadFileBuffer(ph.file_id));
  }
  return out;
}

module.exports = {
  MAX_PHOTOS,
  validatePhotoFileIds,
  replaceJournalPhotos,
  listJournalPhotos,
  loadFileBuffer,
  loadJournalPhotoBuffers,
};
