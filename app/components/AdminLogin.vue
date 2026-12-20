<script setup lang="ts">
const emit = defineEmits<{ signedIn: [] }>()
const password = ref('')
const visible = ref(false)
const busy = ref(false)
const error = ref('')

async function login() {
  busy.value = true
  error.value = ''
  try {
    await $fetch('/api/login', { method: 'POST', body: { password: password.value } })
    emit('signedIn')
  } catch (e: any) {
    error.value = e.status === 401 ? 'Kata sandi tidak sesuai.' : e.status === 429
      ? 'Terlalu banyak percobaan. Coba lagi dalam satu menit.' : 'Tidak dapat masuk. Periksa koneksi dan konfigurasi server.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="login-page px-3">
    <div class="card login-box p-4">
      <header class="text-center mb-4">
        <img src="/tako.svg" width="48" height="48" alt="" class="mb-3">
        <h1 class="mb-1 fw-semibold">Keytako</h1>
        <p class="text-secondary mb-0">Masuk untuk mengelola lisensi TakoProxy</p>
      </header>
      <form @submit.prevent="login">
        <label for="password" class="form-label">Kata sandi admin</label>
        <div class="position-relative mb-3">
          <input id="password" v-model="password" class="form-control pe-5" :type="visible ? 'text' : 'password'" placeholder="Masukkan kata sandi" autocomplete="current-password" maxlength="256" required autofocus>
          <button type="button" class="btn icon-button position-absolute top-0 end-0 text-secondary" :aria-label="visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'" @click="visible = !visible"><i :class="visible ? 'bi-eye-slash' : 'bi-eye'"/></button>
        </div>
        <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
        <button class="btn btn-primary w-100" :disabled="busy"><i class="bi bi-box-arrow-in-right me-2"/>{{ busy ? 'Memeriksa…' : 'Masuk' }}</button>
      </form>
    </div>
    <a class="credit mt-3" href="https://keygate.app" target="_blank" rel="noopener noreferrer">Desain diadaptasi dari Keygate</a>
  </main>
</template>
