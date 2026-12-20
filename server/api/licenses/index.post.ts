import { randomBytes } from 'node:crypto'

export default adminHandler(async event => {
  const { label, days } = await adminBody(event)
  if (typeof label !== 'string' || !label.trim() || label.length > 80 ||
      typeof days !== 'number' || !Number.isInteger(days) || days < 0 || days > 3650) {
    throw createError({ statusCode: 400 })
  }
  const key = `TAKO-${randomBytes(24).toString('base64url')}`
  const { rows } = await db.query<{ id: number }>(`
    INSERT INTO licenses (label, key_hash, suffix, expires_at)
    VALUES ($1, $2, $3, now() + nullif($4::integer, 0) * interval '1 day') RETURNING id`,
  [label.trim(), digest(key), key.slice(-6), days])
  return { id: rows[0]!.id, key }
})
