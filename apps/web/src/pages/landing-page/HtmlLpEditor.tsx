import { useState } from 'react'
import { injectPixelIntoHtml } from '@dvflow/shared'
import { FieldLabel } from '../../ui/Field'

export function HtmlLpEditor({
  htmlContent,
  pixelCode,
  onChange,
  disabled = false,
}: {
  htmlContent: string
  pixelCode: string
  onChange: (nextHtml: string) => void
  disabled?: boolean
}) {
  const [view, setView] = useState<'code' | 'mobile' | 'desktop'>('code')
  const previewDoc = injectPixelIntoHtml(htmlContent, pixelCode)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabel htmlFor="lp-html-editor">Kode HTML Landing Page</FieldLabel>
        <div className="inline-flex rounded-sm border border-line bg-soft p-0.5 text-[12px]">
          <button
            type="button"
            onClick={() => setView('code')}
            className={`rounded-sm px-2.5 py-1 font-semibold ${view === 'code' ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'}`}
          >
            Kode HTML
          </button>
          <button
            type="button"
            onClick={() => setView('mobile')}
            className={`rounded-sm px-2.5 py-1 font-semibold ${view === 'mobile' ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'}`}
          >
            Preview HP
          </button>
          <button
            type="button"
            onClick={() => setView('desktop')}
            className={`rounded-sm px-2.5 py-1 font-semibold ${view === 'desktop' ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'}`}
          >
            Preview Desktop
          </button>
        </div>
      </div>

      {view === 'code' ? (
        <textarea
          id="lp-html-editor"
          value={htmlContent}
          disabled={disabled}
          rows={18}
          spellCheck={false}
          placeholder={'<!doctype html>\n<html lang="id">\n<head>\n  <meta charset="utf-8" />\n  <title>Judul LP</title>\n</head>\n<body>\n  <!-- Tempel kode HTML LP Anda di sini -->\n</body>\n</html>'}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-sm border border-line bg-card p-3 font-mono text-[12px] leading-relaxed text-ink focus:border-primary focus:outline-none disabled:bg-soft"
        />
      ) : (
        <div className="flex justify-center rounded-lg border border-line bg-soft p-4">
          <iframe
            title="Preview Landing Page HTML"
            sandbox=""
            srcDoc={previewDoc || '<p style="font-family:sans-serif;padding:24px;color:#64748b">Belum ada kode HTML.</p>'}
            className={`h-[560px] rounded border border-line bg-white ${view === 'mobile' ? 'w-[375px]' : 'w-full'}`}
          />
        </div>
      )}
    </div>
  )
}
