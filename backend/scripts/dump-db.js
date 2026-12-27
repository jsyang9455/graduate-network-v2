'use strict';

/**
 * REQ-PLT-006: write a logical SQL dump.
 * Usage: node scripts/dump-db.js [out.sql]
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { writeLogicalDump } = require('../lib/sqlDump');

async function main() {
  const out = process.argv[2];
  if (!out) {
    console.error('Usage: node scripts/dump-db.js <out.sql>');
    process.exit(1);
  }
  await writeLogicalDump(path.resolve(out));
  console.log(`Backup written: ${path.resolve(out)}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
