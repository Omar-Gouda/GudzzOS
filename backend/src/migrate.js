import 'dotenv/config'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pool } from './db.js'

await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
const files = (await readdir(resolve('migrations'))).filter(file => /^\d+_.+\.sql$/.test(file)).sort()
for (const file of files) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const existing = await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [file])
    if (!existing.rowCount) {
      await client.query(await readFile(resolve('migrations', file), 'utf8'))
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [file])
      console.log(`Applied ${file}`)
    } else console.log(`Already applied ${file}`)
    await client.query('COMMIT')
  } catch (error) { await client.query('ROLLBACK'); throw error }
  finally { client.release() }
}
await pool.end()
