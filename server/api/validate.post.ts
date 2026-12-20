export default defineEventHandler(async event => {
  const key = /^Bearer (TAKO-[A-Za-z0-9_-]{32})$/.exec(getHeader(event, 'authorization') ?? '')?.[1]
  if (!key) throw createError({ statusCode: 401 })
  const result = await db.query(`
    UPDATE licenses SET last_used_at = now(), uses = uses + 1
    WHERE key_hash = $1 AND NOT disabled AND (expires_at IS NULL OR expires_at > now())`, [digest(key)])
  if (!result.rowCount) throw createError({ statusCode: 403 })
  return sendNoContent(event)
})
