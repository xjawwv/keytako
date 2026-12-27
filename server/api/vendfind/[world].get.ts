export default adminHandler(async event => {
  const world = getRouterParam(event, 'world')
  if (!world || !/^[A-Z0-9]{1,24}$/.test(world)) throw createError({ statusCode: 400 })
  // Reconstruct only the accepted snapshot fields, never headers or arbitrary client JSON.
  const { rows } = await db.query<{
    received_at: Date
    vends: { x: number; y: number; item_id: number; item_name?: string; price: number }[]
  }>(`
    SELECT received_at, coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'x', x, 'y', y, 'item_id', item_id, 'item_name', item_name, 'price', price
    )) ORDER BY y, x) FILTER (WHERE x IS NOT NULL), '[]') AS vends
    FROM vend_snapshots LEFT JOIN vend_listings USING (world)
    WHERE world = $1 GROUP BY received_at`, [world])
  const snapshot = rows[0]
  if (!snapshot) throw createError({ statusCode: 404 })
  return { received_at: snapshot.received_at, body: { schema_version: 1, world, vends: snapshot.vends } }
})
