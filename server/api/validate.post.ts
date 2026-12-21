import type { H3Event } from 'h3'

const messages = {
  invalid: 'Key lisensi tidak ditemukan atau tidak valid.',
  expired: 'Lisensi sudah kedaluwarsa. Hubungi administrator untuk memperpanjangnya.',
  disabled: 'Lisensi dinonaktifkan oleh administrator.',
  device_mismatch: 'Lisensi ini terkunci pada perangkat lain. Hubungi administrator untuk mereset HWID.',
} as const

function rejection(event: H3Event, reason: keyof typeof messages) {
  setResponseStatus(event, 403)
  return { valid: false, reason: `LICENSE_${reason.toUpperCase()}`, message: messages[reason] }
}

export default defineEventHandler(async event => {
  await schemaReady
  const key = /^Bearer (TAKO-[A-Za-z0-9_-]{32})$/.exec(getHeader(event, 'authorization') ?? '')?.[1]
  const hwid = getHeader(event, 'x-keytako-hwid')
  if (!key) return rejection(event, 'invalid')
  if (!hwid || !/^[a-f0-9]{64}$/.test(hwid)) throw createError({ statusCode: 400, message: 'A valid HWID fingerprint is required.' })
  const hwidHash = digest(hwid)

  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const result = await client.query<{ disabled: boolean; expires_at: Date | null; hwid_hash: Buffer | null }>(
      'SELECT disabled, expires_at, hwid_hash FROM licenses WHERE key_hash = $1 FOR UPDATE', [digest(key)],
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
    if (license.hwid_hash && !license.hwid_hash.equals(hwidHash)) {
      await client.query('ROLLBACK')
      return rejection(event, 'device_mismatch')
    }
    await client.query(`UPDATE licenses SET hwid_hash = coalesce(hwid_hash, $2), bound_at = coalesce(bound_at, now()), last_used_at = now(), uses = uses + 1
      WHERE key_hash = $1`, [digest(key), hwidHash])
    await client.query('COMMIT')
    return sendNoContent(event)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})
