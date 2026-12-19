import { normalizeCode, toWhatsAppNumber, WA_TOKEN_MAX_LENGTH } from '@dvflow/shared'
import { decrypt, encrypt } from '../integrations/crypto'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { assertProductAccess, productAccess, requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import { checkGatewayDevice, formatProviderLabel, normalizeWaGatewayProvider, sendGatewayMessage, type WaGatewayProvider } from '../wa-bot/gateway'
import { normalizeWoowaBaseUrl } from '../wa-bot/woowa'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type WaFuDeviceScope = 'global' | 'product' | 'advertiser'

export type WaFuDeviceRow = {
  id: string
  provider: WaGatewayProvider
  provider_base_url?: string | null
  scope_type: WaFuDeviceScope
  advertiser_id: string | null
  product_id: string | null
  label: string
  fonnte_token_encrypted: string
  device_number: string | null
  device_name: string | null
  device_status: string | null
  device_quota: string | null
  device_package: string | null
  device_expired: string | null
  last_error?: string | null
  last_checked_at: string | null
  next_allowed_at?: string | null
  is_active: boolean
  updated_by: string | null
  created_at: string
  updated_at: string
}

type AdvertiserRow = { id: string; code: string; name: string; active: boolean }
type ProductRow = { id: string; code: string; name: string; active: boolean }

export const WA_FU_DEVICE_SELECT =
  'id,provider,provider_base_url,scope_type,advertiser_id,product_id,label,fonnte_token_encrypted,device_number,device_name,device_status,device_quota,device_package,device_expired,last_error,last_checked_at,next_allowed_at,is_active,updated_by,created_at,updated_at'
const DEVICE_SELECT = WA_FU_DEVICE_SELECT

function canManageAllDevices(role: string, hasAllProducts: boolean | undefined, advertiserId: string | null | undefined): boolean {
  if (advertiserId) return false
  if (role === 'developer' || role === 'owner' || role === 'manajer' || role === 'admin') return true
  return hasAllProducts === true
}

function formatDevicePublic(
  row: WaFuDeviceRow,
  advById: Map<string, AdvertiserRow>,
  prodById: Map<string, ProductRow>,
  canEdit: boolean,
) {
  const adv = row.advertiser_id ? advById.get(row.advertiser_id) : undefined
  const prod = row.product_id ? prodById.get(row.product_id) : undefined
  const provider: WaGatewayProvider = row.provider === 'woowa' ? 'woowa' : 'fonnte'
  return {
    id: row.id,
    provider,
    provider_base_url: provider === 'woowa' ? (row.provider_base_url ?? null) : null,
    scope_type: row.scope_type,
    advertiser_id: row.advertiser_id,
    advertiser_code: adv?.code ?? null,
    advertiser_name: adv?.name ?? null,
    product_id: row.product_id,
    product_code: prod?.code ?? null,
    product_name: prod?.name ?? null,
    label: row.label,
    has_token: row.fonnte_token_encrypted.trim() !== '',
    device_number: row.device_number,
    device_name: row.device_name,
    device_status: row.device_status,
    device_quota: row.device_quota,
    device_package: row.device_package,
    device_expired: row.device_expired,
    last_error: row.last_error ?? null,
    last_checked_at: row.last_checked_at,
    next_allowed_at: row.next_allowed_at ?? null,
    is_active: row.is_active,
    updated_at: row.updated_at,
    can_edit: canEdit,
  }
}

/**
 * Resolusi murni device WA Gateway aktif dari list preloaded (untuk antrean & kirim 1-klik).
 * Urutan prioritas:
 *   1. Device milik Advertiser pemilik order (`scope_type = 'advertiser'`)
 *   2. Device milik Produk order (`scope_type = 'product'`)
 *   3. Device Fallback Global (`scope_type = 'global'`)
 */
export function resolveFollowUpDeviceFromList(
  devices: readonly WaFuDeviceRow[],
  advertisers: readonly Pick<AdvertiserRow, 'id' | 'code'>[],
  products: readonly Pick<ProductRow, 'id' | 'code'>[],
  productCode: string | null,
  advertiserCode: string | null,
): WaFuDeviceRow | null {
  if (devices.length === 0) return null

  const advId = advertiserCode
    ? advertisers.find((a) => normalizeCode(a.code) === normalizeCode(advertiserCode))?.id ?? null
    : null
  const prodId = productCode
    ? products.find((p) => normalizeCode(p.code) === normalizeCode(productCode))?.id ?? null
    : null

  if (advId) {
    const byAdv = devices.find((d) => d.is_active !== false && d.scope_type === 'advertiser' && d.advertiser_id === advId)
    if (byAdv) return byAdv
  }
  if (prodId) {
    const byProd = devices.find((d) => d.is_active !== false && d.scope_type === 'product' && d.product_id === prodId)
    if (byProd) return byProd
  }
  return devices.find((d) => d.is_active !== false && d.scope_type === 'global') ?? null
}

/**
 * Resolusi device WA Gateway aktif untuk mengirim Follow-Up satu order.
 */
export async function resolveFollowUpDeviceForOrder(
  context: RouteContext,
  productCode: string | null,
  advertiserCode: string | null,
): Promise<WaFuDeviceRow | null> {
  const [devices, advertisers, products] = await Promise.all([
    context.db.selectRows<WaFuDeviceRow>('wa_fu_devices', { is_active: 'eq.true' }, DEVICE_SELECT),
    context.db.selectRows<AdvertiserRow>('advertisers', {}, 'id,code,name,active'),
    context.db.selectRows<ProductRow>('products', {}, 'id,code,name,active'),
  ])
  return resolveFollowUpDeviceFromList(devices, advertisers, products, productCode, advertiserCode)
}

/** GET /api/follow-up/devices */
export async function listFollowUpDevices(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const manageAll = canManageAllDevices(actor.role, actor.has_all_product_access, actor.advertiser_id)

  const [devices, advertisers, products] = await Promise.all([
    context.db.selectRows<WaFuDeviceRow>('wa_fu_devices', { order: 'created_at.asc' }, DEVICE_SELECT),
    context.db.selectRows<AdvertiserRow>('advertisers', { order: 'code.asc' }, 'id,code,name,active'),
    context.db.selectRows<ProductRow>('products', { order: 'code.asc' }, 'id,code,name,active'),
  ])

  const advById = new Map(advertisers.map((a) => [a.id, a]))
  const prodById = new Map(products.map((p) => [p.id, p]))
  const allowedProductCodes = access.all ? null : new Set(access.codes.map((c) => normalizeCode(c)))

  const visibleDevices = devices
    .filter((row) => {
      if (manageAll) return true
      if (actor.advertiser_id) {
        return row.scope_type === 'advertiser' && row.advertiser_id === actor.advertiser_id
      }
      if (row.scope_type === 'product' && row.product_id) {
        const prod = prodById.get(row.product_id)
        return prod !== undefined && (allowedProductCodes === null || allowedProductCodes.has(normalizeCode(prod.code)))
      }
      return row.scope_type === 'global'
    })
    .map((row) => {
      const canEdit =
        manageAll ||
        (Boolean(actor.advertiser_id) && row.scope_type === 'advertiser' && row.advertiser_id === actor.advertiser_id) ||
        (!actor.advertiser_id &&
          row.scope_type === 'product' &&
          row.product_id !== null &&
          allowedProductCodes !== null &&
          allowedProductCodes.has(normalizeCode(prodById.get(row.product_id)?.code ?? '')))
      return formatDevicePublic(row, advById, prodById, canEdit)
    })

  const lockedAdv = actor.advertiser_id ? advById.get(actor.advertiser_id) ?? null : null
  const visibleProducts = products.filter(
    (p) => p.active !== false && (allowedProductCodes === null || allowedProductCodes.has(normalizeCode(p.code))),
  )

  return ok({
    devices: visibleDevices,
    advertisers: advertisers.filter((a) => a.active !== false),
    products: visibleProducts,
    locked_advertiser_code: lockedAdv?.code ?? null,
    can_manage_all: manageAll,
  })
}

/** PUT /api/follow-up/devices — Simpan / perbarui koneksi Device WA Gateway (Fonnte / WooWA) */
export async function saveFollowUpDevice(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const manageAll = canManageAllDevices(actor.role, actor.has_all_product_access, actor.advertiser_id)

  const body = await readJsonObject(context.request)
  const provider = normalizeWaGatewayProvider(body['provider'])
  if (provider === null) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Provider WA Gateway harus fonnte atau woowa.')
  }

  let providerBaseUrl: string | null = null
  if (provider === 'woowa') {
    try {
      providerBaseUrl = normalizeWoowaBaseUrl(readString(body, 'provider_base_url'))
    } catch (error) {
      throw new ApiFailure(
        'INVALID_ARGUMENT',
        undefined,
        error instanceof Error ? error.message : 'Base URL WooWA tidak valid.',
      )
    }
  }

  const scopeType = (readString(body, 'scope_type') ?? '').trim().toLowerCase() as WaFuDeviceScope
  if (scopeType !== 'global' && scopeType !== 'product' && scopeType !== 'advertiser') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Scope device harus advertiser, product, atau global.')
  }

  const label = (readString(body, 'label') ?? '').trim()
  if (label === '' || label.length > 100) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Nama nomor WA wajib diisi (maks 100 karakter).')
  }

  const rawDeviceNumber = (readString(body, 'device_number') ?? '').trim()
  let manualDeviceNumber: string | null | undefined = undefined
  if (body['device_number'] !== undefined) {
    if (rawDeviceNumber === '') {
      manualDeviceNumber = null
    } else {
      const normalizedWa = toWhatsAppNumber(rawDeviceNumber)
      if (!normalizedWa) {
        throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Nomor WA pengirim harus nomor Indonesia yang valid (mis. 0812... / 62812...).')
      }
      manualDeviceNumber = normalizedWa
    }
  }

  const rawToken = (readString(body, 'api_token') ?? readString(body, 'fonnte_token') ?? '').trim()
  if (rawToken.length > WA_TOKEN_MAX_LENGTH) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `API Token/Key terlalu panjang (maks ${WA_TOKEN_MAX_LENGTH} karakter).`)
  }
  const isActive = body['is_active'] === undefined ? true : Boolean(body['is_active'])

  const [advertisers, products] = await Promise.all([
    context.db.selectRows<AdvertiserRow>('advertisers', {}, 'id,code,name,active'),
    context.db.selectRows<ProductRow>('products', {}, 'id,code,name,active'),
  ])

  let advertiserId: string | null = null
  let productId: string | null = null

  if (scopeType === 'global') {
    if (!manageAll) throw new ApiFailure('FORBIDDEN', undefined, 'Hanya Admin/Manajer/Owner yang dapat mengatur Device Global.')
  } else if (scopeType === 'advertiser') {
    if (actor.advertiser_id) {
      advertiserId = actor.advertiser_id
    } else {
      if (!manageAll) throw new ApiFailure('FORBIDDEN', undefined, 'Anda tidak memiliki izin mengatur device pengiklan lain.')
      const advCode = (readString(body, 'advertiser_code') ?? '').trim()
      const adv = advertisers.find((a) => normalizeCode(a.code) === normalizeCode(advCode))
      if (!adv) throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode pengiklan tidak ditemukan.')
      advertiserId = adv.id
    }
  } else {
    if (actor.advertiser_id) {
      throw new ApiFailure('FORBIDDEN', undefined, 'Akun pengiklan hanya dapat mengatur device milik pengiklan sendiri.')
    }
    const prodCode = (readString(body, 'product_code') ?? '').trim()
    const prod = products.find((p) => normalizeCode(p.code) === normalizeCode(prodCode))
    if (!prod) throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode produk tidak ditemukan.')
    assertProductAccess(access, prod.code)
    productId = prod.id
  }

  const filter: Record<string, string> = { scope_type: `eq.${scopeType}` }
  if (advertiserId) filter['advertiser_id'] = `eq.${advertiserId}`
  if (productId) filter['product_id'] = `eq.${productId}`
  const existing = (await context.db.selectRows<WaFuDeviceRow>('wa_fu_devices', filter, DEVICE_SELECT))[0] ?? null

  const providerLabel = formatProviderLabel(provider)
  if (existing === null && rawToken === '') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `API ${provider === 'woowa' ? 'Key' : 'Token'} ${providerLabel} wajib diisi saat menambah nomor baru.`)
  }
  if (existing !== null && existing.provider !== provider && rawToken === '') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `Masukkan API ${provider === 'woowa' ? 'Key' : 'Token'} ${providerLabel} yang baru saat mengganti provider.`)
  }

  const encryptedToken =
    rawToken !== ''
      ? await encrypt(rawToken, context.env.INTEGRATION_ENCRYPTION_KEY)
      : existing!.fonnte_token_encrypted

  const nowIso = context.now.toISOString()
  let saved: WaFuDeviceRow

  if (existing === null) {
    saved = await context.db.insertRow<WaFuDeviceRow>(
      'wa_fu_devices',
      {
        provider,
        provider_base_url: providerBaseUrl,
        scope_type: scopeType,
        advertiser_id: advertiserId,
        product_id: productId,
        label,
        fonnte_token_encrypted: encryptedToken,
        device_number: manualDeviceNumber ?? null,
        is_active: isActive,
        updated_by: actor.id,
        updated_at: nowIso,
      },
      DEVICE_SELECT,
    )
  } else {
    const providerOrUrlChanged =
      existing.provider !== provider || (existing.provider_base_url ?? null) !== providerBaseUrl
    const patch: Record<string, unknown> = {
      provider,
      provider_base_url: providerBaseUrl,
      label,
      fonnte_token_encrypted: encryptedToken,
      is_active: isActive,
      updated_by: actor.id,
      updated_at: nowIso,
    }
    if (manualDeviceNumber !== undefined) {
      patch['device_number'] = manualDeviceNumber
    }
    // Jika token atau provider/URL diganti, reset metadata cek sebelumnya agar jelas perlu verifikasi ulang.
    if (rawToken !== '' || providerOrUrlChanged) {
      if (manualDeviceNumber === undefined) patch['device_number'] = null
      patch['device_name'] = null
      patch['device_status'] = null
      patch['device_quota'] = null
      patch['device_package'] = null
      patch['device_expired'] = null
      patch['last_error'] = null
      patch['last_checked_at'] = null
    }
    await context.db.updateRows('wa_fu_devices', { id: `eq.${existing.id}` }, patch)
    saved = {
      ...existing,
      ...(patch as Partial<WaFuDeviceRow>),
    }
  }

  let check: Awaited<ReturnType<typeof checkGatewayDevice>> | null = null
  if (rawToken !== '' || (existing !== null && (existing.provider_base_url ?? null) !== providerBaseUrl)) {
    const plainForCheck =
      rawToken !== ''
        ? rawToken
        : await decrypt(saved.fonnte_token_encrypted, context.env.INTEGRATION_ENCRYPTION_KEY).catch(() => '')
    if (plainForCheck !== '') {
      const verified = await verifyAndPersistDevice(context, actor.id, saved, plainForCheck)
      saved = verified.device
      check = verified.check
    }
  }

  const advById = new Map(advertisers.map((a) => [a.id, a]))
  const prodById = new Map(products.map((p) => [p.id, p]))
  return ok({ device: formatDevicePublic(saved, advById, prodById, true), check })
}

export function formatDeviceIdentity(device: Pick<WaFuDeviceRow, 'label' | 'device_number'>): string {
  return device.device_number ? `${device.label} (${device.device_number})` : device.label
}

async function verifyAndPersistDevice(
  context: RouteContext,
  actorId: string,
  device: WaFuDeviceRow,
  plainToken: string,
): Promise<{ device: WaFuDeviceRow; check: Awaited<ReturnType<typeof checkGatewayDevice>> }> {
  const provider: WaGatewayProvider = device.provider === 'woowa' ? 'woowa' : 'fonnte'
  const check = await checkGatewayDevice(context.env, provider, plainToken, device.provider_base_url)
  const nowIso = context.now.toISOString()

  if (check.reachable && check.device !== null) {
    const patch = {
      device_number: check.device.number ?? device.device_number ?? null,
      device_name: check.device.name,
      device_status: check.device.status,
      device_quota: check.device.quota,
      device_package: check.device.package,
      device_expired: check.device.expired,
      last_error: null,
      last_checked_at: nowIso,
      updated_by: actorId,
      updated_at: nowIso,
    }
    await context.db.updateRows('wa_fu_devices', { id: `eq.${device.id}` }, patch)
    return { device: { ...device, ...patch }, check }
  }

  const errorText = check.reachable ? check.error : `NETWORK: ${check.detail}`
  const patch = {
    ...(check.reachable ? { device_status: 'error' } : {}),
    last_error: errorText,
    last_checked_at: nowIso,
    updated_by: actorId,
    updated_at: nowIso,
  }
  await context.db.updateRows('wa_fu_devices', { id: `eq.${device.id}` }, patch)
  return { device: { ...device, ...patch }, check }
}

async function loadAndAssertDeviceAccess(context: RouteContext): Promise<{
  actor: Awaited<ReturnType<typeof requirePermission>>
  device: WaFuDeviceRow
  advById: Map<string, AdvertiserRow>
  prodById: Map<string, ProductRow>
}> {
  const actor = await requirePermission(context, 'operasional.order')
  const access = await productAccess(context, actor)
  const manageAll = canManageAllDevices(actor.role, actor.has_all_product_access, actor.advertiser_id)

  const id = (context.params['id'] ?? '').trim()
  if (!UUID_PATTERN.test(id)) throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Device Fonnte tidak ditemukan.')

  const [rows, advertisers, products] = await Promise.all([
    context.db.selectRows<WaFuDeviceRow>('wa_fu_devices', { id: `eq.${id}` }, DEVICE_SELECT),
    context.db.selectRows<AdvertiserRow>('advertisers', {}, 'id,code,name,active'),
    context.db.selectRows<ProductRow>('products', {}, 'id,code,name,active'),
  ])
  const device = rows[0]
  if (!device) throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Device Fonnte tidak ditemukan.')

  const advById = new Map(advertisers.map((a) => [a.id, a]))
  const prodById = new Map(products.map((p) => [p.id, p]))

  if (!manageAll) {
    if (actor.advertiser_id) {
      if (device.scope_type !== 'advertiser' || device.advertiser_id !== actor.advertiser_id) {
        throw new ApiFailure('FORBIDDEN')
      }
    } else if (device.scope_type === 'product' && device.product_id) {
      const prod = prodById.get(device.product_id)
      if (!prod) throw new ApiFailure('FORBIDDEN')
      assertProductAccess(access, prod.code)
    } else {
      throw new ApiFailure('FORBIDDEN')
    }
  }

  return { actor, device, advById, prodById }
}

/** DELETE /api/follow-up/devices/:id */
export async function deleteFollowUpDevice(context: RouteContext): Promise<Response> {
  const { device } = await loadAndAssertDeviceAccess(context)
  await context.db.deleteRows('wa_fu_devices', { id: `eq.${device.id}` })
  return ok({ deleted: true, id: device.id })
}

/** POST /api/follow-up/devices/:id/verify — Cek status device Fonnte lewat POST /device */
export async function verifyFollowUpDevice(context: RouteContext): Promise<Response> {
  const { actor, device, advById, prodById } = await loadAndAssertDeviceAccess(context)
  const nowIso = context.now.toISOString()

  let token: string
  try {
    token = await decrypt(device.fonnte_token_encrypted, context.env.INTEGRATION_ENCRYPTION_KEY)
  } catch {
    const patch = {
      device_status: 'error',
      last_error: 'TOKEN_UNREADABLE',
      last_checked_at: nowIso,
      updated_by: actor.id,
      updated_at: nowIso,
    }
    await context.db.updateRows('wa_fu_devices', { id: `eq.${device.id}` }, patch)
    return ok({
      check: { reachable: true, error: 'TOKEN_UNREADABLE', detail: null, device: null },
      device: formatDevicePublic({ ...device, ...patch }, advById, prodById, true),
    })
  }

  const { device: updated, check } = await verifyAndPersistDevice(context, actor.id, device, token)

  return ok({
    check,
    device: formatDevicePublic(updated, advById, prodById, true),
  })
}

/** POST /api/follow-up/devices/:id/test-send — Kirim pesan tes via provider device (Fonnte / WooWA) */
export async function testSendFollowUpDevice(context: RouteContext): Promise<Response> {
  const { device } = await loadAndAssertDeviceAccess(context)
  const body = await readJsonObject(context.request)
  const phoneWa = toWhatsAppNumber(readString(body, 'phone'))
  if (!phoneWa) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Nomor HP tujuan harus nomor Indonesia yang valid (mis. 0812...).')
  }
  const message =
    (readString(body, 'message') ?? '').trim() ||
    `Tes koneksi WA Gateway (${device.label}) dari Divination berhasil.`

  let token: string
  try {
    token = await decrypt(device.fonnte_token_encrypted, context.env.INTEGRATION_ENCRYPTION_KEY)
  } catch {
    return ok({
      sent: false,
      message_id: null,
      error: `Token nomor "${formatDeviceIdentity(device)}" tidak dapat dibaca (kunci enkripsi server berbeda). Simpan ulang token di WA Gateway.`,
      phone: phoneWa,
    })
  }
  const provider: WaGatewayProvider = device.provider === 'woowa' ? 'woowa' : 'fonnte'
  const result = await sendGatewayMessage(context.env, provider, token, phoneWa, message, {
    customBaseUrl: device.provider_base_url,
    typing: true,
    duration: 2,
  })
  return ok({
    sent: result.sent,
    message_id: result.sent ? result.messageId : null,
    error: result.sent ? null : result.error,
    phone: phoneWa,
  })
}
