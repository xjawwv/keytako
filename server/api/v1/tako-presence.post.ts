type Appearance = { outfit: number[]; title: number }
type Presence = Appearance & { room: string; player: string; at: number }
const online = new Map<number, Presence>()
const validHash = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)

export default defineEventHandler(async event => {
  const key = getHeader(event, 'x-api-key')
  if (!validHash(key)) throw createError({ statusCode: 401 })
  const length = Number(getHeader(event, 'content-length'))
  if (!Number.isSafeInteger(length) || length < 1 || length > 512) throw createError({ statusCode: 413 })
  if (getHeader(event, 'content-type') !== 'application/json') throw createError({ statusCode: 415 })
  const body = await readBody(event)
  if (!validHash(body?.room) || !validHash(body.player) || !Array.isArray(body.outfit) ||
      (body.title !== undefined && (!Number.isInteger(body.title) || body.title < 0 || body.title > 8)) ||
      body.outfit.length !== 9 || !body.outfit.every((id: number) => Number.isInteger(id) && id >= 0 && id <= 65535)) {
    throw createError({ statusCode: 400 })
  }
  await schemaReady
  const { rows } = await db.query<{ id: number }>(`SELECT id FROM licenses WHERE presence_hash = $1
    AND session_until > now() AND NOT disabled AND hwid_hash IS NOT NULL AND (expires_at IS NULL OR expires_at > now())`, [digest(key)])
  const license = rows[0]?.id
  if (license == null) throw createError({ statusCode: 401 })
  const now = Date.now()
  if (now - (online.get(license)?.at ?? 0) < 2000) throw createError({ statusCode: 429 })
  online.set(license, { room: body.room, player: body.player, outfit: body.outfit, title: body.title ?? 0, at: now })
  const peers: Record<string, number[] | Appearance> = {}
  let count = 0
  for (const [id, entry] of online) {
    if (now - entry.at >= 12000) online.delete(id)
    else if (entry.room === body.room && entry.player !== body.player && count++ < 200) {
      // V4 clients expect only the nine clothing slots.
      peers[entry.player] = body.title === undefined ? entry.outfit : { outfit: entry.outfit, title: entry.title }
    }
  }
  setHeader(event, 'Cache-Control', 'no-store')
  return peers
})
