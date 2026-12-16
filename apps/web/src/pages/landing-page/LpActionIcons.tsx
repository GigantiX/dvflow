import type { LandingPageSummary } from '@dvflow/shared'

const ICON_BTN_BASE =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-transparent text-ink-soft transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-40'

function LinkIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  )
}

function EditIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
    </svg>
  )
}

function DuplicateIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

function PublishIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  )
}

function UnpublishIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  )
}

function ArchiveIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="21 8 21 21 3 21 3 8" />
      <rect x="1" y="3" width="22" height="5" />
      <line x1="10" y1="12" x2="14" y2="12" />
    </svg>
  )
}

function RestoreIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  )
}

/**
 * Tombol aksi berbasis simbol (ikon) untuk setiap baris tabel Landing Page.
 * Urutan aktif: Salin URL -> Edit -> Duplikat -> Publish/Unpublish -> Arsipkan -> Hapus.
 * Urutan arsip: Salin URL -> Pulihkan -> Duplikat -> Hapus.
 */
export function LpActionIcons({
  page,
  busy,
  onCopyUrl,
  onEdit,
  onDuplicate,
  onTogglePublish,
  onArchiveOrRestore,
  onDelete,
}: {
  page: LandingPageSummary
  busy: boolean
  onCopyUrl: () => void
  onEdit: () => void
  onDuplicate: () => void
  onTogglePublish: () => void
  onArchiveOrRestore: () => void
  onDelete: () => void
}) {
  const isArchived = page.status === 'archived'
  const isPublished = page.status === 'published'

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label="Salin URL"
        title="Salin URL"
        onClick={onCopyUrl}
        className={`${ICON_BTN_BASE} hover:border-primary/30 hover:bg-primary/10 hover:text-primary`}
      >
        <LinkIcon />
      </button>

      {isArchived ? (
        <>
          {page.can_edit ? (
            <button
              type="button"
              aria-label="Pulihkan"
              title="Pulihkan"
              disabled={busy}
              onClick={onArchiveOrRestore}
              className={`${ICON_BTN_BASE} hover:border-primary/30 hover:bg-primary/10 hover:text-primary`}
            >
              <RestoreIcon />
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Duplikat"
            title="Duplikat"
            disabled={busy}
            onClick={onDuplicate}
            className={`${ICON_BTN_BASE} hover:border-line hover:bg-soft hover:text-ink`}
          >
            <DuplicateIcon />
          </button>
          {page.can_edit ? (
            <button
              type="button"
              aria-label="Hapus"
              title="Hapus"
              disabled={busy}
              onClick={onDelete}
              className={`${ICON_BTN_BASE} hover:border-danger/30 hover:bg-danger/10 hover:text-danger`}
            >
              <TrashIcon />
            </button>
          ) : null}
        </>
      ) : (
        <>
          {page.can_edit ? (
            <button
              type="button"
              aria-label="Edit"
              title="Edit"
              disabled={busy}
              onClick={onEdit}
              className={`${ICON_BTN_BASE} hover:border-line hover:bg-soft hover:text-ink`}
            >
              <EditIcon />
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Duplikat"
            title="Duplikat"
            disabled={busy}
            onClick={onDuplicate}
            className={`${ICON_BTN_BASE} hover:border-line hover:bg-soft hover:text-ink`}
          >
            <DuplicateIcon />
          </button>
          {page.can_edit ? (
            <>
              <button
                type="button"
                aria-label={isPublished ? 'Unpublish' : 'Publish'}
                title={isPublished ? 'Unpublish' : 'Publish'}
                disabled={busy}
                onClick={onTogglePublish}
                className={`${ICON_BTN_BASE} ${
                  isPublished
                    ? 'hover:border-warning/40 hover:bg-warning/10 hover:text-warning'
                    : 'hover:border-success/40 hover:bg-success/10 hover:text-success'
                }`}
              >
                {isPublished ? <UnpublishIcon /> : <PublishIcon />}
              </button>
              <button
                type="button"
                aria-label="Arsipkan"
                title="Arsipkan"
                disabled={busy}
                onClick={onArchiveOrRestore}
                className={`${ICON_BTN_BASE} hover:border-line hover:bg-soft hover:text-ink`}
              >
                <ArchiveIcon />
              </button>
              <button
                type="button"
                aria-label="Hapus"
                title="Hapus"
                disabled={busy}
                onClick={onDelete}
                className={`${ICON_BTN_BASE} hover:border-danger/30 hover:bg-danger/10 hover:text-danger`}
              >
                <TrashIcon />
              </button>
            </>
          ) : null}
        </>
      )}
    </div>
  )
}
