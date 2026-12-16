import { afterEach, describe, expect, it, vi } from 'vitest'
import type { R2BucketLike } from '../src/env'
import {
  TEST_ORIGIN,
  createFakeState,
  createTestApi,
  fakeUser,
  loginAndGetToken,
  makeRequest,
  readBody,
  sampleConfig,
} from './helpers'

const SAMPLE_PNG_1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6])
const SAMPLE_PNG_2 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7, 6, 5, 4])

function createMockR2() {
  const objects = new Map<string, { bytes: Uint8Array; contentType?: string }>()
  const bucket: R2BucketLike = {
    async put(key, value, options) {
      const bytes =
        value instanceof Uint8Array
          ? value
          : value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : new TextEncoder().encode(value)
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType })
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys]
      for (const k of list) objects.delete(k)
    },
  }
  return { bucket, objects }
}

function createMockGitHubFetch() {
  const blobs = new Map<string, string>()
  const files = new Map<string, string>()
  const commits: Array<{ message: string; tree: Array<{ path: string; sha: string | null }> }> = []
  let seq = 1
  let headSha = 'commit-initial'

  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}

    if (method === 'GET' && url.includes('/git/ref/heads/lp-pages')) {
      return new Response(JSON.stringify({ object: { sha: headSha } }), { status: 200 })
    }
    if (method === 'GET' && url.includes('/contents/')) {
      const match = /\/contents\/(.+?)\?/.exec(url)
      const path = match?.[1] ? decodeURIComponent(match[1]) : ''
      return new Response(JSON.stringify({ path }), { status: files.has(path) ? 200 : 404 })
    }
    if (method === 'GET' && url.includes('/git/commits/')) {
      return new Response(JSON.stringify({ sha: headSha, tree: { sha: `tree-${headSha}` } }), { status: 200 })
    }
    if (method === 'POST' && url.endsWith('/git/blobs')) {
      const sha = `blob-${seq++}`
      blobs.set(sha, String(body['content'] ?? ''))
      return new Response(JSON.stringify({ sha }), { status: 201 })
    }
    if (method === 'POST' && url.endsWith('/git/trees')) {
      const sha = `tree-${seq++}`
      const entries = (body['tree'] ?? []) as Array<{ path: string; sha: string | null }>
      for (const entry of entries) {
        if (entry.sha === null) files.delete(entry.path)
        else files.set(entry.path, blobs.get(entry.sha) ?? '')
      }
      commits.push({ message: '', tree: entries })
      return new Response(JSON.stringify({ sha }), { status: 201 })
    }
    if (method === 'POST' && url.endsWith('/git/commits')) {
      const sha = `commit-${seq++}`
      const last = commits[commits.length - 1]
      if (last) last.message = String(body['message'] ?? '')
      return new Response(JSON.stringify({ sha }), { status: 201 })
    }
    if (method === 'PATCH' && url.includes('/git/refs/heads/lp-pages')) {
      headSha = String(body['sha'])
      return new Response(JSON.stringify({ object: { sha: headSha } }), { status: 200 })
    }
    return new Response(JSON.stringify({ message: `unhandled ${method} ${url}` }), { status: 404 })
  })

  return { fetchMock, files, commits }
}

function makeUploadRequest(accessToken: string, bytes: Uint8Array, filename: string, title?: string): Request {
  const form = new FormData()
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  form.append('file', new File([copy.buffer], filename, { type: 'image/png' }))
  if (title) form.append('title', title)
  return new Request(`${TEST_ORIGIN}/api/lp/media`, {
    method: 'POST',
    headers: {
      origin: TEST_ORIGIN,
      authorization: `Bearer ${accessToken}`,
    },
    body: form,
  })
}

async function setup() {
  const config = sampleConfig()
  config.advertisers = [
    { id: 'adv-01', code: '01', name: 'Zul', active: true },
    { id: 'adv-02', code: '02', name: 'Alfa', active: true },
  ]
  const state = createFakeState({
    users: [
      fakeUser({ id: 'u-manajer', username: 'manajer1', display_name: 'Budi Manajer', role: 'manajer' }),
      fakeUser({ id: 'u-adv01', username: 'adv01', display_name: 'Zul Adv', role: 'advertiser', advertiser_id: 'adv-01', has_all_product_access: false }),
      fakeUser({ id: 'u-adv02', username: 'adv02', display_name: 'Alfa Adv', role: 'advertiser', advertiser_id: 'adv-02', has_all_product_access: false }),
      fakeUser({ id: 'u-member', username: 'member1', display_name: 'Member Biasa', role: 'member', has_all_product_access: false }),
    ],
    config,
    rolePermissions: [
      { role_id: 'manajer', permission_key: 'operasional.landing_page' },
      { role_id: 'advertiser', permission_key: 'operasional.landing_page' },
      { role_id: 'member', permission_key: 'account.profile' },
    ],
  })

  const r2 = createMockR2()
  const { api } = await createTestApi(state, {
    env: {
      LP_MEDIA_BUCKET: r2.bucket,
      LP_MEDIA_BASE_URL: 'https://cdn.divination.my.id',
      LP_PUBLIC_BASE_URL: 'https://lp.divination.my.id',
      LP_GITHUB_TOKEN: 'ghp_test_token',
      LP_GITHUB_REPO: 'GigantiX/dvflow',
      LP_GITHUB_BRANCH: 'lp-pages',
    },
  })

  const manajerToken = (await loginAndGetToken(api, 'manajer1')).accessToken
  const adv01Token = (await loginAndGetToken(api, 'adv01')).accessToken
  const adv02Token = (await loginAndGetToken(api, 'adv02')).accessToken
  const memberToken = (await loginAndGetToken(api, 'member1')).accessToken

  const call = (token: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
    api(
      makeRequest({
        method,
        path,
        headers: { authorization: `Bearer ${token}` },
        ...(body === undefined ? {} : { body }),
      }),
    )

  return { state, r2, api, call, manajerToken, adv01Token, adv02Token, memberToken }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Landing Page & R2 Media Library API', () => {
  it('menolak akses user tanpa izin operasional.landing_page', async () => {
    const { call, memberToken } = await setup()
    expect((await call(memberToken, 'GET', '/api/lp/media')).status).toBe(403)
    expect((await call(memberToken, 'GET', '/api/lp/pages')).status).toBe(403)
  })

  it('upload ke R2 dengan deduplikasi SHA-256, filter pengupload, dan penolakan non-gambar', async () => {
    const { api, r2, call, adv01Token, adv02Token } = await setup()

    // Upload pertama oleh adv01
    const up1 = await api(makeUploadRequest(adv01Token, SAMPLE_PNG_1, 'hero.png', 'Banner Hero'))
    expect(up1.status).toBe(201)
    const body1 = await readBody<{ data: { asset: { id: string; url: string; r2_key: string }; deduplicated: boolean } }>(up1)
    expect(body1.data.deduplicated).toBe(false)
    expect(body1.data.asset.url).toMatch(/^https:\/\/cdn\.divination\.my\.id\/media\/[0-9a-f]{64}\.png$/)
    expect(r2.objects.size).toBe(1)

    // Upload gambar identik oleh adv02 -> deduplikasi otomatis (hemat memori R2)
    const upDup = await api(makeUploadRequest(adv02Token, SAMPLE_PNG_1, 'copy-hero.png', 'Salinan'))
    expect(upDup.status).toBe(200)
    const bodyDup = await readBody<{ data: { asset: { id: string }; deduplicated: boolean } }>(upDup)
    expect(bodyDup.data.deduplicated).toBe(true)
    expect(bodyDup.data.asset.id).toBe(body1.data.asset.id)
    expect(r2.objects.size).toBe(1)

    // Upload gambar kedua berbeda oleh adv02
    const up2 = await api(makeUploadRequest(adv02Token, SAMPLE_PNG_2, 'testimoni.png', 'Testimoni'))
    expect(up2.status).toBe(201)
    expect(r2.objects.size).toBe(2)

    // Upload SVG ditolak 422
    const svgRes = await api(makeUploadRequest(adv01Token, new TextEncoder().encode('<svg></svg>'), 'evil.svg'))
    expect(svgRes.status).toBe(422)

    // Filter pengupload: Semua vs Upload Saya
    const allRes = await readBody<{ data: { items: Array<{ id: string }>; uploaders: Array<{ id: string }> } }>(
      await call(adv01Token, 'GET', '/api/lp/media?uploaded_by=all'),
    )
    expect(allRes.data.items).toHaveLength(2)
    expect(allRes.data.uploaders).toHaveLength(2)

    const mineRes = await readBody<{ data: { items: Array<{ uploaded_by: string }> } }>(
      await call(adv01Token, 'GET', '/api/lp/media?uploaded_by=me'),
    )
    expect(mineRes.data.items).toHaveLength(1)
    expect(mineRes.data.items[0]?.uploaded_by).toBe('u-adv01')

    // Opsi 1 kepemilikan: adv02 tidak boleh hapus gambar milik adv01
    expect((await call(adv02Token, 'DELETE', `/api/lp/media/${body1.data.asset.id}`)).status).toBe(403)
  })

  it('publish LP Gambar + Pixel ke lp.divination.my.id/<kode>/<slug>, info pemakaian & hapus gambar terpakai, ganti slug atomik, dan unpublish', async () => {
    const gh = createMockGitHubFetch()
    vi.stubGlobal('fetch', gh.fetchMock)
    const { api, r2, call, adv01Token, adv02Token, manajerToken } = await setup()

    // Upload 2 gambar (1 oleh adv01, 1 oleh adv02 — uji sharing gambar lintas pengupload)
    const img1 = (
      await readBody<{ data: { asset: { id: string; r2_key: string } } }>(
        await api(makeUploadRequest(adv01Token, SAMPLE_PNG_1, 'hero.png', 'Hero Shopee')),
      )
    ).data.asset
    const img2 = (
      await readBody<{ data: { asset: { id: string; r2_key: string } } }>(
        await api(makeUploadRequest(adv02Token, SAMPLE_PNG_2, 'harga.png', 'Harga Shopee')),
      )
    ).data.asset

    // Advertiser 01 ditolak jika mencoba membuat LP dengan kode 02
    const wrongCode = await call(adv01Token, 'POST', '/api/lp/pages', {
      advertiser_code: '02',
      slug: 'shopee-jakarta',
      title: 'Coba Kode Orang',
      mode: 'html',
      html_content: '<h1>Test</h1>',
    })
    expect(wrongCode.status).toBe(403)

    // Advertiser 01 publish LP Gambar memakai gambar sendiri + gambar milik adv02 + Tracking Pixel + kategori bebas
    const createdRes = await call(adv01Token, 'POST', '/api/lp/pages', {
      advertiser_code: '01',
      slug: 'shopee-jakarta',
      title: 'Kelas Shopee Jakarta',
      category: 'shopee',
      mode: 'image',
      pixel_code: '<script>fbq("track","PageView")</script>',
      image_config: {
        max_width: 640,
        bg_color: '#ffffff',
        items: [{ media_id: img1.id }, { media_id: img2.id }],
      },
      publish: true,
    })
    expect(createdRes.status).toBe(201)
    const created = (
      await readBody<{ data: { page: { id: string; public_url: string; status: string; category: string } } }>(
        createdRes,
      )
    ).data.page
    expect(created.public_url).toBe('https://lp.divination.my.id/01/shopee-jakarta')
    expect(created.status).toBe('published')
    expect(created.category).toBe('shopee')

    // Pastikan HTML hasil rakitan di-commit ke public/01/shopee-jakarta/index.html lengkap dengan <img src> R2 & Pixel
    const committedHtml = gh.files.get('public/01/shopee-jakarta/index.html') ?? ''
    expect(committedHtml).toContain(`https://cdn.divination.my.id/${img1.r2_key}`)
    expect(committedHtml).toContain(`https://cdn.divination.my.id/${img2.r2_key}`)
    expect(committedHtml.indexOf(img1.r2_key)).toBeLessThan(committedHtml.indexOf(img2.r2_key))
    expect(committedHtml).toContain('fbq("track","PageView")')

    // Daftar media melaporkan daftar LP yang memakai img1 (untuk modal konfirmasi hapus)
    const mediaListBefore = await readBody<{
      data: { items: Array<{ id: string; usage_count: number; used_by?: Array<{ id: string; slug: string; advertiser_code: string; status: string }> }> }
    }>(await call(manajerToken, 'GET', '/api/lp/media'))
    const img1Item = mediaListBefore.data.items.find((m) => m.id === img1.id)
    expect(img1Item?.usage_count).toBe(1)
    expect(img1Item?.used_by).toEqual([
      expect.objectContaining({ id: created.id, advertiser_code: '01', slug: 'shopee-jakarta', status: 'published' }),
    ])

    // Gambar yang masih dipakai LP tetap boleh dihapus dan membersihkan referensi pada LP terkait
    const delUsedRes = await call(manajerToken, 'DELETE', `/api/lp/media/${img1.id}`)
    expect(delUsedRes.status).toBe(200)
    const delUsedBody = await readBody<{ data: { deleted: boolean; id: string; affected_lp_count: number } }>(delUsedRes)
    expect(delUsedBody.data).toEqual({ deleted: true, id: img1.id, affected_lp_count: 1 })
    expect(r2.objects.has(img1.r2_key)).toBe(false)
    const lpAfterDel = await readBody<{ data: { page: { image_config: { items: Array<{ media_id: string }> } | null } } }>(
      await call(manajerToken, 'GET', `/api/lp/pages/${created.id}`),
    )
    expect(lpAfterDel.data.page.image_config?.items.map((i) => i.media_id)).toEqual([img2.id])

    // Advertiser 02 boleh memakai slug sama 'shopee-jakarta' (namespace 02/shopee-jakarta) dengan mode HTML + Pixel
    const adv2Res = await call(adv02Token, 'POST', '/api/lp/pages', {
      advertiser_code: '02',
      slug: 'shopee-jakarta',
      title: 'Shopee Jakarta Alfa',
      category: 'shopee',
      mode: 'html',
      pixel_code: '<script>ttq.page()</script>',
      html_content: '<!doctype html><html><head><title>Alfa</title></head><body>Halo</body></html>',
      publish: true,
    })
    expect(adv2Res.status).toBe(201)
    expect(gh.files.get('public/02/shopee-jakarta/index.html')).toContain('ttq.page()')

    // Duplikat slug untuk kode sama ditolak 409
    const dupSlug = await call(adv01Token, 'POST', '/api/lp/pages', {
      advertiser_code: '01',
      slug: 'shopee-jakarta',
      title: 'Duplikat',
      mode: 'html',
      html_content: '<p>x</p>',
    })
    expect(dupSlug.status).toBe(409)

    // Search berdasarkan kategori & slug
    const searchCat = await readBody<{ data: { pages: Array<{ slug: string }>; categories: string[] } }>(
      await call(manajerToken, 'GET', '/api/lp/pages?search=shopee'),
    )
    expect(searchCat.data.pages).toHaveLength(2)
    expect(searchCat.data.categories).toEqual(['shopee'])

    // Opsi 1 kepemilikan: adv02 tidak boleh edit LP milik adv01, tetapi Manajer boleh
    expect(
      (
        await call(adv02Token, 'PATCH', `/api/lp/pages/${created.id}`, {
          advertiser_code: '01',
          slug: 'shopee-bandung',
          title: 'Hacked',
          mode: 'html',
          html_content: '<p>x</p>',
        })
      ).status,
    ).toBe(403)

    // Ganti slug saat status published: hapus path lama + buat path baru dalam 1 commit atomik
    const renamed = await call(manajerToken, 'PATCH', `/api/lp/pages/${created.id}`, {
      advertiser_code: '01',
      slug: 'shopee-bandung',
      title: 'Kelas Shopee Bandung',
      category: 'shopee',
      mode: 'image',
      pixel_code: '<script>fbq("track","Lead")</script>',
      image_config: { items: [{ media_id: img2.id }] },
    })
    expect(renamed.status).toBe(200)
    expect(gh.files.has('public/01/shopee-jakarta/index.html')).toBe(false)
    expect(gh.files.has('public/01/shopee-bandung/index.html')).toBe(true)

    // Hapus img2 yang masih dipakai LP bandung -> tetap sukses & hapus objek R2
    expect((await call(manajerToken, 'DELETE', `/api/lp/media/${img2.id}`)).status).toBe(200)
    expect(r2.objects.has(img2.r2_key)).toBe(false)

    // Unpublish menghapus file dari branch lp-pages dan mengembalikan status ke draft
    const unpub = await call(adv01Token, 'POST', `/api/lp/pages/${created.id}/unpublish`)
    expect(unpub.status).toBe(200)
    expect(gh.files.has('public/01/shopee-bandung/index.html')).toBe(false)
  })

  it('menolak keras publish bila LP_GITHUB_BRANCH diarahkan ke main', async () => {
    const config = sampleConfig()
    config.advertisers = [{ id: 'adv-01', code: '01', name: 'Zul', active: true }]
    const state = createFakeState({
      users: [fakeUser({ id: 'u-mgr', username: 'mgr', role: 'manajer' })],
      config,
      rolePermissions: [{ role_id: 'manajer', permission_key: 'operasional.landing_page' }],
    })
    const { api } = await createTestApi(state, {
      env: {
        LP_GITHUB_TOKEN: 'ghp_test',
        LP_GITHUB_REPO: 'GigantiX/dvflow',
        LP_GITHUB_BRANCH: 'main',
      },
    })
    const { accessToken } = await loginAndGetToken(api, 'mgr')
    const res = await api(
      makeRequest({
        method: 'POST',
        path: '/api/lp/pages',
        headers: { authorization: `Bearer ${accessToken}` },
        body: {
          advertiser_code: '01',
          slug: 'promo-aman',
          title: 'Promo',
          mode: 'html',
          html_content: '<h1>Test</h1>',
          publish: true,
        },
      }),
    )
    expect(res.status).toBe(503)
  })

  it('CRUD lengkap LP (Duplikat, Arsip otomatis unpublish, Pulihkan) & CTA Jadwal Batch (Cek Kalender Event + Quick Toggle Sold Out/Hide ke R2)', async () => {
    const gh = createMockGitHubFetch()
    vi.stubGlobal('fetch', gh.fetchMock)
    const { state, r2, call, adv01Token, adv02Token, manajerToken } = await setup()

    // Seed produk + penugasan produk ke adv01 + jadwal kalender event mendatang
    state.config.products = [
      { id: 'prod-shp', code: 'SHPE', name: 'Kelas Shopee', active: true },
      { id: 'prod-tt', code: 'TKTK', name: 'Kelas TikTok', active: true },
    ]
    state.productAdvertisers = [{ product_id: 'prod-shp', advertiser_id: 'adv-01' }]
    state.eventCalendar = [
      // Event sudah lewat (FIXED_NOW = 2026-10-13T08:00:00Z = 15:00 WIB) -> harus tersaring
      {
        id: '11111111-1111-4111-8111-111111111100',
        product_code: 'SHPE',
        category: 'Seminar',
        event_date: '2026-10-13',
        start_time: '10:00:00',
        location: 'Hotel Lama',
        city: 'Jakarta',
      },
      {
        id: '11111111-1111-4111-8111-111111111101',
        product_code: 'SHPE',
        category: 'Seminar',
        event_date: '2026-12-20',
        start_time: '10:00:00',
        location: 'Hotel Aston',
        city: 'Jakarta',
      },
      {
        id: '11111111-1111-4111-8111-111111111102',
        product_code: 'TKTK',
        category: 'Webinar',
        event_date: '2026-12-22',
        start_time: '19:30:00',
        location: 'Zoom',
        city: null,
      },
    ]

    // 1. Tombol "Cek Kalender Event" untuk adv01 -> SHPE masuk matched_events, TKTK masuk other_events
    const calRes = await readBody<{
      data: {
        assigned_product_codes: string[]
        matched_events: Array<{ id: string; product_code: string; suggested_title: string }>
        other_events: Array<{ id: string; product_code: string }>
      }
    }>(await call(adv01Token, 'GET', '/api/lp/cta-batches/calendar-events'))
    expect(calRes.data.assigned_product_codes).toEqual(['SHPE'])
    expect(calRes.data.matched_events).toHaveLength(1)
    expect(calRes.data.matched_events[0]?.product_code).toBe('SHPE')
    expect(calRes.data.matched_events[0]?.suggested_title).toContain('Seminar Jakarta')
    expect(calRes.data.other_events).toHaveLength(1)

    // 1b. Saat Product Scope spesifik dipilih (product_code=SHPE), scan HANYA produk itu (other_events kosong)
    const scopedRes = await readBody<{
      data: {
        scoped_product_code: string | null
        matched_events: Array<{ id: string; product_code: string }>
        other_events: Array<{ id: string; product_code: string }>
      }
    }>(await call(adv01Token, 'GET', '/api/lp/cta-batches/calendar-events?product_code=SHPE'))
    expect(scopedRes.data.scoped_product_code).toBe('SHPE')
    expect(scopedRes.data.matched_events).toHaveLength(1)
    expect(scopedRes.data.matched_events[0]?.product_code).toBe('SHPE')
    expect(scopedRes.data.other_events).toHaveLength(0)

    // Akun advertiser terbatas tidak boleh menarik produk di luar aksesnya lewat product_code manual
    const forbiddenScopedRes = await readBody<{
      data: { matched_events: Array<{ id: string }>; other_events: Array<{ id: string }> }
    }>(await call(adv01Token, 'GET', '/api/lp/cta-batches/calendar-events?product_code=TKTK'))
    expect(forbiddenScopedRes.data.matched_events).toHaveLength(0)
    expect(forbiddenScopedRes.data.other_events).toHaveLength(0)

    // 2. Ubah pengaturan default template ke ticket-pass + dark -> CTA Section baru otomatis mewarisinya
    const setDefRes = await call(manajerToken, 'PATCH', '/api/lp/cta-settings', {
      default_template_key: 'ticket-pass',
      default_theme_mode: 'dark',
    })
    expect(setDefRes.status).toBe(200)

    // Buat CTA Section tanpa mengirim template_key/theme_mode -> otomatis ikut default (ticket-pass + dark)
    const batchRes = await call(adv01Token, 'POST', '/api/lp/cta-batches', {
      advertiser_code: '01',
      name: 'Batch 15 Kelas Shopee',
      batch_key: 'shopee-b15',
      heading: 'Pilih Jadwal Kelas Shopee',
      default_button_text: 'Daftar Sekarang',
      accent_color: '#16a34a',
      sessions: [
        {
          title: 'Seminar Jakarta',
          event_date_label: 'Minggu, 20 Des 2026',
          event_time_label: '10:00 WIB',
          event_location: 'Hotel Aston, Jakarta',
          badge_text: 'Sisa 6 Kursi',
          checkout_url: 'https://orderonline.id/shopee-jkt',
          status: 'open',
          source_event_id: '11111111-1111-4111-8111-111111111101',
        },
        {
          title: 'Sesi 2 Manual — Online',
          event_date_label: 'Selasa, 22 Des 2026',
          event_time_label: '19:30 WIB',
          event_location: 'Live Zoom',
          checkout_url: 'https://orderonline.id/shopee-online',
          status: 'open',
        },
      ],
    })
    expect(batchRes.status).toBe(201)
    const createdBatch = (
      await readBody<{
        data: {
          batch: {
            id: string
            batch_key: string
            template_key: string
            theme_mode: string
            embed_code: string
            sessions: Array<{ id: string; badge_text: string | null }>
          }
          synced_to_r2: boolean
        }
      }>(batchRes)
    ).data
    expect(createdBatch.synced_to_r2).toBe(true)
    expect(createdBatch.batch.template_key).toBe('ticket-pass')
    expect(createdBatch.batch.theme_mode).toBe('dark')
    expect(createdBatch.batch.embed_code).toContain('data-dv-cta="shopee-b15"')
    expect(r2.objects.has('cta/shopee-b15.json')).toBe(true)

    // 2b. Override template & mode khusus untuk CTA Section ini ke milestone + light
    const appearRes = await call(adv01Token, 'PATCH', `/api/lp/cta-batches/${createdBatch.batch.id}/appearance`, {
      template_key: 'milestone',
      theme_mode: 'light',
    })
    expect(appearRes.status).toBe(200)

    // 3. Quick Toggle 1-klik dari HP (status & badge_text) -> JSON R2 langsung berubah
    const s1Id = createdBatch.batch.sessions[0]!.id
    const s2Id = createdBatch.batch.sessions[1]!.id
    expect(
      (
        await call(adv01Token, 'PATCH', `/api/lp/cta-batches/${createdBatch.batch.id}/sessions/${s1Id}/status`, {
          status: 'sold_out',
          badge_text: 'Sisa 2 Kursi',
        })
      ).status,
    ).toBe(200)
    expect(
      (await call(adv01Token, 'PATCH', `/api/lp/cta-batches/${createdBatch.batch.id}/sessions/${s2Id}/status`, { status: 'hidden' }))
        .status,
    ).toBe(200)

    const r2Json = JSON.parse(new TextDecoder().decode(r2.objects.get('cta/shopee-b15.json')!.bytes)) as {
      template_key: string
      theme_mode: string
      sessions: Array<{ id: string; status: string; date_label: string | null; badge_text: string | null }>
    }
    expect(r2Json.template_key).toBe('milestone')
    expect(r2Json.theme_mode).toBe('light')
    expect(r2Json.sessions).toHaveLength(1)
    expect(r2Json.sessions[0]).toMatchObject({
      id: s1Id,
      status: 'sold_out',
      date_label: 'Minggu, 20 Des 2026',
      badge_text: 'Sisa 2 Kursi',
    })

    // 4. Publish LP yang memilih CTA Batch tersebut -> embed CTA otomatis disisipkan di HTML
    const lpRes = await call(adv01Token, 'POST', '/api/lp/pages', {
      advertiser_code: '01',
      slug: 'shopee-cta',
      title: 'Shopee + CTA',
      category: 'shopee',
      mode: 'html',
      html_content: '<!doctype html><html><head></head><body><h1>Promo</h1></body></html>',
      cta_batch_id: createdBatch.batch.id,
      cta_sticky_enabled: true,
      publish: true,
    })
    expect(lpRes.status).toBe(201)
    const lpId = (await readBody<{ data: { page: { id: string } } }>(lpRes)).data.page.id
    const publishedHtml = gh.files.get('public/01/shopee-cta/index.html') ?? ''
    expect(publishedHtml).toContain('data-dv-cta="shopee-b15"')
    expect(publishedHtml).toContain('data-dv-sticky="true"')

    // 5. Duplikat LP -> menghasilkan draft baru dengan slug unik + membawa CTA & kategori
    const dupRes = await call(adv01Token, 'POST', `/api/lp/pages/${lpId}/duplicate`)
    expect(dupRes.status).toBe(201)
    const dupPage = (
      await readBody<{ data: { page: { id: string; slug: string; status: string; cta_batch_id: string } } }>(dupRes)
    ).data.page
    expect(dupPage.slug).toBe('shopee-cta-copy')
    expect(dupPage.status).toBe('draft')
    expect(dupPage.cta_batch_id).toBe(createdBatch.batch.id)

    // adv02 duplikat LP milik adv01 -> otomatis masuk namespace adv02 (02)
    const dupAdv2 = await readBody<{ data: { page: { advertiser_code: string; slug: string } } }>(
      await call(adv02Token, 'POST', `/api/lp/pages/${lpId}/duplicate`),
    )
    expect(dupAdv2.data.page.advertiser_code).toBe('02')

    // 6. Arsip LP published -> otomatis unpublish dari lp-pages & pindah ke filter status=archived
    const arcRes = await call(manajerToken, 'POST', `/api/lp/pages/${lpId}/archive`)
    expect(arcRes.status).toBe(200)
    expect(gh.files.has('public/01/shopee-cta/index.html')).toBe(false)

    const activeList = await readBody<{ data: { pages: Array<{ id: string }>; counts: { active: number; archived: number } } }>(
      await call(manajerToken, 'GET', '/api/lp/pages?status=active'),
    )
    expect(activeList.data.pages.some((p) => p.id === lpId)).toBe(false)
    expect(activeList.data.counts.archived).toBe(1)

    const archivedList = await readBody<{ data: { pages: Array<{ id: string; status: string }> } }>(
      await call(manajerToken, 'GET', '/api/lp/pages?status=archived'),
    )
    expect(archivedList.data.pages).toHaveLength(1)
    expect(archivedList.data.pages[0]?.status).toBe('archived')

    // 7. Pulihkan dari Arsip -> kembali jadi Draft
    const restored = await readBody<{ data: { page: { status: string } } }>(
      await call(manajerToken, 'POST', `/api/lp/pages/${lpId}/restore`),
    )
    expect(restored.data.page.status).toBe('draft')
  })

  it('menegakkan filter & akses product scope pada Landing Page dan CTA Section, sedangkan Galeri Media tetap lintas produk', async () => {
    const { state, api, call, manajerToken, adv01Token, adv02Token } = await setup()
    for (const p of state.config.products) p.active = true
    // Beri akses produk terpisah: adv01 -> KM, adv02 -> BM
    state.userProductAccess.push(
      { user_id: 'u-adv01', product_code: 'KM' },
      { user_id: 'u-adv02', product_code: 'BM' },
    )

    // Upload media oleh adv01 -> harus tetap terlihat oleh adv02 & manajer (lintas produk)
    const uploadRes = await api(makeUploadRequest(adv01Token, SAMPLE_PNG_1, 'shared-banner.png', 'Banner Lintas Produk'))
    expect(uploadRes.status).toBe(201)

    const mediaForAdv02 = await readBody<{ data: { items: Array<{ title: string }> } }>(
      await call(adv02Token, 'GET', '/api/lp/media'),
    )
    expect(mediaForAdv02.data.items.some((m) => m.title === 'Banner Lintas Produk')).toBe(true)

    // Buat 2 CTA Section beda produk (KM oleh adv01, BM oleh adv02)
    const ctaKmRes = await call(adv01Token, 'POST', '/api/lp/cta-batches', {
      advertiser_code: '01',
      product_code: 'KM',
      name: 'CTA Kuliner',
      batch_key: 'cta-km-1',
      sessions: [{ title: 'Sesi KM', checkout_url: 'https://checkout.brand.id/km', is_orderonline: true, status: 'open' }],
    })
    expect(ctaKmRes.status).toBe(201)
    const ctaKm = (
      await readBody<{ data: { batch: { id: string; product_code: string; sessions: Array<{ is_orderonline?: boolean }> } } }>(
        ctaKmRes,
      )
    ).data.batch
    expect(ctaKm.product_code).toBe('KM')
    expect(ctaKm.sessions[0]?.is_orderonline).toBe(true)

    // adv01 tidak boleh membuat CTA Section untuk produk BM yang bukan aksesnya
    const forbiddenCta = await call(adv01Token, 'POST', '/api/lp/cta-batches', {
      advertiser_code: '01',
      product_code: 'BM',
      name: 'CTA Terlarang',
      batch_key: 'cta-bm-forbidden',
      sessions: [{ title: 'Sesi BM', checkout_url: 'https://orderonline.id/bm', status: 'open' }],
    })
    expect(forbiddenCta.status).toBe(403)

    const ctaBmRes = await call(adv02Token, 'POST', '/api/lp/cta-batches', {
      advertiser_code: '02',
      product_code: 'BM',
      name: 'CTA Bisnis Masteri',
      batch_key: 'cta-bm-1',
      sessions: [{ title: 'Sesi BM', checkout_url: 'https://orderonline.id/bm', status: 'open' }],
    })
    expect(ctaBmRes.status).toBe(201)
    const ctaBm = (await readBody<{ data: { batch: { id: string; product_code: string } } }>(ctaBmRes)).data.batch

    // Buat 2 Landing Page beda produk
    const lpKmRes = await call(adv01Token, 'POST', '/api/lp/pages', {
      advertiser_code: '01',
      product_code: 'KM',
      slug: 'lp-km',
      title: 'LP Kuliner',
      category: 'kuliner',
      mode: 'html',
      html_content: '<h1>KM</h1>',
      cta_batch_id: ctaKm.id,
      publish: false,
    })
    expect(lpKmRes.status).toBe(201)
    const lpKm = (await readBody<{ data: { page: { id: string; product_code: string } } }>(lpKmRes)).data.page
    expect(lpKm.product_code).toBe('KM')

    // Tolak LP KM yang mencoba menempelkan CTA Section milik BM
    const mismatchRes = await call(manajerToken, 'POST', '/api/lp/pages', {
      advertiser_code: '01',
      product_code: 'KM',
      slug: 'lp-mismatch',
      title: 'LP Mismatch',
      category: null,
      mode: 'html',
      html_content: '<h1>X</h1>',
      cta_batch_id: ctaBm.id,
      publish: false,
    })
    expect(mismatchRes.status).toBe(400)

    const lpBmRes = await call(adv02Token, 'POST', '/api/lp/pages', {
      advertiser_code: '02',
      product_code: 'BM',
      slug: 'lp-bm',
      title: 'LP Bisnis',
      category: 'bisnis',
      mode: 'html',
      html_content: '<h1>BM</h1>',
      cta_batch_id: ctaBm.id,
      publish: false,
    })
    expect(lpBmRes.status).toBe(201)
    const lpBm = (await readBody<{ data: { page: { id: string; product_code: string } } }>(lpBmRes)).data.page

    // Manajer (akses semua produk) memfilter ?product_code=KM -> hanya LP & CTA KM yang muncul
    const manajerKmPages = await readBody<{
      data: {
        pages: Array<{ id: string; product_code: string }>
        counts: { active: number; archived: number }
        cta_batches: Array<{ id: string }>
        products: Array<{ code: string }>
      }
    }>(await call(manajerToken, 'GET', '/api/lp/pages?product_code=KM'))
    expect(manajerKmPages.data.pages.map((p) => p.id)).toEqual([lpKm.id])
    expect(manajerKmPages.data.counts.active).toBe(1)
    expect(manajerKmPages.data.cta_batches.map((b) => b.id)).toEqual([ctaKm.id])
    expect(manajerKmPages.data.products.length).toBeGreaterThanOrEqual(2)

    const manajerKmCta = await readBody<{ data: { batches: Array<{ id: string; product_code: string }> } }>(
      await call(manajerToken, 'GET', '/api/lp/cta-batches?product_code=KM'),
    )
    expect(manajerKmCta.data.batches.map((b) => b.id)).toEqual([ctaKm.id])

    // adv01 (hanya punya KM) hanya melihat LP & CTA KM meski tanpa query product_code
    const adv01Pages = await readBody<{ data: { pages: Array<{ id: string }> } }>(
      await call(adv01Token, 'GET', '/api/lp/pages'),
    )
    expect(adv01Pages.data.pages.map((p) => p.id)).toEqual([lpKm.id])

    const adv01Ctas = await readBody<{ data: { batches: Array<{ id: string }> } }>(
      await call(adv01Token, 'GET', '/api/lp/cta-batches'),
    )
    expect(adv01Ctas.data.batches.map((b) => b.id)).toEqual([ctaKm.id])

    // adv01 ditolak saat mencoba query atau membuka detail produk BM
    expect((await call(adv01Token, 'GET', '/api/lp/pages?product_code=BM')).status).toBe(403)
    expect((await call(adv01Token, 'GET', `/api/lp/pages/${lpBm.id}`)).status).toBe(403)
    expect((await call(adv01Token, 'GET', '/api/lp/cta-batches?product_code=BM')).status).toBe(403)
  })
})
