import { useEffect, useState } from 'react'
import {
  CTA_TEMPLATES,
  type CtaBatchSummary,
  type CtaTemplateKey,
  type CtaThemeMode,
} from '@dvflow/shared'
import { ApiError } from '../../lib/api'
import { Button } from '../../ui/Button'
import { Modal } from '../../ui/Overlay'
import { useToast } from '../../ui/Toast'
import { updateCtaBatchAppearance } from './api'
import { CtaLivePreview } from './CtaLivePreview'

export function CtaBatchPreviewModal({
  batch,
  onClose,
  onUpdated,
}: {
  batch: CtaBatchSummary | null
  onClose: () => void
  onUpdated: (batch: CtaBatchSummary) => void
}) {
  const toast = useToast()
  const [templateKey, setTemplateKey] = useState<CtaTemplateKey>('card-clean')
  const [themeMode, setThemeMode] = useState<CtaThemeMode>('light')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!batch) return
    setTemplateKey(batch.template_key)
    setThemeMode(batch.theme_mode)
  }, [batch])

  if (!batch) return null

  const hasChanges = templateKey !== batch.template_key || themeMode !== batch.theme_mode

  async function applyAppearance() {
    if (!batch || saving || !hasChanges) return
    setSaving(true)
    try {
      const res = await updateCtaBatchAppearance(batch.id, {
        template_key: templateKey,
        theme_mode: themeMode,
      })
      toast.show(
        res.synced_to_r2
          ? 'Tampilan CTA Section diperbarui & langsung sinkron ke LP.'
          : 'Tampilan CTA Section disimpan.',
        'success',
      )
      onUpdated(res.batch)
      onClose()
    } catch (err: unknown) {
      toast.show(err instanceof ApiError ? err.message : 'Gagal memperbarui tampilan CTA Section.', 'danger')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={true}
      title={`Pratinjau: ${batch.name}`}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={saving} onClick={onClose}>
            Tutup
          </Button>
          {batch.can_edit && hasChanges ? (
            <Button variant="primary" size="sm" disabled={saving} onClick={() => void applyAppearance()}>
              {saving ? 'Menyimpan…' : 'Terapkan ke CTA Section Ini'}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {batch.can_edit ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-soft/40 p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {CTA_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.key}
                  type="button"
                  onClick={() => setTemplateKey(tpl.key)}
                  className={`rounded-sm border px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                    templateKey === tpl.key
                      ? 'border-primary bg-primary text-white'
                      : 'border-line bg-card text-ink-soft hover:text-ink'
                  }`}
                >
                  {tpl.name}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-sm border border-line bg-card p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() => setThemeMode('light')}
                className={`rounded-xs px-2.5 py-1 font-semibold ${
                  themeMode === 'light' ? 'bg-primary text-white' : 'text-ink-soft hover:text-ink'
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => setThemeMode('dark')}
                className={`rounded-xs px-2.5 py-1 font-semibold ${
                  themeMode === 'dark' ? 'bg-primary text-white' : 'text-ink-soft hover:text-ink'
                }`}
              >
                Dark
              </button>
            </div>
          </div>
        ) : null}

        <CtaLivePreview
          heading={batch.heading}
          subheading={batch.subheading}
          defaultButtonText={batch.default_button_text}
          accentColor={batch.accent_color}
          templateKey={templateKey}
          themeMode={themeMode}
          sessions={batch.sessions.map((s) => ({
            title: s.title,
            date_label: s.event_date_label,
            time_label: s.event_time_label,
            location: s.event_location,
            subtitle: s.subtitle,
            badge_text: s.badge_text,
            button_text: s.button_text,
            status: s.status,
          }))}
          defaultViewport="mobile"
        />
      </div>
    </Modal>
  )
}
