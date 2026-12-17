import { describe, expect, it, vi } from 'vitest'
import { runScheduled } from '../src'

const env = { APP_BASE_URL: 'https://dvflow.pages.dev/', WA_CRON_SECRET: 'cron-secret' }

describe('WA cron worker', () => {
  it('memanggil endpoint internal dengan metode dan secret yang benar', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    const result = await runScheduled(env, fetchMock as unknown as typeof fetch)

    expect(result).toEqual({ status: 200, body: '{"ok":true}' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://dvflow.pages.dev/api/internal/wa-reminders/run')
    expect(init.method).toBe('POST')
    // Regresi: Workers menolak `redirect: 'error'`; cron tidak pernah jalan.
    expect(init.redirect).toBeUndefined()
    expect((init.headers as Record<string, string>)['x-wa-cron-secret']).toBe('cron-secret')
  })

  it('meneruskan status gagal tanpa melempar, agar cron tetap tercatat', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":false}', { status: 404 }))
    await expect(runScheduled(env, fetchMock as unknown as typeof fetch)).resolves.toEqual({
      status: 404,
      body: '{"ok":false}',
    })
  })

  it('menolak konfigurasi yang tidak lengkap sebelum menghubungi jaringan', async () => {
    const fetchMock = vi.fn()
    await expect(runScheduled({ ...env, WA_CRON_SECRET: '' }, fetchMock as unknown as typeof fetch))
      .rejects.toThrow('WA_CRON_SECRET')
    await expect(runScheduled({ ...env, APP_BASE_URL: '' }, fetchMock as unknown as typeof fetch))
      .rejects.toThrow('APP_BASE_URL')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('mode khusus FU Queue (RUN_WA_ADMIN_BOT=false, RUN_FU_QUEUE=true) tidak menyentuh WA Admin Bot', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true,"data":{"sent":2}}', { status: 200 }))
    const result = await runScheduled(
      {
        APP_BASE_URL: 'https://divination.my.id',
        WA_CRON_SECRET: 'cron-secret',
        RUN_WA_ADMIN_BOT: 'false',
        RUN_FU_QUEUE: 'true',
      },
      fetchMock as unknown as typeof fetch,
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    expect(url).toBe('https://divination.my.id/api/internal/follow-up-queue/run')
    expect(result.fuStatus).toBe(200)
  })

  it('menjalankan orderonline-sync paralel dengan fu-queue saat RUN_ORDERONLINE_SYNC=true', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true,"data":{"checked":2,"synced":1}}', { status: 200 }))
    const result = await runScheduled(
      {
        APP_BASE_URL: 'https://divination.my.id',
        WA_CRON_SECRET: 'cron-secret',
        RUN_WA_ADMIN_BOT: 'false',
        RUN_FU_QUEUE: 'true',
        RUN_ORDERONLINE_SYNC: 'true',
      },
      fetchMock as unknown as typeof fetch,
    )
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const urls = fetchMock.mock.calls.map((c) => (c as unknown as [string])[0])
    expect(urls).toContain('https://divination.my.id/api/internal/follow-up-queue/run')
    expect(urls).toContain('https://divination.my.id/api/internal/orderonline-sync/run')
    expect(result.syncStatus).toBe(200)
  })

  it('mode khusus OrderOnline Sync saja tidak memicu endpoint WA sama sekali', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ok":true,"data":{"checked":2,"synced":0}}', { status: 200 }))
    const result = await runScheduled(
      {
        APP_BASE_URL: 'https://divination.my.id',
        WA_CRON_SECRET: 'cron-secret',
        RUN_WA_ADMIN_BOT: 'false',
        RUN_FU_QUEUE: 'false',
        RUN_ORDERONLINE_SYNC: 'true',
      },
      fetchMock as unknown as typeof fetch,
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    expect(url).toBe('https://divination.my.id/api/internal/orderonline-sync/run')
    expect(result.syncStatus).toBe(200)
    expect(result.fuStatus).toBeUndefined()
  })
})
