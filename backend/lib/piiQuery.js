'use strict';

const { emailLookup, looksLikeEmail, likeToRegExp, decrypt } = require('./pii');

let lookupColumnReady = null;

async function hasEmailLookupColumn(rawQuery) {
  if (lookupColumnReady === true) return true;
  try {
    const r = await rawQuery(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'email_lookup'`
    );
    lookupColumnReady = r.rows.length > 0;
  } catch {
    lookupColumnReady = false;
  }
  return lookupColumnReady;
}

function nextParamIndex(params) {
  return params.length + 1;
}

/**
 * Rewrite plaintext email predicates so encrypted rows still match.
 */
async function rewriteEmailSql(text, params, rawQuery) {
  const sql = String(text || '');
  if (!/\bemail\b/i.test(sql)) {
    return { text: sql, params: params || [] };
  }
  if (!(await hasEmailLookupColumn(rawQuery))) {
    return { text: sql, params: params || [] };
  }

  let out = sql;
  const nextParams = Array.isArray(params) ? params.slice() : [];

  // column LIKE $n  (tests / cleanup)
  const likeRe = /((?:\w+\.)?email)\s+LIKE\s+\$(\d+)/gi;
  const likeMatches = [...out.matchAll(likeRe)];
  for (const m of likeMatches) {
    const idx = Number(m[2]) - 1;
    const pattern = nextParams[idx];
    if (typeof pattern !== 'string') continue;
    const all = await rawQuery('SELECT id, email FROM users');
    const re = likeToRegExp(pattern);
    const ids = all.rows
      .filter((row) => re.test(String(decrypt(row.email) || '')))
      .map((row) => row.id);
    const p = nextParamIndex(nextParams);
    nextParams.push(ids);
    out = out.replace(m[0], `id IN (SELECT UNNEST($${p}::int[]))`);
  }

  // column = ANY($n::text[])
  const anyRe = /((?:\w+\.)?email)\s*=\s*ANY\(\$(\d+)(?:::[^)]+)?\)/gi;
  out = out.replace(anyRe, (full, col, n) => {
    const idx = Number(n) - 1;
    const arr = nextParams[idx];
    if (!Array.isArray(arr) || !arr.every((v) => looksLikeEmail(v) || typeof v === 'string')) {
      return full;
    }
    const lookups = arr.map((v) => emailLookup(v));
    const p = nextParamIndex(nextParams);
    nextParams.push(lookups);
    return `(${col} = ANY($${n}::text[]) OR email_lookup = ANY($${p}::text[]))`;
  });

  // column IN ($1,$2,...)
  const inRe = /((?:\w+\.)?email)\s+IN\s+\((\$\d+(?:\s*,\s*\$\d+)*)\)/gi;
  out = out.replace(inRe, (full, col, list) => {
    const nums = [...list.matchAll(/\$(\d+)/g)].map((x) => Number(x[1]));
    const values = nums.map((n) => nextParams[n - 1]);
    if (!values.length || !values.every((v) => looksLikeEmail(v))) return full;
    const lookups = values.map((v) => emailLookup(v));
    const placeholders = lookups.map((lk) => {
      const p = nextParamIndex(nextParams);
      nextParams.push(lk);
      return `$${p}`;
    });
    return `(${col} IN (${list}) OR email_lookup IN (${placeholders.join(', ')}))`;
  });

  // column = $n
  const eqRe = /((?:\w+\.)?email)\s*=\s*\$(\d+)/gi;
  out = out.replace(eqRe, (full, col, n) => {
    const idx = Number(n) - 1;
    const value = nextParams[idx];
    if (!looksLikeEmail(value)) return full;
    const p = nextParamIndex(nextParams);
    nextParams.push(emailLookup(value));
    return `(${col} = $${n} OR email_lookup = $${p})`;
  });

  // column = 'literal@host'
  const litRe = /((?:\w+\.)?email)\s*=\s*'([^']+@[^']+)'/gi;
  out = out.replace(litRe, (full, col, literal) => {
    if (!looksLikeEmail(literal)) return full;
    const p = nextParamIndex(nextParams);
    nextParams.push(emailLookup(literal));
    return `(${col} = '${literal.replace(/'/g, "''")}' OR email_lookup = $${p})`;
  });

  return { text: out, params: nextParams };
}

module.exports = { rewriteEmailSql, hasEmailLookupColumn };
