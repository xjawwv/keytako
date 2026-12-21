interface License {
  id: number
  label: string
  suffix: string
  created_at: string
  expires_at: string | null
  last_used_at: string | null
  uses: number
  hwid_bound: boolean
  status: 'active' | 'expired' | 'disabled'
}

export default adminHandler(async event => {
  const { q = '', status = '', page = '1' } = getQuery(event)
  if (typeof q !== 'string' || q.length > 80 || typeof status !== 'string' ||
      !['', 'active', 'expired', 'disabled'].includes(status) || typeof page !== 'string' || !/^[1-9]\d{0,7}$/.test(page)) {
    throw createError({ statusCode: 400 })
  }
  const size = 12
  const result = await db.query<{
    total: number, active: number, expired: number, disabled: number, matches: number, items: License[]
  }>(`
    WITH filtered AS (
      SELECT * FROM license_list WHERE ($1 = '' OR status = $1)
        AND (strpos(lower(label), lower($2)) > 0 OR strpos(lower(suffix), lower($2)) > 0)
    )
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE status = 'active')::int AS active,
           count(*) FILTER (WHERE status = 'expired')::int AS expired,
           count(*) FILTER (WHERE status = 'disabled')::int AS disabled,
           (SELECT count(*)::int FROM filtered) AS matches,
           (SELECT coalesce(json_agg(l), '[]') FROM (SELECT * FROM filtered ORDER BY id DESC LIMIT $3 OFFSET $4) l) AS items
    FROM license_list`, [status, q.trim(), size, (Number(page) - 1) * size])
  return { ...result.rows[0]!, size }
})
