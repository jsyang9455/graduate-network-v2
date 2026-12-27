'use strict';

/**
 * REQ-PLT-006: restore a logical SQL dump.
 * Usage: node scripts/restore-db.js <backup.sql> [--db name] [--keep]
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { restoreLogicalDump } = require('../lib/sqlDump');

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) {
    console.error('Usage: node scripts/restore-db.js <backup.sql> [--db name] [--keep]');
    process.exit(1);
  }
  const dbFlag = args.indexOf('--db');
  const targetDb = dbFlag >= 0 ? args[dbFlag + 1] : undefined;
  const recreate = !args.includes('--keep');
  const result = await restoreLogicalDump(path.resolve(file), { targetDb, recreate });
  console.log(`Restore complete into ${result.dbName} (${result.statements} statements). Restart backend if it is running.`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
