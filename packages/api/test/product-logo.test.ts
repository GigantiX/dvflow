import { describe, expect, it } from 'vitest'
import type { R2BucketLike } from '../src/env'
import {
  TEST_ORIGIN,
  createApiWithEnv,
  createFakeState,
  createTestEnv,
  fakeUser,
  loginAndGetToken,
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

function makeUploadRequest(path: string, token: string, fileBytes: Uint8Array, filename = 'logo.png', mime = 'image/png') {
  const form = new FormData()
  const copy = new Uint8Array(fileBytes.byteLength)
  copy.set(fileBytes)
  form.set('file', new File([copy.buffer], filename, { type: mime }))
  return new Request(`${TEST_ORIGIN}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: form,
  })
}

describe('Product logo upload & delete (R2 CDN)', () => {
  it('hanya mengizinkan pimpro, admin, manajer, owner, developer dan menolak role lain (mis. advertiser/member)', async () => {
    const prodId = '11111111-1111-4111-8111-111111111111'
    const config = sampleConfig()
    config.products[0]!['id'] = prodId

    const state = createFakeState({
      users: [
        fakeUser({ id: 'u-pimpro', username: 'pimpro1', role: 'pimpro', has_all_product_access: false }),
        fakeUser({ id: 'u-admin', username: 'admin1', role: 'admin', has_all_product_access: true }),
        fakeUser({ id: 'u-manajer', username: 'manajer1', role: 'manajer', has_all_product_access: true }),
        fakeUser({ id: 'u-owner', username: 'owner1', role: 'owner' }),
        fakeUser({ id: 'u-dev', username: 'dev1', role: 'developer' }),
        fakeUser({ id: 'u-adv', username: 'adv1', role: 'advertiser', has_all_product_access: true }),
        fakeUser({ id: 'u-member', username: 'mem1', role: 'member', has_all_product_access: true }),
      ],
      config,
    })

    for (const role of ['pimpro', 'admin', 'manajer', 'advertiser', 'member']) {
      state.rolePermissions.push({ role_id: role, permission_key: 'config.produk' })
    }
    state.userProductAccess.push({ user_id: 'u-pimpro', product_code: String(config.products[0]!['code']) })

    const r2 = createMockR2()
    const env = await createTestEnv({
      LP_MEDIA_BUCKET: r2.bucket,
      LP_MEDIA_BASE_URL: 'https://cdn.divination.my.id',
    })
    const api = createApiWithEnv(env, state)

    const pimpro = await loginAndGetToken(api, 'pimpro1')
    const admin = await loginAndGetToken(api, 'admin1')
    const manajer = await loginAndGetToken(api, 'manajer1')
    const owner = await loginAndGetToken(api, 'owner1')
    const dev = await loginAndGetToken(api, 'dev1')
    const adv = await loginAndGetToken(api, 'adv1')
    const member = await loginAndGetToken(api, 'mem1')

    // Advertiser dan Member meskipun punya config.produk tetap ditolak
    for (const deniedToken of [adv.accessToken, member.accessToken]) {
      const deniedRes = await api(makeUploadRequest(`/api/config/products/${prodId}/logo`, deniedToken, SAMPLE_PNG_1))
      expect(deniedRes.status).toBe(403)
    }

    // 5 role yang diizinkan berhasil upload & ganti logo
    for (const [idx, token] of [pimpro.accessToken, admin.accessToken, manajer.accessToken, owner.accessToken, dev.accessToken].entries()) {
      const bytes = idx % 2 === 0 ? SAMPLE_PNG_1 : SAMPLE_PNG_2
      const res = await api(makeUploadRequest(`/api/config/products/${prodId}/logo`, token, bytes))
      expect(res.status).toBe(200)
      const body = await readBody<{ ok: true; data: { item: { logo_url: string } } }>(res)
      expect(body.data.item.logo_url).toMatch(new RegExp(`^https://cdn\\.divination\\.my\\.id/product-logos/${prodId}/[0-9a-f]{64}\\.png$`))
    }

    // Hanya logo terakhir yang tersisa di R2 untuk produk ini
    expect(r2.objects.size).toBe(1)

    // Hapus logo
    const delRes = await api(
      new Request(`${TEST_ORIGIN}/api/config/products/${prodId}/logo`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${pimpro.accessToken}` },
      }),
    )
    expect(delRes.status).toBe(200)
    const delBody = await readBody<{ ok: true; data: { item: { logo_url: string | null } } }>(delRes)
    expect(delBody.data.item.logo_url).toBeNull()
    expect(r2.objects.size).toBe(0)
  })

  it('menolak pimpro yang tidak memiliki akses produk tersebut', async () => {
    const prodId = '11111111-1111-4111-8111-111111111111'
    const config = sampleConfig()
    config.products[0]!['id'] = prodId

    const state = createFakeState({
      users: [fakeUser({ id: 'u-pimpro', username: 'pimpro1', role: 'pimpro', has_all_product_access: false })],
      config,
    })
    state.rolePermissions.push({ role_id: 'pimpro', permission_key: 'config.produk' })

    const r2 = createMockR2()
    const env = await createTestEnv({ LP_MEDIA_BUCKET: r2.bucket })
    const api = createApiWithEnv(env, state)
    const pimpro = await loginAndGetToken(api, 'pimpro1')

    const res = await api(makeUploadRequest(`/api/config/products/${prodId}/logo`, pimpro.accessToken, SAMPLE_PNG_1))
    expect(res.status).toBe(403)
    expect(r2.objects.size).toBe(0)
  })
})
