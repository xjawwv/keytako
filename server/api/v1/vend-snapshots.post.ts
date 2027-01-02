type Vend = { x: number; y: number; item_id: number; item_name?: string; price: number }

export default defineEventHandler(async event => {
  await schemaReady
  if (getHeader(event, 'content-type')?.split(';')[0] !== 'application/json') {
    throw createError({ statusCode: 415 })
  }
  const length = Number(getHeader(event, 'content-length'))
  if (!Number.isSafeInteger(length) || length < 1 || length > 128 * 1024) {
    throw createError({ statusCode: 413, message: 'Payload harus 1–128 KB.' })
  }
  const rawToken = getHeader(event, 'x-api-key')
  if (!rawToken || !/^VF-[a-f0-9]{64}$/.test(rawToken)) throw createError({ statusCode: 401 })

  const { rows } = await db.query<{ id: number; allowed: boolean }>(`
    UPDATE licenses SET
      vend_requests = CASE WHEN vend_window <= now() - interval '1 minute' THEN 1 ELSE least(vend_requests + 1, 31) END,
      vend_window = CASE WHEN vend_window <= now() - interval '1 minute' THEN now() ELSE vend_window END
    WHERE vend_hash = $1 AND session_until > now() AND NOT disabled AND hwid_hash IS NOT NULL AND (expires_at IS NULL OR expires_at > now())
    RETURNING id, vend_requests <= 30 AS allowed`, [digest(rawToken)])
  if (!rows.length) throw createError({ statusCode: 401 })
  if (!rows[0]!.allowed) throw createError({ statusCode: 429, message: 'Batas upload 30 per menit.' })

  let body: unknown
  try { body = JSON.parse((await readRawBody(event)) || '') }
    catch { throw createError({ statusCode: 400, message: 'JSON tidak valid.' }) }
  const client = await db.connect()
  try {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw createError({ statusCode: 400 })
    const data = body as Record<string, unknown>
    const world = typeof data.world === 'string' ? data.world.toUpperCase() : ''
    const vends = data.vends
    if (data.schema_version !== 1 || !/^[A-Z0-9]{1,24}$/.test(world) ||
        !Array.isArray(vends) || vends.length > 1000) throw createError({ statusCode: 400 })

    const seen = new Set<string>()
    for (const vend of vends as unknown[]) {
      if (!vend || typeof vend !== 'object' || Array.isArray(vend)) throw createError({ statusCode: 400 })
      const v = vend as Partial<Vend>
      if (v.item_name !== undefined && (typeof v.item_name !== 'string' || !v.item_name.trim() ||
          Buffer.byteLength(v.item_name) > 128 || /\p{Cc}/u.test(v.item_name))) throw createError({ statusCode: 400 })
      if (!Number.isInteger(v.x) || v.x! < 0 || v.x! > 255 || !Number.isInteger(v.y) || v.y! < 0 || v.y! > 255 ||
          !Number.isInteger(v.item_id) || v.item_id! < 1 || v.item_id! > 2147483647 ||
          !Number.isInteger(v.price) || Math.abs(v.price!) > 1000000) throw createError({ statusCode: 400 })
      const position = `${v.x}:${v.y}`
      if (seen.has(position)) throw createError({ statusCode: 400, message: 'Koordinat vend duplikat.' })
      seen.add(position)
    }

    await client.query('BEGIN')
    const snapshot = await client.query<{ received_at: Date }>(`
      INSERT INTO vend_snapshots (world) VALUES ($1)
      ON CONFLICT (world) DO UPDATE SET received_at = now()
      RETURNING received_at`, [world])
    await client.query('DELETE FROM vend_listings WHERE world = $1', [world])
    for (const vend of vends as Vend[]) {
      await client.query('INSERT INTO vend_listings (world, x, y, item_id, price, item_name) VALUES ($1, $2, $3, $4, $5, $6)',
        [world, vend.x, vend.y, vend.item_id, vend.price, vend.item_name?.trim() ?? null])
    }
    await client.query('INSERT INTO vend_uploads (license_id, received_at, vend_count) VALUES ($1, $2, $3)',
      [rows[0]!.id, snapshot.rows[0]!.received_at, vends.length])
    await client.query('DELETE FROM vend_uploads WHERE id <= (SELECT id FROM vend_uploads ORDER BY id DESC OFFSET 50 LIMIT 1)')
    await client.query('COMMIT')
    return { ok: true, world, accepted_vends: vends.length, received_at: Math.floor(snapshot.rows[0]!.received_at.getTime() / 1000) }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})
