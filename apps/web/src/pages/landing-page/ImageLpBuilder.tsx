import { useState, type DragEvent } from 'react'
import {
  LP_DEFAULT_BG_COLOR,
  LP_DEFAULT_MAX_WIDTH,
  buildLpMediaUrl,
  renderImageLandingPageHtml,
  type LpImageConfig,
  type LpImageItem,
} from '@dvflow/shared'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { FieldLabel, TextInput } from '../../ui/Field'
import { formatMediaType, type LpMediaItem } from './api'
import { MediaPickerModal } from './MediaPickerModal'

export function ImageLpBuilder({
  title,
  pixelCode,
  mediaBaseUrl,
  value,
  onChange,
  disabled = false,
}: {
  title: string
  pixelCode: string
  mediaBaseUrl: string
  value: LpImageConfig
  onChange: (next: LpImageConfig) => void
  disabled?: boolean
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [previewTab, setPreviewTab] = useState<'mobile' | 'html'>('mobile')
  const [dragIndex, setDragIndex] = useState<number | null>(null)

  const items = value.items
  const maxWidth = value.max_width ?? LP_DEFAULT_MAX_WIDTH
  const bgColor = value.bg_color ?? LP_DEFAULT_BG_COLOR

  function appendPicked(picked: LpMediaItem[]) {
    const nextItems: LpImageItem[] = [
      ...items,
      ...picked.map((asset) => ({
        media_id: asset.id,
        r2_key: asset.r2_key,
        alt: asset.title,
      })),
    ]
    onChange({ ...value, items: nextItems })
  }

  function moveItem(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return
    const next = [...items]
    const [moved] = next.splice(from, 1)
    if (!moved) return
    next.splice(to, 0, moved)
    onChange({ ...value, items: next })
  }

  function removeItem(index: number) {
    onChange({ ...value, items: items.filter((_, i) => i !== index) })
  }

  function updateAlt(index: number, alt: string) {
    const next = items.map((item, i) => (i === index ? { ...item, alt } : item))
    onChange({ ...value, items: next })
  }

  function handleDrop(targetIndex: number, event: DragEvent<HTMLLIElement>) {
    event.preventDefault()
    if (dragIndex !== null) moveItem(dragIndex, targetIndex)
    setDragIndex(null)
  }

  const generatedHtml = renderImageLandingPageHtml(
    {
      title: title || 'Landing Page',
      imageConfig: value,
      pixelCode,
    },
    mediaBaseUrl,
  )

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      {/* Kiri: Susunan Urutan Gambar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[13px] font-semibold text-ink">
              Urutan Gambar LP ({items.length})
            </p>
            <p className="text-[12px] text-ink-soft">
              Pilih gambar dari Galeri R2 lalu urutkan. HTML dengan link CDN R2 disusun otomatis di balik layar.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={disabled}
            onClick={() => setPickerOpen(true)}
          >
            + Pilih Gambar dari R2
          </Button>
        </div>

        {items.length === 0 ? (
          <Card className="border-dashed text-center">
            <p className="text-[13px] font-medium text-ink">Belum ada gambar dipilih</p>
            <p className="mt-1 text-[12px] text-ink-soft">
              Klik tombol <strong>Pilih Gambar dari R2</strong> untuk memilih gambar dari galeri Anda atau tim, atau upload gambar baru.
            </p>
          </Card>
        ) : (
          <ol className="flex flex-col gap-2">
            {items.map((item, index) => {
              const imgUrl = buildLpMediaUrl(mediaBaseUrl, item.r2_key)
              return (
                <li
                  key={`${item.media_id}-${index}`}
                  draggable={!disabled}
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleDrop(index, e)}
                  className="flex items-center gap-3 rounded-lg border border-line bg-card p-2.5"
                >
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-soft text-[12px] font-bold text-ink">
                    {index + 1}
                  </span>
                  <img
                    src={imgUrl}
                    alt={item.alt ?? `Gambar ${index + 1}`}
                    className="h-14 w-14 shrink-0 rounded border border-line bg-soft object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <TextInput
                      id={`lp-img-alt-${index}`}
                      ariaLabel={`Keterangan gambar ${index + 1}`}
                      value={item.alt ?? ''}
                      placeholder="Keterangan / alt gambar (opsional)"
                      disabled={disabled}
                      onChange={(nextAlt) => updateAlt(index, nextAlt)}
                    />
                    <div className="mt-1 flex items-center gap-1.5">
                      <span className="shrink-0 rounded bg-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-soft">
                        {formatMediaType(undefined, item.r2_key)}
                      </span>
                      <p className="truncate font-mono text-[10px] text-ink-muted" title={imgUrl}>
                        {imgUrl}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={disabled || index === 0}
                      onClick={() => moveItem(index, index - 1)}
                      aria-label={`Pindah gambar ${index + 1} ke atas`}
                    >
                      ↑
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={disabled || index === items.length - 1}
                      onClick={() => moveItem(index, index + 1)}
                      aria-label={`Pindah gambar ${index + 1} ke bawah`}
                    >
                      ↓
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() => removeItem(index)}
                      aria-label={`Hapus gambar ${index + 1}`}
                    >
                      ×
                    </Button>
                  </div>
                </li>
              )
            })}
          </ol>
        )}

        {/* Pengaturan tampilan ringan */}
        <div className="grid gap-3 rounded-lg border border-line bg-soft/40 p-3 sm:grid-cols-3">
          <TextInput
            id="lp-img-max-width"
            label="Lebar Maksimal (px)"
            type="number"
            value={String(maxWidth)}
            disabled={disabled}
            onChange={(raw) => {
              const parsed = Number.parseInt(raw, 10)
              onChange({ ...value, max_width: Number.isFinite(parsed) ? parsed : LP_DEFAULT_MAX_WIDTH })
            }}
          />
          <div>
            <FieldLabel htmlFor="lp-img-bg-color">Warna Latar</FieldLabel>
            <div className="flex items-center gap-2">
              <input
                id="lp-img-bg-color"
                type="color"
                value={/^#[0-9a-f]{6}$/i.test(bgColor) ? bgColor : '#ffffff'}
                disabled={disabled}
                onChange={(e) => onChange({ ...value, bg_color: e.target.value })}
                className="h-9 w-11 cursor-pointer rounded-sm border border-line bg-card p-1"
              />
              <TextInput
                id="lp-img-bg-color-hex"
                ariaLabel="Kode warna hex"
                value={bgColor}
                disabled={disabled}
                onChange={(next) => onChange({ ...value, bg_color: next })}
              />
            </div>
          </div>
          <TextInput
            id="lp-img-meta-desc"
            label="Deskripsi SEO (opsional)"
            value={value.meta_description ?? ''}
            placeholder="Ringkasan singkat LP"
            disabled={disabled}
            onChange={(next) => onChange({ ...value, meta_description: next })}
          />
        </div>
      </div>

      {/* Kanan: Live Preview Mobile / HTML Rakitan */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-ink-soft">Pratinjau Hasil</span>
          <div className="inline-flex rounded-sm border border-line bg-soft p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setPreviewTab('mobile')}
              className={`rounded-sm px-2 py-1 font-semibold ${previewTab === 'mobile' ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'}`}
            >
              Preview HP
            </button>
            <button
              type="button"
              onClick={() => setPreviewTab('html')}
              className={`rounded-sm px-2 py-1 font-semibold ${previewTab === 'html' ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'}`}
            >
              HTML Rakitan
            </button>
          </div>
        </div>

        {previewTab === 'mobile' ? (
          <div
            className="h-[540px] overflow-y-auto rounded-lg border border-line p-2"
            style={{ background: bgColor }}
          >
            {items.length === 0 ? (
              <div className="grid h-full place-items-center text-center text-[12px] text-ink-muted">
                Urutan gambar LP akan tampil di sini secara langsung.
              </div>
            ) : (
              <div className="mx-auto w-full leading-none">
                {items.map((item, idx) => (
                  <img
                    key={`${item.media_id}-pv-${idx}`}
                    src={buildLpMediaUrl(mediaBaseUrl, item.r2_key)}
                    alt={item.alt ?? ''}
                    className="block w-full"
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <pre className="h-[540px] overflow-auto rounded-lg border border-line bg-soft p-3 font-mono text-[11px] leading-relaxed text-ink">
            {generatedHtml}
          </pre>
        )}
      </div>

      <MediaPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onConfirm={appendPicked}
      />
    </div>
  )
}
