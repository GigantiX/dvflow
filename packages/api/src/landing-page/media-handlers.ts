import {
  LP_MAX_IMAGE_BYTES,
  buildLpMediaUrl,
  detectImageType,
  type LpImageConfig,
  type LpImageContentType,
  type LpMediaAsset,
  type LpMediaUsageRef,
  type LpStatus,
} from '@dvflow/shared'
import { DbError } from '../db/types'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import {
  LP_PERMISSION,
  UUID_PATTERN,
  assertCanEditLpResource,
  assertUuidParam,
  canManageAllLp,
  loadUsersLookup,
  lpMediaBaseUrl,
  type UserLookupRow,
} from './access'

type MediaRow = {
  id: string
  r2_key: string
  sha256: string
  title: string
  original_filename: string
  content_type: LpImageContentType
  size_bytes: number
  width: number | null
  height: number | null
  uploaded_by: string | null
  created_at: string
}

type LpRefRow = {
  id: string
  title: string
  advertiser_code: string
  slug: string
  status?: LpStatus
  mode?: string
  image_config?: LpImageConfig | null
  referenced_media_ids: string[] | null
}

const MEDIA_SELECT =
  'id,r2_key,sha256,title,original_filename,content_type,size_bytes,width,height,uploaded_by,created_at'
const LP_REF_SELECT = 'id,title,advertiser_code,slug,status,referenced_media_ids'

function toUsageRef(lp: LpRefRow): LpMediaUsageRef {
  return {
    id: lp.id,
    title: lp.title,
    advertiser_code: lp.advertiser_code,
    slug: lp.slug,
    status: lp.status ?? 'draft',
  }
}

function buildUsageMap(lpRefs: LpRefRow[]): Map<string, LpMediaUsageRef[]> {
  const usageMap = new Map<string, LpMediaUsageRef[]>()
  for (const lp of lpRefs) {
    const ids = Array.isArray(lp.referenced_media_ids) ? lp.referenced_media_ids : []
    const uniqueIds = new Set(ids)
    const ref = toUsageRef(lp)
    for (const mediaId of uniqueIds) {
      const list = usageMap.get(mediaId)
      if (list) {
        list.push(ref)
      } else {
        usageMap.set(mediaId, [ref])
      }
    }
  }
  for (const list of usageMap.values()) {
    list.sort((a, b) =>
      `${a.advertiser_code}/${a.slug}`.localeCompare(`${b.advertiser_code}/${b.slug}`, 'id'),
    )
  }
  return usageMap
}

function formatAsset(
  row: MediaRow,
  mediaBaseUrl: string,
  users: Map<string, UserLookupRow>,
  usageMap: Map<string, LpMediaUsageRef[]>,
  canDelete: boolean,
): LpMediaAsset & { can_delete: boolean } {
  const uploader = row.uploaded_by ? users.get(row.uploaded_by) : undefined
  const usedBy = usageMap.get(row.id) ?? []
  return {
    id: row.id,
    r2_key: row.r2_key,
    url: buildLpMediaUrl(mediaBaseUrl, row.r2_key),
    sha256: row.sha256,
    title: row.title,
    original_filename: row.original_filename,
    content_type: row.content_type,
    size_bytes: row.size_bytes,
    width: row.width,
    height: row.height,
    uploaded_by: row.uploaded_by,
    uploader_name: uploader?.display_name ?? null,
    uploader_username: uploader?.username ?? null,
    usage_count: usedBy.length,
    used_by: usedBy,
    created_at: row.created_at,
    can_delete: canDelete,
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

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 255)
  return cleaned || 'image'
}

function defaultTitleFromFilename(filename: string): string {
  const withoutExt = filename.replace(/\.[^.]+$/, '').trim()
  return (withoutExt || filename).slice(0, 160)
}

function parseOptionalDimension(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const num = Number(trimmed)
  if (!Number.isInteger(num) || num <= 0 || num > 20000) return null
  return num
}

/** GET /api/lp/media?uploaded_by=all|me|<uuid>&search=&page=1&page_size=40 */
export async function listLpMedia(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const params = context.url.searchParams
  const uploadedByParam = (params.get('uploaded_by') ?? 'all').trim()
  const search = (params.get('search') ?? '').trim().toLowerCase()
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get('page_size') ?? '40', 10) || 40))

  if (uploadedByParam !== '' && uploadedByParam !== 'all' && uploadedByParam !== 'me' && !UUID_PATTERN.test(uploadedByParam)) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Filter pengupload tidak valid.')
  }

  const [allRows, users, lpRefs] = await Promise.all([
    context.db.selectRows<MediaRow>('lp_media_assets', { order: 'created_at.desc', limit: '2000' }, MEDIA_SELECT),
    loadUsersLookup(context),
    context.db.selectRows<LpRefRow>('landing_pages', { limit: '2000' }, LP_REF_SELECT),
  ])

  const usageMap = buildUsageMap(lpRefs)

  // Kumpulkan daftar pengupload unik agar filter dropdown hanya menampilkan user relevan.
  const uploaderCounts = new Map<string, number>()
  for (const row of allRows) {
    if (row.uploaded_by) {
      uploaderCounts.set(row.uploaded_by, (uploaderCounts.get(row.uploaded_by) ?? 0) + 1)
    }
  }
  const uploaders = Array.from(uploaderCounts.entries())
    .map(([id, count]) => {
      const user = users.get(id)
      return {
        id,
        display_name: user?.display_name ?? 'Pengguna Terhapus',
        username: user?.username ?? '-',
        count,
      }
    })
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'id'))

  const targetUploaderId = uploadedByParam === 'me' ? actor.id : uploadedByParam === 'all' || uploadedByParam === '' ? null : uploadedByParam

  const filtered = allRows.filter((row) => {
    if (targetUploaderId !== null && row.uploaded_by !== targetUploaderId) return false
    if (search !== '') {
      const uploader = row.uploaded_by ? users.get(row.uploaded_by) : undefined
      const haystack = `${row.title} ${row.original_filename} ${uploader?.display_name ?? ''}`.toLowerCase()
      if (!haystack.includes(search)) return false
    }
    return true
  })

  const total = filtered.length
  const offset = (page - 1) * pageSize
  const mediaBase = lpMediaBaseUrl(context.env)
  const manageAll = canManageAllLp(actor)
  const items = filtered
    .slice(offset, offset + pageSize)
    .map((row) => formatAsset(row, mediaBase, users, usageMap, manageAll || row.uploaded_by === actor.id))

  return ok({
    items,
    total,
    page,
    page_size: pageSize,
    uploaders,
    can_manage_all: manageAll,
    media_base_url: mediaBase,
  })
}

/** POST /api/lp/media (multipart/form-data: file, title?, width?, height?) */
export async function uploadLpMedia(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const bucket = context.env.LP_MEDIA_BUCKET
  if (!bucket) {
    throw new ApiFailure('LP_STORAGE_NOT_CONFIGURED', 'lp_r2_binding_missing')
  }

  let formData: FormData
  try {
    formData = await context.request.formData()
  } catch {
    throw new ApiFailure('INVALID_PAYLOAD', undefined, 'Request harus berupa multipart/form-data berisi file gambar.')
  }

  const fileEntry = formData.get('file')
  if (!fileEntry || typeof fileEntry === 'string' || typeof fileEntry.arrayBuffer !== 'function') {
    throw new ApiFailure('INVALID_PAYLOAD', undefined, 'File gambar wajib disertakan.')
  }

  const buffer = await fileEntry.arrayBuffer()
  if (buffer.byteLength === 0) {
    throw new ApiFailure('INVALID_PAYLOAD', undefined, 'File gambar kosong.')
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
  const users = await loadUsersLookup(context)
  const manageAll = canManageAllLp(actor)

  // Cek deduplikasi: file identik langsung reuse tanpa upload ganda ke R2.
  const existingRows = await context.db.selectRows<MediaRow>('lp_media_assets', { sha256: `eq.${sha256}` }, MEDIA_SELECT)
  const existing = existingRows[0]
  if (existing) {
    const lpRefs = await context.db.selectRows<LpRefRow>('landing_pages', { limit: '2000' }, LP_REF_SELECT)
    const usageMap = buildUsageMap(lpRefs)
    return ok({
      asset: formatAsset(existing, mediaBase, users, usageMap, manageAll || existing.uploaded_by === actor.id),
      deduplicated: true,
    })
  }

  const originalFilename = sanitizeFilename('name' in fileEntry && typeof fileEntry.name === 'string' ? fileEntry.name : `image.${detected.extension}`)
  const titleEntry = formData.get('title')
  const rawTitle = typeof titleEntry === 'string' ? titleEntry.trim() : ''
  const title = (rawTitle !== '' ? rawTitle : defaultTitleFromFilename(originalFilename)).slice(0, 160)
  const width = parseOptionalDimension(formData.get('width'))
  const height = parseOptionalDimension(formData.get('height'))
  const r2Key = `media/${sha256}.${detected.extension}`

  await bucket.put(r2Key, bytes, {
    httpMetadata: {
      contentType: detected.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
    customMetadata: {
      uploadedBy: actor.id,
      sha256,
    },
  })

  try {
    const created = await context.db.insertRow<MediaRow>(
      'lp_media_assets',
      {
        r2_key: r2Key,
        sha256,
        title,
        original_filename: originalFilename,
        content_type: detected.contentType,
        size_bytes: bytes.byteLength,
        width,
        height,
        uploaded_by: actor.id,
      },
      MEDIA_SELECT,
    )
    return ok(
      {
        asset: formatAsset(created, mediaBase, users, new Map(), true),
        deduplicated: false,
      },
      { status: 201 },
    )
  } catch (error) {
    // Race condition upload identik bersamaan: ambil baris yang baru menang.
    if (error instanceof DbError && error.sqlState === '23505') {
      const raced = (await context.db.selectRows<MediaRow>('lp_media_assets', { sha256: `eq.${sha256}` }, MEDIA_SELECT))[0]
      if (raced) {
        return ok({
          asset: formatAsset(raced, mediaBase, users, new Map(), manageAll || raced.uploaded_by === actor.id),
          deduplicated: true,
        })
      }
    }
    throw error
  }
}

/** PATCH /api/lp/media/:id */
export async function updateLpMedia(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const id = assertUuidParam(context.params['id'], 'media')
  const rows = await context.db.selectRows<MediaRow>('lp_media_assets', { id: `eq.${id}` }, MEDIA_SELECT)
  const existing = rows[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Gambar tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.uploaded_by, 'gambar')

  const body = await readJsonObject(context.request)
  const title = (readString(body, 'title') ?? '').trim()
  if (title === '' || title.length > 160) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Judul gambar wajib diisi (maksimal 160 karakter).')
  }

  await context.db.updateRows('lp_media_assets', { id: `eq.${id}` }, { title })
  const users = await loadUsersLookup(context)
  const lpRefs = await context.db.selectRows<LpRefRow>('landing_pages', { limit: '2000' }, LP_REF_SELECT)
  const usageMap = buildUsageMap(lpRefs)

  return ok({
    asset: formatAsset(
      { ...existing, title },
      lpMediaBaseUrl(context.env),
      users,
      usageMap,
      true,
    ),
  })
}

/** DELETE /api/lp/media/:id */
export async function deleteLpMedia(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const id = assertUuidParam(context.params['id'], 'media')
  const rows = await context.db.selectRows<MediaRow>('lp_media_assets', { id: `eq.${id}` }, MEDIA_SELECT)
  const existing = rows[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Gambar tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.uploaded_by, 'gambar')

  const lpRefs = await context.db.selectRows<LpRefRow>(
    'landing_pages',
    { limit: '2000' },
    'id,title,advertiser_code,slug,status,mode,image_config,referenced_media_ids',
  )
  const usedBy = lpRefs.filter((lp) => (lp.referenced_media_ids ?? []).includes(id))

  // Bersihkan referensi media pada LP terkait agar tidak menyisakan ID yatim saat gambar dihapus paksa.
  for (const lp of usedBy) {
    const nextRefIds = (lp.referenced_media_ids ?? []).filter((mid) => mid !== id)
    const patch: Record<string, unknown> = {
      referenced_media_ids: nextRefIds,
    }
    if (lp.mode === 'image' && lp.image_config && Array.isArray(lp.image_config.items)) {
      patch['image_config'] = {
        ...lp.image_config,
        items: lp.image_config.items.filter((item) => item.media_id !== id),
      }
    }
    await context.db.updateRows('landing_pages', { id: `eq.${lp.id}` }, patch)
  }

  await context.db.deleteRows('lp_media_assets', { id: `eq.${id}` })
  if (context.env.LP_MEDIA_BUCKET) {
    await context.env.LP_MEDIA_BUCKET.delete(existing.r2_key)
  }

  return ok({ deleted: true, id, affected_lp_count: usedBy.length })
}
