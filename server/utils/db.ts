import { createHash } from 'node:crypto'
import pg from 'pg'

export const db = new pg.Pool({ connectionTimeoutMillis: 3000, statement_timeout: 5000 })
db.on('error', error => console.error('PostgreSQL:', error.message))

export function digest(value: string) {
  return createHash('sha256').update(value).digest()
}
