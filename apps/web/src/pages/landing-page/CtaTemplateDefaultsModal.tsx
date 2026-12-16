import { useEffect, useState } from 'react'
import {
  CTA_DEFAULT_ACCENT_COLOR,
  CTA_TEMPLATES,
  type CtaGlobalDefaults,
  type CtaTemplateKey,
  type CtaThemeMode,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'
import { saveCtaDefaults } from './api'
import { CtaLivePreview, type CtaPreviewSession } from './CtaLivePreview'

const SAMPLE_PREVIEW_SESSIONS: CtaPreviewSession[] = [
  {
    title: 'Seminar Jakarta',
    date_label: 'Sabtu, 20 Des 2026',
    time_label: '10:00 WIB',
    location: 'Hotel Aston Rasuna, Jakarta Selatan',
    badge_text: 'Sisa 6 Kursi',
    button_text: 'Daftar Sesi Jakarta',
    status: 'open',
  },
  {
    title: 'Webinar Nasional',
    date_label: 'Jumat, 19 Des 2026',
    time_label: '19:30 WIB',
    location: 'Live via Zoom',
    badge_text: null,
    button_text: 'Daftar Sekarang',
    status: 'sold_out',
  },
]

export function CtaTemplateDefaultsModal({
  open,
  currentDefaults,
  onClose,
  onSaved,
}: {
  open: boolean
  currentDefaults: CtaGlobalDefaults
  onClose: () => void
  onSaved: (defaults: CtaGlobalDefaults) => void
}) {
  const toast = useToast()
  const [selectedTemplate, setSelectedTemplate] = useState<CtaTemplateKey>(currentDefaults.template_key)
  const [selectedTheme, setSelectedTheme] = useState<CtaThemeMode>(currentDefaults.theme_mode)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setSelectedTemplate(currentDefaults.template_key)
    setSelectedTheme(currentDefaults.theme_mode)
  }, [open, currentDefaults.template_key, currentDefaults.theme_mode])

  async function handleSave() {
    if (saving) return
    setSaving(true)
    try {
      const res = await saveCtaDefaults({
        default_template_key: selectedTemplate,
        default_theme_mode: selectedTheme,
      })
      toast.show('Template & mode default CTA Section diperbarui.', 'success')
      onSaved(res.defaults)
      onClose()
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan default.', 'danger')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Pilih Template Default CTA Section"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={saving} onClick={onClose}>
            Tutup
          </Button>
          <Button variant="primary" size="sm" disabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Menyimpan…' : 'Jadikan Default'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-[12px] text-ink-soft">
          Pilih 1 template dan mode warna (Light / Dark) yang otomatis dipakai setiap kali membuat CTA Section baru.
          CTA Section yang sudah dibuat tetap bisa diganti templatenya masing-masing kapan saja.
        </p>

        {/* Pilih 1 dari 3 Template */}
        <div className="grid gap-2.5 sm:grid-cols-3">
          {CTA_TEMPLATES.map((tpl) => {
            const active = selectedTemplate === tpl.key
            const isCurrentDefault = currentDefaults.template_key === tpl.key
            return (
              <button
                key={tpl.key}
                type="button"
                onClick={() => setSelectedTemplate(tpl.key)}
                className={`flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors ${
                  active
                    ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                    : 'border-line bg-card hover:border-ink-muted'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[13px] font-bold text-ink">{tpl.name}</span>
                  {isCurrentDefault ? <Badge tone="primary">Default Saat Ini</Badge> : null}
                </div>
                <span className="text-[11px] font-semibold text-ink-soft">{tpl.tagline}</span>
                <span className="text-[11px] leading-snug text-ink-muted">{tpl.description}</span>
              </button>
            )
          })}
        </div>

        {/* Toggle Light / Dark Mode */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-soft/40 px-3 py-2">
          <div>
            <p className="text-[12px] font-bold text-ink">Mode Default (Light / Dark)</p>
            <p className="text-[11px] text-ink-soft">Setiap template mendukung tampilan Light Mode dan Dark Mode.</p>
          </div>
          <div className="inline-flex rounded-sm border border-line bg-card p-0.5 text-[12px]">
            <button
              type="button"
              onClick={() => setSelectedTheme('light')}
              className={`rounded-xs px-3 py-1 font-semibold transition-colors ${
                selectedTheme === 'light' ? 'bg-primary text-white' : 'text-ink-soft hover:text-ink'
              }`}
            >
              Light Mode
            </button>
            <button
              type="button"
              onClick={() => setSelectedTheme('dark')}
              className={`rounded-xs px-3 py-1 font-semibold transition-colors ${
                selectedTheme === 'dark' ? 'bg-primary text-white' : 'text-ink-soft hover:text-ink'
              }`}
            >
              Dark Mode
            </button>
          </div>
        </div>

        {/* Live Preview hasil template terpilih */}
        <CtaLivePreview
          heading="Pilih Jadwal Seminar yang Tersedia"
          subheading="Pastikan tanggal, jam, dan lokasi sesuai sebelum mendaftar."
          accentColor={CTA_DEFAULT_ACCENT_COLOR}
          templateKey={selectedTemplate}
          themeMode={selectedTheme}
          sessions={SAMPLE_PREVIEW_SESSIONS}
          defaultViewport="mobile"
        />
      </div>
    </Modal>
  )
}
