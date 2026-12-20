import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

const url = `http://127.0.0.1:${process.env.KEYTAKO_PORT || 3100}/api`
const sql = statement => execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', 'keytako', '-v', 'ON_ERROR_STOP=1', '-c', statement])
const label = `test-${randomUUID()}`
const password = process.env.ADMIN_PASSWORD
let cookie = ''
const request = (path, body, method = 'POST') => fetch(url + path, {
  method, headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
const list = () => request(`/licenses?q=${label}`, undefined, 'GET')
const validate = key => fetch(`${url}/validate`, { method: 'POST', headers: { Authorization: `Bearer ${key}` } })

function checkClient(key, accepted) {
  if (!process.env.TAKO_EXE) return
  const result = spawnSync(process.env.TAKO_EXE, ['check-license'], { env: { ...process.env, KEYTAKO_KEY: key }, encoding: 'utf8' })
  assert.ifError(result.error)
  assert.equal(result.status, accepted ? 0 : 1, result.stderr)
  assert.match(result.stdout + result.stderr, accepted ? /license accepted/ : /invalid, expired or disabled/)
}

test('admin session, issuance, validation, suspension and renewal', async t => {
  assert.equal((await list()).status, 401)
  assert.equal((await request('/login', { password: 'wrong' })).status, 401)
  const login = await request('/login', { password })
  assert.equal(login.status, 204)
  cookie = login.headers.get('set-cookie').split(';')[0]
  t.after(async () => {
    sql(`DELETE FROM licenses WHERE label = '${label}'`)
    await request('/logout', {})
  })
  assert.equal((await request('/licenses', { label, days: -1 })).status, 400)
  assert.equal((await request('/licenses', { label: ' ', days: 0 })).status, 400)
  assert.equal((await validate('bad')).status, 401)
  assert.equal((await validate('TAKO-' + '0'.repeat(32))).status, 403)
  const { id, key } = await (await request('/licenses', { label, days: 1 })).json()
  assert.ok(Number.isInteger(id))
  const change = body => request(`/licenses/${id}`, body, 'PATCH')
  assert.equal((await validate(key)).status, 204)
  const data = await (await list()).json()
  assert.equal(data.matches, 1)
  assert.equal(data.items[0].uses, 1)
  assert.equal(data.items[0].suffix, key.slice(-6))
  assert.ok(!JSON.stringify(data).includes(key) && !('key_hash' in data.items[0]))
  checkClient(key, true)
  assert.equal((await change({ disabled: true })).status, 204)
  assert.equal((await validate(key)).status, 403)
  checkClient(key, false)
  assert.equal((await change({ disabled: false })).status, 204)
  assert.equal((await validate(key)).status, 204)
  sql(`UPDATE licenses SET expires_at = now() WHERE id = ${id} AND label = '${label}'`)
  assert.equal((await validate(key)).status, 403)
  assert.equal((await (await list()).json()).items[0].status, 'expired')
  checkClient(key, false)
  assert.equal((await change({ days: 30 })).status, 204)
  assert.equal((await validate(key)).status, 204)
  const permanent = await (await request('/licenses', { label, days: 0 })).json()
  assert.equal((await validate(permanent.key)).status, 204)
  assert.equal((await (await list()).json()).items[0].expires_at, null)
  assert.equal((await request('/logout', {})).status, 204)
  assert.equal((await list()).status, 401)
})
