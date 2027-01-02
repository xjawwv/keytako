export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'private, no-store')
  const token = getHeader(event, 'x-api-key')
  if (!token || !/^VF-[a-f0-9]{64}$/.test(token)) throw createError({ statusCode: 401 })
  const unavailable = () => { throw createError({ statusCode: 503, message: 'VendFind unavailable' }) }
  await schemaReady.catch(unavailable)
  const license = await db.query(`
    SELECT 1 FROM licenses WHERE vend_hash = $1 AND NOT disabled AND session_until > now()
      AND hwid_hash IS NOT NULL AND (expires_at IS NULL OR expires_at > now())`, [digest(token)]).catch(unavailable)
  if (!license.rowCount) throw createError({ statusCode: 401 })

  const raw = getQuery(event).item_id
  if (typeof raw !== 'string' || !/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > 65535) {
    throw createError({ statusCode: 400, message: 'Invalid item_id' })
  }
  // Negative prices are items per WL, so -10 is cheaper than -2 or +1.
  const { rows } = await db.query(`
      SELECT l.world, l.item_id, min(l.price) AS price,
             floor(extract(epoch FROM s.received_at))::double precision AS observed_at
      FROM vend_listings l JOIN vend_snapshots s USING (world)
      WHERE l.item_id = $1 AND l.price <> 0
      GROUP BY l.world, l.item_id, s.received_at
      ORDER BY min(l.price), s.received_at DESC, l.world
      LIMIT 50`, [Number(raw)]).catch(unavailable)
  return { results: rows }
})
