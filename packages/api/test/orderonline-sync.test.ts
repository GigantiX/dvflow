import { describe, expect, it, vi } from 'vitest'
import { encrypt } from '../src/integrations/crypto'
import { createApi } from '../src/router'
import { ROUTES } from '../src/routes'
import { runOrderOnlineSyncBatch } from '../src/webhooks/orderonline-sync'
import {
  createFakeDb,
  createFakeState,
  createTestEnv,
  fakeUser,
  loginAndGetToken,
  makeRequest,
  readBody,
  sampleConfig,
} from './helpers'

const ENC_KEY = btoa('0123456789abcdef0123456789abcdef')
const NOW = new Date('2026-12-17T06:00:00Z')

function apiOrderDetail(orderId: string, overrides: Record<string, unknown> = {}) {
  return {
    data: {
      order_id: orderId,
      status: 'processing',
      created_at: '2026-12-17 05:30:00',
      gross_revenue: 150000,
      product_data: { name: 'KM01SO392 - S1 - Solo' },
      customer_data: { name: 'Peserta', phone: '+628111111111', email: 'a@b.c', quantity: 1 },
      payment: { method: 'instant_payment', channels: ['other_qris'] },
      ...overrides,
    },
  }
}

describe('orderonline backup sync (12-hour scheduled WIB re-check)', () => {
  it('cache JWT 12 jam, skip Paid/Refund, tarik order hilang ke DB', async () => {
    const state = createFakeState({ config: sampleConfig() })
    const apiTokenEnc = await encrypt('token-mtix', ENC_KEY)
    state.orderonlineConnections.push({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'MTIX',
      slug: 'MTIX',
      active: true,
      api_token_encrypted: apiTokenEnc,
      webhook_secret_encrypted: 'x',
      webhook_secret_hash: 'y',
      last_received_at: null,
      created_at: '2026-12-01T00:00:00Z',
    })
    state.orders.push(
      { order_id: 'MTIX-100', raw_order_id: '100', app_status: 'Paid', created_at: '2026-12-17T05:10:00Z' },
      { order_id: 'MTIX-101', raw_order_id: '101', app_status: 'Refund', created_at: '2026-12-17T05:15:00Z' },
    )

    const authCalls: string[] = []
    const detailCalls: string[] = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/auth')) {
        authCalls.push(url)
        return new Response(JSON.stringify({ data: { access_token: 'jwt-1' } }), { status: 200 })
      }
      if (url.includes('/orders?sort=desc')) {
        return new Response(
          JSON.stringify({
            data: [
              { order_id: '288397155', status: 'processing', created_at: '2026-12-17 05:30:00' },
              { order_id: '101', status: 'complete', created_at: '2026-12-17 05:15:00' },
              { order_id: '100', status: 'completed', created_at: '2026-12-17 05:10:00' },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.endsWith('/orders/288397155')) {
        detailCalls.push('288397155')
        return new Response(JSON.stringify(apiOrderDetail('288397155')), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    const env = await createTestEnv({ INTEGRATION_ENCRYPTION_KEY: ENC_KEY })
    const db = createFakeDb(state)

    const res1 = await runOrderOnlineSyncBatch(db, env, NOW, {}, fetchMock as unknown as typeof fetch)
    expect(res1.synced).toBe(1)
    expect(authCalls).toHaveLength(1)
    expect(detailCalls).toEqual(['288397155'])
    expect(state.orders.find((o) => o['order_id'] === 'MTIX-288397155')?.['app_status']).toBe('Paid')
    expect(state.orders.find((o) => o['order_id'] === 'MTIX-101')?.['app_status']).toBe('Refund')
    expect(state.orderonlineSyncState).toHaveLength(1)
    expect(state.orderonlineSyncState[0]?.['last_missing_count']).toBe(1)

    // Sebelum slot 00:00 WIB (mis. 15:00 WIB) dilewati untuk koneksi yang sama.
    const skippedRes = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date('2026-12-17T08:00:00Z'), // 15:00 WIB
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(skippedRes.checked).toBe(0)
    expect(skippedRes.synced).toBe(0)

    // Tepat di slot berikutnya (00:00 WIB = 17:00Z) tetap jalan dan memakai JWT cache tanpa hit /auth lagi.
    const res2 = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date('2026-12-17T17:00:00Z'), // 2026-12-18 00:00 WIB
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(res2.checked).toBe(1)
    expect(res2.synced).toBe(0)
    expect(authCalls).toHaveLength(1)

    // 1 menit setelahnya di slot yang sama (00:01 WIB) tidak dijalankan ulang.
    const skippedAfterSlot = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date('2026-12-17T17:01:00Z'), // 2026-12-18 00:01 WIB
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(skippedAfterSlot.checked).toBe(0)

    // Slot siang berikutnya (12:00 WIB = 05:00Z) tetap dijalankan.
    const res3 = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date('2026-12-18T05:00:00Z'), // 2026-12-18 12:00 WIB
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(res3.checked).toBe(1)
  })

  it('429 auth memicu cooldown 15m di toko tsb tanpa memblokir toko lain', async () => {
    const state = createFakeState({ config: sampleConfig() })
    state.orderonlineConnections.push(
      {
        id: '11111111-1111-1111-1111-111111111111',
        name: 'Store A',
        slug: 'STA',
        active: true,
        api_token_encrypted: await encrypt('tok-a', ENC_KEY),
        webhook_secret_encrypted: 'x',
        webhook_secret_hash: 'y',
        last_received_at: null,
        created_at: '2026-12-01T00:00:00Z',
      },
      {
        id: '22222222-2222-2222-2222-222222222222',
        name: 'Store B',
        slug: 'STB',
        active: true,
        api_token_encrypted: await encrypt('tok-b', ENC_KEY),
        webhook_secret_encrypted: 'x',
        webhook_secret_hash: 'y',
        last_received_at: null,
        created_at: '2026-12-02T00:00:00Z',
      },
    )

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/auth')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { token: string }
        if (body.token === 'tok-a') return new Response('Too Many Requests', { status: 429 })
        return new Response(JSON.stringify({ data: { access_token: 'jwt-b' } }), { status: 200 })
      }
      if (url.includes('/orders?sort=desc')) {
        return new Response(
          JSON.stringify({ data: [{ order_id: '900', status: 'processing', created_at: '2026-12-17 05:50:00' }] }),
          { status: 200 },
        )
      }
      if (url.endsWith('/orders/900')) {
        return new Response(JSON.stringify(apiOrderDetail('900')), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    const env = await createTestEnv({ INTEGRATION_ENCRYPTION_KEY: ENC_KEY })
    const db = createFakeDb(state)
    // Tick 1: default 1 toko/tick memproses STA yang terkena 429 cooldown.
    const r1 = await runOrderOnlineSyncBatch(db, env, NOW, {}, fetchMock as unknown as typeof fetch)
    expect(r1.checked).toBe(1)
    expect(r1.results[0]?.slug).toBe('STA')
    expect(r1.results[0]?.cooldown).toBe(true)

    // Tick 2 (1 menit kemudian): STA dilewati (cooldown), langsung memproses STB.
    const r2 = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date(NOW.getTime() + 60 * 1000),
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(r2.checked).toBe(1)
    expect(r2.synced).toBe(1)
    expect(r2.results.find((r) => r.slug === 'STB')?.synced).toBe(1)
    expect(state.orders.find((o) => o['order_id'] === 'STB-900')).toBeDefined()
  })

  it('mematuhi cap 6 detail/toko dan menandai needs_catchup untuk tick berikutnya', async () => {
    const state = createFakeState({ config: sampleConfig() })
    state.orderonlineConnections.push({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Burst',
      slug: 'BRS',
      active: true,
      api_token_encrypted: await encrypt('tok-burst', ENC_KEY),
      webhook_secret_encrypted: 'x',
      webhook_secret_hash: 'y',
      last_received_at: null,
      created_at: '2026-12-01T00:00:00Z',
    })
    state.orderonlineSyncState.push({
      connection_id: '11111111-1111-1111-1111-111111111111',
      api_jwt_encrypted: await encrypt('jwt-cached', ENC_KEY),
      api_jwt_expires_at: '2026-12-17T18:00:00Z',
      last_checked_at: null,
      last_synced_order_at: null,
      needs_catchup: false,
      cooldown_until: null,
      last_missing_count: 0,
      last_error: null,
    })

    const listItems = Array.from({ length: 15 }, (_, idx) => {
      const n = 15 - idx
      const sec = String(n).padStart(2, '0')
      return { order_id: `O${n}`, status: 'processing', created_at: `2026-12-17 05:00:${sec}` }
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/orders?sort=desc')) {
        return new Response(JSON.stringify({ data: listItems }), { status: 200 })
      }
      const id = url.split('/').pop() ?? ''
      return new Response(JSON.stringify(apiOrderDetail(id)), { status: 200 })
    })

    const env = await createTestEnv({ INTEGRATION_ENCRYPTION_KEY: ENC_KEY })
    const db = createFakeDb(state)

    const r1 = await runOrderOnlineSyncBatch(db, env, NOW, {}, fetchMock as unknown as typeof fetch)
    expect(r1.synced).toBe(6)
    expect(r1.results[0]?.needs_catchup).toBe(true)

    const r2 = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date(NOW.getTime() + 60 * 1000),
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(r2.synced).toBe(6)
    expect(r2.results[0]?.needs_catchup).toBe(true)

    const r3 = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date(NOW.getTime() + 120 * 1000),
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(r3.synced).toBe(3)
    expect(r3.results[0]?.needs_catchup).toBe(false)
  })

  it('tetap memindai penuh (tanpa bergantung webhook aktif) dan mendukung sync per order_id', async () => {
    const state = createFakeState({ config: sampleConfig() })
    state.orderonlineConnections.push({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'CalmStore',
      slug: 'CLM',
      active: true,
      api_token_encrypted: await encrypt('tok', ENC_KEY),
      webhook_secret_encrypted: 'x',
      webhook_secret_hash: 'y',
      last_received_at: '2026-12-17T05:55:00Z',
      created_at: '2026-12-01T00:00:00Z',
    })
    state.orderonlineSyncState.push({
      connection_id: '11111111-1111-1111-1111-111111111111',
      api_jwt_encrypted: await encrypt('jwt-cached', ENC_KEY),
      api_jwt_expires_at: '2026-12-17T18:00:00Z',
      last_checked_at: null,
      last_synced_order_at: null,
      needs_catchup: false,
      cooldown_until: null,
      last_missing_count: 0,
      last_error: null,
    })

    const listPages: string[] = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/orders?sort=desc')) {
        listPages.push(url)
        return new Response(
          JSON.stringify({
            data: Array.from({ length: 50 }, (_, idx) => ({
              order_id: `E${idx}`,
              status: 'processing',
              created_at: '2026-12-17 05:50:00',
            })),
          }),
          { status: 200 },
        )
      }
      if (url.endsWith('/orders/777')) {
        return new Response(JSON.stringify(apiOrderDetail('777')), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    // Seed all E0..E49 as already Paid so there are 0 deltas.
    for (let i = 0; i < 50; i += 1) {
      state.orders.push({
        id: `ord-${i}`,
        order_id: `CLM-E${i}`,
        raw_order_id: `E${i}`,
        connection_id: '11111111-1111-1111-1111-111111111111',
        app_status: 'Paid',
        created_at: '2026-12-17T05:50:00Z',
      })
    }

    const env = await createTestEnv({ INTEGRATION_ENCRYPTION_KEY: ENC_KEY })
    const db = createFakeDb(state)
    await runOrderOnlineSyncBatch(db, env, NOW, {}, fetchMock as unknown as typeof fetch)
    expect(listPages).toHaveLength(4)

    // Sync manual 1 Order ID spesifik tanpa scan list.
    const singleRes = await runOrderOnlineSyncBatch(
      db,
      env,
      NOW,
      { connectionId: '11111111-1111-1111-1111-111111111111', orderId: 'CLM-777' },
      fetchMock as unknown as typeof fetch,
    )
    expect(singleRes.synced).toBe(1)
    expect(state.orders.find((o) => o['order_id'] === 'CLM-777')?.['app_status']).toBe('Paid')
    expect(listPages).toHaveLength(4)
  })

  it('pending re-check memeriksa order Pending lama dan upgrade ke Paid bila sudah processing', async () => {
    const state = createFakeState({ config: sampleConfig() })
    state.orderonlineConnections.push({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'PendingCheck',
      slug: 'PND',
      active: true,
      api_token_encrypted: await encrypt('tok', ENC_KEY),
      webhook_secret_encrypted: 'x',
      webhook_secret_hash: 'y',
      last_received_at: null,
      created_at: '2026-12-01T00:00:00Z',
    })
    state.orderonlineSyncState.push({
      connection_id: '11111111-1111-1111-1111-111111111111',
      api_jwt_encrypted: await encrypt('jwt-cached', ENC_KEY),
      api_jwt_expires_at: '2026-12-17T18:00:00Z',
      last_checked_at: null,
      last_synced_order_at: null,
      needs_catchup: false,
      cooldown_until: null,
      last_missing_count: 0,
      last_error: null,
    })
    state.orders.push({
      id: 'ord-1',
      order_id: 'PND-555',
      raw_order_id: '555',
      connection_id: '11111111-1111-1111-1111-111111111111',
      app_status: 'Pending',
      created_at: '2026-12-17T04:00:00Z',
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/orders?sort=desc')) return new Response(JSON.stringify({ data: [] }), { status: 200 })
      if (url.endsWith('/orders/555')) return new Response(JSON.stringify(apiOrderDetail('555')), { status: 200 })
      return new Response('not found', { status: 404 })
    })

    const env = await createTestEnv({ INTEGRATION_ENCRYPTION_KEY: ENC_KEY })
    const db = createFakeDb(state)
    const res = await runOrderOnlineSyncBatch(db, env, NOW, {}, fetchMock as unknown as typeof fetch)
    expect(res.results[0]?.pending_checked).toBe(1)
    expect(res.synced).toBe(1)
    expect(state.orders[0]?.['app_status']).toBe('Paid')
  })

  it('endpoint internal & manual menjaga secret cron dan RBAC config.integrasi', async () => {
    const state = createFakeState({
      config: sampleConfig(),
      users: [fakeUser({ id: 'u-member', username: 'member1', role: 'member' })],
    })
    const env = await createTestEnv({ WA_CRON_SECRET: 'rahasia-cron' })
    const api = createApi({ env, db: createFakeDb(state), routes: ROUTES, now: () => NOW })
    const { accessToken } = await loginAndGetToken(api, 'member1')

    const noSecret = await api(makeRequest({ method: 'POST', path: '/api/internal/orderonline-sync/run', origin: null }))
    expect(noSecret.status).toBe(404)

    const okCron = await api(
      makeRequest({
        method: 'POST',
        path: '/api/internal/orderonline-sync/run',
        headers: { 'x-wa-cron-secret': 'rahasia-cron' },
        origin: null,
      }),
    )
    expect(okCron.status).toBe(200)
    expect((await readBody<{ ok: boolean; data: { checked: number } }>(okCron)).data.checked).toBe(0)

    const forbidden = await api(
      makeRequest({
        method: 'POST',
        path: '/api/integrations/orderonline/sync',
        headers: { authorization: `Bearer ${accessToken}` },
      }),
    )
    expect(forbidden.status).toBe(403)
  })

  it('tetap menjalankan sync pada jam jadwal meski sebelumnya sempat manual sync dan mendukung override jam WIB', async () => {
    const state = createFakeState({ config: sampleConfig() })
    state.orderonlineConnections.push({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'SchedStore',
      slug: 'SCH',
      active: true,
      api_token_encrypted: await encrypt('tok-sch', ENC_KEY),
      webhook_secret_encrypted: 'x',
      webhook_secret_hash: 'y',
      last_received_at: null,
      created_at: '2026-12-01T00:00:00Z',
    })
    state.orderonlineSyncState.push({
      connection_id: '11111111-1111-1111-1111-111111111111',
      api_jwt_encrypted: await encrypt('jwt-cached', ENC_KEY),
      api_jwt_expires_at: '2026-12-18T18:00:00Z',
      last_checked_at: '2026-12-17T07:00:00Z', // 14:00 WIB (mis. hasil manual sync)
      last_synced_order_at: null,
      needs_catchup: false,
      cooldown_until: null,
      last_missing_count: 0,
      last_error: null,
    })

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 }))
    const env = await createTestEnv({ INTEGRATION_ENCRYPTION_KEY: ENC_KEY, ORDERONLINE_SYNC_HOURS_WIB: '3,15' })
    const db = createFakeDb(state)

    // Sebelum 15:00 WIB (14:59 WIB) masih belum masuk slot baru -> skip.
    const beforeSlot = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date('2026-12-17T07:59:00Z'), // 14:59 WIB
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(beforeSlot.checked).toBe(0)

    // Tepat di slot 15:00 WIB (08:00Z) tetap jalan meski jam 14:00 WIB sempat sync.
    const atSlot = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date('2026-12-17T08:00:00Z'), // 15:00 WIB
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(atSlot.checked).toBe(1)
  })
})
