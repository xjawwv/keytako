export default adminHandler(async event => {
  const page = getRouterParam(event, 'page')
  if (!page || !/^\d{1,2}$/.test(page)) throw createError({ statusCode: 404 })
  const png = await useStorage('assets:server').getItemRaw<Buffer>(`vend/${page}.png`)
  if (!png) throw createError({ statusCode: 404 })
  setHeader(event, 'Content-Type', 'image/png')
  return png
})
