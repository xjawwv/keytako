export default adminHandler(async () => {
  const { rows } = await db.query<{
    id: string; license_id: number; label: string; received_at: Date; vend_count: number
  }>(`SELECT u.id, u.license_id, l.label, u.received_at, u.vend_count
      FROM vend_uploads u JOIN licenses l ON l.id = u.license_id
      ORDER BY u.received_at DESC, u.id DESC LIMIT 50`)
  return rows
})
