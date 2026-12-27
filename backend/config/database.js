const { Pool } = require('pg');
require('dotenv').config();
const { decryptPiiRows } = require('../lib/pii');
const { rewriteEmailSql } = require('../lib/piiQuery');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'graduate_network',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD,
  max: 20,
  idleTimeoutMillis: 30000,
  // Cold EC2 / first boot: 2s was too aggressive and aborted migrate-on-start.
  connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS) || 10000,
});

// Test connection
pool.on('connect', () => {
  console.log('✅ Database connected successfully');
});

// Idle client errors should not kill the API process (healthcheck / restart loops).
pool.on('error', (err) => {
  console.error('❌ Unexpected database pool error:', err.message);
});

async function runQuery(rawQuery, text, params) {
  const rewritten = await rewriteEmailSql(text, params, (sql, p) => pool.query(sql, p));
  const res = await rawQuery(rewritten.text, rewritten.params);
  if (res && Array.isArray(res.rows)) decryptPiiRows(res.rows);
  return res;
}

// Query helper
const query = async (text, params) => {
  const start = Date.now();
  try {
    const res = await runQuery((sql, p) => pool.query(sql, p), text, params);
    const duration = Date.now() - start;
    console.log('Executed query', { text, duration, rows: res.rowCount });
    return res;
  } catch (error) {
    console.error('Database query error:', error);
    throw error;
  }
};

const queryRaw = (text, params) => pool.query(text, params);

// Get a client from the pool
const getClient = async () => {
  const client = await pool.connect();
  const rawQuery = client.query.bind(client);
  const release = client.release.bind(client);

  client.query = (text, params) => runQuery(rawQuery, text, params);

  // Set a timeout of 5 seconds
  const timeout = setTimeout(() => {
    console.error('A client has been checked out for more than 5 seconds!');
  }, 5000);

  // Monkey patch the release method
  client.release = () => {
    clearTimeout(timeout);
    client.query = rawQuery;
    client.release = release;
    return release();
  };

  return client;
};

module.exports = {
  query,
  queryRaw,
  getClient,
  pool,
};
