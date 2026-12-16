import {
  LP_MAX_HTML_BYTES,
  LP_MAX_IMAGE_ITEMS,
  LP_MAX_PIXEL_BYTES,
  buildFinalLandingPageHtml,
  buildLpMediaUrl,
  buildLpPublicUrl,
  buildLpRepoFilePath,
  isValidLpCategory,
  normalizeLpCategory,
  normalizeLpHexColor,
  normalizeLpMaxWidth,
  normalizeLpSlug,
  validateLpSlug,
  type LandingPageDetail,
  type LandingPageSummary,
  type LpImageConfig,
  type LpImageContentType,
  type LpImageItem,
  type LpMediaAsset,
  type LpMode,
  type LpStatus,
} from '@dvflow/shared'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { productAccess, requirePermission } from '../permissions'
import type { RouteContext } from '../router'
import {
  LP_PERMISSION,
  UUID_PATTERN,
  allowedActiveProducts,
  assertCanAccessLpScopedRow,
  assertCanEditLpResource,
  assertUuidParam,
  canManageAllLp,
  canViewLpScopedRow,
  loadAdvertisersMap,
  loadProductsMap,
  loadUsersLookup,
  lpMediaBaseUrl,
  lpPublicBaseUrl,
  normalizeLpProductCode,
  parseProductScopeFilter,
  resolveAndAssertAdvertiserCode,
  resolveAndAssertLpProductCode,
  type AdvertiserMasterRow,
  type ProductMasterRow,
  type UserLookupRow,
} from './access'
import { commitLpFilesToGitHub, type LpFileChange } from './github-publisher'

type LandingPageRow = {
  id: string
  advertiser_code: string
  product_code?: string | null
  slug: string
  title: string
  category: string | null
  mode: LpMode
  status: LpStatus
  pixel_code: string | null
  html_content: string | null
  image_config: LpImageConfig | null
  referenced_media_ids: string[] | null
  cta_batch_id: string | null
  cta_sticky_enabled: boolean
  last_commit_sha: string | null
  created_by: string | null
  updated_by: string | null
  published_at: string | null
  archived_at: string | null
  created_at: string
  updated_at: string
}

type CtaBatchLookupRow = {
  id: string
  batch_key: string
  advertiser_code: string
  product_code?: string | null
  name: string
  status: 'active' | 'archived'
}

type MediaLookupRow = {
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

const LP_SELECT =
  'id,advertiser_code,product_code,slug,title,category,mode,status,pixel_code,html_content,image_config,referenced_media_ids,cta_batch_id,cta_sticky_enabled,last_commit_sha,created_by,updated_by,published_at,archived_at,created_at,updated_at'

const MEDIA_SELECT =
  'id,r2_key,sha256,title,original_filename,content_type,size_bytes,width,height,uploaded_by,created_at'

const CTA_LOOKUP_SELECT = 'id,batch_key,advertiser_code,product_code,name,status'

async function loadCtaBatchLookup(context: RouteContext): Promise<{
  list: CtaBatchLookupRow[]
  byId: Map<string, CtaBatchLookupRow>
}> {
  const list = await context.db.selectRows<CtaBatchLookupRow>(
    'lp_cta_batches',
    { order: 'updated_at.desc', limit: '500' },
    CTA_LOOKUP_SELECT,
  )
  return { list, byId: new Map(list.map((b) => [b.id, b])) }
}

function toSummary(
  row: LandingPageRow,
  publicBase: string,
  advertisersByCode: Map<string, AdvertiserMasterRow>,
  productsByCode: Map<string, ProductMasterRow>,
  users: Map<string, UserLookupRow>,
  ctaById: Map<string, CtaBatchLookupRow>,
  canEdit: boolean,
): LandingPageSummary {
  const adv = advertisersByCode.get(row.advertiser_code)
  const productCode = normalizeLpProductCode(row.product_code)
  const prod = productCode ? productsByCode.get(productCode) : undefined
  const creator = row.created_by ? users.get(row.created_by) : undefined
  const cta = row.cta_batch_id ? ctaById.get(row.cta_batch_id) : undefined
  const items = Array.isArray(row.image_config?.items) ? row.image_config.items : []
  return {
    id: row.id,
    advertiser_code: row.advertiser_code,
    advertiser_name: adv?.name ?? null,
    product_code: prod?.code ?? productCode,
    product_name: prod?.name ?? null,
    slug: row.slug,
    public_url: buildLpPublicUrl(publicBase, row.advertiser_code, row.slug),
    title: row.title,
    category: row.category,
    mode: row.mode,
    status: row.status,
    has_pixel: (row.pixel_code ?? '').trim() !== '',
    image_count: row.mode === 'image' ? items.length : 0,
    cta_batch_id: row.cta_batch_id ?? null,
    cta_batch_key: cta?.batch_key ?? null,
    cta_batch_name: cta?.name ?? null,
    cta_sticky_enabled: row.cta_sticky_enabled === true,
    last_commit_sha: row.last_commit_sha,
    created_by: row.created_by,
    creator_name: creator?.display_name ?? null,
    updated_by: row.updated_by,
    published_at: row.published_at,
    archived_at: row.archived_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    can_edit: canEdit,
  }
}

function toDetail(
  row: LandingPageRow,
  publicBase: string,
  advertisersByCode: Map<string, AdvertiserMasterRow>,
  productsByCode: Map<string, ProductMasterRow>,
  users: Map<string, UserLookupRow>,
  ctaById: Map<string, CtaBatchLookupRow>,
  canEdit: boolean,
): LandingPageDetail {
  return {
    ...toSummary(row, publicBase, advertisersByCode, productsByCode, users, ctaById, canEdit),
    pixel_code: row.pixel_code,
    html_content: row.html_content,
    image_config: row.image_config,
    referenced_media_ids: Array.isArray(row.referenced_media_ids) ? row.referenced_media_ids : [],
  }
}

function byteLengthUtf8(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

type ValidatedLpPayload = {
  advertiserCode: string
  slug: string
  title: string
  category: string | null
  mode: LpMode
  pixelCode: string | null
  htmlContent: string | null
  imageConfig: LpImageConfig | null
  referencedMediaIds: string[]
  ctaBatchId: string | null
  ctaBatchKey: string | null
  ctaStickyEnabled: boolean
  publishNow: boolean
}

async function parseAndValidateLpInput(
  context: RouteContext,
  body: Record<string, unknown>,
  resolvedAdvertiserCode: string,
  resolvedProductCode: string | null,
): Promise<ValidatedLpPayload> {
  const title = (readString(body, 'title') ?? '').trim()
  if (title === '' || title.length > 160) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Judul Landing Page wajib diisi (maksimal 160 karakter).')
  }

  const rawSlug = readString(body, 'slug') ?? ''
  const slug = validateLpSlug(rawSlug)
  if (!slug) {
    throw new ApiFailure(
      'INVALID_ARGUMENT',
      undefined,
      'Slug harus 2–80 karakter (huruf kecil, angka, tanda hubung) dan bukan nama sistem.',
    )
  }

  const category = normalizeLpCategory(readString(body, 'category'))
  if (!isValidLpCategory(category)) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kategori maksimal 60 karakter.')
  }

  const rawMode = (readString(body, 'mode') ?? '').trim()
  if (rawMode !== 'html' && rawMode !== 'image') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Mode Landing Page harus "html" atau "image".')
  }
  const mode: LpMode = rawMode

  const rawPixel = readString(body, 'pixel_code')
  const pixelCode = rawPixel !== null && rawPixel.trim() !== '' ? rawPixel.trim() : null
  if (pixelCode !== null && byteLengthUtf8(pixelCode) > LP_MAX_PIXEL_BYTES) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode Tracking Pixel maksimal 32 KB.')
  }

  const rawCtaId = (readString(body, 'cta_batch_id') ?? '').trim()
  let ctaBatchId: string | null = null
  let ctaBatchKey: string | null = null
  if (rawCtaId !== '') {
    if (!UUID_PATTERN.test(rawCtaId)) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, 'ID Batch CTA tidak valid.')
    }
    const found = (
      await context.db.selectRows<CtaBatchLookupRow>('lp_cta_batches', { id: `eq.${rawCtaId}` }, CTA_LOOKUP_SELECT)
    )[0]
    if (!found) {
      throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Batch CTA yang dipilih tidak ditemukan.')
    }
    const ctaProd = normalizeLpProductCode(found.product_code)
    const lpProd = normalizeLpProductCode(resolvedProductCode)
    if (ctaProd !== null && lpProd !== null && ctaProd !== lpProd) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, 'CTA Section yang dipilih milik produk lain.')
    }
    ctaBatchId = found.id
    ctaBatchKey = found.batch_key
  }
  const ctaStickyEnabled = body['cta_sticky_enabled'] === true && ctaBatchId !== null

  const publishNow = body['publish'] === true

  if (mode === 'html') {
    const rawHtml = readString(body, 'html_content') ?? ''
    if (byteLengthUtf8(rawHtml) > LP_MAX_HTML_BYTES) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode HTML maksimal 1 MB.')
    }
    if (publishNow && rawHtml.trim() === '') {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode HTML tidak boleh kosong saat dipublish.')
    }
    return {
      advertiserCode: resolvedAdvertiserCode,
      slug,
      title,
      category,
      mode,
      pixelCode,
      htmlContent: rawHtml,
      imageConfig: null,
      referencedMediaIds: [],
      ctaBatchId,
      ctaBatchKey,
      ctaStickyEnabled,
      publishNow,
    }
  }

  const rawConfig = body['image_config']
  const configObj =
    rawConfig !== null && typeof rawConfig === 'object' && !Array.isArray(rawConfig)
      ? (rawConfig as Record<string, unknown>)
      : {}
  const rawItems = Array.isArray(configObj['items']) ? configObj['items'] : []
  if (rawItems.length > LP_MAX_IMAGE_ITEMS) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, `Maksimal ${LP_MAX_IMAGE_ITEMS} gambar dalam satu Landing Page.`)
  }
  if (publishNow && rawItems.length === 0) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Pilih minimal 1 gambar dari Galeri R2 sebelum publish.')
  }

  const requestedIds: string[] = []
  const parsedItems: Array<{ media_id: string; alt: string | null }> = []
  for (const entry of rawItems) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Format daftar gambar tidak valid.')
    }
    const obj = entry as Record<string, unknown>
    const mediaId = typeof obj['media_id'] === 'string' ? obj['media_id'].trim() : ''
    if (!UUID_PATTERN.test(mediaId)) {
      throw new ApiFailure('INVALID_ARGUMENT', undefined, 'ID gambar pada susunan LP tidak valid.')
    }
    const alt = typeof obj['alt'] === 'string' ? obj['alt'].trim().slice(0, 200) || null : null
    requestedIds.push(mediaId)
    parsedItems.push({ media_id: mediaId, alt })
  }

  const uniqueIds = Array.from(new Set(requestedIds))
  const mediaById = new Map<string, MediaLookupRow>()
  if (uniqueIds.length > 0) {
    const mediaRows = await context.db.selectRows<MediaLookupRow>(
      'lp_media_assets',
      { id: `in.(${uniqueIds.join(',')})` },
      MEDIA_SELECT,
    )
    for (const media of mediaRows) mediaById.set(media.id, media)
    for (const id of uniqueIds) {
      if (!mediaById.has(id)) {
        throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Salah satu gambar yang dipilih sudah tidak tersedia di Galeri R2.')
      }
    }
  }

  const resolvedItems: LpImageItem[] = parsedItems.map((item) => {
    const asset = mediaById.get(item.media_id) as MediaLookupRow
    return {
      media_id: asset.id,
      r2_key: asset.r2_key,
      alt: item.alt ?? asset.title,
    }
  })

  const metaDescription =
    typeof configObj['meta_description'] === 'string'
      ? configObj['meta_description'].trim().slice(0, 300) || null
      : null

  const imageConfig: LpImageConfig = {
    items: resolvedItems,
    max_width: normalizeLpMaxWidth(configObj['max_width']),
    bg_color: normalizeLpHexColor(typeof configObj['bg_color'] === 'string' ? configObj['bg_color'] : undefined),
    meta_description: metaDescription,
  }

  return {
    advertiserCode: resolvedAdvertiserCode,
    slug,
    title,
    category,
    mode,
    pixelCode,
    htmlContent: null,
    imageConfig,
    referencedMediaIds: uniqueIds,
    ctaBatchId,
    ctaBatchKey,
    ctaStickyEnabled,
    publishNow,
  }
}

async function assertSlugAvailable(
  context: RouteContext,
  advertiserCode: string,
  slug: string,
  excludeId?: string,
): Promise<void> {
  const rows = await context.db.selectRows<{ id: string }>(
    'landing_pages',
    { advertiser_code: `eq.${advertiserCode}`, slug: `eq.${slug}` },
    'id',
  )
  if (rows.some((row) => row.id !== excludeId)) {
    throw new ApiFailure('LP_SLUG_TAKEN')
  }
}

/** GET /api/lp/pages?search=&category=&advertiser_code=&mode=&status=active|published|draft|archived|all */
export async function listLandingPages(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const params = context.url.searchParams
  const productScope = parseProductScopeFilter(params.get('product_code'), access)
  const search = (params.get('search') ?? '').trim().toLowerCase()
  const categoryFilter = (params.get('category') ?? '').trim().toLowerCase()
  const advertiserFilter = (params.get('advertiser_code') ?? '').trim()
  const modeFilter = (params.get('mode') ?? '').trim()
  const statusFilter = (params.get('status') ?? 'active').trim()
  const createdByParam = (params.get('created_by') ?? 'all').trim()

  const [rows, advertisersData, productsData, users, ctaLookup] = await Promise.all([
    context.db.selectRows<LandingPageRow>('landing_pages', { order: 'updated_at.desc', limit: '2000' }, LP_SELECT),
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
    loadCtaBatchLookup(context),
  ])

  const lockedAdvertiserCode = actor.advertiser_id ? (advertisersData.byId.get(actor.advertiser_id)?.code ?? null) : null
  const manageAll = canManageAllLp(actor)
  const publicBase = lpPublicBaseUrl(context.env)
  const mediaBase = lpMediaBaseUrl(context.env)

  const scopedRows = rows.filter((row) => {
    if (!canViewLpScopedRow(access, row.product_code ?? null)) return false
    if (productScope !== '' && normalizeLpProductCode(row.product_code) !== productScope) return false
    return true
  })

  const categoryMap = new Map<string, string>()
  for (const row of scopedRows) {
    if (row.category) {
      const key = row.category.toLowerCase()
      if (!categoryMap.has(key)) categoryMap.set(key, row.category)
    }
  }
  const categories = Array.from(categoryMap.values()).sort((a, b) => a.localeCompare(b, 'id'))

  const targetCreator =
    createdByParam === 'me' ? actor.id : createdByParam === 'all' || createdByParam === '' ? null : createdByParam

  const archivedCount = scopedRows.filter((r) => r.status === 'archived').length
  const activeCount = scopedRows.length - archivedCount

  const pages = scopedRows
    .filter((row) => {
      if (statusFilter === 'active' || statusFilter === '') {
        if (row.status === 'archived') return false
      } else if (statusFilter !== 'all' && row.status !== statusFilter) {
        return false
      }
      if (advertiserFilter !== '' && row.advertiser_code !== advertiserFilter) return false
      if (modeFilter !== '' && row.mode !== modeFilter) return false
      if (categoryFilter !== '' && (row.category ?? '').toLowerCase() !== categoryFilter) return false
      if (targetCreator !== null && row.created_by !== targetCreator) return false
      if (search !== '') {
        const advName = advertisersData.byCode.get(row.advertiser_code)?.name ?? ''
        const prodCode = normalizeLpProductCode(row.product_code)
        const prodName = prodCode ? (productsData.byCode.get(prodCode)?.name ?? '') : ''
        const haystack =
          `${row.advertiser_code}/${row.slug} ${row.slug} ${row.category ?? ''} ${row.title} ${advName} ${prodCode ?? ''} ${prodName}`.toLowerCase()
        if (!haystack.includes(search)) return false
      }
      return true
    })
    .map((row) =>
      toSummary(
        row,
        publicBase,
        advertisersData.byCode,
        productsData.byCode,
        users,
        ctaLookup.byId,
        manageAll || row.created_by === actor.id,
      ),
    )

  const scopedCtaBatches = ctaLookup.list.filter((b) => {
    if (b.status !== 'active') return false
    const ctaProd = normalizeLpProductCode(b.product_code)
    if (!canViewLpScopedRow(access, ctaProd)) return false
    if (productScope !== '' && ctaProd !== productScope) return false
    return true
  })

  return ok({
    pages,
    counts: { active: activeCount, archived: archivedCount },
    categories,
    advertisers: advertisersData.list.filter((adv) => adv.active !== false),
    products: allowedActiveProducts(productsData.list, access),
    cta_batches: scopedCtaBatches,
    locked_advertiser_code: lockedAdvertiserCode,
    can_manage_all: manageAll,
    public_base_url: publicBase,
    media_base_url: mediaBase,
  })
}

/** GET /api/lp/pages/:id */
export async function getLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'landing page')
  const [rows, advertisersData, productsData, users, ctaLookup] = await Promise.all([
    context.db.selectRows<LandingPageRow>('landing_pages', { id: `eq.${id}` }, LP_SELECT),
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
    loadCtaBatchLookup(context),
  ])
  const row = rows[0]
  if (!row) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Landing Page tidak ditemukan.')
  }
  assertCanAccessLpScopedRow(access, row.product_code ?? null)

  const publicBase = lpPublicBaseUrl(context.env)
  const mediaBase = lpMediaBaseUrl(context.env)
  const manageAll = canManageAllLp(actor)
  const refIds = Array.isArray(row.referenced_media_ids) ? row.referenced_media_ids : []

  let mediaAssets: LpMediaAsset[] = []
  if (refIds.length > 0) {
    const mediaRows = await context.db.selectRows<MediaLookupRow>(
      'lp_media_assets',
      { id: `in.(${refIds.join(',')})` },
      MEDIA_SELECT,
    )
    mediaAssets = mediaRows.map((m) => {
      const uploader = m.uploaded_by ? users.get(m.uploaded_by) : undefined
      return {
        id: m.id,
        r2_key: m.r2_key,
        url: buildLpMediaUrl(mediaBase, m.r2_key),
        sha256: m.sha256,
        title: m.title,
        original_filename: m.original_filename,
        content_type: m.content_type,
        size_bytes: m.size_bytes,
        width: m.width,
        height: m.height,
        uploaded_by: m.uploaded_by,
        uploader_name: uploader?.display_name ?? null,
        uploader_username: uploader?.username ?? null,
        usage_count: 1,
        created_at: m.created_at,
      }
    })
  }

  const rowProductCode = normalizeLpProductCode(row.product_code)
  const visibleCtaBatches = ctaLookup.list.filter((b) => {
    if (b.id === row.cta_batch_id) return true
    if (b.status !== 'active') return false
    const ctaProd = normalizeLpProductCode(b.product_code)
    if (!canViewLpScopedRow(access, ctaProd)) return false
    if (rowProductCode !== null && ctaProd !== rowProductCode) return false
    return true
  })

  return ok({
    page: toDetail(
      row,
      publicBase,
      advertisersData.byCode,
      productsData.byCode,
      users,
      ctaLookup.byId,
      manageAll || row.created_by === actor.id,
    ),
    media_assets: mediaAssets,
    advertisers: advertisersData.list.filter((adv) => adv.active !== false),
    products: allowedActiveProducts(productsData.list, access),
    cta_batches: visibleCtaBatches,
    locked_advertiser_code: actor.advertiser_id ? (advertisersData.byId.get(actor.advertiser_id)?.code ?? null) : null,
  })
}

/** POST /api/lp/pages */
export async function createLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)
  const [adv, productsData] = await Promise.all([
    resolveAndAssertAdvertiserCode(context, actor, readString(body, 'advertiser_code')),
    loadProductsMap(context),
  ])
  const productCode = resolveAndAssertLpProductCode(productsData.byCode, access, readString(body, 'product_code'))
  const input = await parseAndValidateLpInput(context, body, adv.code, productCode)
  await assertSlugAvailable(context, input.advertiserCode, input.slug)

  let status: LpStatus = 'draft'
  let publishedAt: string | null = null
  let lastCommitSha: string | null = null

  if (input.publishNow) {
    const finalHtml = buildFinalLandingPageHtml(
      {
        mode: input.mode,
        title: input.title,
        htmlContent: input.htmlContent,
        imageConfig: input.imageConfig,
        pixelCode: input.pixelCode,
        ctaBatchKey: input.ctaBatchKey,
        ctaStickyEnabled: input.ctaStickyEnabled,
        publicBaseUrl: lpPublicBaseUrl(context.env),
      },
      lpMediaBaseUrl(context.env),
    )
    const filePath = buildLpRepoFilePath(input.advertiserCode, input.slug)
    const published = await commitLpFilesToGitHub(
      context.env,
      [{ path: filePath, content: finalHtml }],
      `lp: publish ${input.advertiserCode}/${input.slug}`,
    )
    status = 'published'
    publishedAt = context.now.toISOString()
    lastCommitSha = published.commitSha
  }

  const created = await context.db.insertRow<LandingPageRow>(
    'landing_pages',
    {
      advertiser_code: input.advertiserCode,
      product_code: productCode,
      slug: input.slug,
      title: input.title,
      category: input.category,
      mode: input.mode,
      status,
      pixel_code: input.pixelCode,
      html_content: input.htmlContent,
      image_config: input.imageConfig,
      referenced_media_ids: input.referencedMediaIds,
      cta_batch_id: input.ctaBatchId,
      cta_sticky_enabled: input.ctaStickyEnabled,
      last_commit_sha: lastCommitSha,
      created_by: actor.id,
      updated_by: actor.id,
      published_at: publishedAt,
      archived_at: null,
    },
    LP_SELECT,
  )

  const [advertisersData, users, ctaLookup] = await Promise.all([
    loadAdvertisersMap(context),
    loadUsersLookup(context),
    loadCtaBatchLookup(context),
  ])
  return ok(
    {
      page: toDetail(created, lpPublicBaseUrl(context.env), advertisersData.byCode, productsData.byCode, users, ctaLookup.byId, true),
    },
    { status: 201 },
  )
}

/** PATCH /api/lp/pages/:id */
export async function updateLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'landing page')
  const existingRows = await context.db.selectRows<LandingPageRow>('landing_pages', { id: `eq.${id}` }, LP_SELECT)
  const existing = existingRows[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Landing Page tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'Landing Page')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  const body = await readJsonObject(context.request)
  const requestedAdv = readString(body, 'advertiser_code') ?? existing.advertiser_code
  const [adv, productsData] = await Promise.all([
    resolveAndAssertAdvertiserCode(context, actor, requestedAdv),
    loadProductsMap(context),
  ])
  const nextProductCode =
    'product_code' in body
      ? resolveAndAssertLpProductCode(productsData.byCode, access, readString(body, 'product_code'))
      : (existing.product_code ?? null)
  const shouldPublish = body['publish'] === true || existing.status === 'published'
  const input = await parseAndValidateLpInput(context, { ...body, publish: shouldPublish }, adv.code, nextProductCode)
  await assertSlugAvailable(context, input.advertiserCode, input.slug, existing.id)

  let nextStatus: LpStatus = existing.status
  let publishedAt: string | null = existing.published_at
  let archivedAt: string | null = existing.archived_at ?? null
  let lastCommitSha: string | null = existing.last_commit_sha

  if (shouldPublish) {
    const finalHtml = buildFinalLandingPageHtml(
      {
        mode: input.mode,
        title: input.title,
        htmlContent: input.htmlContent,
        imageConfig: input.imageConfig,
        pixelCode: input.pixelCode,
        ctaBatchKey: input.ctaBatchKey,
        ctaStickyEnabled: input.ctaStickyEnabled,
        publicBaseUrl: lpPublicBaseUrl(context.env),
      },
      lpMediaBaseUrl(context.env),
    )
    const oldPath = buildLpRepoFilePath(existing.advertiser_code, existing.slug)
    const newPath = buildLpRepoFilePath(input.advertiserCode, input.slug)
    const changes: LpFileChange[] = [{ path: newPath, content: finalHtml }]
    if (existing.status === 'published' && oldPath !== newPath) {
      changes.push({ path: oldPath, content: null })
    }
    const committed = await commitLpFilesToGitHub(
      context.env,
      changes,
      `lp: update ${input.advertiserCode}/${input.slug}`,
    )
    nextStatus = 'published'
    publishedAt = context.now.toISOString()
    archivedAt = null
    lastCommitSha = committed.commitSha
  }

  const patch = {
    advertiser_code: input.advertiserCode,
    product_code: nextProductCode,
    slug: input.slug,
    title: input.title,
    category: input.category,
    mode: input.mode,
    status: nextStatus,
    pixel_code: input.pixelCode,
    html_content: input.htmlContent,
    image_config: input.imageConfig,
    referenced_media_ids: input.referencedMediaIds,
    cta_batch_id: input.ctaBatchId,
    cta_sticky_enabled: input.ctaStickyEnabled,
    last_commit_sha: lastCommitSha,
    updated_by: actor.id,
    published_at: publishedAt,
    archived_at: archivedAt,
    updated_at: context.now.toISOString(),
  }
  await context.db.updateRows('landing_pages', { id: `eq.${id}` }, patch)

  const [advertisersData, users, ctaLookup] = await Promise.all([
    loadAdvertisersMap(context),
    loadUsersLookup(context),
    loadCtaBatchLookup(context),
  ])
  const updated: LandingPageRow = { ...existing, ...patch }
  return ok({
    page: toDetail(updated, lpPublicBaseUrl(context.env), advertisersData.byCode, productsData.byCode, users, ctaLookup.byId, true),
  })
}

/** POST /api/lp/pages/:id/publish */
export async function publishLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'landing page')
  const existing = (await context.db.selectRows<LandingPageRow>('landing_pages', { id: `eq.${id}` }, LP_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Landing Page tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'Landing Page')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  if (existing.mode === 'html' && (existing.html_content ?? '').trim() === '') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode HTML masih kosong. Isi kode HTML terlebih dahulu.')
  }
  if (existing.mode === 'image' && (existing.image_config?.items?.length ?? 0) === 0) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Pilih minimal 1 gambar dari Galeri R2 sebelum publish.')
  }

  const ctaLookup = await loadCtaBatchLookup(context)
  const ctaBatch = existing.cta_batch_id ? ctaLookup.byId.get(existing.cta_batch_id) : undefined

  const finalHtml = buildFinalLandingPageHtml(
    {
      mode: existing.mode,
      title: existing.title,
      htmlContent: existing.html_content,
      imageConfig: existing.image_config,
      pixelCode: existing.pixel_code,
      ctaBatchKey: ctaBatch?.batch_key ?? null,
      ctaStickyEnabled: existing.cta_sticky_enabled,
      publicBaseUrl: lpPublicBaseUrl(context.env),
    },
    lpMediaBaseUrl(context.env),
  )
  const filePath = buildLpRepoFilePath(existing.advertiser_code, existing.slug)
  const committed = await commitLpFilesToGitHub(
    context.env,
    [{ path: filePath, content: finalHtml }],
    `lp: publish ${existing.advertiser_code}/${existing.slug}`,
  )

  const patch = {
    status: 'published' as const,
    published_at: context.now.toISOString(),
    archived_at: null,
    last_commit_sha: committed.commitSha,
    updated_by: actor.id,
    updated_at: context.now.toISOString(),
  }
  await context.db.updateRows('landing_pages', { id: `eq.${id}` }, patch)

  const [advertisersData, productsData, users] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
  ])
  return ok({
    page: toDetail(
      { ...existing, ...patch },
      lpPublicBaseUrl(context.env),
      advertisersData.byCode,
      productsData.byCode,
      users,
      ctaLookup.byId,
      true,
    ),
  })
}

/** POST /api/lp/pages/:id/unpublish */
export async function unpublishLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'landing page')
  const existing = (await context.db.selectRows<LandingPageRow>('landing_pages', { id: `eq.${id}` }, LP_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Landing Page tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'Landing Page')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  let lastCommitSha = existing.last_commit_sha
  if (existing.status === 'published') {
    const filePath = buildLpRepoFilePath(existing.advertiser_code, existing.slug)
    const committed = await commitLpFilesToGitHub(
      context.env,
      [{ path: filePath, content: null }],
      `lp: unpublish ${existing.advertiser_code}/${existing.slug}`,
    )
    lastCommitSha = committed.commitSha
  }

  const patch = {
    status: 'draft' as const,
    last_commit_sha: lastCommitSha,
    updated_by: actor.id,
    updated_at: context.now.toISOString(),
  }
  await context.db.updateRows('landing_pages', { id: `eq.${id}` }, patch)

  const [advertisersData, productsData, users, ctaLookup] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
    loadCtaBatchLookup(context),
  ])
  return ok({
    page: toDetail(
      { ...existing, ...patch },
      lpPublicBaseUrl(context.env),
      advertisersData.byCode,
      productsData.byCode,
      users,
      ctaLookup.byId,
      true,
    ),
  })
}

/** POST /api/lp/pages/:id/archive — Unpublish otomatis jika sedang live, lalu pindahkan ke Arsip */
export async function archiveLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'landing page')
  const existing = (await context.db.selectRows<LandingPageRow>('landing_pages', { id: `eq.${id}` }, LP_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Landing Page tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'Landing Page')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  let lastCommitSha = existing.last_commit_sha
  if (existing.status === 'published') {
    const filePath = buildLpRepoFilePath(existing.advertiser_code, existing.slug)
    const committed = await commitLpFilesToGitHub(
      context.env,
      [{ path: filePath, content: null }],
      `lp: archive ${existing.advertiser_code}/${existing.slug}`,
    )
    lastCommitSha = committed.commitSha
  }

  const nowIso = context.now.toISOString()
  const patch = {
    status: 'archived' as const,
    archived_at: nowIso,
    last_commit_sha: lastCommitSha,
    updated_by: actor.id,
    updated_at: nowIso,
  }
  await context.db.updateRows('landing_pages', { id: `eq.${id}` }, patch)

  const [advertisersData, productsData, users, ctaLookup] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
    loadCtaBatchLookup(context),
  ])
  return ok({
    page: toDetail(
      { ...existing, ...patch },
      lpPublicBaseUrl(context.env),
      advertisersData.byCode,
      productsData.byCode,
      users,
      ctaLookup.byId,
      true,
    ),
  })
}

/** POST /api/lp/pages/:id/restore — Pulihkan LP dari Arsip ke Draft */
export async function restoreLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'landing page')
  const existing = (await context.db.selectRows<LandingPageRow>('landing_pages', { id: `eq.${id}` }, LP_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Landing Page tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'Landing Page')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  const nowIso = context.now.toISOString()
  const patch = {
    status: 'draft' as const,
    archived_at: null,
    updated_by: actor.id,
    updated_at: nowIso,
  }
  await context.db.updateRows('landing_pages', { id: `eq.${id}` }, patch)

  const [advertisersData, productsData, users, ctaLookup] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
    loadCtaBatchLookup(context),
  ])
  return ok({
    page: toDetail(
      { ...existing, ...patch },
      lpPublicBaseUrl(context.env),
      advertisersData.byCode,
      productsData.byCode,
      users,
      ctaLookup.byId,
      true,
    ),
  })
}

/** POST /api/lp/pages/:id/duplicate — Kloning LP menjadi draft baru dengan slug unik */
export async function duplicateLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'landing page')
  const source = (await context.db.selectRows<LandingPageRow>('landing_pages', { id: `eq.${id}` }, LP_SELECT))[0]
  if (!source) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Landing Page tidak ditemukan.')
  }
  assertCanAccessLpScopedRow(access, source.product_code ?? null)

  // Advertiser hanya boleh menduplikasi ke namespace kode pengiklannya sendiri.
  const targetAdv = await resolveAndAssertAdvertiserCode(
    context,
    actor,
    actor.advertiser_id ? null : source.advertiser_code,
  )

  const existingSameAdv = await context.db.selectRows<{ slug: string }>(
    'landing_pages',
    { advertiser_code: `eq.${targetAdv.code}` },
    'slug',
  )
  const taken = new Set(existingSameAdv.map((r) => r.slug))

  const baseCopy = normalizeLpSlug(`${source.slug}-copy`) || 'lp-copy'
  let nextSlug = baseCopy
  let counter = 2
  while (taken.has(nextSlug)) {
    const suffix = `-${counter}`
    nextSlug = `${baseCopy.slice(0, Math.max(2, 80 - suffix.length))}${suffix}`
    counter += 1
  }

  const nextTitle = `Salinan ${source.title}`.slice(0, 160)
  const created = await context.db.insertRow<LandingPageRow>(
    'landing_pages',
    {
      advertiser_code: targetAdv.code,
      product_code: source.product_code ?? null,
      slug: nextSlug,
      title: nextTitle,
      category: source.category,
      mode: source.mode,
      status: 'draft',
      pixel_code: source.pixel_code,
      html_content: source.html_content,
      image_config: source.image_config,
      referenced_media_ids: Array.isArray(source.referenced_media_ids) ? source.referenced_media_ids : [],
      cta_batch_id: source.cta_batch_id ?? null,
      cta_sticky_enabled: source.cta_sticky_enabled === true,
      last_commit_sha: null,
      created_by: actor.id,
      updated_by: actor.id,
      published_at: null,
      archived_at: null,
    },
    LP_SELECT,
  )

  const [advertisersData, productsData, users, ctaLookup] = await Promise.all([
    loadAdvertisersMap(context),
    loadProductsMap(context),
    loadUsersLookup(context),
    loadCtaBatchLookup(context),
  ])
  return ok(
    {
      page: toDetail(created, lpPublicBaseUrl(context.env), advertisersData.byCode, productsData.byCode, users, ctaLookup.byId, true),
    },
    { status: 201 },
  )
}

/** DELETE /api/lp/pages/:id */
export async function deleteLandingPage(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, LP_PERMISSION)
  const access = await productAccess(context, actor)
  const id = assertUuidParam(context.params['id'], 'landing page')
  const existing = (await context.db.selectRows<LandingPageRow>('landing_pages', { id: `eq.${id}` }, LP_SELECT))[0]
  if (!existing) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', undefined, 'Landing Page tidak ditemukan.')
  }
  assertCanEditLpResource(actor, existing.created_by, 'Landing Page')
  assertCanAccessLpScopedRow(access, existing.product_code ?? null)

  if (existing.status === 'published') {
    const filePath = buildLpRepoFilePath(existing.advertiser_code, existing.slug)
    await commitLpFilesToGitHub(
      context.env,
      [{ path: filePath, content: null }],
      `lp: delete ${existing.advertiser_code}/${existing.slug}`,
    )
  }

  await context.db.deleteRows('landing_pages', { id: `eq.${id}` })
  return ok({ deleted: true, id })
}
