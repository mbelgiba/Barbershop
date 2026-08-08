import pg from 'pg';
import { readFile } from 'node:fs/promises';

if (!process.env.DATABASE_URL) throw Error('Задайте DATABASE_URL перед миграцией PostgreSQL');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: false } });
try {
  await pool.query(await readFile(new URL('./postgres-schema.sql', import.meta.url), 'utf8'));
  console.log('PostgreSQL schema applied');
} finally { await pool.end(); }
