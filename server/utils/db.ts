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
    await client.query(`CREATE TABLE IF NOT EXISTS vend_snapshots (
      world text PRIMARY KEY CHECK (world ~ '^[A-Z0-9]{1,24}$'),
      received_at timestamptz NOT NULL DEFAULT now()
    )`)
    await client.query(`CREATE TABLE IF NOT EXISTS vend_listings (
      world text NOT NULL REFERENCES vend_snapshots(world) ON DELETE CASCADE,
      x smallint NOT NULL CHECK (x BETWEEN 0 AND 255),
      y smallint NOT NULL CHECK (y BETWEEN 0 AND 255),
      item_id integer NOT NULL CHECK (item_id BETWEEN 1 AND 2147483647),
      price integer NOT NULL CHECK (price BETWEEN -1000000 AND 1000000),
      PRIMARY KEY (world, x, y)
    )`)
    await client.query('ALTER TABLE vend_listings ADD COLUMN IF NOT EXISTS item_name text')
    await client.query('CREATE INDEX IF NOT EXISTS vend_listings_item_id_idx ON vend_listings (item_id)')
    await client.query(`CREATE TABLE IF NOT EXISTS vend_uploads (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      license_id integer NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
      received_at timestamptz NOT NULL,
      vend_count integer NOT NULL CHECK (vend_count BETWEEN 0 AND 1000)
    )`)
    await client.query(`ALTER TABLE licenses
      ADD COLUMN IF NOT EXISTS vend_hash bytea UNIQUE,
      ADD COLUMN IF NOT EXISTS presence_hash bytea UNIQUE,
      ADD COLUMN IF NOT EXISTS session_until timestamptz,
      ADD COLUMN IF NOT EXISTS vend_window timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN IF NOT EXISTS vend_requests integer NOT NULL DEFAULT 0`)
    await client.query(`CREATE TABLE IF NOT EXISTS tako_sightings (
      world text NOT NULL CHECK (world ~ '^[A-Z0-9]{1,24}$'),
      role text NOT NULL CHECK (role IN ('Moderator', 'Guardian')),
      seen_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (world, role)
    )`)
    await client.query('CREATE INDEX IF NOT EXISTS tako_sightings_time ON tako_sightings (seen_at DESC)')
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
