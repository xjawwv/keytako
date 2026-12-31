export default adminHandler(async event => {
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw createError({ statusCode: 400 })
  const body = await adminBody(event)
  let result
  if (typeof body.disabled === 'boolean' && body.days === undefined && body.reset_hwid === undefined) {
    result = await db.query('UPDATE licenses SET disabled = $1, vend_hash = CASE WHEN $1 THEN NULL ELSE vend_hash END, presence_hash = CASE WHEN $1 THEN NULL ELSE presence_hash END WHERE id = $2', [body.disabled, id])
  } else if (body.disabled === undefined && typeof body.days === 'number' && Number.isInteger(body.days) && body.days > 0 && body.days <= 3650 && body.reset_hwid === undefined) {
    result = await db.query(`UPDATE licenses SET expires_at = greatest(expires_at, now()) + $1::integer * interval '1 day'
      WHERE id = $2 AND expires_at IS NOT NULL`, [body.days, id])
  } else if (body.disabled === undefined && body.days === undefined && body.reset_hwid === true) {
    result = await db.query('UPDATE licenses SET hwid_hash = NULL, bound_at = NULL, vend_hash = NULL, presence_hash = NULL WHERE id = $1 AND hwid_hash IS NOT NULL', [id])
  } else {
    throw createError({ statusCode: 400 })
  }
  if (!result.rowCount) throw createError({ statusCode: 404 })
  return sendNoContent(event)
})
