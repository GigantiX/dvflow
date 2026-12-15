// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canAccessPath } from '../src/lib/roles'
import { LandingPageHub } from '../src/pages/landing-page/LandingPageHub'
import { ToastProvider } from '../src/ui/Toast'

const mockAuthorizedRequest = vi.fn()
const mockAuthorizedUpload = vi.fn()

vi.mock('../src/lib/session', () => ({
  authorizedRequest: (...args: unknown[]) => mockAuthorizedRequest(...args),
  authorizedUpload: (...args: unknown[]) => mockAuthorizedUpload(...args),
}))

afterEach(() => {
  cleanup()
  mockAuthorizedRequest.mockReset()
  mockAuthorizedUpload.mockReset()
})

describe('Landing Page UI & RBAC', () => {
  it('canAccessPath memeriksa izin operasional.landing_page', () => {
    expect(canAccessPath({ role: 'advertiser', permissions: ['operasional.landing_page'] }, '/landing-page')).toBe(true)
    expect(canAccessPath({ role: 'member', permissions: ['operasional.scan_qr'] }, '/landing-page')).toBe(false)
    expect(canAccessPath({ role: 'developer', permissions: [] }, '/landing-page')).toBe(true)
  })

  it('menampilkan daftar LP dengan format /<kode>/<slug>, kategori, tab Galeri R2, dan editor dengan slot Pixel', async () => {
    mockAuthorizedRequest.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/lp/pages')) {
        return {
          pages: [
            {
              id: 'lp-1',
              advertiser_code: '01',
              advertiser_name: 'Zul',
              slug: 'shopee-jakarta',
              public_url: 'https://lp.divination.my.id/01/shopee-jakarta',
              title: 'Kelas Shopee Jakarta',
              category: 'shopee',
              mode: 'image',
              status: 'published',
              has_pixel: true,
              image_count: 3,
              last_commit_sha: 'abc123',
              created_by: 'u-1',
              creator_name: 'Zul',
              updated_by: 'u-1',
              published_at: '2026-12-16T00:00:00Z',
              created_at: '2026-12-16T00:00:00Z',
              updated_at: '2026-12-16T00:00:00Z',
              can_edit: true,
            },
          ],
          categories: ['shopee'],
          advertisers: [
            { id: 'adv-1', code: '01', name: 'Zul', active: true },
            { id: 'adv-2', code: '02', name: 'Alfa', active: true },
          ],
          locked_advertiser_code: null,
          can_manage_all: true,
          public_base_url: 'https://lp.divination.my.id',
          media_base_url: 'https://media.divination.my.id',
        }
      }
      if (path.startsWith('/api/lp/media')) {
        return {
          items: [
            {
              id: 'm-1',
              r2_key: 'media/sample.webp',
              url: 'https://media.divination.my.id/media/sample.webp',
              sha256: 'a'.repeat(64),
              title: 'Banner Shopee',
              original_filename: 'banner.webp',
              content_type: 'image/webp',
              size_bytes: 120_000,
              width: 1080,
              height: 1920,
              uploaded_by: 'u-1',
              uploader_name: 'Zul',
              uploader_username: 'zul',
              usage_count: 1,
              created_at: '2026-12-16T00:00:00Z',
              can_delete: true,
            },
          ],
          total: 1,
          page: 1,
          page_size: 50,
          uploaders: [{ id: 'u-1', display_name: 'Zul', username: 'zul', count: 1 }],
          can_manage_all: true,
          media_base_url: 'https://media.divination.my.id',
        }
      }
      throw new Error(`Unexpected path: ${path}`)
    })

    render(
      <ToastProvider>
        <LandingPageHub />
      </ToastProvider>,
    )

    // Daftar LP tampil dengan URL /01/shopee-jakarta & kategori shopee
    expect(await screen.findByText('Kelas Shopee Jakarta')).toBeTruthy()
    expect(screen.getByText('/01/shopee-jakarta')).toBeTruthy()
    expect(screen.getAllByText('shopee').length).toBeGreaterThan(0)
    expect(screen.getByText('Pixel')).toBeTruthy()

    // Pindah ke tab Galeri Media R2 -> filter pengupload & tombol Upload tampil
    fireEvent.click(screen.getByRole('button', { name: 'Galeri Media R2' }))
    expect(await screen.findByText('Banner Shopee')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Upload Saya' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Semua Tim' })).toBeTruthy()

    // Kembali ke Daftar LP & buka Editor Baru
    fireEvent.click(screen.getByRole('button', { name: /Daftar Landing Page/i }))
    fireEvent.click(screen.getByRole('button', { name: '+ Buat Landing Page' }))
    await waitFor(() => {
      expect(screen.getByText('Buat Landing Page Baru')).toBeTruthy()
    })
    // Slot Tracking Pixel tersedia di Mode LP Gambar maupun Mode HTML Code
    expect(screen.getByLabelText(/Tracking Pixel/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /LP HTML Code/i }))
    expect(screen.getByLabelText(/Kode HTML Landing Page/i)).toBeTruthy()
    expect(screen.getByLabelText(/Tracking Pixel/i)).toBeTruthy()
  })
})
