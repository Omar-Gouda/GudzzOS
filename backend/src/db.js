import 'dotenv/config'
import pg from 'pg'

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 12, idleTimeoutMillis: 30_000,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined })
pool.on('error', error => console.error('Unexpected PostgreSQL pool error', error.message))
