/**
 * Cron Worker Divination (`divination-wa-cron`).
 *
 * Mendukung 2 tugas independen lewat env flag agar aman selama masa transisi shared-DB:
 *   - `RUN_WA_ADMIN_BOT` (default `'true'` untuk kompatibilitas, diset `'false'` di Divination
 *     selama WA Admin Bot & Citta AI masih berjalan di `dvflow` lama);
 *   - `RUN_FU_QUEUE` (default `'false'`, diset `'true'` di Divination untuk memproses
 *     Priority Queue Follow-Up per produk dengan jeda manusiawi 15-25 detik);
 *   - `RUN_ORDERONLINE_SYNC` (default `'false'`, diset `'true'` di Divination untuk
 *     backup sync OrderOnline REST API terjadwal tiap 12 jam / 00:00 & 12:00 WIB per toko aktif).
 */
export type WaCronEnv = {
  APP_BASE_URL: string
  WA_CRON_SECRET: string
  RUN_WA_ADMIN_BOT?: string
  RUN_FU_QUEUE?: string
  RUN_ORDERONLINE_SYNC?: string
}

export type ScheduledResult = {
  status: number
  body: string
  fuStatus?: number
  fuBody?: string
  syncStatus?: number
  syncBody?: string
}

const WA_ADMIN_RUN_PATH = '/api/internal/wa-reminders/run'
const FU_QUEUE_RUN_PATH = '/api/internal/follow-up-queue/run'
const OO_SYNC_RUN_PATH = '/api/internal/orderonline-sync/run'
const WA_TIMEOUT_MS = 25_000
const FU_TIMEOUT_MS = 55_000
const OO_SYNC_TIMEOUT_MS = 25_000

async function postCronEndpoint(
  base: string,
  path: string,
  secret: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<{ status: number; body: string }> {
  const response = await fetchImpl(`${base}${path}`, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'x-wa-cron-secret': secret,
      accept: 'application/json',
    },
  })
  const body = (await response.text()).slice(0, 1000)
  return { status: response.status, body }
}

export async function runScheduled(
  env: WaCronEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<ScheduledResult> {
  const base = (env.APP_BASE_URL ?? '').trim().replace(/\/$/, '')
  if (base === '') throw new Error('APP_BASE_URL belum diatur.')
  if (!env.WA_CRON_SECRET) throw new Error('WA_CRON_SECRET belum diatur.')

  const runAdminBot = env.RUN_WA_ADMIN_BOT !== 'false'
  const runFuQueue = env.RUN_FU_QUEUE === 'true'
  const runOoSync = env.RUN_ORDERONLINE_SYNC === 'true'

  const safePost = async (path: string, timeoutMs: number): Promise<{ status: number; body: string }> => {
    try {
      return await postCronEndpoint(base, path, env.WA_CRON_SECRET, timeoutMs, fetchImpl)
    } catch (error) {
      return { status: 599, body: error instanceof Error ? error.message.slice(0, 200) : 'fetch_error' }
    }
  }

  const [adminRes, fuRes, syncRes] = await Promise.all([
    runAdminBot ? postCronEndpoint(base, WA_ADMIN_RUN_PATH, env.WA_CRON_SECRET, WA_TIMEOUT_MS, fetchImpl) : Promise.resolve(null),
    runFuQueue ? (runOoSync ? safePost(FU_QUEUE_RUN_PATH, FU_TIMEOUT_MS) : postCronEndpoint(base, FU_QUEUE_RUN_PATH, env.WA_CRON_SECRET, FU_TIMEOUT_MS, fetchImpl)) : Promise.resolve(null),
    runOoSync ? safePost(OO_SYNC_RUN_PATH, OO_SYNC_TIMEOUT_MS) : Promise.resolve(null),
  ])

  const primary = adminRes ?? fuRes ?? syncRes ?? { status: 200, body: 'skipped' }
  const result: ScheduledResult = { status: primary.status, body: primary.body }
  if (fuRes) {
    result.fuStatus = fuRes.status
    result.fuBody = fuRes.body
  }
  if (syncRes) {
    result.syncStatus = syncRes.status
    result.syncBody = syncRes.body
  }
  return result
}

export default {
  async scheduled(
    _event: unknown,
    env: WaCronEnv,
    ctx: { waitUntil(promise: Promise<unknown>): void },
  ): Promise<void> {
    ctx.waitUntil(
      runScheduled(env)
        .then((result) => {
          console.log(`[wa-cron] run status=${result.status} fuStatus=${result.fuStatus ?? 'off'} syncStatus=${result.syncStatus ?? 'off'}`)
        })
        .catch((error: unknown) => {
          console.error(`[wa-cron] run gagal: ${error instanceof Error ? error.message : 'unknown'}`)
        }),
    )
  },
}
