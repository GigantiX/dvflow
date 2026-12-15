import { Modal } from '../../ui/Overlay'
import type { LpMediaItem } from './api'
import { MediaLibraryPanel } from './MediaLibraryPanel'

export function MediaPickerModal({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  onConfirm: (selected: LpMediaItem[]) => void
}) {
  return (
    <Modal open={open} title="Pilih Gambar dari Galeri R2" onClose={onClose} size="lg">
      <MediaLibraryPanel
        mode="pick"
        onPickCancel={onClose}
        onPickConfirm={(items) => {
          onConfirm(items)
          onClose()
        }}
      />
    </Modal>
  )
}
