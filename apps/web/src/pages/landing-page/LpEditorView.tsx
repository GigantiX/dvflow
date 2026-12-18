import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { UnsavedChangesModal, useUnsavedChangesGuard } from '../../lib/unsaved-guard'
import {
  LP_DEFAULT_BG_COLOR,
  LP_DEFAULT_MAX_WIDTH,
  LP_META_PIXEL_EVENTS,
  buildCtaEmbedSnippet,
  buildLpPublicUrl,
  normalizeLpSlug,
  parseLpMetaPixelConfig,
  parseMetaPixelIdsInput,
  serializeLpMetaPixelConfig,
  validateLpSlug,
  type LandingPageDetail,
  type LpImageConfig,
  type LpMetaPixelEvent,
  type LpMode,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { FieldLabel, Select, TextInput } from '../../ui/Field'
import { useToast } from '../../ui/Toast'
import { createLp, updateLp, type LpAdvertiserOption, type LpCtaBatchOption, type LpProductOption } from './api'
import { HtmlLpEditor } from './HtmlLpEditor'
import { ImageLpBuilder } from './ImageLpBuilder'

export function LpEditorView({
  initialPage,
  initialMode = 'image',
  advertisers,
  products = [],
  scopedProductCode = '',
  ctaBatches,
  lockedAdvertiserCode,
  publicBaseUrl,
  mediaBaseUrl,
  onSaved,
  onCancel,
}: {
  initialPage: LandingPageDetail | null
  initialMode?: LpMode
  advertisers: LpAdvertiserOption[]
  products?: LpProductOption[]
  scopedProductCode?: string
  ctaBatches: LpCtaBatchOption[]
  lockedAdvertiserCode: string | null
  publicBaseUrl: string
  mediaBaseUrl: string
  onSaved: (page: LandingPageDetail, wasPublished: boolean) => void
  onCancel: () => void
}) {
  const toast = useToast()
  const isEditing = initialPage !== null
  // Saat membuat LP baru dalam scope 1 produk spesifik, produk otomatis terisi & terkunci.
  // Saat Edit LP yang sudah jadi (atau buat di "Semua Produk"), produk bebas dipilih/diganti.
  const isProductLocked = !isEditing && scopedProductCode !== ''

  const defaultAdv =
    initialPage?.advertiser_code ?? lockedAdvertiserCode ?? advertisers[0]?.code ?? ''
  const defaultProduct = isEditing
    ? (initialPage?.product_code ?? '')
    : isProductLocked
      ? scopedProductCode
      : ''

  const initialPixelParsed = parseLpMetaPixelConfig(initialPage?.pixel_code)
  const initialLegacyPixel =
    initialPage?.pixel_code && !initialPixelParsed ? initialPage.pixel_code : null

  const [advertiserCode, setAdvertiserCode] = useState(defaultAdv)
  const [productCode, setProductCode] = useState(defaultProduct)
  const [title, setTitle] = useState(initialPage?.title ?? '')
  const [slug, setSlug] = useState(initialPage?.slug ?? '')
  const [slugTouched, setSlugTouched] = useState(isEditing)
  const mode: LpMode = initialPage?.mode ?? initialMode
  const [metaPixelIdsInput, setMetaPixelIdsInput] = useState(
    initialPixelParsed ? initialPixelParsed.pixel_ids.join(', ') : '',
  )
  const [pagePixelEvents, setPagePixelEvents] = useState<LpMetaPixelEvent[]>(
    initialPixelParsed ? initialPixelParsed.page_events : [],
  )
  const [ctaPixelEvents, setCtaPixelEvents] = useState<LpMetaPixelEvent[]>(
    initialPixelParsed ? initialPixelParsed.cta_events : [],
  )
  const [useCtaSection, setUseCtaSection] = useState(Boolean(initialPage?.cta_batch_id))
  const [ctaBatchId, setCtaBatchId] = useState(initialPage?.cta_batch_id ?? '')
  const [ctaStickyEnabled, setCtaStickyEnabled] = useState(initialPage?.cta_sticky_enabled ?? false)
  const [htmlContent, setHtmlContent] = useState(initialPage?.html_content ?? '')
  const [imageConfig, setImageConfig] = useState<LpImageConfig>(
    initialPage?.image_config ?? {
      items: [],
      max_width: LP_DEFAULT_MAX_WIDTH,
      bg_color: LP_DEFAULT_BG_COLOR,
      meta_description: null,
    },
  )
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const navigate = useNavigate()

  const parsedPixelIds = parseMetaPixelIdsInput(metaPixelIdsInput)
  const serializedPixelCode =
    parsedPixelIds.ids.length > 0
      ? serializeLpMetaPixelConfig(parsedPixelIds.ids, pagePixelEvents, ctaPixelEvents)
      : initialLegacyPixel

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        advertiserCode,
        productCode,
        title,
        slug,
        serializedPixelCode,
        useCtaSection,
        ctaBatchId,
        ctaStickyEnabled,
        htmlContent: mode === 'html' ? htmlContent : null,
        imageConfig: mode === 'image' ? imageConfig : null,
      }),
    [
      advertiserCode,
      productCode,
      title,
      slug,
      serializedPixelCode,
      useCtaSection,
      ctaBatchId,
      ctaStickyEnabled,
      mode,
      htmlContent,
      imageConfig,
    ],
  )
  const [savedSnapshot, setSavedSnapshot] = useState(currentSnapshot)
  const isDirty = currentSnapshot !== savedSnapshot

  const validSlug = validateLpSlug(slug)
  const selectedCta = useCtaSection ? (ctaBatches.find((b) => b.id === ctaBatchId) ?? null) : null
  const previewUrl =
    advertiserCode && validSlug
      ? buildLpPublicUrl(publicBaseUrl, advertiserCode, validSlug)
      : `${publicBaseUrl.replace(/\/+$/, '')}/${advertiserCode || '01'}/${slug || 'slug-anda'}`

  function handleTitleChange(nextTitle: string) {
    setTitle(nextTitle)
    if (!slugTouched) {
      setSlug(normalizeLpSlug(nextTitle))
    }
  }

  function togglePageEvent(ev: LpMetaPixelEvent) {
    setPagePixelEvents((prev) => (prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]))
  }

  function toggleCtaEvent(ev: LpMetaPixelEvent) {
    setCtaPixelEvents((prev) => (prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]))
  }

  async function submit(publish: boolean, skipOnSaved = false): Promise<boolean> {
    if (saving) return false
    setFormError(null)

    if (!advertiserCode) {
      setFormError('Kode pengiklan wajib dipilih.')
      return false
    }
    if (productOptions.length > 0 && !productCode) {
      setFormError('Produk wajib dipilih.')
      return false
    }
    if (!title.trim()) {
      setFormError('Judul Landing Page wajib diisi.')
      return false
    }
    if (!validSlug) {
      setFormError('Slug harus 2–80 karakter (huruf kecil, angka, dan tanda hubung).')
      return false
    }
    if (parsedPixelIds.invalid.length > 0) {
      setFormError(`Meta Pixel ID harus berupa angka 5–25 digit (tidak valid: ${parsedPixelIds.invalid.join(', ')}).`)
      return false
    }
    if (useCtaSection && ctaBatchId === '') {
      setFormError('Pilih CTA Section terlebih dahulu, atau matikan saklar "Gunakan CTA Section dari Sistem".')
      return false
    }
    if (publish && mode === 'html' && htmlContent.trim() === '') {
      setFormError('Kode HTML belum diisi.')
      return false
    }
    if (publish && mode === 'image' && imageConfig.items.length === 0) {
      setFormError('Pilih minimal 1 gambar dari Galeri R2 sebelum publish.')
      return false
    }

    setSaving(true)
    try {
      const payload = {
        advertiser_code: advertiserCode,
        product_code: productCode || null,
        slug: validSlug,
        title: title.trim(),
        category: initialPage?.category ?? null,
        mode,
        pixel_code: serializedPixelCode,
        html_content: mode === 'html' ? htmlContent : null,
        image_config: mode === 'image' ? imageConfig : null,
        cta_batch_id: useCtaSection ? ctaBatchId || null : null,
        cta_sticky_enabled: useCtaSection && ctaBatchId !== '' && ctaStickyEnabled,
        publish,
      }
      const res = isEditing ? await updateLp(initialPage.id, payload) : await createLp(payload)
      const isNowPublished = res.page.status === 'published'
      setSavedSnapshot(currentSnapshot)
      toast.show(
        isNowPublished
          ? `LP dipublish ke ${res.page.public_url} (tayang di Cloudflare Pages dalam ~15 detik).`
          : 'Draft Landing Page berhasil disimpan.',
        'success',
      )
      if (!skipOnSaved) {
        onSaved(res.page, isNowPublished)
      }
      return true
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan Landing Page.'
      setFormError(msg)
      toast.show(msg, 'danger')
      return false
    } finally {
      setSaving(false)
    }
  }

  const {
    confirmLeave,
    localModalOpen,
    localSaving,
    closeLocalModal,
    discardLocalModal,
    saveLocalModal,
  } = useUnsavedChangesGuard('lp-editor', {
    isDirty,
    onSave: () => submit(isEditing && initialPage.status === 'published', true),
  })

  const advOptions = advertisers.map((adv) => ({
    value: adv.code,
    label: `${adv.code} — ${adv.name}`,
  }))

  const productOptions = (() => {
    const mapped = products.map((p) => ({
      value: p.code,
      label: `${p.code} — ${p.name}`,
    }))
    if (productCode !== '' && !mapped.some((opt) => opt.value.toUpperCase() === productCode.toUpperCase())) {
      const fallbackName = initialPage?.product_name
      return [
        {
          value: productCode,
          label: fallbackName && fallbackName !== productCode ? `${productCode} — ${fallbackName}` : productCode,
        },
        ...mapped,
      ]
    }
    return mapped
  })()

  const lockedProductLabel =
    productOptions.find((opt) => opt.value.toUpperCase() === productCode.toUpperCase())?.label ?? productCode

  const filteredCtaBatches = ctaBatches.filter((b) => {
    if (b.id === ctaBatchId) return true
    if (productCode === '') return true
    if (!b.product_code) return true
    return b.product_code.toUpperCase() === productCode.toUpperCase()
  })

  const ctaOptions = filteredCtaBatches.map((b) => ({
    value: b.id,
    label: `${b.name} (${b.batch_key})`,
  }))

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-bold text-ink">
              {isEditing
                ? `Edit Landing Page: ${initialPage.title}`
                : mode === 'image'
                  ? 'Buat LP Gambar'
                  : 'Buat LP HTML'}
            </h2>
            <Badge tone={mode === 'image' ? 'primary' : 'neutral'}>
              {mode === 'image' ? 'LP Gambar' : 'LP HTML'}
            </Badge>
          </div>
          <p className="mt-0.5 text-[12px] text-ink-soft">
            URL Publik:{' '}
            <span className="font-mono font-semibold text-primary">{previewUrl}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isEditing ? (
            <Badge
              tone={
                initialPage.status === 'published'
                  ? 'success'
                  : initialPage.status === 'archived'
                    ? 'neutral'
                    : 'warning'
              }
            >
              {initialPage.status === 'published'
                ? 'Published'
                : initialPage.status === 'archived'
                  ? 'Arsip'
                  : 'Draft'}
            </Badge>
          ) : null}
          <Button variant="secondary" size="sm" disabled={saving} onClick={() => confirmLeave(onCancel)}>
            Kembali ke Daftar
          </Button>
        </div>
      </div>

      {formError ? (
        <div className="rounded-sm border border-danger/40 bg-danger/10 px-3 py-2 text-[12px] font-medium text-danger">
          {formError}
        </div>
      ) : null}

      {/* Metadata Utama */}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        {lockedAdvertiserCode ? (
          <div>
            <FieldLabel htmlFor="lp-adv-locked">Kode Pengiklan</FieldLabel>
            <div
              id="lp-adv-locked"
              className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
            >
              {lockedAdvertiserCode}
              {advertisers.find((a) => a.code === lockedAdvertiserCode)?.name
                ? ` — ${advertisers.find((a) => a.code === lockedAdvertiserCode)?.name}`
                : ''}
            </div>
          </div>
        ) : (
          <Select
            id="lp-adv-code"
            label="Kode Pengiklan"
            value={advertiserCode}
            options={advOptions}
            placeholder="Pilih pengiklan"
            disabled={saving}
            onChange={setAdvertiserCode}
          />
        )}

        {isProductLocked ? (
          <div>
            <FieldLabel htmlFor="lp-product-locked">Produk</FieldLabel>
            <div
              id="lp-product-locked"
              className="flex h-9 items-center rounded-sm border border-line bg-soft px-3 text-[13px] font-semibold text-ink"
            >
              {lockedProductLabel}
            </div>
          </div>
        ) : (
          <Select
            id="lp-product-code"
            label="Produk"
            value={productCode}
            options={productOptions}
            placeholder={productOptions.length > 0 ? 'Pilih produk' : 'Belum ada produk aktif'}
            disabled={saving || productOptions.length === 0}
            onChange={(next) => {
              setProductCode(next)
              if (ctaBatchId !== '') {
                const chosen = ctaBatches.find((b) => b.id === ctaBatchId)
                if (chosen?.product_code && next !== '' && chosen.product_code.toUpperCase() !== next.toUpperCase()) {
                  setCtaBatchId('')
                }
              }
            }}
          />
        )}

        <TextInput
          id="lp-title"
          label="Judul LP"
          value={title}
          placeholder="mis. Kelas Shopee Jakarta"
          maxLength={160}
          disabled={saving}
          onChange={handleTitleChange}
        />

        <TextInput
          id="lp-slug"
          label="Slug URL"
          value={slug}
          placeholder="mis. shopee-jakarta"
          maxLength={80}
          disabled={saving}
          error={slug !== '' && !validSlug ? 'Gunakan huruf kecil, angka, dan tanda hubung (2–80 karakter).' : null}
          onChange={(raw) => {
            setSlugTouched(true)
            setSlug(raw.toLowerCase().replace(/[^a-z0-9-]/g, '-'))
          }}
        />
      </div>

      {/* Konten sesuai Mode yang sudah dipilih */}
      {mode === 'image' ? (
        <ImageLpBuilder
          title={title}
          pixelCode={serializedPixelCode ?? ''}
          mediaBaseUrl={mediaBaseUrl}
          value={imageConfig}
          disabled={saving}
          onChange={setImageConfig}
        />
      ) : (
        <HtmlLpEditor
          htmlContent={htmlContent}
          pixelCode={serializedPixelCode ?? ''}
          disabled={saving}
          onChange={setHtmlContent}
        />
      )}

      {/* Saklar ON / OFF CTA Section dari Sistem */}
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-soft/40 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[13px] font-bold text-ink">Gunakan CTA Section dari Sistem</p>
            <p className="text-[12px] text-ink-soft">
              {useCtaSection
                ? 'Aktif — pilih grup jadwal CTA Section untuk dipasang otomatis di LP ini.'
                : 'Nonaktif — LP menggunakan tombol/CTA buatan sendiri di HTML (atau tanpa CTA sistem).'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={useCtaSection}
            aria-label="Gunakan CTA Section dari Sistem"
            disabled={saving}
            onClick={() => {
              const next = !useCtaSection
              setUseCtaSection(next)
              if (!next) {
                setCtaBatchId('')
                setCtaStickyEnabled(false)
              } else if (ctaBatchId === '' && ctaBatches.length > 0) {
                setCtaBatchId(ctaBatches[0]!.id)
              }
            }}
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12px] font-bold transition-colors ${
              useCtaSection
                ? 'bg-primary text-white'
                : 'border border-line bg-card text-ink-soft hover:text-ink'
            }`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-full ${useCtaSection ? 'bg-white' : 'bg-ink-muted'}`}
              aria-hidden="true"
            />
            {useCtaSection ? 'ON' : 'OFF'}
          </button>
        </div>

        {useCtaSection ? (
          ctaBatches.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-line bg-card px-3 py-2.5 text-[12px] text-ink-soft">
              <span>Belum ada CTA Section yang aktif. Buat dulu di menu CTA Section.</span>
              <Link
                to="/cta-jadwal"
                onClick={(event) => {
                  event.preventDefault()
                  confirmLeave(() => navigate('/cta-jadwal'))
                }}
                className="font-semibold text-primary hover:underline"
              >
                Buka Menu CTA Section →
              </Link>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5 border-t border-line pt-3">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
                <Select
                  id="lp-cta-batch"
                  label="Pilih CTA Section"
                  value={ctaBatchId}
                  placeholder="Pilih grup CTA Section"
                  options={ctaOptions}
                  disabled={saving}
                  onChange={(val) => {
                    setCtaBatchId(val)
                    if (val === '') setCtaStickyEnabled(false)
                  }}
                />
                {ctaBatchId !== '' ? (
                  <label className="flex h-9 cursor-pointer items-center gap-2 rounded-sm border border-line bg-card px-3 text-[12px] font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={ctaStickyEnabled}
                      disabled={saving}
                      onChange={(e) => setCtaStickyEnabled(e.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                    Tombol melayang &ldquo;Pilih Jadwal&rdquo; di HP
                  </label>
                ) : null}
              </div>
              {selectedCta ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-card px-2.5 py-2 text-[11px] text-ink-soft">
                  <span>
                    CTA Section <strong className="font-mono text-ink">{selectedCta.batch_key}</strong> otomatis disisipkan saat publish.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        buildCtaEmbedSnippet(publicBaseUrl, selectedCta.batch_key, { sticky: ctaStickyEnabled }),
                      )
                      toast.show('Embed code CTA disalin (untuk penempatan manual di HTML).', 'success')
                    }}
                    className="font-semibold text-primary hover:underline"
                  >
                    Salin Embed Code
                  </button>
                </div>
              ) : null}
            </div>
          )
        ) : null}
      </div>

      {/* Meta (Facebook) Pixel — Cukup Input Pixel ID + Pilih Event Opsional */}
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-soft/40 p-3.5">
        <div>
          <p className="text-[13px] font-bold text-ink">Meta (Facebook) Pixel</p>
          <p className="text-[12px] text-ink-soft">
            Cukup masukkan <strong>Pixel ID</strong> (tanpa paste base code). Sistem otomatis merakit script Meta Pixel resmi saat publish.
          </p>
        </div>

        <TextInput
          id="lp-meta-pixel-id"
          label="Meta Pixel ID (opsional — pisahkan koma jika lebih dari 1 ID)"
          value={metaPixelIdsInput}
          placeholder="mis. 123456789012345"
          disabled={saving}
          error={
            parsedPixelIds.invalid.length > 0
              ? `Hanya angka 5–25 digit (tidak valid: ${parsedPixelIds.invalid.join(', ')})`
              : null
          }
          onChange={setMetaPixelIdsInput}
        />

        <div className="grid gap-3 md:grid-cols-2">
          {/* 1. Event Pixel di Halaman (saat LP dibuka) */}
          <div className="flex flex-col gap-2 rounded-lg border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-ink">1. Event di Halaman (Page)</span>
              {pagePixelEvents.length > 0 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setPagePixelEvents([])}
                  className="text-[11px] font-semibold text-ink-soft hover:text-ink hover:underline"
                >
                  Kosongkan
                </button>
              ) : null}
            </div>
            <p className="text-[11px] text-ink-soft">Dipicu otomatis saat pengunjung membuka halaman LP (boleh dikosongkan).</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Event Pixel di Halaman">
              {LP_META_PIXEL_EVENTS.map((ev) => {
                const active = pagePixelEvents.includes(ev.key)
                return (
                  <button
                    key={`page-${ev.key}`}
                    type="button"
                    aria-pressed={active}
                    disabled={saving}
                    onClick={() => togglePageEvent(ev.key)}
                    className={`rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${
                      active
                        ? 'border-primary bg-primary text-white'
                        : 'border-line bg-soft/40 text-ink-soft hover:border-ink-muted hover:text-ink'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {ev.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* 2. Event Pixel di Button CTA (saat tombol CTA diklik) */}
          <div className="flex flex-col gap-2 rounded-lg border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-ink">2. Event di Tombol CTA (Button)</span>
              {ctaPixelEvents.length > 0 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setCtaPixelEvents([])}
                  className="text-[11px] font-semibold text-ink-soft hover:text-ink hover:underline"
                >
                  Kosongkan
                </button>
              ) : null}
            </div>
            <p className="text-[11px] text-ink-soft">
              Dipicu saat tombol daftar di CTA Section maupun link/tombol CTA di LP HTML diklik (boleh dikosongkan).
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Event Pixel di Tombol CTA">
              {LP_META_PIXEL_EVENTS.map((ev) => {
                const active = ctaPixelEvents.includes(ev.key)
                return (
                  <button
                    key={`cta-${ev.key}`}
                    type="button"
                    aria-pressed={active}
                    disabled={saving}
                    onClick={() => toggleCtaEvent(ev.key)}
                    className={`rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${
                      active
                        ? 'border-primary bg-primary text-white'
                        : 'border-line bg-soft/40 text-ink-soft hover:border-ink-muted hover:text-ink'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {ev.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {parsedPixelIds.ids.length > 0 ? (
          <p className="text-[11px] text-ink-soft">
            Siap pasang <strong>{parsedPixelIds.ids.length}</strong> Meta Pixel ID •{' '}
            <strong>Page:</strong> {pagePixelEvents.length > 0 ? pagePixelEvents.join(', ') : 'kosong'} •{' '}
            <strong>Button CTA:</strong> {ctaPixelEvents.length > 0 ? ctaPixelEvents.join(', ') : 'kosong'}.
          </p>
        ) : null}
      </div>

      {/* Tombol Aksi */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
        <Button variant="secondary" disabled={saving} onClick={() => confirmLeave(onCancel)}>
          Batal
        </Button>
        {!isEditing || initialPage.status !== 'published' ? (
          <Button variant="secondary" disabled={saving} onClick={() => void submit(false)}>
            {saving ? 'Menyimpan…' : 'Simpan Draft'}
          </Button>
        ) : null}
        <Button variant="primary" disabled={saving} onClick={() => void submit(true)}>
          {saving
            ? 'Memproses…'
            : isEditing && initialPage.status === 'published'
              ? 'Simpan & Update Live Pages'
              : 'Simpan & Publish ke Pages'}
        </Button>
      </div>

      <UnsavedChangesModal
        open={localModalOpen}
        saving={localSaving}
        onClose={closeLocalModal}
        onDiscard={discardLocalModal}
        onSave={saveLocalModal}
      />
    </Card>
  )
}
