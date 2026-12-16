import { isMasterAdminRole, normalizeCode } from '@dvflow/shared'
import type { Env } from '../env'
import { ApiFailure } from '../http/errors'
import { allowsProduct, assertProductAccess, type ProductAccess } from '../permissions'
import type { RouteContext } from '../router'
import type { UserRow } from '../users'

export const LP_PERMISSION = 'operasional.landing_page'
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const ADVERTISER_CODE_PATTERN = /^[0-9]{2}$/

export type AdvertiserMasterRow = {
  id: string
  code: string
  name: string
  active: boolean
}

export type ProductMasterRow = {
  id: string
  code: string
  name: string
  active: boolean
}

export type UserLookupRow = {
  id: string
  username: string
  display_name: string
}

/** Opsi 1: Developer, Owner, dan Manajer boleh kelola semua LP & media; role lain milik sendiri. */
export function canManageAllLp(actor: UserRow): boolean {
  return isMasterAdminRole(actor.role) || actor.role === 'manajer'
}

export function assertCanEditLpResource(actor: UserRow, ownerId: string | null, resourceLabel: string): void {
  if (canManageAllLp(actor)) return
  if (ownerId !== null && ownerId === actor.id) return
  throw new ApiFailure('FORBIDDEN', undefined, `Anda hanya dapat mengelola ${resourceLabel} milik Anda sendiri.`)
}

export function lpMediaBaseUrl(env: Env): string {
  const configured = (env.LP_MEDIA_BASE_URL ?? '').trim()
  return configured !== '' ? configured.replace(/\/+$/, '') : 'https://cdn.divination.my.id'
}

export function lpPublicBaseUrl(env: Env): string {
  const configured = (env.LP_PUBLIC_BASE_URL ?? '').trim()
  return configured !== '' ? configured.replace(/\/+$/, '') : 'https://lp.divination.my.id'
}

export async function loadAdvertisersMap(context: RouteContext): Promise<{
  list: AdvertiserMasterRow[]
  byCode: Map<string, AdvertiserMasterRow>
  byId: Map<string, AdvertiserMasterRow>
}> {
  const list = await context.db.selectRows<AdvertiserMasterRow>(
    'advertisers',
    { order: 'code.asc' },
    'id,code,name,active',
  )
  const byCode = new Map<string, AdvertiserMasterRow>()
  const byId = new Map<string, AdvertiserMasterRow>()
  for (const row of list) {
    byCode.set(row.code.trim(), row)
    byId.set(row.id, row)
  }
  return { list, byCode, byId }
}

export async function loadProductsMap(context: RouteContext): Promise<{
  list: ProductMasterRow[]
  byCode: Map<string, ProductMasterRow>
  byId: Map<string, ProductMasterRow>
}> {
  const list = await context.db.selectRows<ProductMasterRow>(
    'products',
    { order: 'code.asc' },
    'id,code,name,active',
  )
  const byCode = new Map<string, ProductMasterRow>()
  const byId = new Map<string, ProductMasterRow>()
  for (const row of list) {
    const key = normalizeCode(row.code) ?? row.code.trim().toUpperCase()
    byCode.set(key, row)
    byId.set(row.id, row)
  }
  return { list, byCode, byId }
}

export function allowedActiveProducts(products: ProductMasterRow[], access: ProductAccess): ProductMasterRow[] {
  return products.filter((p) => p.active !== false && allowsProduct(access, p.code))
}

export function normalizeLpProductCode(raw: string | null | undefined): string | null {
  const normalized = normalizeCode(raw ?? '')
  return normalized && normalized !== '' ? normalized : null
}

/**
 * Cek hak lihat baris LP / CTA Section berdasarkan `product_code` + RBAC akses produk.
 * Baris legacy (`product_code = null`) tetap dapat dilihat di mode "Semua Produk"
 * (mutasi tetap dibatasi `assertCanEditLpResource`), sedangkan baris ber-produk
 * wajib cocok dengan akses produk aktor.
 */
export function canViewLpScopedRow(
  access: ProductAccess,
  productCode: string | null | undefined,
): boolean {
  const normalized = normalizeLpProductCode(productCode)
  if (normalized === null) return true
  return allowsProduct(access, normalized)
}

export function assertCanAccessLpScopedRow(
  access: ProductAccess,
  productCode: string | null | undefined,
): void {
  const normalized = normalizeLpProductCode(productCode)
  if (normalized === null) return
  assertProductAccess(access, normalized)
}

export function parseProductScopeFilter(raw: string | null, access: ProductAccess): string {
  const normalized = normalizeLpProductCode(raw)
  if (normalized === null) return ''
  assertProductAccess(access, normalized)
  return normalized
}

export function resolveAndAssertLpProductCode(
  productsByCode: Map<string, ProductMasterRow>,
  access: ProductAccess,
  requestedCode: string | null | undefined,
): string | null {
  const normalized = normalizeLpProductCode(requestedCode)
  if (normalized === null) return null
  const matched = productsByCode.get(normalized)
  if (!matched) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `Kode produk ${normalized} tidak ditemukan di konfigurasi produk.`)
  }
  assertProductAccess(access, matched.code)
  return matched.code
}

/**
 * Resolve kode pengiklan target:
 * - Akun Advertiser (`actor.advertiser_id != null`) selalu terkunci pada kode miliknya sendiri.
 * - Akun non-Advertiser harus memilih kode 2 digit yang terdaftar di tabel `advertisers`.
 */
export async function resolveAndAssertAdvertiserCode(
  context: RouteContext,
  actor: UserRow,
  requestedCode: string | null,
): Promise<{ code: string; name: string }> {
  const { byCode, byId } = await loadAdvertisersMap(context)

  if (actor.advertiser_id) {
    const own = byId.get(actor.advertiser_id)
    if (!own) {
      throw new ApiFailure('FORBIDDEN', undefined, 'Akun pengiklan belum terhubung ke kode pengiklan yang valid.')
    }
    const req = (requestedCode ?? '').trim()
    if (req !== '' && req !== own.code) {
      throw new ApiFailure('FORBIDDEN', undefined, `Akun pengiklan hanya boleh membuat LP dengan kode ${own.code}.`)
    }
    return { code: own.code, name: own.name }
  }

  const normalized = (requestedCode ?? '').trim()
  if (!ADVERTISER_CODE_PATTERN.test(normalized)) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode pengiklan harus 2 digit angka (mis. 01).')
  }
  const matched = byCode.get(normalized)
  if (!matched) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `Kode pengiklan ${normalized} tidak ditemukan di master pengiklan.`)
  }
  return { code: matched.code, name: matched.name }
}

export async function loadUsersLookup(context: RouteContext): Promise<Map<string, UserLookupRow>> {
  const users = await context.db.selectRows<UserLookupRow>('users', {}, 'id,username,display_name')
  return new Map(users.map((user) => [user.id, user]))
}

export function assertUuidParam(raw: string | undefined, label: string): string {
  const value = (raw ?? '').trim()
  if (!UUID_PATTERN.test(value)) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `ID ${label} tidak valid.`)
  }
  return value
}
