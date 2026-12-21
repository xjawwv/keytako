import type { H3Event } from 'h3'

export const sessionCookie = 'keytako_session'

export function adminPassword() {
  const password = process.env.ADMIN_PASSWORD
  if (!password || password.length < 16) throw createError({ statusCode: 503, message: 'Atur ADMIN_PASSWORD minimal 16 karakter.' })
  return password
}

export function sessionHash(token: string) {
  return digest(`${adminPassword()}:${token}`)
}

export async function adminBody(event: H3Event): Promise<Record<string, unknown>> {
  if (getHeader(event, 'content-type')?.split(';')[0] !== 'application/json') throw createError({ statusCode: 415 })
  const length = Number(getHeader(event, 'content-length'))
  if (!(length > 0 && length <= 2048)) throw createError({ statusCode: 413 })
  const body = await readBody(event, { strict: true })
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw createError({ statusCode: 400 })
  return body
}

export function adminHandler<T>(handler: (event: H3Event, hash: Buffer) => Promise<T>) {
  return defineEventHandler(async event => {
    await schemaReady
    const token = getCookie(event, sessionCookie)
    if (token && /^[a-f0-9]{64}$/.test(token)) {
      const hash = sessionHash(token)
      const session = await db.query('SELECT 1 FROM sessions WHERE token_hash = $1 AND expires_at > now()', [hash])
      if (session.rowCount) return handler(event, hash)
    }
    throw createError({ statusCode: 401 })
  })
}
