export default adminHandler(async event => {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw createError({ statusCode: 400 })
  const { disabled, days } = await adminBody(event)
  let result
  if (typeof disabled === 'boolean' && days === undefined) {
    result = await db.query('UPDATE licenses SET disabled = $1 WHERE id = $2', [disabled, id])
  } else if (disabled === undefined && typeof days === 'number' && Number.isInteger(days) && days > 0 && days <= 3650) {
    result = await db.query(`UPDATE licenses SET expires_at = greatest(expires_at, now()) + $1::integer * interval '1 day'
      WHERE id = $2 AND expires_at IS NOT NULL`, [days, id])
  } else {
    throw createError({ statusCode: 400 })
  }
  if (!result.rowCount) throw createError({ statusCode: 404 })
  return sendNoContent(event)
})
