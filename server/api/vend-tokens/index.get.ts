export default adminHandler(async () => {
  const { rows } = await db.query(`
    SELECT id, suffix, created_at, last_used_at, disabled
    FROM vend_api_tokens ORDER BY id DESC`)
  return rows
})
