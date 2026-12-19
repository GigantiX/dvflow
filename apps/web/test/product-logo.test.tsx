// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ToastProvider } from '../src/ui/Toast'

const sessionState = {
  profile: {
    user_id: 'u1',
    username: 'pimpro1',
    display_name: 'Pimpro',
    role: 'pimpro' as string,
    has_all_product_access: false,
    allowed_product_codes: ['KULI'],
    permissions: ['config.produk'],
    avatar_emoji: null,
  },
}

const authorizedRequest = vi.fn()
const authorizedUpload = vi.fn()
const supabaseSelect = vi.fn()

vi.mock('../src/lib/useSession', () => ({
  useSession: () => ({ status: 'authenticated', profile: sessionState.profile }),
}))
vi.mock('../src/lib/session', () => ({
  authorizedRequest: (...args: unknown[]) => authorizedRequest(...args),
  authorizedUpload: (...args: unknown[]) => authorizedUpload(...args),
}))
vi.mock('../src/lib/supabase-rest', () => ({
  supabaseSelect: (...args: unknown[]) => supabaseSelect(...args),
}))

const { ConfigSection } = await import('../src/pages/config/ConfigSection')
const { PRODUCT_SPEC } = await import('../src/pages/config/specs')

const SAMPLE_ROW = {
  id: 'prod-1',
  name: 'Kuliner Masteri',
  code: 'KULI',
  active: true,
  status: 'Active',
  logo_url: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  supabaseSelect.mockResolvedValue([SAMPLE_ROW])
  authorizedRequest.mockResolvedValue({ resource: 'products', item: SAMPLE_ROW })
  authorizedUpload.mockResolvedValue({ resource: 'products', item: { ...SAMPLE_ROW, logo_url: 'https://cdn.divination.my.id/product-logos/prod-1/abc.png' } })
})

afterEach(cleanup)

describe('Upload logo produk di Konfigurasi Produk', () => {
  it('menampilkan input upload logo untuk pimpro/admin/manajer/owner/developer dan menyembunyikannya untuk advertiser/member', async () => {
    for (const role of ['pimpro', 'admin', 'manajer', 'owner', 'developer']) {
      sessionState.profile = { ...sessionState.profile, role, has_all_product_access: role !== 'pimpro' }
      const view = render(<ToastProvider><ConfigSection spec={PRODUCT_SPEC} /></ToastProvider>)
      await screen.findByText('Kuliner Masteri')
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
      expect(screen.getByText('Logo Produk (Opsional)')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Upload Logo' })).toBeTruthy()
      view.unmount()
    }

    for (const role of ['advertiser', 'member']) {
      sessionState.profile = { ...sessionState.profile, role, has_all_product_access: true }
      const view = render(<ToastProvider><ConfigSection spec={PRODUCT_SPEC} /></ToastProvider>)
      await screen.findByText('Kuliner Masteri')
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
      expect(screen.queryByText('Logo Produk (Opsional)')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Upload Logo' })).toBeNull()
      view.unmount()
    }
  })

  it('bisa menambah produk baru tanpa logo (opsional), lalu mengupload logo saat edit', async () => {
    sessionState.profile = { ...sessionState.profile, role: 'admin', has_all_product_access: true }
    authorizedRequest.mockResolvedValueOnce({ resource: 'products', item: { id: 'prod-new', name: 'Produk Baru', code: 'BARU', active: true } })

    render(<ToastProvider><ConfigSection spec={PRODUCT_SPEC} /></ToastProvider>)
    await screen.findByText('Kuliner Masteri')

    // Tambah produk baru tanpa pilih file logo -> tetap berhasil tanpa memanggil upload.
    fireEvent.click(screen.getByRole('button', { name: '+ Tambah' }))
    fireEvent.change(screen.getByLabelText('Nama'), { target: { value: 'Produk Baru' } })
    fireEvent.change(screen.getByLabelText('Kode'), { target: { value: 'BARU' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }))

    await waitFor(() =>
      expect(authorizedRequest).toHaveBeenCalledWith('/api/config/products', {
        method: 'POST',
        body: { name: 'Produk Baru', code: 'BARU' },
      }),
    )
    expect(authorizedUpload).not.toHaveBeenCalled()

    // Edit produk untuk mengupload logo menyusul.
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const fileInput = document.getElementById('config-products-logo-input') as HTMLInputElement
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' })
    fireEvent.change(fileInput, { target: { files: [file] } })
    await screen.findByText(/logo\.png/)
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }))

    await waitFor(() =>
      expect(authorizedUpload).toHaveBeenCalledWith('/api/config/products/prod-1/logo', expect.any(FormData)),
    )
  })
})
