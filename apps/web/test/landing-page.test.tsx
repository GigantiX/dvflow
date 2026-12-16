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

describe('Landing Page UI, CRUD lengkap, CTA Jadwal Batch & RBAC', () => {
  it('canAccessPath memeriksa izin operasional.landing_page', () => {
    expect(canAccessPath({ role: 'advertiser', permissions: ['operasional.landing_page'] }, '/landing-page')).toBe(true)
    expect(canAccessPath({ role: 'member', permissions: ['operasional.scan_qr'] }, '/landing-page')).toBe(false)
    expect(canAccessPath({ role: 'developer', permissions: [] }, '/landing-page')).toBe(true)
  })

  it('menampilkan CRUD LP (Create pilih Code/Gambar, Duplikat, Arsip, Hapus), CTA Jadwal (Quick Toggle HP), dan Galeri R2', async () => {
    mockAuthorizedRequest.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path.startsWith('/api/lp/pages') && !options?.method) {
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
              cta_batch_id: 'cta-1',
              cta_batch_key: 'shopee-b15',
              cta_batch_name: 'Batch 15 Shopee',
              cta_sticky_enabled: true,
              last_commit_sha: 'abc123',
              created_by: 'u-1',
              creator_name: 'Zul',
              updated_by: 'u-1',
              published_at: '2026-12-16T00:00:00Z',
              archived_at: null,
              created_at: '2026-12-16T00:00:00Z',
              updated_at: '2026-12-16T00:00:00Z',
              can_edit: true,
            },
          ],
          counts: { active: 1, archived: 0 },
          categories: ['shopee'],
          advertisers: [
            { id: 'adv-1', code: '01', name: 'Zul', active: true },
            { id: 'adv-2', code: '02', name: 'Alfa', active: true },
          ],
          cta_batches: [
            { id: 'cta-1', batch_key: 'shopee-b15', advertiser_code: '01', name: 'Batch 15 Shopee', status: 'active' },
          ],
          locked_advertiser_code: null,
          can_manage_all: true,
          public_base_url: 'https://lp.divination.my.id',
          media_base_url: 'https://media.divination.my.id',
        }
      }
      if (path.startsWith('/api/lp/cta-batches') && !options?.method) {
        return {
          batches: [
            {
              id: 'cta-1',
              batch_key: 'shopee-b15',
              advertiser_code: '01',
              advertiser_name: 'Zul',
              name: 'Batch 15 Shopee',
              heading: 'Pilih Jadwal',
              subheading: null,
              default_button_text: 'Daftar Sekarang',
              accent_color: '#2563eb',
              status: 'active',
              archived_at: null,
              embed_code: '<div data-dv-cta="shopee-b15"></div>',
              json_url: 'https://media.divination.my.id/cta/shopee-b15.json',
              open_count: 1,
              sold_out_count: 0,
              hidden_count: 0,
              total_sessions: 1,
              sessions: [
                {
                  id: 's-1',
                  batch_id: 'cta-1',
                  sort_order: 0,
                  title: 'Seminar Jakarta — Minggu, 20 Des 2026',
                  subtitle: '10:00 WIB • Hotel Aston',
                  price_label: 'Rp 149.000',
                  original_price_label: null,
                  badge_text: 'Sisa 5',
                  button_text: null,
                  checkout_url: 'https://orderonline.id/shopee-jkt',
                  status: 'open',
                  source_event_id: null,
                  created_at: '2026-12-16T00:00:00Z',
                  updated_at: '2026-12-16T00:00:00Z',
                },
              ],
              created_by: 'u-1',
              creator_name: 'Zul',
              updated_at: '2026-12-16T00:00:00Z',
              can_edit: true,
            },
          ],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul', active: true }],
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

    // Daftar LP tampil dengan URL /01/shopee-jakarta, kategori, CTA badge, & tombol CRUD (Edit, Duplikat, Arsipkan, Hapus)
    expect(await screen.findByText('Kelas Shopee Jakarta')).toBeTruthy()
    expect(screen.getByText('/01/shopee-jakarta')).toBeTruthy()
    expect(screen.getByText('CTA: shopee-b15')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Duplikat' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Arsipkan' })).toBeTruthy()

    // Tab CTA Jadwal (Batch) menampilkan kartu batch & tombol Quick Toggle Buka / Sold Out / Hide
    fireEvent.click(screen.getByRole('button', { name: 'CTA Jadwal (Batch)' }))
    expect(await screen.findByText('Batch 15 Shopee')).toBeTruthy()
    expect(screen.getByText('Seminar Jakarta — Minggu, 20 Des 2026')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sold Out' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hide' })).toBeTruthy()

    // Pindah ke tab Galeri Media R2
    fireEvent.click(screen.getByRole('button', { name: 'Galeri Media R2' }))
    expect(await screen.findByText('Banner Shopee')).toBeTruthy()

    // Kembali ke Daftar LP -> klik "+ Buat Landing Page" -> tampil Modal Pilih Metode (Gambar vs HTML Code)
    fireEvent.click(screen.getByRole('button', { name: /Daftar Landing Page/i }))
    fireEvent.click(screen.getByRole('button', { name: '+ Buat Landing Page' }))
    expect(await screen.findByText('Buat Landing Page — Pilih Metode')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /LP HTML Code/i }))

    await waitFor(() => {
      expect(screen.getByText('Buat Landing Page Baru')).toBeTruthy()
    })
    // Di dalam Editor LP tersedia Kode HTML, pilihan dropdown CTA Jadwal Batch, dan Tracking Pixel
    expect(screen.getByLabelText(/Kode HTML Landing Page/i)).toBeTruthy()
    expect(screen.getByLabelText(/CTA Jadwal Batch/i)).toBeTruthy()
    expect(screen.getByLabelText(/Tracking Pixel/i)).toBeTruthy()
  })
})
