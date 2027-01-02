// Rate limits are per authenticated license, separate from outfit updates.
const requests = new Map<number, { start: number; reads: number; reports: number }>()

export default defineEventHandler(async event => {
  const key = getHeader(event, 'x-api-key')
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw createError({ statusCode: 401 })
  const length = Number(getHeader(event, 'content-length'))
  if (!Number.isSafeInteger(length) || length < 2 || length > 128) throw createError({ statusCode: 413 })
  if (getHeader(event, 'content-type') !== 'application/json') throw createError({ statusCode: 415 })
  const body = await readBody(event)
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw createError({ statusCode: 400 })
  const report = Object.keys(body).length !== 0
  if (report && (Object.keys(body).length !== 2 || typeof body.world !== 'string' ||
      !/^[A-Z0-9]{1,24}$/.test(body.world) || !['Moderator', 'Guardian'].includes(body.role))) {
    throw createError({ statusCode: 400 })
  }
  await schemaReady
  const { rows } = await db.query<{ id: number }>(`SELECT id FROM licenses WHERE presence_hash = $1
    AND session_until > now() AND NOT disabled AND hwid_hash IS NOT NULL AND (expires_at IS NULL OR expires_at > now())`, [digest(key)])
  const id = rows[0]?.id
  if (id == null) throw createError({ statusCode: 401 })
  const now = Date.now()
  let window = requests.get(id)
  if (!window || now - window.start >= 60000) {
    window = { start: now, reads: 0, reports: 0 }
    requests.set(id, window)
  }
  if (report ? ++window.reports > 6 : ++window.reads > 20) throw createError({ statusCode: 429 })
  setHeader(event, 'Cache-Control', 'no-store')
  if (report) {
    await db.query(`INSERT INTO tako_sightings (world, role) VALUES ($1, $2)
      ON CONFLICT (world, role) DO UPDATE SET seen_at = excluded.seen_at
      WHERE tako_sightings.seen_at <= now() - interval '5 minutes'`, [body.world, body.role])
    await db.query(`DELETE FROM tako_sightings WHERE seen_at < now() - interval '7 days'`)
    return sendNoContent(event)
  }
  return (await db.query(`SELECT world, role, to_char(seen_at AT TIME ZONE 'Asia/Jakarta', 'DD/MM HH24:MI') AS stamp
    FROM tako_sightings WHERE seen_at >= now() - interval '7 days'
    ORDER BY seen_at DESC, world, role LIMIT 40`)).rows
})
