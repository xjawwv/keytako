import { randomBytes } from 'node:crypto'

export default adminHandler(async () => {
  const token = `VF-${randomBytes(32).toString('base64url')}`
  const { rows } = await db.query<{ id: number }>(
    'INSERT INTO vend_api_tokens (token_hash, suffix) VALUES ($1, $2) RETURNING id',
    [digest(token), token.slice(-6)],
  )
  return { id: rows[0]!.id, token }
})
