import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { useNavigate, type NavigateOptions } from 'react-router-dom'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Overlay'

export type UnsavedGuardHandler = {
  isDirty: boolean
  onSave: () => Promise<boolean>
}

type UnsavedContextValue = {
  register: (id: string, handler: UnsavedGuardHandler) => void
  unregister: (id: string) => void
  requestLeave: (proceed: () => void) => void
}

const UnsavedChangesContext = createContext<UnsavedContextValue | null>(null)

export function UnsavedChangesModal({
  open,
  saving,
  onClose,
  onDiscard,
  onSave,
}: {
  open: boolean
  saving: boolean
  onClose: () => void
  onDiscard: () => void
  onSave: () => void
}) {
  return (
    <Modal
      open={open}
      title="Perubahan belum disimpan"
      onClose={() => {
        if (!saving) onClose()
      }}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onDiscard}>
            Buang
          </Button>
          <Button variant="primary" loading={saving} onClick={onSave}>
            Simpan
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-ink-soft">
        Ada perubahan Landing Page yang belum disimpan. Simpan perubahan sebelum keluar?
      </p>
    </Modal>
  )
}

/**
 * Provider global untuk menahan perpindahan menu / rute saat ada form editor yang
 * memiliki perubahan belum disimpan, dan menampilkan dialog Simpan / Buang.
 */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const guardsRef = useRef(new Map<string, UnsavedGuardHandler>())
  const pendingActionRef = useRef<(() => void) | null>(null)
  const [promptOpen, setPromptOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const register = useCallback((id: string, handler: UnsavedGuardHandler) => {
    guardsRef.current.set(id, handler)
  }, [])

  const unregister = useCallback((id: string) => {
    guardsRef.current.delete(id)
  }, [])

  const findDirtyGuard = useCallback((): UnsavedGuardHandler | null => {
    for (const guard of guardsRef.current.values()) {
      if (guard.isDirty) return guard
    }
    return null
  }, [])

  const requestLeave = useCallback(
    (proceed: () => void) => {
      const dirty = findDirtyGuard()
      if (!dirty) {
        proceed()
        return
      }
      pendingActionRef.current = proceed
      setPromptOpen(true)
    },
    [findDirtyGuard],
  )

  const handleClose = useCallback(() => {
    if (saving) return
    pendingActionRef.current = null
    setPromptOpen(false)
  }, [saving])

  const handleDiscard = useCallback(() => {
    if (saving) return
    const next = pendingActionRef.current
    pendingActionRef.current = null
    setPromptOpen(false)
    next?.()
  }, [saving])

  const handleSave = useCallback(async () => {
    if (saving) return
    const dirty = findDirtyGuard()
    const next = pendingActionRef.current
    if (!dirty) {
      pendingActionRef.current = null
      setPromptOpen(false)
      next?.()
      return
    }
    setSaving(true)
    try {
      const ok = await dirty.onSave()
      if (ok) {
        pendingActionRef.current = null
        setPromptOpen(false)
        next?.()
      } else {
        pendingActionRef.current = null
        setPromptOpen(false)
      }
    } finally {
      setSaving(false)
    }
  }, [findDirtyGuard, saving])

  const value = useMemo<UnsavedContextValue>(
    () => ({ register, unregister, requestLeave }),
    [register, unregister, requestLeave],
  )

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      <UnsavedChangesModal
        open={promptOpen}
        saving={saving}
        onClose={handleClose}
        onDiscard={handleDiscard}
        onSave={() => void handleSave()}
      />
    </UnsavedChangesContext.Provider>
  )
}

/**
 * Mendaftarkan status dirty editor saat ini ke provider global (bila ada) sekaligus
 * menyediakan fallback modal lokal jika komponen dirender terisolasi tanpa `AppShell`.
 */
export function useUnsavedChangesGuard(
  id: string,
  handler: UnsavedGuardHandler,
): {
  confirmLeave: (proceed: () => void) => void
  localModalOpen: boolean
  localSaving: boolean
  closeLocalModal: () => void
  discardLocalModal: () => void
  saveLocalModal: () => void
} {
  const ctx = useContext(UnsavedChangesContext)
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  const pendingLocalRef = useRef<(() => void) | null>(null)
  const [localModalOpen, setLocalModalOpen] = useState(false)
  const [localSaving, setLocalSaving] = useState(false)

  useEffect(() => {
    if (!ctx) return
    ctx.register(id, {
      get isDirty() {
        return handlerRef.current.isDirty
      },
      onSave: () => handlerRef.current.onSave(),
    })
  }, [ctx, id, handler.isDirty])

  useEffect(() => {
    if (!ctx) return
    return () => ctx.unregister(id)
  }, [ctx, id])

  useEffect(() => {
    if (!handler.isDirty) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [handler.isDirty])

  const confirmLeave = useCallback(
    (proceed: () => void) => {
      if (ctx) {
        ctx.requestLeave(proceed)
        return
      }
      if (!handlerRef.current.isDirty) {
        proceed()
        return
      }
      pendingLocalRef.current = proceed
      setLocalModalOpen(true)
    },
    [ctx],
  )

  const closeLocalModal = useCallback(() => {
    if (localSaving) return
    pendingLocalRef.current = null
    setLocalModalOpen(false)
  }, [localSaving])

  const discardLocalModal = useCallback(() => {
    if (localSaving) return
    const next = pendingLocalRef.current
    pendingLocalRef.current = null
    setLocalModalOpen(false)
    next?.()
  }, [localSaving])

  const saveLocalModal = useCallback(async () => {
    if (localSaving) return
    const next = pendingLocalRef.current
    setLocalSaving(true)
    try {
      const ok = await handlerRef.current.onSave()
      pendingLocalRef.current = null
      setLocalModalOpen(false)
      if (ok) next?.()
    } finally {
      setLocalSaving(false)
    }
  }, [localSaving])

  return {
    confirmLeave,
    localModalOpen,
    localSaving,
    closeLocalModal,
    discardLocalModal,
    saveLocalModal: () => void saveLocalModal(),
  }
}

export function useGuardedNavigate() {
  const ctx = useContext(UnsavedChangesContext)
  const navigate = useNavigate()

  const guardedNavigate = useCallback(
    (to: string, options?: NavigateOptions) => {
      const go = () => navigate(to, options)
      if (ctx) ctx.requestLeave(go)
      else go()
    },
    [ctx, navigate],
  )

  const guardAction = useCallback(
    (proceed: () => void) => {
      if (ctx) ctx.requestLeave(proceed)
      else proceed()
    },
    [ctx],
  )

  const handleLinkClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, to: string, afterNavigate?: () => void) => {
      if (!ctx) {
        afterNavigate?.()
        return
      }
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return
      }
      event.preventDefault()
      ctx.requestLeave(() => {
        afterNavigate?.()
        navigate(to)
      })
    },
    [ctx, navigate],
  )

  return { guardedNavigate, guardAction, handleLinkClick }
}
