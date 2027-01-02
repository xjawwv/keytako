import type { H3Event } from 'h3'
import { createPrivateKey, randomBytes, sign } from 'node:crypto'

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
  setHeader(event, 'Cache-Control', 'no-store')
  const key = /^Bearer (TAKO-[A-Za-z0-9_-]{32}|[a-f0-9]{64})$/.exec(getHeader(event, 'authorization') ?? '')?.[1]
  const hwid = getHeader(event, 'x-keytako-hwid')
  if (!key) return rejection(event, 'invalid')
  if (!hwid || !/^[a-f0-9]{64}$/.test(hwid)) throw createError({ statusCode: 400, message: 'A valid HWID fingerprint is required.' })
  const nonce = getHeader(event, 'x-keytako-nonce')
  if (!nonce || !/^[a-f0-9]{64}$/.test(nonce)) throw createError({ statusCode: 400 })
  const renewal = !key.startsWith('TAKO-')
  const probe = getHeader(event, 'x-keytako-probe') === '1'
  const secret = process.env.KEYTAKO_SIGNING_KEY
  if (!secret) throw createError({ statusCode: 503 })
  const signer = createPrivateKey({ key: Buffer.from(secret, 'base64'), type: 'pkcs8', format: 'der' })
  if (signer.asymmetricKeyType !== 'ed25519') throw createError({ statusCode: 503 })
  const hwidHash = digest(hwid)
  const vendKey = getHeader(event, 'x-vendfind-key')
  if (renewal && (probe || vendKey !== undefined)) throw createError({ statusCode: 400 })
  if (vendKey !== undefined && !/^VF-[a-f0-9]{64}$/.test(vendKey)) throw createError({ statusCode: 400 })

  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const result = await client.query<{ key_hash: Buffer; disabled: boolean; expires_at: Date | null; hwid_hash: Buffer | null; session_until: Date | null }>(
      `SELECT key_hash, disabled, expires_at, hwid_hash, session_until FROM licenses
       WHERE ${renewal ? 'presence_hash' : 'key_hash'} = $1 FOR UPDATE`, [digest(key)],
    )
    const license = result.rows[0]
    if (!license || (renewal && (!license.hwid_hash || !license.session_until || license.session_until <= new Date()))) {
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
    const session = probe ? '' : renewal ? key : randomBytes(32).toString('hex')
    const until = Math.floor(Math.min(Date.now() + 900_000, license.expires_at?.getTime() ?? Infinity) / 1000)
    const payload = ['keytako-v1', nonce, license.key_hash.toString('hex'), hwid, session, until].join('\n')
    const signature = sign(null, Buffer.from(payload), signer).toString('hex')
    if (renewal) {
      await client.query('UPDATE licenses SET session_until = to_timestamp($2) WHERE key_hash = $1', [license.key_hash, until])
    } else if (!probe) {
      await client.query(`UPDATE licenses SET hwid_hash = coalesce(hwid_hash, $2), bound_at = coalesce(bound_at, now()), last_used_at = now(), uses = uses + 1, vend_hash = $3, presence_hash = $4, session_until = to_timestamp($5)
        WHERE key_hash = $1`, [license.key_hash, hwidHash, vendKey ? digest(vendKey) : null, digest(session), until])
    }
    await client.query('COMMIT')
    if (session) setHeader(event, 'x-keytako-session', session)
    setHeader(event, 'x-keytako-until', String(until))
    setHeader(event, 'x-keytako-signature', signature)
    return sendNoContent(event)
  } catch (error) {
    await client.query('ROLLBACK')
    if ((error as { code?: string }).code === '23505') throw createError({ statusCode: 409 })
    throw error
  } finally {
    client.release()
  }
})
