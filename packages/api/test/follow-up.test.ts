import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createApiWithEnv,
  createFakeState,
  createTestEnv,
  fakeUser,
  loginAndGetToken,
  makeRequest,
  readBody,
  sampleConfig,
} from './helpers'

/**
 * A76: Follow Up Manual via WhatsApp.
 *
 * Dua hal yang dijaga: jenis acara diambil dari KODE asli (Workshop = hybrid,
 * bukan nama "Hybrid"), dan semua akses lewat cek izin + cakupan produk.
 */
const WS_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const SO_ID = '44444444-4444-4444-4444-444444444444'
const PRODUCT_ID = '11111111-1111-1111-1111-111111111111'

type ContextBody = {
  ok: true
  data: {
    order: { order_id: string; phone_wa: string | null; is_ots: boolean; product_name: string | null }
    event_type: { code: string; name: string } | null
    templates: Array<{ slot: number; body: string }>
    marks: Array<{ slot: number; used_at: string; used_by_name: string | null }>
    template_updated: { at: string; by: string | null } | null
  }
}

async function setup() {
  const state = createFakeState({
    users: [
      fakeUser({ id: 'user-admin', username: 'admin1', role: 'admin' }),
      fakeUser({ id: 'user-pimpro', username: 'pimpro1', role: 'pimpro', display_name: 'Pimpro Satu', has_all_product_access: false }),
      fakeUser({ id: 'user-member', username: 'member1', role: 'member', has_all_product_access: false }),
    ],
    config: sampleConfig(),
  })
  state.config.eventTypes.push({ id: WS_ID, name: 'Workshop', code: 'WS', kind: 'hybrid', active: true })

  state.orders.push({
    id: 'order-uuid-1',
    order_id: 'KM-1',
    source: 'orderonline',
    name: 'Budi',
    phone: '0812-3456-7890',
    product_code: 'KM',
    product_name: 'Kuliner Masteri',
    product_raw: 'KM01WS100 - S1 - Solo',
    advertiser_code: '01',
    advertiser_name: 'Zul',
    event_type: 'Hybrid',
    batch: '100',
    session: 'S1',
    city: 'Solo',
    app_status: 'Paid',
    quantity: 2,
  })

  state.followUpTemplates.push(
    { product_id: PRODUCT_ID, event_type_id: WS_ID, slot: 1, body: 'Halo {nama}, ini workshop {produk}. {e-ticket}', updated_by: 'user-admin', updated_at: '2026-11-14T03:00:00.000Z' },
    { product_id: PRODUCT_ID, event_type_id: WS_ID, slot: 2, body: 'Info workshop: {batch} {sesi} {kota}', updated_by: 'user-admin', updated_at: '2026-11-14T03:00:00.000Z' },
    { product_id: PRODUCT_ID, event_type_id: SO_ID, slot: 1, body: 'Ini template seminar yang tidak boleh muncul.', updated_by: 'user-admin', updated_at: '2026-11-14T03:00:00.000Z' },
  )
  state.orderFollowUpMarks.push({ order_id: 'KM-1', slot: 1, used_at: '2026-11-14T04:00:00.000Z', used_by: 'user-admin', used_by_name: 'Admin Satu' })

  const env = await createTestEnv({
    INTEGRATION_ENCRYPTION_KEY: btoa('0123456789abcdef0123456789abcdef'),
    WA_CRON_SECRET: 'test-cron-secret',
    WA_SEND_DELAY_MS: '0',
  })
  const api = createApiWithEnv(env, state)
  const admin = await loginAndGetToken(api, 'admin1')
  const pimpro = await loginAndGetToken(api, 'pimpro1')
  const member = await loginAndGetToken(api, 'member1')
  return { state, api, admin: admin.accessToken, pimpro: pimpro.accessToken, member: member.accessToken }
}

type Ctx = Awaited<ReturnType<typeof setup>>

function call(
  ctx: Ctx,
  token: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
) {
  return ctx.api(makeRequest({ method, path, headers: { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body }) }))
}

describe('A76: konteks follow up', () => {
  it('order workshop memakai template event type WS, bukan seminar', async () => {
    const ctx = await setup()
    const response = await call(ctx, ctx.admin, 'GET', '/api/orders/KM-1/follow-up')
    expect(response.status).toBe(200)

    const body = await readBody<ContextBody>(response)
    expect(body.data.event_type).toEqual({ code: 'WS', name: 'Workshop' })
    expect(body.data.order.phone_wa).toBe('6281234567890')
    expect(body.data.order.is_ots).toBe(false)
    expect(body.data.templates).toHaveLength(2)
    expect(body.data.templates.map((item) => item.body)).not.toContain('Ini template seminar yang tidak boleh muncul.')
    expect(body.data.marks).toEqual([{ slot: 1, used_at: '2026-11-14T04:00:00.000Z', used_by_name: 'Admin Satu' }])
    expect(body.data.template_updated?.by).toBe('Admin Satu')
  })

  it('order OTS tetap punya follow up, tanpa link tiket', async () => {
    const ctx = await setup()
    ctx.state.orders.push({
      id: 'order-uuid-ots',
      order_id: 'OTS-000009',
      source: 'ots',
      name: 'Siti',
      phone: '08123456789',
      product_code: 'KM',
      product_name: 'Kuliner Masteri',
      product_raw: null,
      advertiser_code: null,
      advertiser_name: null,
      event_type: 'Seminar Offline',
      batch: '392',
      session: 'S1',
      city: 'Solo',
      app_status: 'Paid',
    })

    const response = await call(ctx, ctx.admin, 'GET', '/api/orders/OTS-000009/follow-up')
    expect(response.status).toBe(200)
    const body = await readBody<ContextBody>(response)
    expect(body.data.order.is_ots).toBe(true)
    expect(body.data.event_type).toEqual({ code: 'SO', name: 'Seminar Offline' })
    expect(body.data.templates.map((item) => item.slot)).toEqual([1])
  })

  it('tanpa izin Order atau di luar cakupan produk ditolak', async () => {
    const ctx = await setup()
    expect((await call(ctx, ctx.member, 'GET', '/api/orders/KM-1/follow-up')).status).toBe(403)
    expect((await call(ctx, ctx.pimpro, 'GET', '/api/orders/KM-1/follow-up')).status).toBe(403)
  })

  it('order tidak dikenal 404', async () => {
    const ctx = await setup()
    expect((await call(ctx, ctx.admin, 'GET', '/api/orders/TIDAK-ADA/follow-up')).status).toBe(404)
  })
})

describe('A76: penanda bubble', () => {
  it('menandai slot dan menolak slot di luar 1-4', async () => {
    const ctx = await setup()
    const ok = await call(ctx, ctx.admin, 'POST', '/api/orders/KM-1/follow-up', { slot: 3 })
    expect(ok.status).toBe(200)
    expect(ctx.state.orderFollowUpMarks.some((row) => row['slot'] === 3)).toBe(true)

    expect((await call(ctx, ctx.admin, 'POST', '/api/orders/KM-1/follow-up', { slot: 9 })).status).toBe(400)
  })
})

describe('A76: ringkasan untuk kartu HP', () => {
  it('mengembalikan slot template dan slot terpakai', async () => {
    const ctx = await setup()
    const response = await call(ctx, ctx.admin, 'GET', '/api/orders/follow-up-summary?ids=KM-1')
    expect(response.status).toBe(200)

    const body = await readBody<{ ok: true; data: { orders: Array<{ order_id: string; slots: number[]; used: number[] }> } }>(response)
    expect(body.data.orders).toEqual([{ order_id: 'KM-1', slots: [1, 2], used: [1], quantity: 2 }])
  })

  it('order di luar cakupan produk tidak ikut', async () => {
    const ctx = await setup()
    const response = await call(ctx, ctx.pimpro, 'GET', '/api/orders/follow-up-summary?ids=KM-1')
    const body = await readBody<{ ok: true; data: { orders: unknown[] } }>(response)
    expect(body.data.orders).toEqual([])
  })

  it('id tidak valid atau lebih dari 50 ditolak', async () => {
    const ctx = await setup()
    expect((await call(ctx, ctx.admin, 'GET', '/api/orders/follow-up-summary?ids=bad!id')).status).toBe(400)
    const many = Array.from({ length: 51 }, (_, index) => `KM-${index + 1}`).join(',')
    expect((await call(ctx, ctx.admin, 'GET', `/api/orders/follow-up-summary?ids=${many}`)).status).toBe(400)
  })
})

describe('A76: template per produk x jenis acara', () => {
  it('membaca template beserta daftar jenis acara', async () => {
    const ctx = await setup()
    const response = await call(ctx, ctx.admin, 'GET', '/api/follow-up-templates?product=KM')
    expect(response.status).toBe(200)

    const body = await readBody<{ ok: true; data: { product: { code: string }; event_types: Array<{ code: string }>; templates: Array<{ slot: number; event_type_id: string }> } }>(response)
    expect(body.data.product.code).toBe('KM')
    expect(body.data.event_types.map((row) => row.code)).toEqual(expect.arrayContaining(['SO', 'WS']))
    expect(body.data.templates.some((row) => row.event_type_id === WS_ID && row.slot === 1)).toBe(true)
  })

  it('menyimpan slot dan menghapus slot kosong', async () => {
    const ctx = await setup()
    const save = await call(ctx, ctx.admin, 'PUT', '/api/follow-up-templates', {
      productCode: 'KM',
      eventTypeCode: 'WS',
      slots: { '1': 'Halo {nama}', '2': '' },
    })
    expect(save.status).toBe(200)

    const wsRows = ctx.state.followUpTemplates.filter((row) => row['event_type_id'] === WS_ID)
    expect(wsRows.map((row) => row['slot'])).toEqual([1])
    expect(wsRows[0]?.['body']).toBe('Halo {nama}')
  })

  it('placeholder asing dan produk di luar cakupan ditolak', async () => {
    const ctx = await setup()
    const invalid = await call(ctx, ctx.admin, 'PUT', '/api/follow-up-templates', {
      productCode: 'KM',
      eventTypeCode: 'WS',
      slots: { '1': 'Halo {nama} {lead}' },
    })
    expect(invalid.status).toBe(400)

    const forbidden = await call(ctx, ctx.pimpro, 'PUT', '/api/follow-up-templates', {
      productCode: 'KM',
      eventTypeCode: 'WS',
      slots: { '1': 'Halo' },
    })
    expect(forbidden.status).toBe(403)
  })
})

describe('Fonnte Gateway & 6 Slot FU Per Advertiser + Auto-Fill Kalender Event', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('mendukung 6 slot (F1-F6), override per Advertiser -> fallback Default, Sesi - 1, & lookup Kalender Event', async () => {
    const ctx = await setup()
    ctx.state.eventCalendar.push({
      id: 'ev-km-100',
      product_code: 'KM',
      category: 'Workshop',
      event_date: '2026-12-20',
      start_time: '10:00:00',
      location: 'Hotel Aston Solo',
      city: 'Solo',
      batch: '100',
      session_code: 'S1',
      event_type_code: 'WS',
    })

    // Simpan template F1 & F6 khusus Advertiser 01 (slot F2 tetap fallback dari Default Produk)
    const saveAdv = await call(ctx, ctx.admin, 'PUT', '/api/follow-up-templates', {
      productCode: 'KM',
      eventTypeCode: 'WS',
      advertiserCode: '01',
      slots: {
        '1': 'Halo {nama} (CS Zul), jadwal {produk} Batch {batch} {sesi} tgl {tanggal} jam {jam} di {lokasi}.',
        '6': 'Terima kasih sudah hadir di {produk} {sesi}, {nama}!',
      },
      labels: { '1': 'Konfirmasi Zul', '6': 'After Event' },
    })
    expect(saveAdv.status).toBe(200)

    const res = await call(ctx, ctx.admin, 'GET', '/api/orders/KM-1/follow-up')
    expect(res.status).toBe(200)
    const body = await readBody<{
      ok: true
      data: {
        order: { session: string | null; date_label: string | null; time_label: string | null; location: string | null; schedule_found: boolean }
        templates: Array<{ slot: number; label: string | null; body: string; source: string }>
      }
    }>(res)

    expect(body.data.order.session).toBe('Sesi - 1')
    expect(body.data.order.schedule_found).toBe(true)
    expect(body.data.order.date_label).toBe('Minggu, 20 Des 2026')
    expect(body.data.order.time_label).toBe('10:00 WIB')
    expect(body.data.order.location).toBe('Hotel Aston Solo')

    // Slot 1 & 6 dari advertiser, slot 2 fallback dari default produk
    expect(body.data.templates.map((t) => [t.slot, t.source])).toEqual([
      [1, 'advertiser'],
      [2, 'default'],
      [6, 'advertiser'],
    ])
    expect(body.data.templates[0]?.label).toBe('Konfirmasi Zul')
  })

  it('menyimpan Device Token Fonnte terenkripsi, cek status /device, & kirim FU 1-klik via Fonnte', async () => {
    const sentPayloads: Array<{ url: string; auth: string | null; body: string }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const headers = new Headers(init?.headers)
        const bodyText = typeof init?.body === 'string' ? init.body : ''
        sentPayloads.push({ url, auth: headers.get('authorization'), body: bodyText })
        if (url.endsWith('/device')) {
          return new Response(
            JSON.stringify({
              status: true,
              device: '6281111222233',
              name: 'CS Zul Fonnte',
              device_status: 'connect',
              quota: '950',
              package: 'Super',
              expired: '2027-01-01',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({ status: true, id: ['fnt-msg-99'] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    const ctx = await setup()
    // Simpan Device Token untuk Advertiser 01 (Zul)
    const saveDev = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/devices', {
      scope_type: 'advertiser',
      advertiser_code: '01',
      label: 'WA CS Zul',
      fonnte_token: 'secret-token-zul-123',
    })
    expect(saveDev.status).toBe(200)
    const devBody = await readBody<{
      ok: true
      data: {
        device: { id: string; has_token: boolean; device_status: string | null; device_number: string | null }
        check: { reachable: boolean; error: string | null } | null
      }
    }>(saveDev)
    expect(devBody.data.device.has_token).toBe(true)
    // Simpan token baru otomatis mengecek /device sehingga status & nomor WA langsung terisi.
    expect(devBody.data.device.device_status).toBe('connect')
    expect(devBody.data.device.device_number).toBe('6281111222233')
    expect(devBody.data.check?.reachable).toBe(true)
    // Token mentah tidak pernah disimpan plaintext di DB
    expect(ctx.state.waFuDevices[0]?.['fonnte_token_encrypted']).not.toBe('secret-token-zul-123')

    // Cek koneksi /device
    const verifyRes = await call(ctx, ctx.admin, 'POST', `/api/follow-up/devices/${devBody.data.device.id}/verify`)
    expect(verifyRes.status).toBe(200)
    const verified = await readBody<{ ok: true; data: { device: { device_status: string; device_number: string } } }>(verifyRes)
    expect(verified.data.device.device_status).toBe('connect')
    expect(verified.data.device.device_number).toBe('6281111222233')

    // Kirim 1-klik FU slot 2 untuk order KM-1 via Fonnte
    const sendRes = await call(ctx, ctx.admin, 'POST', '/api/orders/KM-1/follow-up/send', { slot: 2 })
    expect(sendRes.status).toBe(200)
    const sendBody = await readBody<{
      ok: true
      data: { sent: boolean; dispatch: { status: string; fonnte_message_id: string }; mark: { slot: number } }
    }>(sendRes)
    expect(sendBody.data.sent).toBe(true)
    expect(sendBody.data.dispatch.fonnte_message_id).toBe('fnt-msg-99')
    expect(sendBody.data.mark.slot).toBe(2)

    // Verifikasi Fonnte menerima token terdekripsi, typing=true, & teks "Sesi - 1"
    const sendCall = sentPayloads.find((p) => p.url.endsWith('/send'))
    expect(sendCall?.auth).toBe('secret-token-zul-123')
    const params = new URLSearchParams(sendCall?.body ?? '')
    expect(params.get('target')).toBe('6281234567890')
    expect(params.get('typing')).toBe('true')
    expect(params.get('message')).toContain('Sesi - 1')
  })

  it('verifyFollowUpDevice menangani TOKEN_UNREADABLE dengan HTTP 200 dan menyimpan last_error (bukan 500)', async () => {
    const ctx = await setup()
    ctx.state.waFuDevices.push({
      id: '99999999-9999-9999-9999-999999999999',
      scope_type: 'global',
      advertiser_id: null,
      product_id: null,
      label: 'WA Global Lama',
      fonnte_token_encrypted: 'invalidiv.invalidciphertext',
      device_number: '6281999888777',
      device_name: 'CS Lama',
      device_status: 'connect',
      device_quota: null,
      device_package: null,
      device_expired: null,
      last_error: null,
      last_checked_at: null,
      is_active: true,
      updated_by: null,
      created_at: '2026-12-16T01:00:00.000Z',
      updated_at: '2026-12-16T01:00:00.000Z',
    })

    const res = await call(ctx, ctx.admin, 'POST', '/api/follow-up/devices/99999999-9999-9999-9999-999999999999/verify')
    expect(res.status).toBe(200)
    const body = await readBody<{
      ok: true
      data: { check: { error: string | null }; device: { device_status: string | null; last_error: string | null } }
    }>(res)
    expect(body.data.check.error).toBe('TOKEN_UNREADABLE')
    expect(body.data.device.device_status).toBe('error')
    expect(body.data.device.last_error).toBe('TOKEN_UNREADABLE')
  })

  it('Priority Queue: pembayaran Paid (priority 10) menyalip antrean Bulk (priority 30) & mencatat next_allowed_at 15-25 detik', async () => {
    const sentTargets: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/device')) {
          return new Response(
            JSON.stringify({ status: true, device: '6281111222233', name: 'CS Zul', device_status: 'connect' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        const params = new URLSearchParams(typeof init?.body === 'string' ? init.body : '')
        sentTargets.push(params.get('target') ?? '')
        return new Response(JSON.stringify({ status: true, id: [`fnt-${sentTargets.length}`] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    const ctx = await setup()
    // Tambah 1 order Bulk (Pending) & pastikan KM-1 adalah Paid
    ctx.state.orders.push({
      id: 'order-uuid-bulk',
      order_id: 'KM-BULK-1',
      source: 'orderonline',
      name: 'Siti Massal',
      phone: '0819-0000-1111',
      product_code: 'KM',
      product_name: 'Kuliner Masteri',
      product_raw: 'KM01WS100 - S1 - Solo',
      advertiser_code: '01',
      advertiser_name: 'Zul',
      event_type: 'Hybrid',
      batch: '100',
      session: 'S1',
      city: 'Solo',
      app_status: 'Pending',
      quantity: 1,
    })

    // Pasang Device Fonnte untuk Advertiser 01
    expect(
      (
        await call(ctx, ctx.admin, 'PUT', '/api/follow-up/devices', {
          scope_type: 'advertiser',
          advertiser_code: '01',
          label: 'WA CS Zul',
          fonnte_token: 'secret-token-zul',
        })
      ).status,
    ).toBe(200)

    // 1. Masukkan antrean Bulk (priority 30) untuk Pending lebih dulu
    const bulkRes = await call(ctx, ctx.admin, 'POST', '/api/follow-up/queue/bulk', {
      product_code: 'KM',
      slot: 2,
      app_status: 'Pending',
    })
    expect(bulkRes.status).toBe(200)
    const bulkBody = await readBody<{ ok: true; data: { enqueued_count: number } }>(bulkRes)
    expect(bulkBody.data.enqueued_count).toBe(1)

    // 2. Masukkan antrean Paid (priority 10) untuk KM-1 belakangan -> harus menyalip jadi #1!
    const paidEnqueue = await call(ctx, ctx.admin, 'POST', '/api/orders/KM-1/follow-up/enqueue', { slot: 2 })
    expect(paidEnqueue.status).toBe(201)

    // 3. Aktifkan Master Toggle (default OFF) lalu jalankan worker cron 1x -> yang terkirim pertama HARUS KM-1 (6281234567890, Paid priority 10), bukan KM-BULK-1!
    expect((await call(ctx, ctx.admin, 'POST', '/api/follow-up/queue/master', { enabled: true })).status).toBe(200)

    const cronRes = await ctx.api(
      makeRequest({
        method: 'POST',
        path: '/api/internal/follow-up-queue/run',
        headers: { 'x-wa-cron-secret': 'test-cron-secret' },
      }),
    )
    expect(cronRes.status).toBe(200)
    const cronBody = await readBody<{ ok: true; data: { sent: number; processed: number } }>(cronRes)
    expect(cronBody.data.sent).toBe(1)
    expect(sentTargets).toEqual(['6281234567890'])

    // Verifikasi next_allowed_at tersimpan dengan default 15-25 detik pada produk KM
    const cfg = ctx.state.followUpQueueSettings.find((s) => s['product_code'] === 'KM')
    expect(cfg?.['min_delay_seconds']).toBe(15)
    expect(cfg?.['max_delay_seconds']).toBe(25)
    expect(typeof cfg?.['next_allowed_at']).toBe('string')
  })

  it('Broadcast Manual: 1 produk + banyak batch, filter sesi & paid/unpaid/both, dedupe nomor WA, masuk queue slot=0 + random-delay tanpa ubah marks F1-F6', async () => {
    const sentMessages: Array<{ target: string; message: string }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/device')) {
          return new Response(
            JSON.stringify({ status: true, device: '6281111222233', name: 'CS Zul', device_status: 'connect' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        const params = new URLSearchParams(typeof init?.body === 'string' ? init.body : '')
        sentMessages.push({ target: params.get('target') ?? '', message: params.get('message') ?? '' })
        return new Response(JSON.stringify({ status: true, id: [`fnt-bc-${sentMessages.length}`] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }),
    )

    const ctx = await setup()
    // Tambah beberapa order pada produk KM lintas batch (100, 101, 102), sesi (S1, S2), & status (Paid, Pending, Cancelled).
    ctx.state.orders.push(
      {
        id: 'ord-bc-dup',
        order_id: 'KM-DUP-PHONE',
        source: 'orderonline',
        name: 'Budi Order 2',
        phone: '0812-3456-7890', // sama dengan KM-1 (Batch 100) -> harus ter-dedupe
        product_code: 'KM',
        product_name: 'Kuliner Masteri',
        product_raw: 'KM01WS101 - S1 - Solo',
        advertiser_code: '01',
        advertiser_name: 'Zul',
        event_type: 'Hybrid',
        batch: '101',
        session: 'S1',
        city: 'Solo',
        app_status: 'Paid',
        quantity: 1,
      },
      {
        id: 'ord-bc-pending',
        order_id: 'KM-PEND-B101',
        source: 'orderonline',
        name: 'Siti Pending',
        phone: '0819-7777-8888',
        product_code: 'KM',
        product_name: 'Kuliner Masteri',
        product_raw: 'KM01WS101 - S2 - Bandung',
        advertiser_code: '01',
        advertiser_name: 'Zul',
        event_type: 'Hybrid',
        batch: '101',
        session: 'S2',
        city: 'Bandung',
        app_status: 'Pending',
        quantity: 1,
      },
      {
        id: 'ord-bc-b102',
        order_id: 'KM-PAID-B102',
        source: 'orderonline',
        name: 'Dewi Batch 102',
        phone: '0819-5555-6666',
        product_code: 'KM',
        product_name: 'Kuliner Masteri',
        product_raw: 'KM01WS102 - S1 - Jakarta',
        advertiser_code: '01',
        advertiser_name: 'Zul',
        event_type: 'Hybrid',
        batch: '102',
        session: 'S1',
        city: 'Jakarta',
        app_status: 'Paid',
        quantity: 1,
      },
      {
        id: 'ord-bc-cancel',
        order_id: 'KM-CANCEL-1',
        source: 'orderonline',
        name: 'Andi Batal',
        phone: '0819-9999-0000',
        product_code: 'KM',
        product_name: 'Kuliner Masteri',
        product_raw: 'KM01WS100 - S1 - Bandung',
        advertiser_code: '01',
        advertiser_name: 'Zul',
        event_type: 'Hybrid',
        batch: '100',
        session: 'S1',
        city: 'Bandung',
        app_status: 'Cancelled',
        quantity: 1,
      },
    )

    // Pasang Device Fallback Global
    expect(
      (
        await call(ctx, ctx.admin, 'PUT', '/api/follow-up/devices', {
          scope_type: 'global',
          label: 'WA Global CS',
          fonnte_token: 'secret-token-global',
        })
      ).status,
    ).toBe(200)

    // 1. Dry-run: pilih produk KM + banyak batch (100 & 101), semua sesi, status "both" (kecualikan Batch 102 & Cancelled).
    const dryRes = await call(ctx, ctx.admin, 'POST', '/api/follow-up/broadcast', {
      product_code: 'KM',
      batches: ['100', '101'],
      sessions: [],
      payment_status: 'both',
      dedupe_by_phone: true,
      title: 'Info Penting Acara',
      message: 'Halo {nama}, pengumuman Batch {batch} ({sesi}).',
      dry_run: true,
    })
    expect(dryRes.status).toBe(200)
    const dryBody = await readBody<{
      ok: true
      data: {
        dry_run: true
        matched_count: number
        eligible_count: number
        skipped_duplicate_phone_count: number
        by_batch: Array<{ batch: string; count: number }>
        preview_message: string | null
      }
    }>(dryRes)
    expect(dryBody.data.matched_count).toBe(3) // KM-1 (100), KM-DUP-PHONE (101), KM-PEND-B101 (101) — Batch 102 & Cancelled tidak ikut
    expect(dryBody.data.eligible_count).toBe(2) // 1 nomor duplikat dilewati
    expect(dryBody.data.skipped_duplicate_phone_count).toBe(1)
    expect(dryBody.data.preview_message).toContain('pengumuman Batch')

    // 2. Dry-run filter batch 101 + sesi S2 + unpaid saja -> hanya KM-PEND-B101.
    const s2Res = await call(ctx, ctx.admin, 'POST', '/api/follow-up/broadcast', {
      product_code: 'KM',
      batches: ['101'],
      sessions: ['S2'],
      payment_status: 'unpaid',
      message: 'Halo {nama}, yuk selesaikan pembayaran Batch {batch}!',
      dry_run: true,
    })
    expect(s2Res.status).toBe(200)
    const s2Body = await readBody<{ ok: true; data: { eligible_count: number } }>(s2Res)
    expect(s2Body.data.eligible_count).toBe(1)

    // 3. Commit broadcast untuk Batch 101 S2 unpaid -> masuk follow_up_queue dengan slot=0, priority=30, trigger_source='broadcast'
    const commitRes = await call(ctx, ctx.admin, 'POST', '/api/follow-up/broadcast', {
      product_code: 'KM',
      batches: ['101'],
      sessions: ['S2'],
      payment_status: 'unpaid',
      title: 'Reminder Batch 101 S2',
      message: 'Halo {nama}, yuk selesaikan pembayaran {produk} Batch {batch} ({sesi})!',
      dry_run: false,
    })
    expect(commitRes.status).toBe(200)
    const commitBody = await readBody<{ ok: true; data: { enqueued_count: number; broadcast_id: string } }>(commitRes)
    expect(commitBody.data.enqueued_count).toBe(1)
    expect(ctx.state.followUpQueue[0]).toMatchObject({
      product_code: 'KM',
      order_id: 'KM-PEND-B101',
      slot: 0,
      priority: 30,
      trigger_source: 'broadcast',
      broadcast_title: 'Reminder Batch 101 S2',
    })

    // 4. Aktifkan Master Toggle lalu jalankan cron -> pesan broadcast ter-render personal, random-delay tersimpan, dan order_follow_up_marks TIDAK disentuh.
    expect((await call(ctx, ctx.admin, 'POST', '/api/follow-up/queue/master', { enabled: true })).status).toBe(200)

    const cronRes = await ctx.api(
      makeRequest({
        method: 'POST',
        path: '/api/internal/follow-up-queue/run',
        headers: { 'x-wa-cron-secret': 'test-cron-secret' },
      }),
    )
    expect(cronRes.status).toBe(200)
    expect(sentMessages).toEqual([
      {
        target: '6281977778888',
        message: 'Halo Siti Pending, yuk selesaikan pembayaran Kuliner Masteri Batch 101 (Sesi - 2)!',
      },
    ])
    expect(ctx.state.orderFollowUpMarks.filter((m) => m['order_id'] === 'KM-PEND-B101').length).toBe(0)
    expect(ctx.state.followUpDispatches[0]?.['slot']).toBe(0)
    const kmCfg = ctx.state.followUpQueueSettings.find((s) => s['product_code'] === 'KM')
    expect(typeof kmCfg?.['next_allowed_at']).toBe('string')
  })

  it('PUT /api/follow-up/auto-rules menegakkan 2 tipe FU (Welcome/Paid otomatis vs FU-1..FU-4 Jam <48j / Hari >=2h WIB)', async () => {
    const ctx = await setup()

    // 1. Slot 1 (Welcome) otomatis terkunci ke Pending + instant
    const welcomeRes = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/auto-rules', {
      product_code: 'KM',
      slot: 1,
      is_active: true,
    })
    expect(welcomeRes.status).toBe(200)
    const welcomeBody = await readBody<{
      ok: true
      data: { rule: { slot: number; trigger_status: string; schedule_mode: string; schedule_value: number; is_active: boolean } }
    }>(welcomeRes)
    expect(welcomeBody.data.rule).toMatchObject({
      slot: 1,
      trigger_status: 'Pending',
      schedule_mode: 'instant',
      schedule_value: 0,
      is_active: true,
    })

    // 2. Slot 2 (Paid) otomatis terkunci ke Paid + instant
    const paidRes = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/auto-rules', {
      product_code: 'KM',
      slot: 2,
      is_active: true,
    })
    expect(paidRes.status).toBe(200)
    const paidBody = await readBody<{ ok: true; data: { rule: { trigger_status: string; schedule_mode: string } } }>(paidRes)
    expect(paidBody.data.rule).toMatchObject({ trigger_status: 'Paid', schedule_mode: 'instant' })

    // 3. Slot 3 (FU-1) mode hours (< 48 jam) -> valid
    const fu1Res = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/auto-rules', {
      product_code: 'KM',
      slot: 3,
      trigger_status: 'Pending',
      schedule_mode: 'hours',
      schedule_value: 6,
      is_active: true,
    })
    expect(fu1Res.status).toBe(200)
    const fu1Body = await readBody<{ ok: true; data: { rule: { schedule_mode: string; schedule_value: number; delay_minutes: number } } }>(fu1Res)
    expect(fu1Body.data.rule).toMatchObject({ schedule_mode: 'hours', schedule_value: 6, delay_minutes: 360 })

    // 4. Slot 4 (FU-2) mode days (>= 2 hari + jam WIB) -> valid
    const fu2Res = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/auto-rules', {
      product_code: 'KM',
      slot: 4,
      trigger_status: 'Paid',
      schedule_mode: 'days',
      schedule_value: 2,
      send_time: '09:00',
      is_active: true,
    })
    expect(fu2Res.status).toBe(200)
    const fu2Body = await readBody<{ ok: true; data: { rule: { schedule_mode: string; schedule_value: number; send_time: string } } }>(fu2Res)
    expect(fu2Body.data.rule).toMatchObject({ schedule_mode: 'days', schedule_value: 2, send_time: '09:00' })

    // 5. Terima 48 jam & H+1, tolak 49 jam pada mode hours dan 15 hari pada mode days
    const ok48h = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/auto-rules', {
      product_code: 'KM',
      slot: 3,
      trigger_status: 'Pending',
      schedule_mode: 'hours',
      schedule_value: 48,
      is_active: true,
    })
    expect(ok48h.status).toBe(200)

    const ok1d = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/auto-rules', {
      product_code: 'KM',
      slot: 4,
      trigger_status: 'Pending',
      schedule_mode: 'days',
      schedule_value: 1,
      send_time: '09:00',
      is_active: true,
    })
    expect(ok1d.status).toBe(200)

    const badHours = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/auto-rules', {
      product_code: 'KM',
      slot: 3,
      trigger_status: 'Pending',
      schedule_mode: 'hours',
      schedule_value: 49,
      is_active: true,
    })
    expect(badHours.status).toBe(400)

    const badDays = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/auto-rules', {
      product_code: 'KM',
      slot: 4,
      trigger_status: 'Pending',
      schedule_mode: 'days',
      schedule_value: 15,
      send_time: '09:00',
      is_active: true,
    })
    expect(badDays.status).toBe(400)
  })

  it('Master Switch default OFF: worker berhenti cepat (0 Fonnte call), dapat diubah ON/OFF, dan merender seluruh variabel OrderOnline + sesi Kalender Event', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const ctx = await setup()
    // Seed 1 koneksi OrderOnline dengan cache profil (/v1/profile) & 2 jadwal Sesi 1 vs Sesi 2 di kota/tanggal sama
    const connId = '33333333-3333-4333-8333-333333333333'
    ctx.state.orderonlineConnections.push({
      id: connId,
      name: 'Toko Utama',
      slug: 'KM',
      active: true,
      oo_username: 'divinationid',
      oo_bank_accounts: [
        { bank: 'BCA', account_number: '111222333', account_name: 'PT Divination' },
        { bank: 'Mandiri', account_number: '444555666', account_name: 'PT Divination' },
      ],
    })
    ctx.state.eventCalendar.push(
      {
        id: 'ev-s1',
        product_code: 'KM',
        category: 'Seminar',
        event_date: '2026-12-20',
        start_time: '09:00:00',
        time_zone: 'WIB',
        location: 'Hotel Solo Hall A',
        city: 'Solo',
        batch: '100',
        session_code: 'S1',
      },
      {
        id: 'ev-s2',
        product_code: 'KM',
        category: 'Seminar',
        event_date: '2026-12-20',
        start_time: '13:30:00',
        time_zone: 'WIB',
        location: 'Hotel Solo Hall B',
        city: 'Solo',
        batch: '100',
        session_code: 'S2',
      },
    )
    ctx.state.orders.push({
      id: 'ord-full-vars',
      order_id: 'KM-999001',
      raw_order_id: '999001',
      connection_id: connId,
      source: 'orderonline',
      name: 'Dewi Lengkap',
      email: 'dewi@example.com',
      phone: '081299990000',
      product_code: 'KM',
      product_name: 'Kuliner Masteri',
      product_raw: 'KM01SO100 - S2 - Solo',
      advertiser_code: '01',
      advertiser_name: 'Zul',
      event_type: 'Seminar Offline',
      batch: '100',
      session: 'S2',
      city: 'Solo',
      gross_amount: 199123,
      app_status: 'Pending',
      quantity: 2,
      payment_method: 'instant',
      payment_identifier: 'bca_va',
      payment_link_url: 'https://payments.orderonline.id/?uid=u99&sub=s99',
      source_created_at: '2026-12-18T07:30:00Z',
      checkout_meta: {
        product_price: 150000,
        unique_code: 123,
        coupon_code: 'VIP50',
        coupon_discount: 50000,
        bump_name: 'Ebook Bonus',
        bump_price: 49000,
        variation: 'Paket VIP',
        notes: 'Mohon kursi depan',
        customer_address: 'Jl. Slamet Riyadi 1',
        customer_province: 'Jawa Tengah',
        customer_city: 'Surakarta',
        customer_district: 'Laweyan',
        customer_zip: '57141',
        customer_fields: [{ label: 'Profesi', value: 'Chef' }],
      },
    })

    // 1. Default master_enabled adalah false pada GET /api/follow-up/queue & GET /api/follow-up-templates
    const queueInit = await readBody<{ ok: true; data: { master_enabled: boolean } }>(
      await call(ctx, ctx.admin, 'GET', '/api/follow-up/queue'),
    )
    expect(queueInit.data.master_enabled).toBe(false)

    const tplInit = await readBody<{ ok: true; data: { master_enabled: boolean } }>(
      await call(ctx, ctx.admin, 'GET', '/api/follow-up-templates?product=KM'),
    )
    expect(tplInit.data.master_enabled).toBe(false)

    // 2. Enqueue 1 job, tapi karena Master Toggle OFF -> worker berhenti cepat (0 Fonnte call)
    expect((await call(ctx, ctx.admin, 'POST', '/api/orders/KM-999001/follow-up/enqueue', { slot: 1 })).status).toBe(201)
    const cronOff = await readBody<{ ok: true; data: { processed: number; master_enabled: boolean } }>(
      await ctx.api(
        makeRequest({
          method: 'POST',
          path: '/api/internal/follow-up-queue/run',
          headers: { 'x-wa-cron-secret': 'test-cron-secret' },
        }),
      ),
    )
    expect(cronOff.data.processed).toBe(0)
    expect(cronOff.data.master_enabled).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()

    // 3. Toggle ON -> tercermin di GET /api/follow-up/queue & GET /api/follow-up-templates
    const toggleOn = await call(ctx, ctx.admin, 'POST', '/api/follow-up/queue/master', { enabled: true })
    expect(toggleOn.status).toBe(200)
    const queueOn = await readBody<{ ok: true; data: { master_enabled: boolean } }>(
      await call(ctx, ctx.admin, 'GET', '/api/follow-up/queue'),
    )
    expect(queueOn.data.master_enabled).toBe(true)

    // 4. GET /api/orders/:orderId/follow-up mengembalikan template_values lengkap + cocok tepat Sesi 2 (Hall B 13:30 WIB)
    const orderCtx = await readBody<{
      ok: true
      data: { template_values: Record<string, string>; order: { location: string; time_label: string } }
    }>(await call(ctx, ctx.admin, 'GET', '/api/orders/KM-999001/follow-up'))

    expect(orderCtx.data.order.location).toBe('Hotel Solo Hall B')
    expect(orderCtx.data.order.time_label).toBe('13:30 WIB')
    expect(orderCtx.data.template_values).toMatchObject({
      nama: 'Dewi Lengkap',
      email: 'dewi@example.com',
      order_id: 'KM-999001',
      order_id_asli: '999001',
      tanggal_order: '18 Des 2026, 14:30 WIB',
      qty: '2',
      harga_produk: 'Rp 150.000',
      bump: 'Ebook Bonus — Rp 49.000',
      bump_nama: 'Ebook Bonus',
      bump_harga: 'Rp 49.000',
      variasi: 'Paket VIP',
      catatan: 'Mohon kursi depan',
      alamat: 'Jl. Slamet Riyadi 1',
      provinsi: 'Jawa Tengah',
      kota_peserta: 'Surakarta',
      kecamatan: 'Laweyan',
      kode_pos: '57141',
      custom_field: 'Profesi: Chef',
      sesi: 'Sesi - 2',
      jam: '13:30 WIB',
      venue: 'Hotel Solo Hall B',
      kode_unik: '123',
      kupon: 'VIP50',
      diskon_kupon: 'Rp 50.000',
      metode_bayar: 'E-Payment',
      channel_bayar: 'BCA VA',
      e_payment_link: 'https://payments.orderonline.id/?uid=u99&sub=s99',
      payment_link: 'https://divinationid.orderonline.id/payment-confirmation?order_id=999001',
      bank_accounts: 'BCA — 111222333 a.n. PT Divination\nMandiri — 444555666 a.n. PT Divination',
    })
  })

  it('Rekening Bank Level Produk: prioritas di atas fallback koneksi, menghormati scope & blokir akun advertiser', async () => {
    const ctx = await setup()
    // Tambah akun advertiser terkunci & koneksi OrderOnline dengan cache oo_bank_accounts
    ctx.state.users.push(
      fakeUser({
        id: 'user-adv-bank',
        username: 'advbank',
        role: 'advertiser',
        advertiser_id: 'adv-1',
        has_all_product_access: true,
      }),
    )
    ctx.state.config.advertisers.push({ id: 'adv-1', name: 'Zul', code: '01', active: true })
    ctx.state.rolePermissions.push({ role_id: 'advertiser', permission_key: 'operasional.order' })
    const advLogin = await loginAndGetToken(ctx.api, 'advbank')

    const connId = '44444444-4444-4444-8444-444444444444'
    ctx.state.orderonlineConnections.push({
      id: connId,
      name: 'Toko DV01',
      slug: 'DV01',
      active: true,
      oo_username: 'dv01store',
      oo_bank_accounts: [{ bank: 'BRI', account_number: '999000', account_name: 'Toko DV01' }],
    })
    ctx.state.orders.push({
      id: 'ord-bank-prio',
      order_id: 'DV01-5001',
      raw_order_id: '5001',
      connection_id: connId,
      source: 'orderonline',
      name: 'Rina Bank',
      phone: '081234560000',
      product_code: 'KM',
      product_name: 'Kuliner Masteri',
      product_raw: 'KM01WS100 - S1 - Solo',
      advertiser_code: '01',
      advertiser_name: 'Zul',
      event_type: 'Hybrid',
      batch: '100',
      session: 'S1',
      city: 'Solo',
      app_status: 'Pending',
      quantity: 1,
    })

    // 1. Akun advertiser tidak boleh mengubah rekening bank produk (403)
    const advAttempt = await call(ctx, advLogin.accessToken, 'PUT', '/api/follow-up/bank-accounts', {
      product_code: 'KM',
      bank_accounts: [{ bank: 'BCA', account_number: '111', account_name: 'Adv' }],
    })
    expect(advAttempt.status).toBe(403)

    // 2. Pimpro tanpa akses KM ditolak (403); input baris setengah terisi ditolak (400)
    const pimproAttempt = await call(ctx, ctx.pimpro, 'PUT', '/api/follow-up/bank-accounts', {
      product_code: 'KM',
      bank_accounts: [{ bank: 'BCA', account_number: '111', account_name: 'Pimpro' }],
    })
    expect(pimproAttempt.status).toBe(403)

    const badInput = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/bank-accounts', {
      product_code: 'KM',
      bank_accounts: [{ bank: 'BCA', account_number: '' }],
    })
    expect(badInput.status).toBe(400)

    // 3. Admin menyimpan rekening bank khusus produk KM -> langsung mengalahkan fallback koneksi DV01
    const saved = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/bank-accounts', {
      product_code: 'KM',
      bank_accounts: [{ bank: 'BSI', account_number: '777888999', account_name: 'Kuliner Mastery' }],
    })
    expect(saved.status).toBe(200)

    const tpl = await readBody<{
      ok: true
      data: {
        product: {
          bank_accounts: Array<{ bank: string; account_number: string; account_name: string }>
          fallback_bank_accounts: Array<{ bank: string; account_number: string; account_name: string }>
        }
      }
    }>(await call(ctx, ctx.admin, 'GET', '/api/follow-up-templates?product=KM'))
    expect(tpl.data.product.bank_accounts).toEqual([
      { bank: 'BSI', account_number: '777888999', account_name: 'Kuliner Mastery' },
    ])
    expect(tpl.data.product.fallback_bank_accounts).toEqual([
      { bank: 'BRI', account_number: '999000', account_name: 'Toko DV01' },
    ])

    const ctxAfterSave = await readBody<{ ok: true; data: { template_values: Record<string, string> } }>(
      await call(ctx, ctx.admin, 'GET', '/api/orders/DV01-5001/follow-up'),
    )
    expect(ctxAfterSave.data.template_values.bank_accounts).toBe('BSI — 777888999 a.n. Kuliner Mastery')

    // 4. Kosongkan rekening bank produk -> otomatis fallback ke oo_bank_accounts milik koneksi
    const cleared = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/bank-accounts', {
      product_code: 'KM',
      bank_accounts: [],
    })
    expect(cleared.status).toBe(200)

    const ctxAfterClear = await readBody<{ ok: true; data: { template_values: Record<string, string> } }>(
      await call(ctx, ctx.admin, 'GET', '/api/orders/DV01-5001/follow-up'),
    )
    expect(ctxAfterClear.data.template_values.bank_accounts).toBe('BRI — 999000 a.n. Toko DV01')
  })

  it('mendukung multi-provider WooWA (notifapi.com), validasi Base URL, & kirim 1-klik', async () => {
    const sentWooWa: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        const parsed = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
        if (url.endsWith('/info')) {
          return new Response(
            JSON.stringify({ status: 'success', data: { phone: '6285511122233', name: 'WooWA CS 1', package: 'Eco', expired: '2027-01-01' } }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        if (url.endsWith('/qr_status')) {
          return new Response(JSON.stringify({ status: true, connected: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.endsWith('/send_message')) {
          sentWooWa.push({ url, body: parsed })
          return new Response(JSON.stringify({ status: 'success', msg_id: 'woowa-msg-1' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response('not found', { status: 404 })
      }),
    )

    const ctx = await setup()

    // Base URL non-HTTPS atau privat harus ditolak
    const badUrl = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/devices', {
      provider: 'woowa',
      provider_base_url: 'http://127.0.0.1:8080',
      scope_type: 'product',
      product_code: 'KM',
      label: 'WA WooWA Produk KM',
      api_token: 'woowa-key-123',
    })
    expect(badUrl.status).toBe(400)

    // Simpan koneksi WooWA memakai default https://notifapi.com
    const saved = await call(ctx, ctx.admin, 'PUT', '/api/follow-up/devices', {
      provider: 'woowa',
      scope_type: 'product',
      product_code: 'KM',
      label: 'WA WooWA Produk KM',
      api_token: 'woowa-key-123',
    })
    expect(saved.status).toBe(200)
    const savedBody = await readBody<{
      ok: true
      data: { device: { id: string; provider: string; device_status: string; device_number: string; device_package: string } }
    }>(saved)
    expect(savedBody.data.device.provider).toBe('woowa')
    expect(savedBody.data.device.device_status).toBe('connect')
    expect(savedBody.data.device.device_number).toBe('6285511122233')
    expect(savedBody.data.device.device_package).toBe('Eco')

    // Tes Kirim via WooWA
    const testSend = await call(ctx, ctx.admin, 'POST', `/api/follow-up/devices/${savedBody.data.device.id}/test-send`, {
      phone: '081234567890',
      message: 'Halo tes WooWA',
    })
    expect(testSend.status).toBe(200)
    const testBody = await readBody<{ ok: true; data: { sent: boolean; message_id: string | null } }>(testSend)
    expect(testBody.data.sent).toBe(true)
    expect(testBody.data.message_id).toBe('woowa-msg-1')
    expect(sentWooWa[0]?.url).toBe('https://notifapi.com/send_message')
    expect(sentWooWa[0]?.body).toEqual({ phone_no: '6281234567890', key: 'woowa-key-123', message: 'Halo tes WooWA' })

    // Kirim 1-klik Follow-Up langsung lewat WooWA
    const oneClick = await call(ctx, ctx.admin, 'POST', '/api/orders/KM-1/follow-up/send', { slot: 1 })
    expect(oneClick.status).toBe(200)
    const oneBody = await readBody<{
      ok: true
      data: { sent: boolean; dispatch: { provider: string; fonnte_message_id: string }; device: { provider: string } }
    }>(oneClick)
    expect(oneBody.data.sent).toBe(true)
    expect(oneBody.data.device.provider).toBe('woowa')
    expect(oneBody.data.dispatch.provider).toBe('woowa')
    expect(oneBody.data.dispatch.fonnte_message_id).toBe('woowa-msg-1')
  })

  it('antrean paralel mengirim produk/device berbeda secara bersamaan & menahan device yang sama', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/device')) {
          return new Response(JSON.stringify({ status: true, device: '6281111111111', device_status: 'connect' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.endsWith('/info')) {
          return new Response(JSON.stringify({ status: 'success', data: { phone: '6282222222222' } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.endsWith('/qr_status')) {
          return new Response(JSON.stringify({ status: true, connected: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.endsWith('/send')) {
          const p = new URLSearchParams(typeof init?.body === 'string' ? init.body : '')
          calls.push(`fonnte:${p.get('target')}`)
          return new Response(JSON.stringify({ status: true, id: ['fnt-p1'] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (url.endsWith('/send_message')) {
          const b = JSON.parse(String(init?.body ?? '{}')) as { phone_no?: string }
          calls.push(`woowa:${b.phone_no}`)
          return new Response(JSON.stringify({ status: 'success', msg_id: 'woo-p2' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        return new Response('not found', { status: 404 })
      }),
    )

    const ctx = await setup()
    // Tambah produk ke-2 (PR2) + order masing-masing
    const PR2_ID = '22222222-2222-2222-2222-222222222222'
    ctx.state.config.products.push({ id: PR2_ID, name: 'Produk Dua', code: 'PR2', active: true })
    ctx.state.orders.push({
      id: 'order-uuid-pr2',
      order_id: 'PR2-1',
      source: 'orderonline',
      name: 'Sari Dua',
      phone: '081988887777',
      product_code: 'PR2',
      product_name: 'Produk Dua',
      product_raw: 'PR201WS100 - S1 - Solo',
      advertiser_code: '01',
      advertiser_name: 'Zul',
      event_type: 'Hybrid',
      batch: '100',
      session: 'S1',
      city: 'Solo',
      app_status: 'Paid',
      quantity: 1,
    })

    // 1. Produk KM pakai Fonnte, Produk PR2 pakai WooWA -> keduanya harus terkirim paralel dalam 1 tick!
    expect(
      (
        await call(ctx, ctx.admin, 'PUT', '/api/follow-up/devices', {
          provider: 'fonnte',
          scope_type: 'product',
          product_code: 'KM',
          label: 'Nomor KM Fonnte',
          fonnte_token: 'fnt-tok-km',
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await call(ctx, ctx.admin, 'PUT', '/api/follow-up/devices', {
          provider: 'woowa',
          scope_type: 'product',
          product_code: 'PR2',
          label: 'Nomor PR2 WooWA',
          api_token: 'woo-key-pr2',
        })
      ).status,
    ).toBe(200)

    expect((await call(ctx, ctx.admin, 'POST', '/api/follow-up/queue/master', { enabled: true })).status).toBe(200)
    expect(
      (
        await call(ctx, ctx.admin, 'POST', '/api/follow-up/broadcast', {
          product_code: 'KM',
          batches: ['100'],
          sessions: [],
          payment_status: 'both',
          message: 'Broadcast KM {nama}',
          dry_run: false,
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await call(ctx, ctx.admin, 'POST', '/api/follow-up/broadcast', {
          product_code: 'PR2',
          batches: ['100'],
          sessions: [],
          payment_status: 'both',
          message: 'Broadcast PR2 {nama}',
          dry_run: false,
        })
      ).status,
    ).toBe(200)

    const cronRes = await ctx.api(
      makeRequest({
        method: 'POST',
        path: '/api/internal/follow-up-queue/run',
        headers: { 'x-wa-cron-secret': 'test-cron-secret' },
      }),
    )
    expect(cronRes.status).toBe(200)
    const cronBody = await readBody<{ ok: true; data: { sent: number; processed: number } }>(cronRes)
    expect(cronBody.data.sent).toBe(2)
    expect(calls.sort()).toEqual(['fonnte:6281234567890', 'woowa:6281988887777'].sort())

    // 2. Uji proteksi device bersama: hapus device khusus KM & PR2, sisakan 1 Global WooWA -> hanya 1 yang terkirim di ronde ini, sisanya ditunda aman ke status queued!
    for (const dev of [...ctx.state.waFuDevices]) {
      await call(ctx, ctx.admin, 'DELETE', `/api/follow-up/devices/${String(dev['id'])}`)
    }
    expect(
      (
        await call(ctx, ctx.admin, 'PUT', '/api/follow-up/devices', {
          provider: 'woowa',
          scope_type: 'global',
          label: 'Global WooWA',
          api_token: 'woo-key-global',
        })
      ).status,
    ).toBe(200)
    ctx.state.followUpQueueSettings = []
    calls.length = 0

    await call(ctx, ctx.admin, 'POST', '/api/follow-up/broadcast', {
      product_code: 'KM',
      batches: ['100'],
      sessions: [],
      payment_status: 'both',
      message: 'Shared KM {nama}',
      dry_run: false,
    })
    await call(ctx, ctx.admin, 'POST', '/api/follow-up/broadcast', {
      product_code: 'PR2',
      batches: ['100'],
      sessions: [],
      payment_status: 'both',
      message: 'Shared PR2 {nama}',
      dry_run: false,
    })

    const sharedRes = await ctx.api(
      makeRequest({
        method: 'POST',
        path: '/api/internal/follow-up-queue/run',
        headers: { 'x-wa-cron-secret': 'test-cron-secret' },
      }),
    )
    expect(sharedRes.status).toBe(200)
    const sharedBody = await readBody<{ ok: true; data: { sent: number } }>(sharedRes)
    expect(sharedBody.data.sent).toBe(1)
    expect(calls.length).toBe(1)
    const stillQueued = ctx.state.followUpQueue.filter((q) => q['status'] === 'queued')
    expect(stillQueued.length).toBe(1)
  })

  it('memisahkan jadwal variabel FU dan Broadcast saat Batch 5 punya Seminar Offline & Webinar Online sekaligus', async () => {
    const ctx = await setup()
    ctx.state.config.products[0]!['active'] = true
    // Tambah event type kedua berkategori seminar agar pencocokan via kind menjadi ambigu bila parse invalid.
    ctx.state.config.eventTypes.push({
      id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      name: 'Bootcamp',
      code: 'BC',
      kind: 'seminar',
      active: true,
    })

    // Dua jadwal di Kalender Event dengan produk KM & batch sama-sama "5": 1 Seminar, 1 Webinar.
    ctx.state.eventCalendar.push(
      {
        id: 'evt-sem-b5',
        product_code: 'KM',
        category: 'Seminar',
        event_date: '2026-12-20',
        start_time: '09:00:00',
        time_zone: 'WIB',
        location: 'Hotel Aston Jakarta',
        city: 'Jakarta',
        batch: '5',
        session_code: 'S1',
      },
      {
        id: 'evt-web-b5',
        product_code: 'KM',
        category: 'Webinar',
        event_date: '2026-12-22',
        start_time: '19:30:00',
        time_zone: 'WIB',
        location: 'Zoom Meeting Link B5',
        city: 'Online',
        batch: '5',
        session_code: 'S1',
      },
    )

    // Order tanpa format raw valid / event_type eksplisit dari DB (mis. OTS atau multi-seminar) + order Webinar Batch 5.
    ctx.state.orders.push(
      {
        id: 'ord-sem-b5',
        order_id: 'KM-SEM-B5',
        source: 'orderonline',
        name: 'Andi Seminar',
        phone: '081211112222',
        product_code: 'KM',
        product_name: 'Kuliner Masteri',
        product_raw: 'Legacy Seminar B5',
        advertiser_code: '01',
        advertiser_name: 'Zul',
        event_type: 'Seminar Offline',
        batch: '5',
        session: 'S1',
        city: 'Jakarta',
        app_status: 'Paid',
        quantity: 1,
        gross_amount: 100000,
        created_at: '2026-12-01T01:00:00Z',
      },
      {
        id: 'ord-web-b5',
        order_id: 'KM-WEB-B5',
        source: 'orderonline',
        name: 'Sinta Webinar',
        phone: '081233334444',
        product_code: 'KM',
        product_name: 'Kuliner Masteri',
        product_raw: 'Legacy Webinar B5',
        advertiser_code: '01',
        advertiser_name: 'Zul',
        event_type: 'Webinar Online',
        batch: '5',
        session: 'S1',
        city: 'Online',
        app_status: 'Paid',
        quantity: 1,
        gross_amount: 100000,
        created_at: '2026-12-01T02:00:00Z',
      },
    )

    const semCtxRes = await call(ctx, ctx.admin, 'GET', '/api/orders/KM-SEM-B5/follow-up')
    expect(semCtxRes.status).toBe(200)
    const semCtx = await readBody<{
      ok: true
      data: {
        order: { location: string | null; date_label: string | null; time_label: string | null; schedule_found: boolean }
      }
    }>(semCtxRes)
    expect(semCtx.data.order.schedule_found).toBe(true)
    expect(semCtx.data.order.location).toBe('Hotel Aston Jakarta')
    expect(semCtx.data.order.time_label).toBe('09:00 WIB')

    const webCtxRes = await call(ctx, ctx.admin, 'GET', '/api/orders/KM-WEB-B5/follow-up')
    expect(webCtxRes.status).toBe(200)
    const webCtx = await readBody<{
      ok: true
      data: {
        order: { location: string | null; date_label: string | null; time_label: string | null; schedule_found: boolean }
      }
    }>(webCtxRes)
    expect(webCtx.data.order.schedule_found).toBe(true)
    expect(webCtx.data.order.location).toBe('Zoom Meeting Link B5')
    expect(webCtx.data.order.time_label).toBe('19:30 WIB')

    // Broadcast filter event_types memisahkan Batch 5 Webinar dari Batch 5 Seminar.
    const bcWebRes = await call(ctx, ctx.admin, 'POST', '/api/follow-up/broadcast', {
      product_code: 'KM',
      batches: ['5'],
      event_types: ['Webinar Online'],
      payment_status: 'paid',
      message: 'Halo {nama}, webinar {venue}',
      dry_run: true,
    })
    expect(bcWebRes.status).toBe(200)
    const bcWeb = await readBody<{
      ok: true
      data: { matched_count: number; sample: Array<{ order_id: string; event_type?: string | null }>; preview_message: string | null }
    }>(bcWebRes)
    expect(bcWeb.data.matched_count).toBe(1)
    expect(bcWeb.data.sample[0]?.order_id).toBe('KM-WEB-B5')
    expect(bcWeb.data.sample[0]?.event_type).toBe('Webinar Online')
    expect(bcWeb.data.preview_message).toContain('Zoom Meeting Link B5')

    // Queue overview mengembalikan event_types yang dipakai produk.
    const overviewRes = await call(ctx, ctx.admin, 'GET', '/api/follow-up/queue?product=KM')
    expect(overviewRes.status).toBe(200)
    const overviewBody = await readBody<{ ok: true; data: { event_types?: string[] } }>(overviewRes)
    expect(overviewBody.data.event_types).toEqual(expect.arrayContaining(['Seminar Offline', 'Webinar Online']))
  })
})
