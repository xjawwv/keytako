import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const secret = () => randomBytes(24).toString('hex')
writeFileSync('.env', `POSTGRES_PASSWORD=${secret()}
ADMIN_PASSWORD=${secret()}
KEYTAKO_PORT=3100
`, { flag: 'wx', mode: 0o600 })
console.log('Konfigurasi tersimpan di .env. Gunakan ADMIN_PASSWORD untuk masuk ke Keytako.')
