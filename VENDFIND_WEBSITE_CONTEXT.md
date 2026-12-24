# Context Website VendFind

## Integrasi TakoProxy — backend upload tersedia

Upload bersifat opt-in. Saat aktif, buat satu token acak per sesi proxy dan simpan hanya di memori. Contoh Rust dengan `getrandom` 0.3:

```rust
fn vend_key() -> Result<String, getrandom::Error> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)?;
    let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    Ok(format!("VF-{hex}"))
}
```

1. Sertakan `X-VendFind-Key: VF-<64 hex lowercase>` pada setiap `POST /api/validate` bersama Bearer lisensi dan `X-Keytako-Hwid` yang sudah digunakan. Tunggu 204. Token baru menggantikan yang lama. Validasi berhasil tanpa header ini mencabut akses upload; lakukan saat opt-out. Jika generator gagal, lanjutkan validasi tanpa VendFind.
2. Kirim satu world per `POST /api/v1/vend-snapshots` dengan `X-API-Key` berisi token tadi, `Content-Type: application/json` dan `Content-Length`. Jangan sertakan lisensi atau HWID dalam upload. Gunakan HTTPS dan jangan catat header rahasia.
3. Maksimal 128 KiB, 1.000 vend, 30 request/menit per lisensi. Bila 429, tunda 60 detik. Bila 401, hentikan upload hingga validasi berikutnya. Jangan blokir koneksi game. Pencarian di bawah masih usulan.

## Tujuan

Buat layanan yang mengumpulkan snapshot vending machine dari world Growtopia yang dikunjungi pengguna Tako Proxy, lalu memungkinkan pencarian listing lintas world. Data bersifat snapshot dan bisa kedaluwarsa; tampilkan kapan world terakhir terlihat.

## Sumber data dan format saat ini

Proxy menyimpan `parser.json` di folder data aplikasi. Format versi 1:

```json
{
  "schema_version": 1,
  "worlds": {
    "UPLOD": {
      "observed_at": 1798130862,
      "vends": [
        { "x": 25, "y": 35, "item_id": 2944, "price": 10 },
        { "x": 37, "y": 32, "item_id": 7634, "price": -1 }
      ]
    }
  }
}
```

- `worlds` adalah object dengan nama world sebagai key; nama yang disimpan proxy uppercase.
- `observed_at` adalah Unix timestamp detik yang dicatat client. Anggap tidak tepercaya; server harus menetapkan `received_at` sendiri.
- `x` dan `y` adalah indeks tile **zero-based**. UI game menampilkan koordinat **one-based** (`x + 1`, `y + 1`).
- `item_id` adalah ID item Growtopia positif.
- `price > 0`: jumlah WL per item. Contoh `10` = 10 WL/item.
- `price < 0`: jumlah item per WL. Contoh `-2` = 2 item/WL.
- `price == 0`: vend out of order/tidak memiliki harga yang bisa ditawarkan.
- Payload tidak berisi GrowID, posisi pemain, password, UUID, token, atau data akun.
- Ukuran contoh lokal sekitar 31 KB. Tetap batasi ukuran request di server; jangan mengandalkan ukuran contoh.

## API MVP yang disarankan

Kontrak awal untuk dibahas/diimplementasikan; ini bukan API yang sudah ada.

### Unggah snapshot

```http
POST /api/v1/vend-snapshots
Content-Type: application/json
```

Request:

```json
{
  "schema_version": 1,
  "world": "UPLOD",
  "vends": [
    { "x": 25, "y": 35, "item_id": 2944, "price": 10 },
    { "x": 37, "y": 32, "item_id": 7634, "price": -1 }
  ]
}
```

Server menambahkan `received_at` (UTC/Unix timestamp) dan mengganti snapshot terkini untuk world tersebut secara transaksional. Jangan mempercayai waktu client untuk freshness. Pertimbangkan menyimpan riwayat terpisah hanya jika memang dibutuhkan; MVP cukup menyimpan snapshot terbaru per world.

Response yang disarankan:

```json
{ "ok": true, "world": "UPLOD", "accepted_vends": 2, "received_at": 1798130900 }
```

### Cari listing

```http
GET /api/v1/vends/search?q=chandelier&limit=25&cursor=...
```

`q` menerima item ID exact jika berupa angka, atau pencocokan nama item case-insensitive/partial. Backend membutuhkan sumber item ID-ke-nama yang jelas dan berversi; jangan mengasumsikan `parser.json` memiliki nama item. Jika nama item tidak ada di backend, pencarian ID tetap harus berfungsi.

Response yang disarankan:

```json
{
  "results": [
    {
      "world": "UPLOD",
      "x": 25,
      "y": 35,
      "item_id": 2944,
      "item_name": "Example Item",
      "price": 10,
      "received_at": 1798130900,
      "stale": false
    }
  ],
  "next_cursor": null
}
```

Urutkan berdasarkan harga efektif per item, termurah dulu:

- `price > 0`: harga efektif = `price` WL/item.
- `price < 0`: harga efektif = `1 / abs(price)` WL/item.
- `price == 0`: tampilkan sebagai out of order; letakkan setelah listing berharga atau kecualikan secara default.

## Validasi dan penyimpanan

- Tolak `schema_version` yang tidak didukung, JSON malformed, nama world di luar `[A-Za-z0-9]` atau panjang yang ditetapkan produk, koordinat negatif/tidak masuk akal, `item_id` di luar rentang, dan harga ekstrem.
- Terapkan batas body, batas jumlah vend per snapshot (misalnya 1.000), batas request/rate, timeout, dan pagination hasil.
- Pastikan semua listing dalam satu snapshot ditulis bersama: snapshot setengah tersimpan tidak boleh menggantikan snapshot yang valid.
- Deduplikasi posisi berdasarkan `(world, x, y)`. Untuk input berisi koordinat duplikat, tentukan aturan secara konsisten (disarankan reject atau last-entry-wins, lalu dokumentasikan).
- Tetapkan masa kedaluwarsa/freshness di server. Tampilkan `received_at` atau label seperti “terlihat 3 jam lalu”; jangan menyajikan snapshot lama seolah-olah live.
- Endpoint pencarian publik dapat memakai cache singkat. Jangan cache hasil lebih lama daripada freshness yang ditampilkan.

## Keamanan dan privasi

- Jangan meminta atau mengirim kredensial Growtopia, GrowID, token game, UUID, password, atau isi packet/map lengkap.
- Jangan menanam rahasia statis (`x-api-key` rahasia) di executable proxy; client dapat dibongkar dan key diekstrak. `XSRF`/CSRF biasanya bukan kontrol untuk client native tanpa cookie browser, tetapi tetap lindungi sesi website browser dari CSRF bila memakai cookie.
- Endpoint ingest anonim memerlukan rate limit, batas payload, validasi, deduplikasi, proteksi flood, dan monitoring. Jika autentikasi kelak diperlukan, gunakan token aplikasi/sesi yang dapat dicabut dan punya scope; jangan gunakan token game.
- Karena snapshot dikirim otomatis dari client, jelaskan dengan transparan apa yang dikirim, kapan dikirim, retensi, dan cara opt-out/hapus data. Persetujuan pada syarat komunitas tidak menggantikan kewajiban hukum/privasi yang berlaku.
- Jangan mengungkap alamat IP atau identifier client ke pengguna lain. Batasi log dan retensi metadata operasional.

## UX website

- Search box untuk nama item atau ID, hasil paginated, dan sort termurah secara default.
- Setiap hasil menunjukkan nama/ID item, harga dalam format yang mudah dibaca, world, koordinat, dan waktu terakhir terlihat.
- Untuk harga negatif tampilkan format “N per WL” (contoh `-2` → “2 per WL”), bukan “-2 WL”. Harga nol ditandai out of order.
- Sediakan empty state, loading/error state, serta penjelasan bahwa data adalah snapshot komunitas dan mungkin sudah berubah.
- Jangan membuat tombol yang mengklaim dapat membawa user ke world kecuali integrasi deep-link/proxy benar-benar tersedia dan diuji.
- Pastikan UI responsif, aksesibel, dan tidak menampilkan warna/branding seolah resmi Growtopia tanpa izin.

## Hubungan dengan proxy saat ini

- `/vendfind` dan `/vf` yang sudah ada hanya membaca snapshot lokal `parser.json`; keduanya belum memakai endpoint website.
- `parser.json` pada client saat ini menyimpan `observed_at` serta semua vend per world. Endpoint ingest yang disarankan mengirim **satu world per request**, menghilangkan waktu client, lalu server membubuhkan waktu penerimaan.
- Sebelum menghubungkan proxy, tetapkan URL produksi, format response/error, batas ukuran, mekanisme autentikasi/rate limit, dan strategi retry. Upload harus non-blocking bagi proses masuk world dan tidak boleh mengganggu koneksi game.
- Perubahan format API harus diberi versi; jangan mengubah schema lokal secara diam-diam.

## Belum diputuskan

1. Domain dan URL deployment/API.
2. Sumber resmi/berlisensi untuk lookup nama item berdasarkan ID dan proses pembaruan datanya.
3. Apakah unggah snapshot diaktifkan otomatis atau perlu opt-in toggle di proxy.
4. Retensi snapshot dan ambang stale yang ditampilkan.
5. Teknologi hosting/database dan model autentikasi/anti-abuse.
6. Apakah website hanya untuk komunitas atau juga akan punya akun, moderasi, laporan, dan penghapusan data.

AI yang mengerjakan website harus mengajukan pertanyaan atau membuat pilihan yang eksplisit untuk bagian “Belum diputuskan”; jangan mengarang credential atau menganggap backend sudah tersedia.
