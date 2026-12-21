import { createHash } from 'node:crypto'
import pg from 'pg'

export const db = new pg.Pool({ connectionTimeoutMillis: 3000, statement_timeout: 5000 })
db.on('error', error => console.error('PostgreSQL:', error.message))

export const schemaReady = (async () => {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    await client.query('ALTER TABLE licenses ADD COLUMN IF NOT EXISTS hwid_hash bytea')
    await client.query('ALTER TABLE licenses ADD COLUMN IF NOT EXISTS bound_at timestamptz')
    await client.query('DROP VIEW IF EXISTS license_list')
    await client.query(`CREATE VIEW license_list AS
      SELECT id, label, suffix, created_at, expires_at, last_used_at, uses, hwid_hash IS NOT NULL AS hwid_bound,
        CASE WHEN disabled THEN 'disabled'
             WHEN expires_at <= now() THEN 'expired'
             ELSE 'active' END AS status
      FROM licenses`)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})()

export function digest(value: string) {
  return createHash('sha256').update(value).digest()
}
