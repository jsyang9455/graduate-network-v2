'use strict';

/**
 * REQ-NFR-003: AES-256-GCM for users.email / users.phone at rest.
 * Lookups use email_lookup = HMAC-SHA256(normalized email).
 */
const crypto = require('crypto');

const PREFIX = 'enc:v1:';
const EMAIL_KEYS = new Set([
  'email', 'user_email', 'company_email', 'applicant_email', 'contact_email',
]);
const PHONE_KEYS = new Set([
  'phone', 'user_phone', 'company_phone', 'applicant_phone', 'contact_phone',
]);

function encryptionSecret() {
  if (process.env.PII_ENCRYPTION_KEY) return process.env.PII_ENCRYPTION_KEY;
  if (process.env.NODE_ENV === 'production' && process.env.JWT_SECRET) {
    console.warn('PII_ENCRYPTION_KEY missing; falling back to JWT_SECRET (set PII_ENCRYPTION_KEY)');
    return process.env.JWT_SECRET;
  }
  // Stable default so test files with different JWT_SECRET still decrypt the same rows.
  return 'local-dev-pii-key-change-me';
}

function aesKey() {
  return crypto.createHash('sha256').update(String(encryptionSecret())).digest();
}

function lookupKey() {
  return crypto.createHash('sha256').update(`lookup:${encryptionSecret()}`).digest();
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

function looksLikeEmail(value) {
  return typeof value === 'string'
    && value.includes('@')
    && !isEncrypted(value)
    && value.length < 320;
}

function encrypt(plain) {
  if (plain == null || plain === '') return plain;
  const text = String(plain);
  if (isEncrypted(text)) return text;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey(), iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, enc]).toString('base64');
}

function decrypt(value) {
  if (value == null || value === '') return value;
  const text = String(value);
  if (!isEncrypted(text)) return text;
  try {
    const buf = Buffer.from(text.slice(PREFIX.length), 'base64');
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const data = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch (err) {
    console.warn('PII decrypt failed:', err.message);
    return value;
  }
}

function emailLookup(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  return crypto.createHmac('sha256', lookupKey()).update(normalized).digest('hex');
}

function encryptEmail(email) {
  if (email == null || email === '') return email;
  return encrypt(normalizeEmail(email));
}

function encryptPhone(phone) {
  if (phone == null || phone === '') return phone;
  return encrypt(String(phone).trim());
}

function decryptPiiRows(rows) {
  if (!Array.isArray(rows)) return rows;
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const key of Object.keys(row)) {
      if (EMAIL_KEYS.has(key) || PHONE_KEYS.has(key)) {
        row[key] = decrypt(row[key]);
      }
    }
    if (Object.prototype.hasOwnProperty.call(row, 'email_lookup')) {
      delete row.email_lookup;
    }
  }
  return rows;
}

function likeToRegExp(pattern) {
  const escaped = String(pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const body = escaped.replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${body}$`, 'i');
}

module.exports = {
  PREFIX,
  isEncrypted,
  looksLikeEmail,
  encrypt,
  decrypt,
  encryptEmail,
  encryptPhone,
  emailLookup,
  normalizeEmail,
  decryptPiiRows,
  likeToRegExp,
};
