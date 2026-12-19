# Reference — WooWA API Documentation (`api.woo-wa.com` / `notifapi.com`)

> **Sumber resmi:** `https://api.woo-wa.com/` (Postman collection: `https://api.woo-wa.com/collection.json`)  
> **Diambil pada:** 2026-12-19  
> **Base URL (`{{base_url}}`):** `https://notifapi.com`  
> **Tujuan dokumen:** Pegangan lokal lengkap untuk seluruh endpoint & webhook WooWA (Notifapi) sebelum membangun integrasi/adapter di `divination` atau memulai sesi baru.

---

## Ringkasan Cepat & Catatan Integrasi ke `divination`

- **Autentikasi:** Mayoritas endpoint memakai `"key": "<apikeywoowa>"` di body JSON (`Content-Type: application/json`), bukan header `Authorization` seperti Fonnte ([fonnte.ts](../packages/api/src/wa-bot/fonnte.ts)).
- **Header opsional di docs:** Beberapa endpoint (seperti `/webhook` & `/get_key`) mencantumkan `X-Output: standard_json`.
- **Total endpoint terdokumentasi:** **31 endpoint** dalam **6 kategori** (`Send WA`, `Send WA Group`, `Contact`, `Schedule`, `Device`, `Webhook`).
- **Keterbatasan dokumentasi publik (`collection.json`):**
  1. Seluruh 31 endpoint **tidak menyertakan contoh JSON response**.
  2. Kategori `Webhook` hanya menyertakan contoh listener PHP (`listen.php`) dan **tidak menyertakan contoh struktur JSON payload webhook** (apakah hanya pesan masuk, atau termasuk status `delivered`/`read`).
  3. **Tindak lanjut sebelum coding adapter produksi:** Lakukan 1× uji nyata dengan `key` aktif pada `/info`, `/send_message`, `/status_msg_id`, dan tangkap 1 sample payload webhook masuk agar parsing field di backend 100% akurat.

---

## 1. Send WA (Pesan Personal — 6 Endpoint)

Semua memakai `POST` JSON dengan `phone_no` format internasional tanpa `+` (contoh `"6289xxx"`).

### 1.1 `POST {{base_url}}/send_message`
Kirim pesan teks secara sinkron.
```json
{
  "phone_no": "6289xxx",
  "key": "apikeywoowa",
  "message": "test message"
}
```

### 1.2 `POST {{base_url}}/async_send_message`
Kirim pesan teks secara asinkron (antrean).
```json
{
  "phone_no": "6289xxx",
  "key": "apikeywoowa",
  "message": "test message"
}
```

### 1.3 `POST {{base_url}}/send_file_url`
Kirim dokumen/file dari URL secara sinkron.
```json
{
  "phone_no": "6289xxx",
  "key": "apikeywoowa",
  "url": "https://app.woo-wa.com/wp-content/uploads/2021/07/Taksonomi_1.pdf"
}
```

### 1.4 `POST {{base_url}}/async_send_file_url`
Kirim dokumen/file dari URL secara asinkron.
```json
{
  "phone_no": "6289xxx",
  "key": "apikeywoowa",
  "url": "https://app.woo-wa.com/wp-content/uploads/2021/07/Taksonomi_1.pdf"
}
```

### 1.5 `POST {{base_url}}/send_image_url`
Kirim gambar + caption (`message`) dari URL secara sinkron.
```json
{
  "phone_no": "6289xxx",
  "key": "apikeywoowa",
  "url": "https://app.woo-wa.com/wp-content/uploads/2018/12/Logo-Woo-WA-PNG-Berwarna-150px.png",
  "message": "test message"
}
```

### 1.6 `POST {{base_url}}/async_send_image_url`
Kirim gambar + caption (`message`) dari URL secara asinkron.
```json
{
  "phone_no": "6289xxx",
  "key": "apikeywoowa",
  "url": "https://app.woo-wa.com/wp-content/uploads/2018/12/Logo-Woo-WA-PNG-Berwarna-150px.png",
  "message": "test message"
}
```

---

## 2. Send WA Group (Pesan Grup — 6 Endpoint)

Semua memakai `POST` JSON dengan `group_id` yang diambil dari endpoint `GET /get_group_id`.

| # | Endpoint | Body JSON Params |
|---|---|---|
| 7 | `POST {{base_url}}/send_message_group_id` | `group_id`, `key`, `message` |
| 8 | `POST {{base_url}}/async_send_message_group_id` | `group_id`, `key`, `message` |
| 9 | `POST {{base_url}}/send_file_url_group_id` | `group_id`, `key`, `url` |
| 10 | `POST {{base_url}}/async_send_file_url_group_id` | `group_id`, `key`, `url` |
| 11 | `POST {{base_url}}/send_image_url_group_id` | `group_id`, `key`, `url`, `message` |
| 12 | `POST {{base_url}}/async_send_image_url_group_id` | `group_id`, `key`, `url`, `message` |

---

## 3. Contact (Kontak & Grup — 3 Endpoint)

### 3.1 `GET {{base_url}}/get_group_id`
Mengambil daftar `group_id` grup WhatsApp. *(Catatan di koleksi Postman resmi memakai method `GET` dengan body JSON `{ "key": "apikeywoowa" }` — perlu diverifikasi saat uji coba bila HTTP client tidak mendukung body pada `GET`.)*

### 3.2 `POST {{base_url}}/check_number`
Cek apakah nomor tujuan terdaftar/aktif di WhatsApp.
```json
{
  "phone_no": "6289xxx",
  "key": "apikeywoowa"
}
```

### 3.3 `POST {{base_url}}/getGroupMember`
Mengambil daftar anggota di dalam suatu grup.
```json
{
  "group_id": "mygroupid",
  "key": "apikeywoowa"
}
```

---

## 4. Schedule (Penjadwalan Pesan — 3 Endpoint)

### 4.1 `POST {{base_url}}/scheduler`
Menjadwalkan pengiriman pesan pada tanggal & jam tertentu.
```json
{
  "phone_no": "6289xxx",
  "key": "apikeywoowa",
  "sch_date": "2024-05-21 21:00",
  "api_type": "image_text",
  "message": "test message",
  "url": "https://app.woo-wa.com/wp-content/uploads/2018/12/Logo-Woo-WA-PNG-Berwarna-150px.png"
}
```
- `sch_date`: format `"YYYY-MM-DD HH:mm"`
- `api_type`: salah satu dari `text`, `image_text`, `image`, `file`

### 4.2 `POST {{base_url}}/sch_check`
Cek status jadwal pesan dari `msg_id` yang dikembalikan `/scheduler`.
```json
{
  "msg_id": "6289xxx",
  "key": "apikeywoowa"
}
```

### 4.3 `POST {{base_url}}/sch_remove`
Menghapus jadwal pesan berdasarkan `msg_id`.
```json
{
  "msg_id": "6289xxx",
  "key": "apikeywoowa"
}
```

---

## 5. Device & Utilitas (10 Endpoint)

### 5.1 `POST {{base_url}}/get_key`
Mendapatkan API `key` dari `license` dan `email` pelanggan.  
Headers pada koleksi resmi: `Authorization: Basic <lihat collection.json resmi>`, `X-Output: standard_json`.
```json
{
  "license": "{{license}}",
  "email": "{{email}}"
}
```

### 5.2 `POST {{base_url}}/info`
Mengambil informasi device / status akun.
```json
{
  "key": "apikeywoowa"
}
```

### 5.3 `POST {{base_url}}/qr_status`
Cek status koneksi QR / WhatsApp device.
```json
{
  "key": "apikeywoowa"
}
```

### 5.4 `POST {{base_url}}/generate_qr`
Membuat QR code untuk login WhatsApp device (`{ "key": "apikeywoowa" }`).

### 5.5 `POST {{base_url}}/generate_qr_link`
Membuat tautan QR code untuk login WhatsApp device (`{ "key": "apikeywoowa" }`).

### 5.6 `POST {{base_url}}/report_json`
Mengambil laporan pengiriman dalam format JSON.
```json
{
  "key": "apikeywoowa",
  "time_choose": "today"
}
```
- `time_choose`: `today`, `yesterday`, `7days`, `month`, `month_back`

### 5.7 `POST {{base_url}}/status_msg_id`
Cek status pesan berdasarkan `msg_id`.
```json
{
  "key": "apikeywoowa",
  "msg_id": "message_id"
}
```

### 5.8 `POST {{base_url}}/upload/{{key}}` (Multipart `form-data`)
Upload file ke server WooWA dengan URL parameter `key` dan body form-data field `file`.

### 5.9 `POST {{base_url}}/upload/{{key}}` (Base64 JSON)
Upload file base64 ke server WooWA dengan URL parameter `key`.
```json
{
  "base64": "JVBERi0xLjQKJdPr6eEKMSAxxx",
  "filename": "test.pdf"
}
```
- `filename`: opsional

### 5.10 `POST {{base_url}}/logout`
Memutuskan sesi WhatsApp device (`{ "key": "apikeywoowa" }`).

---

## 6. Webhook (3 Endpoint + Contoh Listener)

### Pengaturan via API
Ketiganya menembak `POST {{base_url}}/webhook` (di koleksi Postman terdapat header opsional `x-output: standard_json`).

| Aksi | Body JSON |
|---|---|
| **Set** | `{ "key": "apikeywoowa", "action": "set", "url": "https://mydomain.url/webhook/listen.php" }` |
| **Get** | `{ "key": "apikeywoowa", "action": "get" }` |
| **Unset** | `{ "key": "apikeywoowa", "action": "unset" }` |

### Pengaturan via Dashboard WooWA
`app.woo-wa.com` → tab **My Whatsapp** → **More** → **Set Webhook** → masukkan URL endpoint penerima.

### Contoh Listener Resmi (`listen.php`)
```php
$json = file_get_contents('php://input');
$data = json_decode($json);
file_put_contents("listen.txt", print_r($data, 1));
// file_put_contents('listen2.txt', date("Y-m-d H:i:s :: ").print_r($data, 1).PHP_EOL, FILE_APPEND|LOCK_EX);
```
- Webhook dikirim sebagai `POST` dengan body JSON raw.
- Untuk integrasi ke `divination`, buat route baru di `packages/api/src/routes.ts` (mis. `POST /api/webhooks/woowa/:webhookSecret`) dengan secret di URL agar konsisten dengan `POST /api/webhooks/fonnte/:webhookSecret`.

---

## Checklist Jika Memulai Sesi Baru untuk Integrasi WooWA

1. Minta user 1 API `key` uji coba (atau sample output JSON dari `POST /info`, `POST /send_message`, `POST /status_msg_id`, dan 1 sample payload webhook masuk).
2. Jika diintegrasikan ke Follow-Up / WA Admin Bot:
   - Tambah modul adapter `packages/api/src/wa-bot/woowa.ts` sejajar dengan `fonnte.ts`.
   - Tambah kolom/dukungan `provider` (`fonnte` | `woowa`) pada `wa_fu_devices` (dan `wa_bot_settings` bila dipakai untuk Citta) lewat migrasi SQL forward-only + bump `public.schema_version()`.
   - Tambah webhook receiver + parser payload WooWA di `packages/api/src/`.
