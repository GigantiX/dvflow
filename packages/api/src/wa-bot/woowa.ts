import type { Env } from '../env'
import type { FonnteDeviceCheck, FonnteDeviceInfo, FonnteSendResult } from './fonnte'

/**
 * Klien pengiriman & cek status device WooWA (`api.woo-wa.com` / `notifapi.com`).
 *
 * Referensi lokal: `docs/Reference-WooWA-API-Documentation.md`.
 * - Auth: `"key": "<apiKey>"` di JSON body.
 * - Header `X-Output: standard_json` disertakan sesuai koleksi resmi WooWA agar
 *   server mengembalikan JSON konsisten (tetap ada fallback parser teks).
 */
export const DEFAULT_WOOWA_BASE_URL = 'https://notifapi.com'

const REQUEST_TIMEOUT_MS = 15_000
const PRIVATE_HOST_PATTERN =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[?::1\]?|172\.(1[6-9]|2\d|3[0-1])\.)/i

/**
 * Validasi & normalisasi Base URL opsional WooWA dari input pengguna.
 * Mengembalikan `null` bila kosong (artinya pakai default `https://notifapi.com`).
 * Wajib HTTPS & host publik (anti-SSRF).
 */
export function normalizeWoowaBaseUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (trimmed === '') return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Base URL WooWA tidak valid (contoh: https://notifapi.com).')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Base URL WooWA wajib memakai HTTPS.')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('Base URL WooWA tidak boleh mengandung kredensial.')
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new Error('Base URL WooWA tidak boleh mengandung query atau fragment.')
  }
  if (PRIVATE_HOST_PATTERN.test(parsed.hostname)) {
    throw new Error('Base URL WooWA tidak diizinkan mengarah ke host lokal atau jaringan privat.')
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${cleanPath}`
}

function resolveWoowaBase(env: Pick<Env, 'WA_WOOWA_BASE_URL'>, customBaseUrl?: string | null): string {
  const custom = (customBaseUrl ?? '').trim().replace(/\/+$/, '')
  if (custom !== '') return custom
  return (env.WA_WOOWA_BASE_URL ?? DEFAULT_WOOWA_BASE_URL).replace(/\/+$/, '')
}

async function postWoowaJson(
  url: string,
  payload: Record<string, unknown>,
): Promise<
  | { reachable: false; error: string }
  | { reachable: true; ok: boolean; status: number; json: Record<string, unknown> | null; text: string }
> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-output': 'standard_json',
      },
      body: JSON.stringify(payload),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown network error'
    const cause = error instanceof Error && error.cause instanceof Error ? ` / ${error.cause.message}` : ''
    return { reachable: false, error: `${message}${cause}`.slice(0, 200) }
  }

  const rawText = await response.text()
  let json: Record<string, unknown> | null = null
  try {
    const parsed = JSON.parse(rawText) as unknown
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      json = parsed as Record<string, unknown>
    }
  } catch {
    json = null
  }
  return {
    reachable: true,
    ok: response.ok,
    status: response.status,
    json,
    text: rawText.trim(),
  }
}

function extractFailureReason(
  json: Record<string, unknown> | null,
  text: string,
  httpStatus: number,
  httpOk: boolean,
): string | null {
  if (json) {
    const st = json['status'] ?? json['Status'] ?? json['success'] ?? json['ok']
    const code = typeof json['code'] === 'number' ? json['code'] : null
    const errMsg = asText(json['error']) ?? asText(json['reason']) ?? asText(json['message']) ?? asText(json['detail'])
    const stLower = typeof st === 'string' ? st.trim().toLowerCase() : null
    const explicitFail =
      st === false ||
      stLower === 'false' ||
      stLower === 'error' ||
      stLower === 'failed' ||
      stLower === 'fail' ||
      (code !== null && code >= 400) ||
      json['error'] === true
    if (!httpOk || explicitFail) {
      return errMsg ?? (stLower && stLower !== 'false' ? stLower : `HTTP_${httpStatus}`)
    }
    return null
  }

  if (!httpOk) {
    return text !== '' ? text.slice(0, 300) : `HTTP_${httpStatus}`
  }
  if (/^(error|fail|failed|invalid|unauthorized)\b/i.test(text)) {
    return text.slice(0, 300)
  }
  return null
}

function unwrapContainer(json: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!json) return null
  for (const key of ['data', 'result', 'results', 'device', 'info']) {
    const nested = json[key]
    if (typeof nested === 'object' && nested !== null && !Array.isArray(nested)) {
      return nested as Record<string, unknown>
    }
  }
  return json
}

function normalizeWoowaStatus(
  infoObj: Record<string, unknown> | null,
  qrObj: Record<string, unknown> | null,
): string | null {
  const candidates: unknown[] = [
    qrObj?.['device_status'],
    qrObj?.['qr_status'],
    qrObj?.['connected'],
    qrObj?.['is_connected'],
    qrObj?.['status'],
    infoObj?.['device_status'],
    infoObj?.['qr_status'],
    infoObj?.['connected'],
    infoObj?.['is_connected'],
    infoObj?.['status'],
  ]

  for (const raw of candidates) {
    if (raw === false) return 'disconnect'
    if (typeof raw === 'string') {
      const low = raw.trim().toLowerCase()
      if (['disconnect', 'disconnected', 'offline', 'qr', 'scan', 'unpaired', 'not_connected', 'close', 'closed'].includes(low)) {
        return 'disconnect'
      }
    }
  }
  for (const raw of candidates) {
    if (raw === true) return 'connect'
    if (typeof raw === 'string') {
      const low = raw.trim().toLowerCase()
      if (['connect', 'connected', 'online', 'ready', 'authenticated', 'active', 'open', 'success', 'ok'].includes(low)) {
        return 'connect'
      }
    }
  }
  return null
}

/**
 * Cek status device WooWA melalui `POST /info` + `POST /qr_status`.
 */
export async function checkWoowaDevice(
  env: Pick<Env, 'WA_WOOWA_BASE_URL'>,
  apiKey: string,
  customBaseUrl?: string | null,
): Promise<FonnteDeviceCheck> {
  const base = resolveWoowaBase(env, customBaseUrl)
  const [infoRes, qrRes] = await Promise.all([
    postWoowaJson(`${base}/info`, { key: apiKey }),
    postWoowaJson(`${base}/qr_status`, { key: apiKey }),
  ])

  if (!infoRes.reachable) {
    return { reachable: false, error: 'NETWORK', detail: infoRes.error, device: null }
  }

  const infoFail = extractFailureReason(infoRes.json, infoRes.text, infoRes.status, infoRes.ok)
  if (infoFail !== null) {
    return { reachable: true, error: infoFail, detail: null, device: null }
  }

  const infoData = unwrapContainer(infoRes.json)
  const qrData = qrRes.reachable && qrRes.ok ? unwrapContainer(qrRes.json) : null
  const qrFail = qrRes.reachable ? extractFailureReason(qrRes.json, qrRes.text, qrRes.status, qrRes.ok) : null

  const statusText = qrFail !== null && /disconnect|scan|qr|not connected/i.test(qrFail)
    ? 'disconnect'
    : normalizeWoowaStatus(infoData, qrData) ?? (qrRes.reachable && qrRes.ok ? 'connect' : null)

  const device: FonnteDeviceInfo = {
    number:
      asText(infoData?.['phone']) ??
      asText(infoData?.['phone_no']) ??
      asText(infoData?.['number']) ??
      asText(infoData?.['device']) ??
      asText(infoData?.['wa_number']) ??
      asText(infoData?.['sender']) ??
      asText(qrData?.['phone']) ??
      asText(qrData?.['number']),
    name:
      asText(infoData?.['name']) ??
      asText(infoData?.['device_name']) ??
      asText(infoData?.['username']) ??
      asText(infoData?.['email']),
    status: statusText,
    quota: asText(infoData?.['quota']) ?? asText(infoData?.['limit']) ?? asText(infoData?.['remaining']),
    package: asText(infoData?.['package']) ?? asText(infoData?.['plan']) ?? asText(infoData?.['paket']),
    expired: asText(infoData?.['expired']) ?? asText(infoData?.['expired_at']) ?? asText(infoData?.['active_until']),
  }

  return { reachable: true, error: null, detail: null, device }
}

/**
 * Kirim pesan teks sinkron melalui `POST /send_message`.
 */
export async function sendWoowaMessage(
  env: Pick<Env, 'WA_WOOWA_BASE_URL'>,
  apiKey: string,
  target: string,
  message: string,
  customBaseUrl?: string | null,
): Promise<FonnteSendResult> {
  const base = resolveWoowaBase(env, customBaseUrl)
  const res = await postWoowaJson(`${base}/send_message`, {
    phone_no: target,
    key: apiKey,
    message,
  })

  if (!res.reachable) {
    return { sent: false, error: `NETWORK: ${res.error}` }
  }

  const failure = extractFailureReason(res.json, res.text, res.status, res.ok)
  if (failure !== null) {
    return { sent: false, error: failure }
  }

  const data = unwrapContainer(res.json)
  const messageId =
    asText(res.json?.['msg_id']) ??
    asText(res.json?.['message_id']) ??
    asText(res.json?.['id']) ??
    asText(data?.['msg_id']) ??
    asText(data?.['message_id']) ??
    asText(data?.['id'])

  return { sent: true, messageId }
}

function asText(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}
