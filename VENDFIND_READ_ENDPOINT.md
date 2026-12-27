# Brief KeySystem: baca hasil upload VendFind

Tujuan: setelah pemain memilih item di `/vendfind` atau `/vf`, TakoProxy meminta daftar world dari PostgreSQL. Nama item dicari di `items.dat` pada perangkat pemain. Server cukup menerima ID item.

## Periksa implementasi yang ada

Repo website: `D:\Repository\uncensosored\KeySystem` (Nuxt/Nitro + PostgreSQL).

- `server/api/v1/vend-snapshots.post.ts` sudah menerima upload dan mengganti seluruh listing satu world secara transaksional.
- `server/utils/db.ts` menyediakan `db`, `schemaReady`, tabel `vend_snapshots(world, received_at)`, tabel `vend_listings(world, x, y, item_id, price)` dan indeks pada `item_id`.
- `server/api/v1/vends/search.get.ts` adalah lokasi handler yang dibaca proxy. File sudah ada di workspace lokal. Periksa apakah ikut commit dan deployment. Jika belum ada di checkout website, buat sesuai kontrak berikut. Gunakan database yang sama dengan endpoint upload.

## Kontrak HTTP

```http
GET /api/v1/vends/search?item_id=340 HTTP/1.1
Host: tako.trivalabs.dev
X-API-Key: <token-vendfind-terdaftar>
Accept: application/json
```

Gunakan token VendFind yang didaftarkan lewat `X-VendFind-Key` saat validasi lisensi. GET dan POST snapshot memakai token yang sama di `X-API-Key`. Jangan kirim license key, HWID, atau cookie ke endpoint ini. Server memeriksa hash token, status lisensi, masa berlaku dan binding HWID sebelum memvalidasi parameter. Token hilang atau tidak sah menghasilkan HTTP 401. Database tidak tersedia menghasilkan HTTP 503.

`item_id` wajib satu string digit desimal, tanpa nol di depan, bernilai 1–65535. Tolak parameter hilang, duplikat, pecahan, negatif, dan di luar rentang dengan HTTP 400. Gunakan parameter SQL `$1` dengan nilai `Number(raw)` setelah validasi dan `await schemaReady`.

Contoh respons **200** (`Content-Type: application/json`, `Cache-Control: private, no-store`):

```json
{
  "results": [
    { "world": "A0VM", "item_id": 340, "price": -3, "observed_at": 1798130900 },
    { "world": "UPLOD", "item_id": 340, "price": 2, "observed_at": 1798130800 }
  ]
}
```

- `world`: huruf besar A–Z dan angka, panjang 1–24. Ketiga field lain wajib berupa angka JSON. `observed_at` adalah waktu penerimaan snapshot di server dalam detik Unix.
- `-3` berarti 3 item per WL, `2` berarti 2 WL per item. Harga nol tidak ditawarkan. Ambil harga termurah per world **sebelum** membatasi hasil ke 50 world. Utamakan data terbaru jika harga sama.
- Tanpa hasil: HTTP 200 dengan `{"results":[]}`. Jika database bermasalah, kembalikan HTTP 5xx tanpa detail koneksi. Proxy menampilkan fallback lokal saat request gagal atau format respons salah.
- Jangan kirim koordinat, data pemain, atau kredensial. Setelah warp, proxy memilih posisi vend dari map terbaru. Snapshot tidak menjamin stok tersedia.

## Query referensi

```sql
SELECT l.world, l.item_id, min(l.price) AS price,
       floor(extract(epoch FROM s.received_at))::double precision AS observed_at
FROM vend_listings l
JOIN vend_snapshots s USING (world)
WHERE l.item_id = $1 AND l.price <> 0
GROUP BY l.world, l.item_id, s.received_at
ORDER BY min(l.price), s.received_at DESC, l.world
LIMIT 50;
```

Kembalikan `{ results: rows }`. Periksa tipe hasil serialisasi `pg`: proxy mengharapkan detik bulat, bukan string tanggal atau milidetik.

## Verifikasi sebelum dan sesudah deploy

1. Jalankan `npm run typecheck` di KeySystem. Uji dengan database dev: world A memiliki harga `-3`, `-2`, `0` untuk ID 340 dan `-8` untuk ID 341. Pencarian 340 harus menghasilkan A sekali dengan harga `-3`. Setelah snapshot A diganti tanpa ID 340, A harus hilang dari hasil setelah cache kedaluwarsa.
2. Pastikan build Nitro menyertakan `server/api/v1/vends/search.get.ts` dan reverse proxy meneruskan `/api/v1/vends/search` ke backend yang sama dengan POST. Tanpa token, pastikan GET berikut menghasilkan HTTP 401:

```powershell
curl.exe -i "https://tako.trivalabs.dev/api/v1/vends/search?item_id=340"
```

3. Dengan token terdaftar, `item_id=340` harus menghasilkan HTTP 200 JSON dengan `results`, dan `item_id=0` HTTP 400. Respons 200 berisi HTML menandakan routing atau deployment perlu diperbaiki. Di game, pilih Chandelier dari `/vf chand` dan pastikan peringatan `Database unavailable` hilang.
