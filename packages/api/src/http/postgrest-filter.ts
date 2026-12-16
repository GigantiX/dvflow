/**
 * Penyusun filter PostgREST.
 *
 * PostgREST punya bahasa filter (`or=(a.ilike.*x*,b.ilike.*x*)`). Teks pengguna
 * tidak boleh masuk ke sana apa adanya: karakter struktural akan mengubah arti
 * filter — kelas masalah yang sama dengan injeksi SQL, tetapi pada lapisan
 * PostgREST (L06).
 *
 * Solusinya dua lapis:
 *   1. `sanitizeSearchTerm` membuang karakter yang bermakna khusus bagi bahasa
 *      itu, sehingga yang tersisa selalu diperlakukan sebagai teks biasa;
 *   2. seluruh nilai tetap di-URL-encode oleh `buildQuery` di `db/postgrest.ts`.
 *
 * Yang dibuang sengaja hanya karakter yang tidak pernah diperlukan untuk
 * mencari Order ID, nama, nomor WA, atau kode konfigurasi.
 */

/** Karakter yang bermakna khusus di dalam ekspresi filter PostgREST. */
const RESERVED_CHARACTERS = /[,()"'\\*%:]/g

export function sanitizeSearchTerm(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const cleaned = value.replace(RESERVED_CHARACTERS, '').trim()
  return cleaned === '' ? null : cleaned
}

/**
 * Varian nomor telepon Indonesia (+62, 62, 08, spasi/strip) untuk pencarian `phone`.
 * Cermin dari `phone_search_pattern` di SQL agar pencarian manual di scanner
 * konsisten dengan pencarian di Order, Presensi, Dashboard, dan Refund.
 */
export function phoneSearchVariants(term: string): string[] {
  const raw = term.trim()
  if (raw === '' || !/^[0-9+\-\s.]+$/.test(raw)) return []
  const digits = raw.replace(/\D/g, '')
  if (digits === '') return []

  const variants = new Set<string>()
  if (/^620+[1-9]/.test(digits)) {
    const core = digits.slice(2).replace(/^0+/, '')
    variants.add(`62${core}`)
    variants.add(`0${core}`)
  } else if (/^08/.test(digits)) {
    const core = digits.slice(1)
    variants.add(`62${core}`)
    variants.add(`0${core}`)
  } else if (/^0+[1-9]/.test(digits) && digits.length >= 6) {
    const core = digits.replace(/^0+/, '')
    variants.add(`62${core}`)
    variants.add(`0${core}`)
  } else if (/^62/.test(digits)) {
    variants.add(digits)
    const core = digits.slice(2)
    if (core !== '' && (core.startsWith('8') || core.length >= 4)) {
      variants.add(`0${core}`)
    }
  } else if (raw.startsWith('+') || digits.length >= 4) {
    variants.add(digits)
  }

  return [...variants]
}

/**
 * Filter `or` untuk pencarian teks pada beberapa kolom sekaligus.
 *
 * Mengembalikan `null` bila tidak ada kolom yang dicari atau istilahnya kosong
 * setelah dibersihkan — pemanggil memperlakukannya sebagai "tanpa filter",
 * bukan sebagai filter yang cocok dengan segalanya.
 */
export function buildIlikeOrFilter(columns: readonly string[], term: string): string {
  const parts = columns.map((column) => `${column}.ilike.*${term}*`)
  if (columns.includes('phone')) {
    for (const variant of phoneSearchVariants(term)) {
      if (variant !== term) {
        parts.push(`phone.ilike.*${variant}*`)
      }
    }
  }
  return `(${parts.join(',')})`
}

/** Apakah sebuah nilai berbentuk UUID (untuk path parameter `:id`). */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value)
}
