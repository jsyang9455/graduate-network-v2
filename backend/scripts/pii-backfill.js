'use strict';

/**
 * Encrypt or decrypt users.email / users.phone (REQ-NFR-003).
 * Usage:
 *   node scripts/pii-backfill.js
 *   node scripts/pii-backfill.js --decrypt
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const { pool } = require('../config/database');
const {
  isEncrypted, encryptEmail, encryptPhone, decrypt, emailLookup, normalizeEmail,
} = require('../lib/pii');

async function hasLookupColumn() {
  const r = await pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'email_lookup'`
  );
  return r.rows.length > 0;
}

async function encryptExistingPii() {
  if (!(await hasLookupColumn())) {
    return { skipped: true, reason: 'email_lookup missing' };
  }
  const rows = await pool.query('SELECT id, email, phone, email_lookup FROM users');
  let updated = 0;
  for (const row of rows.rows) {
    const emailAlready = isEncrypted(row.email);
    const phoneAlready = !row.phone || isEncrypted(row.phone);
    const plainEmail = emailAlready ? decrypt(row.email) : row.email;
    const lookup = plainEmail ? emailLookup(plainEmail) : row.email_lookup;
    if (emailAlready && phoneAlready && lookup === row.email_lookup) continue;
    const nextEmail = emailAlready ? row.email : (plainEmail ? encryptEmail(plainEmail) : row.email);
    const plainPhone = row.phone && isEncrypted(row.phone) ? decrypt(row.phone) : row.phone;
    const nextPhone = phoneAlready ? row.phone : (plainPhone ? encryptPhone(plainPhone) : row.phone);
    await pool.query(
      `UPDATE users SET email = $1, phone = $2, email_lookup = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [nextEmail, nextPhone, lookup, row.id]
    );
    updated += 1;
  }
  return { updated, total: rows.rows.length };
}

async function decryptExistingPii() {
  if (!(await hasLookupColumn())) {
    return { skipped: true, reason: 'email_lookup missing' };
  }
  const rows = await pool.query('SELECT id, email, phone FROM users');
  let updated = 0;
  for (const row of rows.rows) {
    const plainEmail = decrypt(row.email);
    const plainPhone = row.phone ? decrypt(row.phone) : row.phone;
    if (plainEmail === row.email && plainPhone === row.phone) continue;
    await pool.query(
      `UPDATE users SET email = $1, phone = $2, email_lookup = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [normalizeEmail(plainEmail) || plainEmail, plainPhone, emailLookup(plainEmail), row.id]
    );
    updated += 1;
  }
  return { updated, total: rows.rows.length };
}

async function main() {
  const decryptMode = process.argv.includes('--decrypt');
  const result = decryptMode ? await decryptExistingPii() : await encryptExistingPii();
  console.log(decryptMode ? 'PII decrypt' : 'PII encrypt', JSON.stringify(result));
  await pool.end();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { encryptExistingPii, decryptExistingPii };
