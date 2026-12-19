import {
  LP_MAX_IMAGE_BYTES,
  buildLpMediaUrl,
  canUploadProductLogoRole,
  detectImageType,
} from '@dvflow/shared'
import { ApiFailure } from '../http/errors'
import { isUuid } from '../http/postgrest-filter'
import { ok } from '../http/response'
import { lpMediaBaseUrl } from '../landing-page/access'
import { assertProductAccess, productAccess, requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import { CONFIG_RESOURCES } from './resources'

type ProductLogoRow = Record<string, unknown> & {
  id: string
  code: string
  logo_url?: string | null
}

function assertLogoUploadRole(role: string): void {
  if (!canUploadProductLogoRole(role)) {
    throw new ApiFailure(
      'FORBIDDEN',
      undefined,
      'Upload logo produk hanya diizinkan untuk Pimpro, Admin, Manajer, Owner, atau Developer.',
    )
  }
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function extractOwnedLogoR2Key(logoUrl: unknown, mediaBase: string, productId: string): string | null {
  if (typeof logoUrl !== 'string' || logoUrl.trim() === '') return null
  const prefix = `${mediaBase.replace(/\/+$/, '')}/`
  if (!logoUrl.startsWith(prefix)) return null
  const key = logoUrl.slice(prefix.length)
  return key.startsWith(`product-logos/${productId}/`) ? key : null
}

async function loadProductForLogo(context: RouteContext): Promise<ProductLogoRow> {
  const id = context.params['id'] ?? ''
  if (!isUuid(id)) throw new ApiFailure('RESOURCE_NOT_FOUND', 'id bukan UUID')
  const rows = await context.db.selectRows<ProductLogoRow>(
    'products',
    { id: `eq.${id}` },
    CONFIG_RESOURCES.products.columns.join(','),
  )
  const existing = rows[0]
  if (!existing) throw new ApiFailure('RESOURCE_NOT_FOUND', `id=${id}`)
  return existing
}

/** POST /api/config/products/:id/logo (multipart/form-data: file) */
export async function uploadProductLogo(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'config.produk')
  assertLogoUploadRole(actor.role)

  const existing = await loadProductForLogo(context)
  const access = await productAccess(context, actor)
  assertProductAccess(access, String(existing.code))

  const bucket = context.env.LP_MEDIA_BUCKET
  if (!bucket) {
    throw new ApiFailure('LP_STORAGE_NOT_CONFIGURED', 'lp_r2_binding_missing')
  }

  let formData: FormData
  try {
    formData = await context.request.formData()
  } catch {
    throw new ApiFailure('INVALID_PAYLOAD', undefined, 'Request harus berupa multipart/form-data berisi file logo.')
  }

  const fileEntry = formData.get('file')
  if (!fileEntry || typeof fileEntry === 'string' || typeof fileEntry.arrayBuffer !== 'function') {
    throw new ApiFailure('INVALID_PAYLOAD', undefined, 'File logo wajib disertakan.')
  }

  const buffer = await fileEntry.arrayBuffer()
  if (buffer.byteLength === 0) {
    throw new ApiFailure('INVALID_PAYLOAD', undefined, 'File logo kosong.')
  }
  if (buffer.byteLength > LP_MAX_IMAGE_BYTES) {
    throw new ApiFailure('LP_MEDIA_TOO_LARGE')
  }

  const bytes = new Uint8Array(buffer)
  const detected = detectImageType(bytes)
  if (!detected) {
    throw new ApiFailure('LP_UNSUPPORTED_MEDIA')
  }

  const sha256 = await computeSha256Hex(bytes)
  const mediaBase = lpMediaBaseUrl(context.env)
  const r2Key = `product-logos/${existing.id}/${sha256}.${detected.extension}`
  const logoUrl = buildLpMediaUrl(mediaBase, r2Key)

  await bucket.put(r2Key, bytes, {
    httpMetadata: {
      contentType: detected.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
    customMetadata: {
      uploadedBy: actor.id,
      productId: existing.id,
      sha256,
    },
  })

  await context.db.updateRows('products', { id: `eq.${existing.id}` }, { logo_url: logoUrl })

  const oldKey = extractOwnedLogoR2Key(existing.logo_url, mediaBase, existing.id)
  if (oldKey && oldKey !== r2Key) {
    await bucket.delete(oldKey).catch(() => undefined)
  }

  const updatedRows = await context.db.selectRows<Record<string, unknown>>(
    'products',
    { id: `eq.${existing.id}` },
    CONFIG_RESOURCES.products.columns.join(','),
  )

  return ok({ resource: 'products', item: updatedRows[0] ?? { ...existing, logo_url: logoUrl } })
}

/** DELETE /api/config/products/:id/logo */
export async function deleteProductLogo(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'config.produk')
  assertLogoUploadRole(actor.role)

  const existing = await loadProductForLogo(context)
  const access = await productAccess(context, actor)
  assertProductAccess(access, String(existing.code))

  const mediaBase = lpMediaBaseUrl(context.env)
  const oldKey = extractOwnedLogoR2Key(existing.logo_url, mediaBase, existing.id)

  await context.db.updateRows('products', { id: `eq.${existing.id}` }, { logo_url: null })

  if (oldKey && context.env.LP_MEDIA_BUCKET) {
    await context.env.LP_MEDIA_BUCKET.delete(oldKey).catch(() => undefined)
  }

  const updatedRows = await context.db.selectRows<Record<string, unknown>>(
    'products',
    { id: `eq.${existing.id}` },
    CONFIG_RESOURCES.products.columns.join(','),
  )

  return ok({ resource: 'products', item: updatedRows[0] ?? { ...existing, logo_url: null } })
}
