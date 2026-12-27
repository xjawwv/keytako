export default adminHandler(async event => {
  const { q = '', page = '1', sort = 'latest' } = getQuery(event)
  if (typeof q !== 'string' || q.length > 128 || typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page) ||
      (sort !== 'latest' && sort !== 'price')) throw createError({ statusCode: 400 })
  const size = 25
  const { rows } = await db.query<{
    world: string; x: number; y: number; item_id: number; item_name: string | null; price: number; received_at: Date
  }>(`SELECT world, x, y, item_id, item_name, price, received_at
      FROM vend_listings JOIN vend_snapshots USING (world)
      WHERE price <> 0 AND ($1 = '' OR strpos(lower(world), lower($1)) > 0
        OR strpos(lower(item_name), lower($1)) > 0 OR item_id::text = $1)
      ORDER BY ${sort === 'price' ? 'price, ' : ''}received_at DESC, world, y, x
      LIMIT $2 OFFSET $3`, [q.trim(), size + 1, (Number(page) - 1) * size])
  return { items: rows.slice(0, size), more: rows.length > size }
})
