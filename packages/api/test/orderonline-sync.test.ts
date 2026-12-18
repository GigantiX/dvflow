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

    const env = await createTestEnv({
      INTEGRATION_ENCRYPTION_KEY: ENC_KEY,
      ORDERONLINE_API_BASE: 'https://api.orderonline.id/v1',
    })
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

    const env = await createTestEnv({
      INTEGRATION_ENCRYPTION_KEY: ENC_KEY,
      ORDERONLINE_API_BASE: 'https://api.orderonline.id/v1',
    })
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

    const env = await createTestEnv({
      INTEGRATION_ENCRYPTION_KEY: ENC_KEY,
      ORDERONLINE_API_BASE: 'https://api.orderonline.id/v1',
    })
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

    const env = await createTestEnv({
      INTEGRATION_ENCRYPTION_KEY: ENC_KEY,
      ORDERONLINE_API_BASE: 'https://api.orderonline.id/v1',
    })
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

    const env = await createTestEnv({
      INTEGRATION_ENCRYPTION_KEY: ENC_KEY,
      ORDERONLINE_API_BASE: 'https://api.orderonline.id/v1',
    })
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

  it('mode backfill 30 hari melewati batas 48 jam & cursor, chunked per halaman, tidak mundurkan cursor, dan tolak input invalid', async () => {
    const state = createFakeState({
      config: sampleConfig(),
      users: [fakeUser({ id: 'u-dev', username: 'dev1', role: 'developer' })],
    })
    const connId = '11111111-1111-1111-1111-111111111111'
    state.orderonlineConnections.push({
      id: connId,
      name: 'AI Revolusioner',
      slug: 'DV02',
      active: true,
      api_token_encrypted: await encrypt('tok-dv02', ENC_KEY),
      webhook_secret_encrypted: 'x',
      webhook_secret_hash: 'y',
      last_received_at: null,
      created_at: '2026-10-28T00:00:00Z',
    })
    state.orderonlineSyncState.push({
      connection_id: connId,
      api_jwt_encrypted: await encrypt('jwt-cached', ENC_KEY),
      api_jwt_expires_at: '2026-12-18T18:00:00Z',
      last_checked_at: '2026-12-17T05:50:00Z',
      last_synced_order_at: '2026-12-17T05:50:00Z',
      needs_catchup: false,
      cooldown_until: null,
      last_missing_count: 0,
      last_error: null,
    })
    state.orders.push({
      id: 'ord-existing',
      order_id: 'DV02-OLD_PAID',
      raw_order_id: 'OLD_PAID',
      connection_id: connId,
      app_status: 'Paid',
      created_at: '2026-12-01T00:00:00Z',
    })

    // Page 1 penuh (50 item): 7 order baru berusia 20 hari (2026-11-27), 1 order invalid (abandoned),
    // 1 order sudah Paid, dan sisanya sudah Paid agar memenuhi 50 item.
    const page1Items = [
      ...Array.from({ length: 7 }, (_, i) => ({
        order_id: `BF${i + 1}`,
        status: 'processing',
        created_at: `2026-11-27 0${i}:00:00`,
      })),
      { order_id: 'BF_SKIP', status: 'abandoned', created_at: '2026-11-26 10:00:00' },
      { order_id: 'OLD_PAID', status: 'processing', created_at: '2026-11-26 09:00:00' },
      ...Array.from({ length: 41 }, (_, i) => ({
        order_id: `DONE${i}`,
        status: 'processing',
        created_at: '2026-11-25 12:00:00',
      })),
    ]
    for (let i = 0; i < 41; i += 1) {
      state.orders.push({
        id: `ord-done-${i}`,
        order_id: `DV02-DONE${i}`,
        raw_order_id: `DONE${i}`,
        connection_id: connId,
        app_status: 'Paid',
        created_at: '2026-11-25T12:00:00Z',
      })
    }

    // Page 2: 1 order dalam 30 hari (2026-11-20), lalu 1 order di luar 30 hari (2026-11-10 -> memicu cutoff).
    const page2Items = [
      { order_id: 'BF_P2', status: 'pending', created_at: '2026-11-20 08:00:00' },
      { order_id: 'TOO_OLD', status: 'processing', created_at: '2026-11-10 08:00:00' },
    ]

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('page=1')) return new Response(JSON.stringify({ data: page1Items }), { status: 200 })
      if (url.includes('page=2')) return new Response(JSON.stringify({ data: page2Items }), { status: 200 })
      const id = url.split('/').pop() ?? ''
      if (id === 'BF_SKIP') {
        return new Response(JSON.stringify(apiOrderDetail(id, { status: 'abandoned' })), { status: 200 })
      }
      if (id === 'BF_P2') {
        return new Response(JSON.stringify(apiOrderDetail(id, { status: 'pending' })), { status: 200 })
      }
      return new Response(JSON.stringify(apiOrderDetail(id)), { status: 200 })
    })

    const env = await createTestEnv({
      INTEGRATION_ENCRYPTION_KEY: ENC_KEY,
      ORDERONLINE_API_BASE: 'https://api.orderonline.id/v1',
    })
    const db = createFakeDb(state)

    // Batch 1 (page 1): ambil 6 dari 8 delta -> has_more=true, next_page=1.
    const b1 = await runOrderOnlineSyncBatch(
      db,
      env,
      NOW,
      { connectionId: connId, backfill: { lookbackDays: 30, page: 1, skipOrderIds: [] } },
      fetchMock as unknown as typeof fetch,
    )
    expect(b1.synced).toBe(6)
    expect(b1.results[0]?.backfill).toEqual({
      page: 1,
      next_page: 1,
      has_more: true,
      attempted_order_ids: ['BF1', 'BF2', 'BF3', 'BF4', 'BF5', 'BF6'],
      skipped: 0,
      reached_cutoff: false,
    })

    // Batch 2 (page 1 lanjut): proses BF7 + BF_SKIP (skipped=1) -> has_more=true, next_page=2.
    const b2 = await runOrderOnlineSyncBatch(
      db,
      env,
      NOW,
      {
        connectionId: connId,
        backfill: { lookbackDays: 30, page: 1, skipOrderIds: b1.results[0]?.backfill?.attempted_order_ids },
      },
      fetchMock as unknown as typeof fetch,
    )
    expect(b2.synced).toBe(1)
    expect(b2.results[0]?.backfill).toEqual({
      page: 1,
      next_page: 2,
      has_more: true,
      attempted_order_ids: ['BF7', 'BF_SKIP'],
      skipped: 1,
      reached_cutoff: false,
    })

    // Batch 3 (page 2): proses BF_P2 dan berhenti di TOO_OLD -> reached_cutoff=true, has_more=false.
    const b3 = await runOrderOnlineSyncBatch(
      db,
      env,
      NOW,
      { connectionId: connId, backfill: { lookbackDays: 30, page: 2, skipOrderIds: [] } },
      fetchMock as unknown as typeof fetch,
    )
    expect(b3.synced).toBe(1)
    expect(b3.results[0]?.backfill).toEqual({
      page: 2,
      next_page: null,
      has_more: false,
      attempted_order_ids: ['BF_P2'],
      skipped: 0,
      reached_cutoff: true,
    })

    expect(state.orders.find((o) => o['order_id'] === 'DV02-BF1')?.['app_status']).toBe('Paid')
    expect(state.orders.find((o) => o['order_id'] === 'DV02-BF_P2')?.['app_status']).toBe('Pending')
    expect(state.orders.find((o) => o['order_id'] === 'DV02-TOO_OLD')).toBeUndefined()
    // Cursor last_synced_order_at tidak mundur ke November.
    expect(state.orderonlineSyncState[0]?.['last_synced_order_at']).toBe('2026-12-17T05:50:00Z')

    // Validasi endpoint HTTP: tolak lookback_days > 30 atau tanpa connection_id.
    const api = createApi({ env, db, routes: ROUTES, now: () => NOW })
    const { accessToken } = await loginAndGetToken(api, 'dev1')
    const missingConn = await api(
      makeRequest({
        method: 'POST',
        path: '/api/integrations/orderonline/sync',
        headers: { authorization: `Bearer ${accessToken}` },
        body: { lookback_days: 30 },
      }),
    )
    expect(missingConn.status).toBe(400)

    const overDays = await api(
      makeRequest({
        method: 'POST',
        path: '/api/integrations/orderonline/sync',
        headers: { authorization: `Bearer ${accessToken}` },
        body: { connection_id: connId, lookback_days: 31 },
      }),
    )
    expect(overDays.status).toBe(400)
  })

  it('mode backfill membaca header Retry-After saat 429 dan menjaga posisi resume tanpa mengulang item sukses', async () => {
    const state = createFakeState({ config: sampleConfig() })
    const connId = '11111111-1111-1111-1111-111111111111'
    state.orderonlineConnections.push({
      id: connId,
      name: 'AI Revolusioner',
      slug: 'DV02',
      active: true,
      api_token_encrypted: await encrypt('tok-dv02', ENC_KEY),
      webhook_secret_encrypted: 'x',
      webhook_secret_hash: 'y',
      last_received_at: null,
      created_at: '2026-10-28T00:00:00Z',
    })
    state.orderonlineSyncState.push({
      connection_id: connId,
      api_jwt_encrypted: await encrypt('jwt-cached', ENC_KEY),
      api_jwt_expires_at: '2026-12-18T18:00:00Z',
      last_checked_at: null,
      last_synced_order_at: null,
      needs_catchup: false,
      cooldown_until: null,
      last_missing_count: 0,
      last_error: null,
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('page=1')) {
        return new Response(
          JSON.stringify({
            data: [
              { order_id: 'R1', status: 'processing', created_at: '2026-12-10 10:00:00' },
              { order_id: 'R2', status: 'processing', created_at: '2026-12-10 09:00:00' },
            ],
          }),
          { status: 200 },
        )
      }
      if (url.endsWith('/orders/R1')) {
        return new Response(JSON.stringify(apiOrderDetail('R1')), { status: 200 })
      }
      if (url.endsWith('/orders/R2')) {
        return new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '42' } })
      }
      return new Response('not found', { status: 404 })
    })

    const env = await createTestEnv({
      INTEGRATION_ENCRYPTION_KEY: ENC_KEY,
      ORDERONLINE_API_BASE: 'https://api.orderonline.id/v1',
    })
    const db = createFakeDb(state)
    const res = await runOrderOnlineSyncBatch(
      db,
      env,
      NOW,
      { connectionId: connId, backfill: { lookbackDays: 30, page: 1, skipOrderIds: [] } },
      fetchMock as unknown as typeof fetch,
    )

    expect(res.synced).toBe(1)
    expect(res.results[0]?.cooldown).toBe(true)
    expect(res.results[0]?.error).toBe('DETAIL_HTTP_429')
    expect(res.results[0]?.retry_after_seconds).toBe(42)
    expect(res.results[0]?.backfill).toEqual({
      page: 1,
      next_page: 1,
      has_more: true,
      attempted_order_ids: ['R1'],
      skipped: 0,
      reached_cutoff: true,
    })
  })

  it('backfill background lewat cron: lewati halaman sudah tersinkron, hormati Retry-After 2900s, lanjut otomatis setelah cooldown, dan bisa dibatalkan', async () => {
    const state = createFakeState({
      config: sampleConfig(),
      users: [fakeUser({ id: 'u-dev', username: 'dev1', role: 'developer' })],
    })
    const connId = '11111111-1111-1111-1111-111111111111'
    state.orderonlineConnections.push({
      id: connId,
      name: 'AI Revolusioner',
      slug: 'DV02',
      active: true,
      api_token_encrypted: await encrypt('tok-dv02', ENC_KEY),
      webhook_secret_encrypted: 'x',
      webhook_secret_hash: 'y',
      last_received_at: null,
      created_at: '2026-10-28T00:00:00Z',
    })
    state.orderonlineSyncState.push({
      connection_id: connId,
      api_jwt_encrypted: await encrypt('jwt-cached', ENC_KEY),
      api_jwt_expires_at: '2026-12-19T18:00:00Z',
      last_checked_at: NOW.toISOString(),
      last_synced_order_at: NOW.toISOString(),
      needs_catchup: false,
      cooldown_until: null,
      last_missing_count: 0,
      last_error: null,
    })

    // Page 1 penuh berisi 50 order yang sudah Paid di DB -> dilewati cepat dalam tick yang sama.
    const page1Items = Array.from({ length: 50 }, (_, i) => ({
      order_id: `P1_${i}`,
      status: 'processing',
      created_at: '2026-12-15 10:00:00',
    }))
    for (let i = 0; i < 50; i += 1) {
      state.orders.push({
        id: `ord-p1-${i}`,
        order_id: `DV02-P1_${i}`,
        raw_order_id: `P1_${i}`,
        connection_id: connId,
        app_status: 'Paid',
        created_at: '2026-12-15T10:00:00Z',
      })
    }

    const page2Items = [
      { order_id: 'BG1', status: 'processing', created_at: '2026-12-02 10:00:00' },
      { order_id: 'BG2', status: 'processing', created_at: '2026-12-01 10:00:00' },
    ]
    let allowBg2 = false
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('page=1')) return new Response(JSON.stringify({ data: page1Items }), { status: 200 })
      if (url.includes('page=2')) return new Response(JSON.stringify({ data: page2Items }), { status: 200 })
      if (url.endsWith('/orders/BG1')) return new Response(JSON.stringify(apiOrderDetail('BG1')), { status: 200 })
      if (url.endsWith('/orders/BG2')) {
        if (!allowBg2) {
          return new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '2900' } })
        }
        return new Response(JSON.stringify(apiOrderDetail('BG2')), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    const env = await createTestEnv({
      INTEGRATION_ENCRYPTION_KEY: ENC_KEY,
      ORDERONLINE_API_BASE: 'https://api.orderonline.id/v1',
    })
    const db = createFakeDb(state)

    // 1. Trigger background batch: lewati page 1 -> ambil BG1 -> BG2 kena 429 (Retry-After: 2900s).
    const startRes = await runOrderOnlineSyncBatch(
      db,
      env,
      NOW,
      { connectionId: connId, backfill: { lookbackDays: 30, page: 1, skipOrderIds: [], background: true } },
      fetchMock as unknown as typeof fetch,
    )
    expect(startRes.synced).toBe(1)
    expect(state.orderonlineSyncState[0]?.['backfill_active']).toBe(true)
    expect(state.orderonlineSyncState[0]?.['backfill_page']).toBe(2)
    expect(state.orderonlineSyncState[0]?.['backfill_skip_order_ids']).toEqual(['BG1'])
    expect(state.orderonlineSyncState[0]?.['cooldown_until']).toBe(new Date(NOW.getTime() + 2900 * 1000).toISOString())

    // 2. Cron tick di +1800 detik (< 2900 detik) masih di-skip.
    const duringCooldown = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date(NOW.getTime() + 1800 * 1000),
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(duringCooldown.checked).toBe(0)

    // 3. Cron tick setelah 2901 detik otomatis lanjut dari page=2 skip BG1 -> ambil BG2 -> selesai!
    allowBg2 = true
    const afterCooldown = await runOrderOnlineSyncBatch(
      db,
      env,
      new Date(NOW.getTime() + 2901 * 1000),
      {},
      fetchMock as unknown as typeof fetch,
    )
    expect(afterCooldown.checked).toBe(1)
    expect(afterCooldown.synced).toBe(1)
    expect(state.orders.find((o) => o['order_id'] === 'DV02-BG2')?.['app_status']).toBe('Paid')
    expect(state.orderonlineSyncState[0]?.['backfill_active']).toBe(false)
    expect(state.orderonlineSyncState[0]?.['backfill_synced']).toBe(2)
    expect(state.orderonlineSyncState[0]?.['backfill_completed_at']).toBeTruthy()

    // 4. Endpoint background queue saat masih cooldown + cancel_backfill.
    const api = createApi({ env, db, routes: ROUTES, now: () => NOW })
    const { accessToken } = await loginAndGetToken(api, 'dev1')
    state.orderonlineSyncState[0]!['cooldown_until'] = new Date(NOW.getTime() + 600_000).toISOString()
    const queued = await api(
      makeRequest({
        method: 'POST',
        path: '/api/integrations/orderonline/sync',
        headers: { authorization: `Bearer ${accessToken}` },
        body: { connection_id: connId, lookback_days: 30, background: true },
      }),
    )
    expect(queued.status).toBe(200)
    expect((await readBody<{ ok: boolean; data: { queued: boolean } }>(queued)).data.queued).toBe(true)
    expect(state.orderonlineSyncState[0]?.['backfill_active']).toBe(true)

    const cancelled = await api(
      makeRequest({
        method: 'POST',
        path: '/api/integrations/orderonline/sync',
        headers: { authorization: `Bearer ${accessToken}` },
        body: { connection_id: connId, cancel_backfill: true },
      }),
    )
    expect(cancelled.status).toBe(200)
    expect(state.orderonlineSyncState[0]?.['backfill_active']).toBe(false)
  })
})
