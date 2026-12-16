import { useState } from 'react'
import {
  LP_DEFAULT_BG_COLOR,
  LP_DEFAULT_MAX_WIDTH,
  buildCtaEmbedSnippet,
  buildLpPublicUrl,
  normalizeLpSlug,
  validateLpSlug,
  type LandingPageDetail,
  type LpImageConfig,
  type LpMode,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { FieldLabel, Select, Textarea, TextInput } from '../../ui/Field'
import { useToast } from '../../ui/Toast'
import { createLp, updateLp, type LpAdvertiserOption, type LpCtaBatchOption } from './api'
import { HtmlLpEditor } from './HtmlLpEditor'
import { ImageLpBuilder } from './ImageLpBuilder'

export function LpEditorView({
  initialPage,
  initialMode = 'image',
  advertisers,
  ctaBatches,
  lockedAdvertiserCode,
  existingCategories,
  publicBaseUrl,
  mediaBaseUrl,
  onSaved,
  onCancel,
}: {
  initialPage: LandingPageDetail | null
  initialMode?: LpMode
  advertisers: LpAdvertiserOption[]
  ctaBatches: LpCtaBatchOption[]
  lockedAdvertiserCode: string | null
  existingCategories: string[]
  publicBaseUrl: string
  mediaBaseUrl: string
  onSaved: (page: LandingPageDetail, wasPublished: boolean) => void
  onCancel: () => void
}) {
  const toast = useToast()
  const isEditing = initialPage !== null

  const defaultAdv =
    initialPage?.advertiser_code ?? lockedAdvertiserCode ?? advertisers[0]?.code ?? ''

  const [advertiserCode, setAdvertiserCode] = useState(defaultAdv)
  const [title, setTitle] = useState(initialPage?.title ?? '')
  const [slug, setSlug] = useState(initialPage?.slug ?? '')
  const [slugTouched, setSlugTouched] = useState(isEditing)
  const [category, setCategory] = useState(initialPage?.category ?? '')
  const [mode, setMode] = useState<LpMode>(initialPage?.mode ?? initialMode)
  const [pixelCode, setPixelCode] = useState(initialPage?.pixel_code ?? '')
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

  const validSlug = validateLpSlug(slug)
  const selectedCta = ctaBatches.find((b) => b.id === ctaBatchId) ?? null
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

  async function submit(publish: boolean) {
    if (saving) return
    setFormError(null)

    if (!advertiserCode) {
      setFormError('Kode pengiklan wajib dipilih.')
      return
    }
    if (!title.trim()) {
      setFormError('Judul Landing Page wajib diisi.')
      return
    }
    if (!validSlug) {
      setFormError('Slug harus 2–80 karakter (huruf kecil, angka, dan tanda hubung).')
      return
    }
    if (publish && mode === 'html' && htmlContent.trim() === '') {
      setFormError('Kode HTML belum diisi.')
      return
    }
    if (publish && mode === 'image' && imageConfig.items.length === 0) {
      setFormError('Pilih minimal 1 gambar dari Galeri R2 sebelum publish.')
      return
    }

    setSaving(true)
    try {
      const payload = {
        advertiser_code: advertiserCode,
        slug: validSlug,
        title: title.trim(),
        category: category.trim() || null,
        mode,
        pixel_code: pixelCode.trim() || null,
        html_content: mode === 'html' ? htmlContent : null,
        image_config: mode === 'image' ? imageConfig : null,
        cta_batch_id: ctaBatchId || null,
        cta_sticky_enabled: ctaBatchId !== '' && ctaStickyEnabled,
        publish,
      }
      const res = isEditing ? await updateLp(initialPage.id, payload) : await createLp(payload)
      const isNowPublished = res.page.status === 'published'
      toast.show(
        isNowPublished
          ? `LP dipublish ke ${res.page.public_url} (tayang di Cloudflare Pages dalam ~15 detik).`
          : 'Draft Landing Page berhasil disimpan.',
        'success',
      )
      onSaved(res.page, isNowPublished)
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan Landing Page.'
      setFormError(msg)
      toast.show(msg, 'danger')
    } finally {
      setSaving(false)
    }
  }

  const advOptions = advertisers.map((adv) => ({
    value: adv.code,
    label: `${adv.code} — ${adv.name}`,
  }))

  const ctaOptions = ctaBatches.map((b) => ({
    value: b.id,
    label: `${b.name} (${b.batch_key})`,
  }))

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div>
          <h2 className="text-[16px] font-bold text-ink">
            {isEditing ? `Edit Landing Page: ${initialPage.title}` : 'Buat Landing Page Baru'}
          </h2>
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
          <Button variant="secondary" size="sm" disabled={saving} onClick={onCancel}>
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

        <div>
          <FieldLabel htmlFor="lp-category">Kategori (bebas)</FieldLabel>
          <input
            id="lp-category"
            list="lp-category-suggestions"
            value={category}
            maxLength={60}
            disabled={saving}
            placeholder="mis. shopee"
            onChange={(e) => setCategory(e.target.value)}
            className="h-9 w-full rounded-sm border border-line bg-card px-3 text-[13px] text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none disabled:bg-soft"
          />
          <datalist id="lp-category-suggestions">
            {existingCategories.map((cat) => (
              <option key={cat} value={cat} />
            ))}
          </datalist>
        </div>
      </div>

      {/* Pilihan Metode LP */}
      <div>
        <FieldLabel htmlFor="lp-mode-switch">Metode Pembuatan LP</FieldLabel>
        <div id="lp-mode-switch" className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => setMode('image')}
            className={`rounded-lg border p-3 text-left transition-colors ${
              mode === 'image'
                ? 'border-primary bg-primary/5 ring-1 ring-primary'
                : 'border-line bg-card hover:border-ink-muted'
            }`}
          >
            <p className="text-[13px] font-bold text-ink">LP Gambar (Galeri R2)</p>
            <p className="mt-0.5 text-[12px] text-ink-soft">
              Pilih & urutkan gambar dari R2. HTML + link CDN gambar dirakit otomatis saat publish.
            </p>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setMode('html')}
            className={`rounded-lg border p-3 text-left transition-colors ${
              mode === 'html'
                ? 'border-primary bg-primary/5 ring-1 ring-primary'
                : 'border-line bg-card hover:border-ink-muted'
            }`}
          >
            <p className="text-[13px] font-bold text-ink">LP HTML Code</p>
            <p className="mt-0.5 text-[12px] text-ink-soft">
              Tempel langsung kode HTML lengkap LP Anda untuk dipublish ke Cloudflare Pages.
            </p>
          </button>
        </div>
      </div>

      {/* Konten sesuai Mode */}
      {mode === 'image' ? (
        <ImageLpBuilder
          title={title}
          pixelCode={pixelCode}
          mediaBaseUrl={mediaBaseUrl}
          value={imageConfig}
          disabled={saving}
          onChange={setImageConfig}
        />
      ) : (
        <HtmlLpEditor
          htmlContent={htmlContent}
          pixelCode={pixelCode}
          disabled={saving}
          onChange={setHtmlContent}
        />
      )}

      {/* Pilihan CTA Jadwal Batch (dinamis tanpa bongkar LP saat Sold Out / Hide) */}
      <div className="flex flex-col gap-2.5 rounded-lg border border-line bg-soft/40 p-3">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <Select
            id="lp-cta-batch"
            label="CTA Jadwal Batch (opsional — toggle Sold Out / Hide tanpa bongkar LP)"
            value={ctaBatchId}
            placeholder="Tidak pakai CTA Jadwal"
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
              Widget jadwal <strong className="font-mono text-ink">{selectedCta.batch_key}</strong> otomatis disisipkan saat publish.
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

      {/* Tracking Pixel — tersedia untuk SEMUA jenis LP */}
      <div className="rounded-lg border border-line bg-soft/40 p-3">
        <Textarea
          id="lp-pixel-code"
          label="Tracking Pixel / Head Script (Meta Pixel, TikTok Pixel, GTM — opsional, berlaku untuk semua jenis LP)"
          value={pixelCode}
          rows={4}
          disabled={saving}
          placeholder="<!-- Tempel kode Meta Pixel / TikTok Pixel / GTM di sini; otomatis disisipkan sebelum </head> -->"
          onChange={setPixelCode}
        />
      </div>

      {/* Tombol Aksi */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
        <Button variant="secondary" disabled={saving} onClick={onCancel}>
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
    </Card>
  )
}
