export default adminHandler(async (event, hash) => {
  await adminBody(event)
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash])
  deleteCookie(event, sessionCookie, { path: '/' })
  return sendNoContent(event)
})
