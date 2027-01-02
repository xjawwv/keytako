import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'

const url = new URL('/api', process.env.KEYTAKO_URL || `http://127.0.0.1:${process.env.KEYTAKO_PORT || 3100}`).href
const sql = statement => execFileSync('docker', ['compose', 'exec', '-T', 'db', 'psql', '-U', 'keytako', '-v', 'ON_ERROR_STOP=1', '-c', statement])
const bindFingerprint = (id, value) => sql(`UPDATE licenses SET hwid_hash = decode('${value}', 'hex'), bound_at = now() WHERE id = ${id}`)
const label = `test-${randomUUID()}`
const password = process.env.ADMIN_PASSWORD
let cookie = ''
const request = (path, body, method = 'POST') => fetch(url + path, {
  method, headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
const list = () => request(`/licenses?q=${label}`, undefined, 'GET')
const fingerprint = (name = 'device-a') => createHash('sha256').update(name).digest('hex')
const deviceHwid = () => {
  if (process.platform !== 'win32') return fingerprint()
  const value = execFileSync('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8' })
    .match(/MachineGuid\s+REG_SZ\s+(.+?)\s*$/m)?.[1]?.trim().toLowerCase()
  assert.ok(value, 'MachineGuid must be readable for the Windows client test')
  return createHash('sha256').update(value).digest('hex')
}
const validate = (key, hwid = deviceHwid()) => fetch(`${url}/validate`, {
  method: 'POST', headers: { Authorization: `Bearer ${key}`, 'X-Keytako-Hwid': hwid, 'X-Keytako-Nonce': randomBytes(32).toString('hex') },
})
const rejection = async (key, reason, hwid = fingerprint()) => {
  const response = await validate(key, hwid)
  assert.equal(response.status, 403)
  assert.deepEqual(await response.json(), {
    valid: false,
    reason,
    message: ({
      LICENSE_INVALID: 'Key lisensi tidak ditemukan atau tidak valid.',
      LICENSE_EXPIRED: 'Lisensi sudah kedaluwarsa. Hubungi administrator untuk memperpanjangnya.',
      LICENSE_DISABLED: 'Lisensi dinonaktifkan oleh administrator.',
      LICENSE_DEVICE_MISMATCH: 'Lisensi ini terkunci pada perangkat lain. Hubungi administrator untuk mereset HWID.',
    })[reason],
  })
}

function checkClient(key, accepted, reason) {
  if (!process.env.TAKO_EXE) return
  const result = spawnSync(process.env.TAKO_EXE, ['check-license'], { env: { ...process.env, KEYTAKO_KEY: key, RUST_LOG: 'info' }, encoding: 'utf8' })
  assert.ifError(result.error)
  assert.equal(result.status, accepted ? 0 : 1, result.stderr)
  assert.match(result.stdout + result.stderr, accepted ? /license accepted/ : /Masukkan Keytako key/)
  if (reason) assert.match(result.stdout + result.stderr, reason)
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
  await rejection('TAKO-' + '0'.repeat(32), 'LICENSE_INVALID')
  await rejection('invalid', 'LICENSE_INVALID')
  assert.equal((await fetch(`${url}/validate`, { method: 'POST', headers: { Authorization: `Bearer ${'TAKO-' + '0'.repeat(32)}` } })).status, 400)
  assert.equal((await validate('TAKO-' + '0'.repeat(32), 'not-a-fingerprint')).status, 400)
  const { id, key } = await (await request('/licenses', { label, days: 1 })).json()
  assert.ok(Number.isInteger(id))
  const change = body => request(`/licenses/${id}`, body, 'PATCH')
  const initial = await validate(key)
  assert.equal(initial.status, 204)
  const session = initial.headers.get('x-keytako-session')
  assert.match(session, /^[a-f0-9]{64}$/)
  assert.match(initial.headers.get('x-keytako-signature'), /^[a-f0-9]{128}$/)
  assert.equal((await validate(session)).status, 204)
  assert.equal((await validate(session, fingerprint('device-b'))).status, 403)
  await rejection(key, 'LICENSE_DEVICE_MISMATCH', fingerprint('device-b'))
  assert.equal((await (await list()).json()).items[0].hwid_bound, true)
  const data = await (await list()).json()
  assert.equal(data.matches, 1)
  assert.equal(data.items[0].uses, 1)
  assert.equal(data.items[0].suffix, key.slice(-6))
  assert.ok(!JSON.stringify(data).includes(key) && !('key_hash' in data.items[0]))
  checkClient(key, true)
  checkClient('TAKO-' + '0'.repeat(32), false, /Key tidak ditemukan atau tidak valid/)
  await rejection(key, 'LICENSE_DEVICE_MISMATCH', fingerprint('device-b'))
  assert.equal((await change({ disabled: true })).status, 204)
  assert.equal((await validate(session)).status, 403)
  await rejection(key, 'LICENSE_DISABLED')
  checkClient(key, false, /Key dinonaktifkan oleh administrator/)
  assert.equal((await change({ disabled: false })).status, 204)
  assert.equal((await validate(session)).status, 403)
  assert.equal((await validate(key)).status, 204)
  sql(`UPDATE licenses SET expires_at = now() WHERE id = ${id} AND label = '${label}'`)
  await rejection(key, 'LICENSE_EXPIRED')
  assert.equal((await (await list()).json()).items[0].status, 'expired')
  checkClient(key, false, /Key sudah kedaluwarsa/)
  assert.equal((await change({ days: 30 })).status, 204)
  assert.equal((await validate(key)).status, 204)
  bindFingerprint(id, fingerprint('device-b'))
  await rejection(key, 'LICENSE_DEVICE_MISMATCH', deviceHwid())
  checkClient(key, false, /Key terkunci pada perangkat lain/)
  assert.equal((await change({ reset_hwid: true })).status, 204)
  assert.equal((await (await list()).json()).items[0].hwid_bound, false)
  assert.equal((await validate(key)).status, 204)
  assert.equal((await (await list()).json()).items[0].hwid_bound, true)
  const world = randomBytes(12).toString('hex').toUpperCase()
  t.after(() => sql(`DELETE FROM vend_snapshots WHERE world = '${world}'`))
  const generate = () => `VF-${randomBytes(32).toString('hex')}`
  const register = token => fetch(`${url}/validate`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'X-Keytako-Hwid': deviceHwid(), 'X-VendFind-Key': token, 'X-Keytako-Nonce': randomBytes(32).toString('hex') },
  })
  const upload = (token, vends = []) => fetch(`${url}/v1/vend-snapshots`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': token },
    body: JSON.stringify({ schema_version: 1, world, vends }),
  })
  const first = generate(), second = generate()
  assert.equal((await upload(first)).status, 401)
  const registered = await register(first)
  assert.equal(registered.status, 204)
  const firstSession = registered.headers.get('x-keytako-session')
  const vends = [-3, -2, 0, -8].map((price, x) => ({ x, y: 2, item_id: x === 3 ? 341 : 340, price }))
  vends[0].item_name = label
  assert.equal((await upload(first, [{ ...vends[0], item_name: 'a'.repeat(129) }])).status, 400)
  const snapshot = await upload(first, vends)
  assert.equal(snapshot.status, 200)
  const { received_at } = await snapshot.json()
  for (const path of ['/vendfind', `/vendfind/${world}`, '/vend-uploads', '/vend-icons/0']) assert.equal((await fetch(url + path)).status, 401)
  const log = (await (await request('/vend-uploads', undefined, 'GET')).json()).filter(row => row.license_id === id)
  assert.equal(log.length, 1)
  assert.equal(log[0].label, label)
  assert.equal(log[0].vend_count, 4)
  assert.equal(Math.floor(Date.parse(log[0].received_at) / 1000), received_at)
  assert.deepEqual(Object.keys(log[0]).sort(), ['id', 'label', 'license_id', 'received_at', 'vend_count'])
  const icon = await request('/vend-icons/0', undefined, 'GET')
  assert.equal(icon.status, 200)
  assert.equal(Buffer.from(await icon.arrayBuffer()).subarray(1, 4).toString(), 'PNG')
  const listings = await (await request(`/vendfind?q=${world}&sort=price`, undefined, 'GET')).json()
  assert.deepEqual(listings.items.map(v => v.price), [-8, -3, -2])
  assert.ok(listings.items[1].icon && listings.items[1].item_name !== label)
  const byName = await (await request(`/vendfind?q=${label}`, undefined, 'GET')).json()
  assert.equal(byName.items[0].world, world)
  const detail = await (await request(`/vendfind/${world}`, undefined, 'GET')).json()
  assert.deepEqual(detail.body, { schema_version: 1, world, vends })
  const search = (query, token = first) => fetch(`${url}/v1/vends/search?${query}`, {
    headers: token ? { 'X-API-Key': token } : {},
  })
  for (const token of ['', key, second]) assert.equal((await search('item_id=340', token)).status, 401)
  for (const query of ['', 'item_id=', 'item_id=0', 'item_id=0340', 'item_id=-1', 'item_id=1.5', 'item_id=65536', 'item_id=340&item_id=340']) {
    assert.equal((await search(query)).status, 400, query)
  }
  const result = await search('item_id=340')
  assert.equal(result.status, 200)
  assert.match(result.headers.get('content-type'), /^application\/json/)
  assert.equal(result.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual((await result.json()).results.filter(row => row.world === world),
    [{ world, item_id: 340, price: -3, observed_at: received_at }])
  assert.equal((await register(second)).status, 204)
  assert.equal((await validate(firstSession)).status, 403)
  assert.equal((await upload(first)).status, 401)
  assert.equal((await upload(second)).status, 200)
  assert.equal((await search('item_id=340')).status, 401)
  assert.ok(!(await (await search('item_id=340', second)).json()).results.some(row => row.world === world))
  assert.equal((await validate(key)).status, 204)
  assert.equal((await upload(second)).status, 401)
  assert.equal((await search('item_id=340', second)).status, 401)
  assert.equal((await register(second)).status, 204)
  assert.equal((await change({ reset_hwid: true })).status, 204)
  assert.equal((await search('item_id=340', second)).status, 401)
  assert.equal((await upload(second)).status, 401)
  assert.equal((await change({ reset_hwid: true })).status, 404)
  const permanent = await (await request('/licenses', { label, days: 0 })).json()
  assert.equal((await validate(permanent.key)).status, 204)
  assert.equal((await (await list()).json()).items.find(license => license.id === permanent.id).expires_at, null)
  assert.equal((await request('/logout', {})).status, 204)
  assert.equal((await list()).status, 401)
})
