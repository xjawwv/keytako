export default adminHandler(async event => {
  const id = Number(getRouterParam(event, 'id'))
  const body = await adminBody(event)
  if (!Number.isSafeInteger(id) || id < 1 || typeof body.disabled !== 'boolean') {
    throw createError({ statusCode: 400 })
  }
  const result = await db.query('UPDATE vend_api_tokens SET disabled = $1 WHERE id = $2', [body.disabled, id])
  if (!result.rowCount) throw createError({ statusCode: 404 })
  return { ok: true }
})
