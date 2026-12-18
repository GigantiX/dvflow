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
  const [previewMode, setPreviewMode] = useState<'mobile' | 'desktop'>('mobile')
  const previewDoc = injectPixelIntoHtml(htmlContent, pixelCode)

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      {/* Kiri: Editor Kode HTML */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FieldLabel htmlFor="lp-html-editor">Kode HTML Landing Page</FieldLabel>
          <span className="text-[11px] text-ink-soft">Pratinjau langsung tampil di sebelah kanan</span>
        </div>
        <textarea
          id="lp-html-editor"
          value={htmlContent}
          disabled={disabled}
          rows={20}
          spellCheck={false}
          placeholder={'<!doctype html>\n<html lang="id">\n<head>\n  <meta charset="utf-8" />\n  <title>Judul LP</title>\n</head>\n<body>\n  <!-- Tempel kode HTML LP Anda di sini -->\n</body>\n</html>'}
          onChange={(e) => onChange(e.target.value)}
          className="h-[540px] w-full resize-y rounded-sm border border-line bg-card p-3 font-mono text-[12px] leading-relaxed text-ink focus:border-primary focus:outline-none disabled:bg-soft"
        />
      </div>

      {/* Kanan: Live Preview */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-ink-soft">Pratinjau Hasil</span>
          <div className="inline-flex rounded-sm border border-line bg-soft p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setPreviewMode('mobile')}
              className={`rounded-sm px-2 py-1 font-semibold ${previewMode === 'mobile' ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'}`}
            >
              Preview HP
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode('desktop')}
              className={`rounded-sm px-2 py-1 font-semibold ${previewMode === 'desktop' ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'}`}
            >
              Preview Desktop
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-line bg-soft p-2">
          <iframe
            title="Preview Landing Page HTML"
            sandbox=""
            srcDoc={previewDoc || '<p style="font-family:sans-serif;padding:24px;color:#64748b">Belum ada kode HTML.</p>'}
            className={`h-[524px] rounded border border-line bg-white ${previewMode === 'mobile' ? 'w-full' : 'w-[1024px]'}`}
          />
        </div>
      </div>
    </div>
  )
}
