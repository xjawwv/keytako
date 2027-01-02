import { generateKeyPairSync, createPrivateKey, createPublicKey } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const path = new URL('../.env.signing', import.meta.url)
if (!existsSync(path)) {
  const { privateKey } = generateKeyPairSync('ed25519')
  const der = privateKey.export({ format: 'der', type: 'pkcs8' })
  writeFileSync(path, `KEYTAKO_SIGNING_KEY=${der.toString('base64')}\n`, { flag: 'wx', mode: 0o600 })
}
const value = /^KEYTAKO_SIGNING_KEY=(\S+)$/m.exec(readFileSync(path, 'utf8'))?.[1]
if (!value) throw new Error('Invalid signing configuration')
const key = createPrivateKey({ key: Buffer.from(value, 'base64'), format: 'der', type: 'pkcs8' })
if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected Ed25519 key')
const { x } = createPublicKey(key).export({ format: 'jwk' })
console.log(Buffer.from(x, 'base64url').toString('hex'))
