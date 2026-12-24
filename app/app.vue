<script setup lang="ts">
import 'bootstrap/js/dist/offcanvas.js'

const filters = [
  { id: 'total', title: 'Total lisensi', icon: 'key', color: 'primary' },
  { id: 'active', title: 'Aktif', icon: 'activity', color: 'success' },
  { id: 'expired', title: 'Kedaluwarsa', icon: 'clock-history', color: 'warning' },
  { id: 'disabled', title: 'Nonaktif', icon: 'slash-circle', color: 'danger' },
] as const
const route = useRoute()
const router = useRouter()
const initialPage = route.query.page
const dashboard = ref(initialPage !== 'license' && initialPage !== 'vendfind')
const vendFind = ref(initialPage === 'vendfind')
const heading = computed(() => dashboard.value ? 'Dasbor' : vendFind.value ? 'VendFind' : 'Lisensi')
const search = ref('')
const query = reactive({ status: '', q: '', page: 1 })
const { data, error, refresh, clear, status } = await useFetch('/api/licenses', { query, watch: false, retry: 0 })
type License = NonNullable<typeof data.value>['items'][number]
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const formatDate = (value: string) => date.format(new Date(value))
const modal = ref<HTMLDialogElement>()
const selected = ref<License>()
const action = ref<'create' | 'extend' | 'toggle' | 'reset_hwid' | 'copy' | 'createToken' | 'toggleToken' | 'copyToken'>('create')
const label = ref('')
const days = ref(30)
const key = ref('')
const copied = ref(false)
const busy = ref(false)
const message = ref('')
type VendToken = { id: number; suffix: string; created_at: string; last_used_at: string | null; disabled: boolean }
const vendTokens = ref<VendToken[]>([])
const selectedToken = ref<VendToken>()
const loadingTokens = ref(false)
const pending = computed(() => loadingTokens.value || status.value === 'pending')
const searchLabel = computed(() => vendFind.value ? 'Cari akhiran token' : 'Cari nama atau akhiran key')
const filteredVendTokens = computed(() => vendTokens.value.filter(token =>
  (!query.status || (token.disabled ? 'disabled' : 'active') === query.status) &&
  token.suffix.toLowerCase().includes(query.q.toLowerCase())))
const matches = computed(() => vendFind.value ? filteredVendTokens.value.length : data.value?.matches ?? 0)
const pages = computed(() => data.value ? Math.ceil(matches.value / data.value.size) : 0)
const visibleTokens = computed(() => {
  const size = data.value!.size
  return filteredVendTokens.value.slice((query.page - 1) * size, query.page * size)
})
const title = computed(() => ({
  create: 'Buat key baru', extend: 'Perpanjang lisensi', copy: 'Key berhasil dibuat',
  createToken: 'Buat token baru', copyToken: 'Token VendFind berhasil dibuat',
  toggleToken: selectedToken.value?.disabled ? 'Aktifkan kembali' : 'Nonaktifkan token',
  toggle: selected.value?.status === 'disabled' ? 'Aktifkan kembali' : 'Nonaktifkan key',
  reset_hwid: 'Reset HWID',
})[action.value])

function navigate(overview: boolean, filter = '') {
  dashboard.value = overview
  vendFind.value = false
  void router.push({ query: { ...route.query, page: overview ? 'dashboard' : 'license' } })
  search.value = ''
  query.status = filter
  return load()
}

function openVendFind() {
  clearTimeout(searchTimer)
  dashboard.value = false
  vendFind.value = true
  if (route.query.page !== 'vendfind') void router.push({ query: { ...route.query, page: 'vendfind' } })
  search.value = query.status = ''
  void load()
  return refreshTokens()
}

async function refreshTokens() {
  loadingTokens.value = true
  message.value = ''
  try {
    vendTokens.value = await $fetch('/api/vend-tokens', { retry: 0 })
    if (vendFind.value) query.page = Math.min(query.page, Math.max(1, pages.value))
  }
  catch (e: any) {
    if (e.status === 401) await refresh()
    else message.value = 'Gagal memuat token VendFind.'
  } finally { loadingTokens.value = false }
}

watch(() => route.query.page, page => {
  if (page === 'vendfind' && !vendFind.value) void openVendFind()
  else if (page === 'license' && (dashboard.value || vendFind.value)) {
    dashboard.value = false
    vendFind.value = false
    search.value = ''
    query.status = ''
    void load()
  } else if (page !== 'license' && page !== 'vendfind' && !dashboard.value) {
    dashboard.value = true
    vendFind.value = false
    search.value = query.status = ''
    void load()
  }
})
onMounted(() => { if (vendFind.value) void openVendFind() })

let searchTimer: ReturnType<typeof setTimeout>
function scheduleSearch() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => load(), 300)
}
onBeforeUnmount(() => clearTimeout(searchTimer))

async function load(page = 1) {
  clearTimeout(searchTimer)
  query.page = page
  query.q = search.value.trim()
  if (vendFind.value) return
  await refresh()
  if (data.value && page > 1 && !data.value.items.length) await load(Math.max(1, pages.value))
}

function open(mode: 'create' | 'extend' | 'toggle' | 'reset_hwid' | 'createToken' | 'toggleToken', license?: License, token?: VendToken) {
  selectedToken.value = token
  selected.value = license
  action.value = mode
  days.value = 30
  label.value = ''
  message.value = ''
  copied.value = false
  modal.value?.showModal()
}

async function save() {
  busy.value = true
  message.value = ''
  try {
    if (action.value === 'createToken') {
      const result = await $fetch('/api/vend-tokens', { method: 'POST' })
      key.value = result.token
      action.value = 'copyToken'
      search.value = query.status = ''
      await load()
      await refreshTokens()
    } else if (action.value === 'toggleToken' && selectedToken.value) {
      const token = selectedToken.value
      await $fetch(`/api/vend-tokens/${token.id}`, { method: 'PATCH', body: { disabled: !token.disabled } })
      modal.value?.close()
      await refreshTokens()
    } else if (action.value === 'create') {
      const result = await $fetch('/api/licenses', { method: 'POST', body: { label: label.value, days: days.value } })
      key.value = result.key
      action.value = 'copy'
      search.value = query.status = ''
      await load()
    } else if (selected.value) {
      const license = selected.value
      await $fetch(`/api/licenses/${license.id}`, {
        method: 'PATCH', body: action.value === 'toggle' ? { disabled: license.status !== 'disabled' }
          : action.value === 'reset_hwid' ? { reset_hwid: true } : { days: days.value },
      })
      modal.value?.close()
      await load(query.page)
    }
  } catch (e: any) {
    if (e.status === 401) {
      modal.value?.close()
      clear()
      await refresh()
    } else message.value = 'Gagal menyimpan. Periksa isian dan koneksi server.'
  } finally {
    busy.value = false
  }
}

async function copyKey() {
  try {
    await navigator.clipboard.writeText(key.value)
    copied.value = true
  } catch {
    message.value = 'Pilih dan salin key secara manual.'
  }
}

async function logout() {
  try {
    await $fetch('/api/logout', { method: 'POST', body: {} })
  } catch (e: any) {
    if (e.status !== 401) {
      message.value = 'Gagal keluar. Coba lagi.'
      return
    }
  }
  clear()
  search.value = query.status = message.value = ''
  await load()
}
</script>

<template>
  <AdminLogin v-if="error?.status === 401" @signed-in="navigate(true)" />
  <div v-else-if="!data" class="login-page text-secondary gap-3" role="status">
    <template v-if="error">Server tidak tersedia.<button class="btn btn-primary" @click="load()">Coba lagi</button></template>
    <template v-else>Memuat Keytako…</template>
  </div>
  <div v-else class="app-wrapper d-flex">
    <aside id="navigation" class="offcanvas-md offcanvas-start border-end" tabindex="-1" aria-label="Navigasi admin">
      <div class="d-flex flex-column h-100 bg-white">
        <div class="brand d-flex align-items-center gap-2 p-3 border-bottom">
          <img src="/tako.svg" width="28" alt="">Keytako
          <span class="admin-tag ms-auto">Admin</span>
          <button class="btn-close d-md-none" data-bs-dismiss="offcanvas" data-bs-target="#navigation" aria-label="Tutup menu"/>
        </div>
        <nav class="nav flex-column flex-grow-1 p-2 gap-1">
          <button class="nav-link" :aria-current="dashboard ? 'page' : undefined" data-bs-dismiss="offcanvas" data-bs-target="#navigation" @click="navigate(true)"><i class="bi bi-grid"/>Dasbor</button>
          <div class="nav-label mt-2">TakoProxy</div>
          <button class="nav-link" :aria-current="!dashboard && !vendFind ? 'page' : undefined" data-bs-dismiss="offcanvas" data-bs-target="#navigation" @click="navigate(false)"><i class="bi bi-key"/>Lisensi</button>
          <button class="nav-link" :aria-current="vendFind ? 'page' : undefined" data-bs-dismiss="offcanvas" data-bs-target="#navigation" @click="openVendFind"><i class="bi bi-shop"/>VendFind</button>
        </nav>
        <div class="d-flex align-items-center gap-2 border-top px-3 py-2 fw-medium">
          <span class="avatar rounded-circle">A</span>Administrator
          <button class="btn icon-button ms-auto" title="Keluar" aria-label="Keluar" data-bs-dismiss="offcanvas" data-bs-target="#navigation" @click="logout"><i class="bi bi-box-arrow-right"/></button>
        </div>
        <a class="credit border-top py-2" href="https://keygate.app" target="_blank" rel="noopener noreferrer">Desain diadaptasi dari Keygate</a>
      </div>
    </aside>
    <div class="d-flex flex-column flex-grow-1">
      <header class="d-md-none d-flex align-items-center gap-2 px-2 border-bottom fw-semibold fs-6">
        <button class="btn icon-button fs-4" data-bs-toggle="offcanvas" data-bs-target="#navigation" aria-controls="navigation" aria-label="Buka menu"><i class="bi bi-list"/></button>
        <img src="/tako.svg" width="24" alt="Keytako">{{ heading }}
      </header>
      <main class="app-main overflow-auto">
        <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-4">
          <div>
            <h1 class="d-none d-md-block mb-1">{{ heading }}</h1>
            <p class="text-secondary fs-6 mb-0">{{ vendFind ? `${vendTokens.length} token VendFind` : dashboard ? 'Ringkasan lisensi TakoProxy' : `${data.total} lisensi TakoProxy` }}</p>
          </div>
          <button class="btn btn-primary" @click="open(vendFind ? 'createToken' : 'create')"><i class="bi bi-plus-lg me-2"/>Buat {{ vendFind ? 'token' : 'key' }}</button>
        </div>
        <p v-if="message && !modal?.open" class="alert alert-danger" role="alert">{{ message }}</p>
        <div v-if="dashboard" class="row g-3 mb-4" aria-label="Ringkasan status">
          <div v-for="filter in filters" :key="filter.id" class="col-6 col-lg-3">
            <button class="card metric w-100 text-start" :disabled="status === 'pending'" @click="navigate(false, filter.id === 'total' ? '' : filter.id)">
              <span class="d-flex w-100 align-items-center justify-content-between fw-medium">{{ filter.title }}<i :class="`bi bi-${filter.icon} text-${filter.color}`"/></span>
              <strong>{{ data[filter.id] }}</strong>
            </button>
          </div>
        </div>
        <form v-else class="filters d-flex flex-wrap mb-4" role="search" @submit.prevent="load()">
          <div class="position-relative flex-grow-1">
            <button class="btn icon-button position-absolute top-0 start-0 text-secondary" aria-label="Cari"><i class="bi bi-search"/></button>
            <input v-model="search" class="form-control" type="search" :aria-label="searchLabel" :placeholder="`${searchLabel}…`" :maxlength="vendFind ? 6 : 80" @input="scheduleSearch">
          </div>
          <select v-model="query.status" class="form-select" aria-label="Filter status" @change="load()">
            <option value="">Semua status</option>
            <option v-for="filter in filters.slice(1).filter(f => !vendFind || f.id !== 'expired')" :key="filter.id" :value="filter.id">{{ filter.title }}</option>
          </select>
          <button type="button" class="btn btn-light icon-button" aria-label="Muat ulang" title="Muat ulang" :disabled="pending" @click="vendFind ? refreshTokens() : load(query.page)"><i class="bi bi-arrow-clockwise"/></button>
        </form>
        <section class="card license-card" :aria-label="vendFind ? 'Token VendFind' : dashboard ? 'Lisensi terbaru' : 'Daftar lisensi'">
          <div v-if="dashboard" class="d-flex align-items-center justify-content-between mb-3">
            <h2 class="fs-6 fw-semibold mb-0">Lisensi terbaru</h2>
            <button class="btn btn-link p-0" @click="navigate(false)">Lihat semua <i class="bi bi-arrow-right ms-1"/></button>
          </div>
          <div class="table-responsive rounded-2 border">
            <table class="table table-hover align-middle text-nowrap mb-0">
              <thead v-if="vendFind"><tr><th>Token</th><th>Status</th><th>Dibuat</th><th>Terakhir dipakai</th><th class="text-end">Tindakan</th></tr></thead>
              <thead v-else><tr>
                <th>Pemilik</th><th>Status</th><th>Key lisensi</th><th>Berlaku hingga</th><th>Dibuat</th>
                <template v-if="!dashboard"><th>Terakhir dipakai</th><th>Pemakaian</th><th>HWID</th><th class="text-end">Tindakan</th></template>
              </tr></thead>
              <tbody v-if="vendFind">
                <tr v-if="!matches" class="empty"><td colspan="5" class="text-center text-secondary">
                  <template v-if="loadingTokens">Memuat token…</template>
                  <template v-else-if="vendTokens.length">Tidak ada token yang cocok. <button class="btn btn-link" @click="openVendFind">Hapus filter</button></template>
                  <template v-else>Belum ada token. <button class="btn btn-link" @click="open('createToken')">Buat token pertama</button></template>
                </td></tr>
                <tr v-for="token in visibleTokens" :key="token.id">
                  <td><code>VF-••••{{ token.suffix }}</code></td>
                  <td><span class="badge rounded-pill" :class="token.disabled ? 'bg-danger-subtle text-danger-emphasis' : 'bg-success-subtle text-success-emphasis'">{{ token.disabled ? 'Nonaktif' : 'Aktif' }}</span></td>
                  <td data-label="Dibuat">{{ formatDate(token.created_at) }}</td>
                  <td data-label="Terakhir dipakai">{{ token.last_used_at ? formatDate(token.last_used_at) : 'Belum dipakai' }}</td>
                  <td class="text-end"><button class="btn icon-button" :title="token.disabled ? 'Aktifkan' : 'Nonaktifkan'" :aria-label="`${token.disabled ? 'Aktifkan' : 'Nonaktifkan'} token ${token.suffix}`" @click="open('toggleToken', undefined, token)"><i :class="token.disabled ? 'bi bi-play-circle text-success' : 'bi bi-slash-circle text-danger'"/></button></td>
                </tr>
              </tbody>
              <tbody v-else>
                <tr v-if="!data.items.length" class="empty"><td :colspan="dashboard ? 5 : 9" class="text-center text-secondary">
                  {{ data.total ? 'Tidak ada lisensi yang cocok.' : 'Belum ada lisensi.' }}
                  <button v-if="data.total" class="btn btn-link" @click="navigate(false)">Hapus filter</button>
                  <button v-else class="btn btn-link" @click="open('create')">Buat key pertama</button>
                </td></tr>
                <tr v-for="license in dashboard ? data.items.slice(0, 5) : data.items" :key="license.id">
                  <td class="fw-medium text-wrap text-break">{{ license.label }}</td>
                  <td><template v-for="f in filters" :key="f.id"><span v-if="license.status === f.id" :class="`badge rounded-pill bg-${f.color}-subtle text-${f.color}-emphasis`">{{ f.title }}</span></template></td>
                  <td data-label="Key lisensi"><code>TAKO-••••{{ license.suffix }}</code></td>
                  <td data-label="Berlaku hingga">{{ license.expires_at ? formatDate(license.expires_at) : 'Permanen' }}</td>
                  <td data-label="Dibuat">{{ formatDate(license.created_at) }}</td>
                  <template v-if="!dashboard">
                    <td data-label="Terakhir dipakai">{{ license.last_used_at ? formatDate(license.last_used_at) : 'Belum dipakai' }}</td>
                  <td data-label="Pemakaian">{{ license.uses }}</td>
                  <td data-label="HWID"><span class="badge rounded-pill" :class="license.hwid_bound ? 'bg-success-subtle text-success-emphasis' : 'bg-secondary-subtle text-secondary-emphasis'">{{ license.hwid_bound ? 'Terkunci' : 'Belum aktif' }}</span></td>
                  <td class="text-end">
                    <button v-if="license.hwid_bound" class="btn icon-button" title="Reset penguncian perangkat" :aria-label="`Reset HWID lisensi ${license.label}`" @click="open('reset_hwid', license)"><i class="bi bi-pc-display-horizontal text-warning-emphasis"/></button>
                      <button v-if="license.expires_at" class="btn icon-button" title="Perpanjang" :aria-label="`Perpanjang lisensi ${license.label}`" @click="open('extend', license)"><i class="bi bi-calendar-plus"/></button>
                      <button class="btn icon-button" :title="license.status === 'disabled' ? 'Aktifkan' : 'Nonaktifkan'" :aria-label="`${license.status === 'disabled' ? 'Aktifkan' : 'Nonaktifkan'} lisensi ${license.label}`" @click="open('toggle', license)"><i :class="license.status === 'disabled' ? 'bi bi-play-circle text-success' : 'bi bi-slash-circle text-danger'"/></button>
                    </td>
                  </template>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="!dashboard && matches" class="d-flex align-items-center gap-2 small pt-3 text-secondary">
            <span class="me-auto">{{ matches }} {{ vendFind ? 'token' : 'lisensi' }}</span>
            <button class="btn icon-button" aria-label="Sebelumnya" :disabled="query.page <= 1 || pending" @click="load(query.page - 1)"><i class="bi bi-chevron-left"/></button>
            {{ query.page }} / {{ pages }}
            <button class="btn icon-button" aria-label="Berikutnya" :disabled="query.page >= pages || pending" @click="load(query.page + 1)"><i class="bi bi-chevron-right"/></button>
          </div>
        </section>
      </main>
    </div>
  </div>
  <dialog ref="modal" aria-labelledby="modal-title" class="border rounded-3 p-4 shadow" @cancel="busy && $event.preventDefault()" @close="key = message = ''">
    <h2 id="modal-title" class="fs-5 fw-semibold mb-3">{{ title }}</h2>
    <p v-if="message" class="alert alert-danger" role="alert">{{ message }}</p>
    <template v-if="action === 'copy' || action === 'copyToken'">
      <p>{{ vendFind ? 'Salin sekarang. Token lengkap hanya ditampilkan sekali.' : 'Salin sekarang. Key lengkap hanya ditampilkan sekali.' }}</p>
      <code class="d-block bg-light rounded p-3 text-break user-select-all">{{ key }}</code>
      <div class="d-flex justify-content-end gap-2 mt-4">
        <button class="btn btn-light" :disabled="busy" @click="modal?.close()">Tutup</button>
        <button class="btn btn-primary" @click="copyKey">{{ copied ? 'Tersalin' : vendFind ? 'Salin token' : 'Salin key' }}</button>
      </div>
    </template>
    <form v-else @submit.prevent="save">
      <p v-if="action === 'createToken'">Gunakan satu token per proxy untuk mengunggah snapshot VendFind melalui header <code>X-API-Key</code>.</p>
      <template v-else-if="action === 'toggleToken'">
        <p>VF-••••{{ selectedToken?.suffix }}</p>
        <p class="text-secondary">{{ selectedToken?.disabled ? 'Proxy dapat kembali mengunggah snapshot.' : 'Proxy dengan token ini tidak dapat mengunggah snapshot lagi.' }}</p>
      </template>
      <template v-else>
      <template v-if="action === 'create'">
        <label for="label" class="form-label">Nama pemilik</label>
        <input id="label" v-model.trim="label" class="form-control mb-3" required maxlength="80" pattern=".*\S.*" autofocus>
      </template>
      <p v-else class="text-break">{{ selected?.label }} · TAKO-••••{{ selected?.suffix }}</p>
      <template v-if="action === 'reset_hwid'">
        <p>Perangkat lama kehilangan akses. Key dikunci kembali otomatis saat pertama kali dipakai di perangkat yang diizinkan.</p>
      </template>
      <template v-else-if="action !== 'toggle'">
        <label for="days" class="form-label">{{ action === 'create' ? 'Masa aktif (hari)' : 'Tambah hari' }}</label>
        <input id="days" v-model.number="days" class="form-control" type="number" :min="action === 'create' ? 0 : 1" max="3650" required>
        <div class="form-text">{{ action === 'create' ? 'Isi 0 untuk lisensi permanen.' : 'Dihitung dari akhir masa aktif atau sekarang jika sudah kedaluwarsa.' }}</div>
      </template>
      <p v-else-if="action === 'toggle'" class="text-secondary">{{ selected?.status === 'disabled' ? 'Masa berlaku tidak berubah.' : 'Key ini akan ditolak saat TakoProxy dijalankan lagi.' }}</p>
      </template>
      <div class="d-flex justify-content-end gap-2 mt-4">
        <button type="button" class="btn btn-light" :disabled="busy" @click="modal?.close()">Batal</button>
        <button class="btn" :class="(action === 'toggle' && selected?.status !== 'disabled') || (action === 'toggleToken' && !selectedToken?.disabled) ? 'btn-danger' : 'btn-primary'" :disabled="busy">{{ title }}</button>
      </div>
    </form>
  </dialog>
</template>
