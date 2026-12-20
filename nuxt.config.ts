export default defineNuxtConfig({
  compatibilityDate: '2026-07-01',
  devtools: { enabled: false },
  ssr: false,
  app: {
    head: {
      title: 'Keytako · Lisensi TakoProxy',
      htmlAttrs: { lang: 'id' },
      link: [{ rel: 'icon', href: '/tako.svg' }],
    },
  },
  css: ['admin-lte/dist/css/adminlte.min.css', 'bootstrap-icons/font/bootstrap-icons.css', '~/assets/main.css'],
  routeRules: {
    '/**': { headers: { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } },
    '/api/**': { headers: { 'Cache-Control': 'no-store' } },
  },
})
