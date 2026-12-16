/**
 * Cron Worker Divination (`divination-wa-cron`).
 *
 * Mendukung 2 tugas independen lewat env flag agar aman selama masa transisi shared-DB:
 *   - `RUN_WA_ADMIN_BOT` (default `'true'` untuk kompatibilitas, diset `'false'` di Divination
 *     selama WA Admin Bot & Citta AI masih berjalan di `dvflow` lama);
 *   - `RUN_FU_QUEUE` (default `'false'`, diset `'true'` di Divination untuk memproses
 *     Priority Queue Follow-Up per produk dengan jeda manusiawi 15-25 detik).
 */
export type WaCronEnv = {
  APP_BASE_URL: string
  WA_CRON_SECRET: string
  RUN_WA_ADMIN_BOT?: string
  RUN_FU_QUEUE?: string
}

export type ScheduledResult = { status: number; body: string; fuStatus?: number; fuBody?: string }

const WA_ADMIN_RUN_PATH = '/api/internal/wa-reminders/run'
const FU_QUEUE_RUN_PATH = '/api/internal/follow-up-queue/run'
const WA_TIMEOUT_MS = 25_000
const FU_TIMEOUT_MS = 55_000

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

  let status = 200
  let body = 'skipped'
  if (runAdminBot) {
    const res = await postCronEndpoint(base, WA_ADMIN_RUN_PATH, env.WA_CRON_SECRET, WA_TIMEOUT_MS, fetchImpl)
    status = res.status
    body = res.body
  }

  if (runFuQueue) {
    const fuRes = await postCronEndpoint(base, FU_QUEUE_RUN_PATH, env.WA_CRON_SECRET, FU_TIMEOUT_MS, fetchImpl)
    return {
      status: runAdminBot ? status : fuRes.status,
      body: runAdminBot ? body : fuRes.body,
      fuStatus: fuRes.status,
      fuBody: fuRes.body,
    }
  }

  return { status, body }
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
          console.log(`[wa-cron] run status=${result.status} fuStatus=${result.fuStatus ?? 'off'}`)
        })
        .catch((error: unknown) => {
          console.error(`[wa-cron] run gagal: ${error instanceof Error ? error.message : 'unknown'}`)
        }),
    )
  },
}
