/*
  Run a SQL file against Supabase Postgres.
  Usage: node backend/scripts/runSql.js
  Env:
    SUPABASE_DB_CONNECTION_STRING=postgresql://...
    SUPABASE_DB_PASSWORD=... (used with SUPABASE_URL)
    SUPABASE_URL=https://<ref>.supabase.co
    SQL_FILE=path/to/file.sql (optional)
*/

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const sqlFile = process.env.SQL_FILE || path.join(__dirname, '..', 'sql', 'seed.sql');
const connectionStringFromEnv = process.env.SUPABASE_DB_CONNECTION_STRING;

const buildConnectionString = () => {
  if (connectionStringFromEnv) {
    return connectionStringFromEnv;
  }

  const supabaseUrl = process.env.SUPABASE_URL || '';
  const password = process.env.SUPABASE_DB_PASSWORD || '';
  const match = supabaseUrl.match(/https?:\/\/([^.]+)\.supabase\.co/i);

  if (!match || !password) {
    return null;
  }

  const ref = match[1];
  const host = `db.${ref}.supabase.co`;
  const user = 'postgres';
  const database = 'postgres';
  const encodedPassword = encodeURIComponent(password);
  return `postgresql://${user}:${encodedPassword}@${host}:5432/${database}`;
};

const run = async () => {
  const connectionString = buildConnectionString();

  if (!connectionString) {
    console.log('Missing SUPABASE_DB_CONNECTION_STRING or SUPABASE_DB_PASSWORD + SUPABASE_URL.');
    process.exit(1);
  }

  if (!fs.existsSync(sqlFile)) {
    console.log(`SQL file not found: ${sqlFile}`);
    process.exit(1);
  }

  const sql = fs.readFileSync(sqlFile, 'utf8');

  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });

  try {
    await client.connect();
    await client.query(sql);
    console.log('SQL executed successfully.');
  } catch (error) {
    console.error('SQL execution failed:', error.message || error);
    process.exit(1);
  } finally {
    await client.end();
  }
};

run();
