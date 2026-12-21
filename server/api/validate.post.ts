import type { H3Event } from 'h3'

const messages = {
  invalid: 'Key lisensi tidak ditemukan atau tidak valid.',
  expired: 'Lisensi sudah kedaluwarsa. Hubungi administrator untuk memperpanjangnya.',
  disabled: 'Lisensi dinonaktifkan oleh administrator.',
} as const

function rejection(event: H3Event, reason: keyof typeof messages) {
  setResponseStatus(event, 403)
  return { valid: false, reason: `LICENSE_${reason.toUpperCase()}`, message: messages[reason] }
}

export default defineEventHandler(async event => {
  const key = /^Bearer (TAKO-[A-Za-z0-9_-]{32})$/.exec(getHeader(event, 'authorization') ?? '')?.[1]
  if (!key) return rejection(event, 'invalid')

  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const result = await client.query<{ disabled: boolean; expires_at: Date | null }>(
      'SELECT disabled, expires_at FROM licenses WHERE key_hash = $1 FOR UPDATE', [digest(key)],
    )
    const license = result.rows[0]
    if (!license) {
      await client.query('ROLLBACK')
      return rejection(event, 'invalid')
    }
    if (license.disabled) {
      await client.query('ROLLBACK')
      return rejection(event, 'disabled')
    }
    if (license.expires_at && license.expires_at <= new Date()) {
      await client.query('ROLLBACK')
      return rejection(event, 'expired')
    }
    await client.query('UPDATE licenses SET last_used_at = now(), uses = uses + 1 WHERE key_hash = $1', [digest(key)])
    await client.query('COMMIT')
    return sendNoContent(event)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})
