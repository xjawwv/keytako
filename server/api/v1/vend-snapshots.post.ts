type Vend = { x: number; y: number; item_id: number; price: number }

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
  if (!rawToken || rawToken.length > 128) throw createError({ statusCode: 401 })

  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const tokenResult = await client.query<{ id: number }>(
      'SELECT id FROM vend_api_tokens WHERE token_hash = $1 AND disabled = false FOR UPDATE',
      [digest(rawToken)],
    )
    const token = tokenResult.rows[0]
    if (!token) throw createError({ statusCode: 401 })

    const limit = await client.query<{ allowed: boolean }>(`
      UPDATE vend_api_tokens
      SET rate_window_at = CASE WHEN rate_window_at <= now() - interval '1 minute' THEN now() ELSE rate_window_at END,
          request_count = CASE WHEN rate_window_at <= now() - interval '1 minute' THEN 1 ELSE request_count + 1 END,
          last_used_at = now()
      WHERE id = $1
      RETURNING request_count <= 30 AS allowed`, [token.id])
    const allowed = limit.rows[0]!.allowed
    await client.query('COMMIT')
    if (!allowed) throw createError({ statusCode: 429, message: 'Batas upload 30 per menit.' })

    let body: unknown
    try { body = JSON.parse((await readRawBody(event)) || '') }
    catch { throw createError({ statusCode: 400, message: 'JSON tidak valid.' }) }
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
      await client.query('INSERT INTO vend_listings (world, x, y, item_id, price) VALUES ($1, $2, $3, $4, $5)',
        [world, vend.x, vend.y, vend.item_id, vend.price])
    }
    await client.query('COMMIT')
    return { ok: true, world, accepted_vends: vends.length, received_at: Math.floor(snapshot.rows[0]!.received_at.getTime() / 1000) }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
})
