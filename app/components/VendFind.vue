<script setup lang="ts">
const emit = defineEmits<{ expired: [] }>()
const search = ref('')
const showLogs = ref(false)
const uploads = useFetch('/api/vend-uploads', { immediate: false, retry: 0 })
const { data: logs, error: logsError, status: logsStatus } = uploads
const query = reactive({ q: '', page: 1, sort: 'latest' })
const { data, error, status, refresh, clear } = await useFetch('/api/vendfind', { query, watch: false, retry: 0 })
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const modal = ref<HTMLDialogElement>()
const world = ref('')
const snapshot = useFetch(() => `/api/vendfind/${world.value}` as const, { immediate: false, watch: false, retry: 0 })
const { data: request, error: requestError } = snapshot
watchEffect(() => {
  if (error.value?.status === 401 || requestError.value?.status === 401 || logsError.value?.status === 401) emit('expired')
})
function load(page = 1) {
  query.q = search.value.trim()
  query.page = page
  return refresh()
}
function inspect(name: string) {
  world.value = name
  modal.value?.showModal()
  return snapshot.execute()
}
onBeforeUnmount(() => { clear(); snapshot.clear(); uploads.clear() })
</script>

<template>
  <div class="mb-4">
    <h1 class="d-none d-md-block mb-1">VendFind</h1>
    <p class="text-secondary fs-6 mb-0">{{ showLogs ? '50 unggahan terakhir yang berhasil disimpan. Jumlah dihitung per vending machine.' : 'Item yang dijual di vending machine. Harga dan ketersediaan bisa berubah sejak data diterima.' }}</p>
  </div>
  <div class="d-flex gap-2 mb-3" role="group" aria-label="Tampilan VendFind">
    <button class="btn" :class="showLogs ? 'btn-light' : 'btn-primary'" :aria-pressed="!showLogs" @click="showLogs = false"><i class="bi bi-shop me-2"/>Item dijual</button>
    <button class="btn" :class="showLogs ? 'btn-primary' : 'btn-light'" :aria-pressed="showLogs" @click="showLogs = true; uploads.execute()"><i class="bi bi-clock-history me-2"/>Log proxy</button>
    <button v-if="showLogs" class="btn btn-light ms-auto" aria-label="Muat ulang log" :disabled="logsStatus === 'pending'" @click="uploads.refresh()"><i class="bi bi-arrow-clockwise"/></button>
  </div>
  <section v-if="showLogs" class="card license-card" aria-label="Log unggahan proxy">
    <p v-if="logsStatus === 'pending'" role="status">Memuat log…</p>
    <p v-else-if="logsError" role="alert">Gagal memuat log. <button class="btn btn-link" @click="uploads.refresh()">Coba lagi</button></p>
    <div v-else class="table-responsive rounded-2 border">
      <table class="table table-hover align-middle mb-0">
        <thead><tr><th>Lisensi</th><th>Waktu diterima</th><th class="text-end">Jumlah vend</th></tr></thead>
        <tbody>
          <tr v-if="!logs?.length" class="empty"><td colspan="3" class="text-center text-secondary">Belum ada unggahan baru.</td></tr>
          <tr v-for="log in logs" :key="log.id">
            <td class="text-break"><strong>{{ log.label }}</strong> <span class="small text-secondary">#{{ log.license_id }}</span></td>
            <td>{{ new Date(log.received_at).toLocaleString('id-ID') }}</td>
            <td data-label="Jumlah vend" class="text-end">{{ log.vend_count }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
  <form v-if="!showLogs" class="d-flex flex-wrap gap-2 mb-3" role="search" @submit.prevent="load()">
    <input v-model="search" class="form-control flex-fill w-auto" type="search" maxlength="128" aria-label="Nama item, ID atau world" placeholder="Nama item, ID atau world">
    <select v-model="query.sort" class="form-select w-auto" aria-label="Urutkan" @change="load()">
      <option value="latest">Terbaru</option><option value="price">Termurah</option>
    </select>
    <button class="btn btn-primary"><i class="bi bi-search me-2"/>Cari</button>
    <button class="btn btn-light" type="button" aria-label="Muat ulang" title="Muat ulang" @click="refresh()"><i class="bi bi-arrow-clockwise"/></button>
  </form>
  <section v-if="!showLogs" class="card license-card" aria-label="Daftar vending machine">
    <p v-if="status === 'pending'" role="status">Memuat item…</p>
    <p v-else-if="error" role="alert">Gagal memuat data. <button class="btn btn-link" @click="refresh()">Coba lagi</button></p>
    <template v-else-if="data">
      <div class="table-responsive rounded-2 border">
        <table class="table table-hover align-middle mb-0">
          <thead><tr><th>Item</th><th>Harga</th><th>World</th><th>Tile (X, Y)</th><th>Diterima</th><th>Data proxy</th></tr></thead>
          <tbody>
            <tr v-if="!data.items.length" class="empty"><td colspan="6" class="text-center text-secondary">{{ query.q ? 'Tidak ada item yang cocok.' : 'Belum ada item dengan harga aktif.' }}</td></tr>
            <tr v-for="v in data.items" :key="`${v.world}:${v.x}:${v.y}`">
              <td><div class="d-flex align-items-center gap-2">
                <span v-if="v.icon" class="vend-icon flex-shrink-0" aria-hidden="true" :style="{
                  backgroundImage: `url(/api/vend-icons/${Math.floor(v.item_id / 1024)})`,
                  backgroundPosition: `${-(v.item_id % 32) * 32}px ${-(Math.floor(v.item_id / 32) % 32) * 32}px`
                }"/>
                <i v-else class="bi bi-box-seam fs-4 text-secondary" aria-hidden="true"/>
                <div class="text-break"><strong>{{ v.item_name || `Item #${v.item_id}` }}</strong><div v-if="v.item_name" class="small text-secondary">ID {{ v.item_id }}</div></div>
              </div></td>
              <td class="text-nowrap fw-semibold">{{ v.price < 0 ? `${-v.price} item / WL` : `${v.price} WL / item` }}</td>
              <td data-label="World"><code>{{ v.world }}</code></td>
              <td data-label="Tile (X, Y)">{{ v.x + 1 }}, {{ v.y + 1 }}</td>
              <td data-label="Diterima">{{ date.format(new Date(v.received_at)) }}</td>
              <td><button class="btn btn-light btn-sm" :aria-label="`Lihat request ${v.world}`" @click="inspect(v.world)"><i class="bi bi-braces me-1"/>Request</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="d-flex align-items-center gap-2 pt-3 small text-secondary">
        <span class="me-auto">Halaman {{ query.page }}</span>
        <button class="btn icon-button" aria-label="Sebelumnya" :disabled="query.page === 1" @click="load(query.page - 1)"><i class="bi bi-chevron-left"/></button>
        <button class="btn icon-button" aria-label="Berikutnya" :disabled="!data.more" @click="load(query.page + 1)"><i class="bi bi-chevron-right"/></button>
      </div>
    </template>
  </section>
  <dialog ref="modal" class="border rounded-3 p-4 shadow" aria-labelledby="vend-title" @close="snapshot.clear()">
    <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
      <h2 id="vend-title" class="fs-5 mb-0 text-break">Request terakhir · {{ world }}</h2>
      <button class="btn-close" aria-label="Tutup" @click="modal?.close()"/>
    </div>
    <code>POST /api/v1/vend-snapshots</code>
    <p v-if="requestError" role="alert">Request tidak tersedia.</p>
    <template v-else-if="request">
      <p class="small text-secondary mt-2">{{ date.format(new Date(request.received_at)) }} · {{ request.body.vends.length }} vend. Data tersimpan dengan koordinat mulai dari 0. Harga 0 berarti tidak dijual.</p>
      <pre tabindex="0" class="bg-body-tertiary p-3 rounded mb-0" style="max-height: 52vh">{{ JSON.stringify(request.body, null, 2) }}</pre>
    </template>
    <p v-else role="status">Memuat request…</p>
  </dialog>
</template>

<style scoped>
.vend-icon { width: 32px; height: 32px; image-rendering: pixelated; }
</style>
