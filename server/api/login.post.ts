import { randomBytes, timingSafeEqual } from 'node:crypto'

const failures = new Map<string, number>()
let reset = 0

export default defineEventHandler(async event => {
  await schemaReady
  const ip = getRequestIP(event) ?? 'unknown'
  if (Date.now() >= reset) {
    failures.clear()
    reset = Date.now() + 60_000
  }
  const attempts = failures.get(ip) ?? 0
  if (attempts >= 10) throw createError({ statusCode: 429 })
  const { password } = await adminBody(event)
  if (typeof password !== 'string' || !timingSafeEqual(digest(password), digest(adminPassword()))) {
    failures.set(ip, (failures.get(ip) ?? 0) + 1)
    throw createError({ statusCode: 401 })
  }
  failures.delete(ip)
  const token = randomBytes(32).toString('hex')
  await db.query('DELETE FROM sessions WHERE expires_at <= now()')
  await db.query('INSERT INTO sessions (token_hash) VALUES ($1)', [sessionHash(token)])
  setCookie(event, sessionCookie, token, {
    path: '/', httpOnly: true, sameSite: 'strict', maxAge: 8 * 3600,
    secure: process.env.SECURE_COOKIE === 'true' || getRequestProtocol(event) === 'https',
  })
  return sendNoContent(event)
})
