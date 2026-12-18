// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildCtaEmbedScriptSource } from '@dvflow/shared'
import { canAccessPath } from '../src/lib/roles'
import { UnsavedChangesProvider, useGuardedNavigate } from '../src/lib/unsaved-guard'
import { ProductScopeContext, type ProductScope } from '../src/layout/ProductScope'
import { CtaJadwalPage } from '../src/pages/landing-page/CtaJadwalPage'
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

describe('Landing Page UI, CRUD lengkap, menu CTA Jadwal & RBAC', () => {
  it('canAccessPath memeriksa izin operasional.landing_page untuk /landing-page dan /cta-jadwal', () => {
    expect(canAccessPath({ role: 'advertiser', permissions: ['operasional.landing_page'] }, '/landing-page')).toBe(true)
    expect(canAccessPath({ role: 'advertiser', permissions: ['operasional.landing_page'] }, '/cta-jadwal')).toBe(true)
    expect(canAccessPath({ role: 'member', permissions: ['operasional.scan_qr'] }, '/cta-jadwal')).toBe(false)
    expect(canAccessPath({ role: 'developer', permissions: [] }, '/cta-jadwal')).toBe(true)
  })

  it('menampilkan CRUD LP lengkap (Create pilih Code/Gambar, Duplikat, Arsip, Hapus) dan Galeri R2', async () => {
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
          media_base_url: 'https://cdn.divination.my.id',
        }
      }
      if (path.startsWith('/api/lp/media')) {
        return {
          items: [
            {
              id: 'm-1',
              r2_key: 'media/sample.webp',
              url: 'https://cdn.divination.my.id/media/sample.webp',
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
          media_base_url: 'https://cdn.divination.my.id',
        }
      }
      throw new Error(`Unexpected path: ${path}`)
    })

    render(
      <MemoryRouter>
        <ToastProvider>
          <LandingPageHub />
        </ToastProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Kelas Shopee Jakarta')).toBeTruthy()
    const table = screen.getByRole('table')
    expect(within(table).queryByText('/01/shopee-jakarta')).toBeNull()
    expect(within(table).getByText('CTA: shopee-b15')).toBeTruthy()
    // Kolom Pembuat hanya nama pengiklan tanpa kode dan tidak double
    expect(within(table).queryByText(/01\s*—\s*Zul/)).toBeNull()
    expect(within(table).getAllByText('Zul')).toHaveLength(1)
    // Tidak ada kolom/filter Kategori di daftar LP
    expect(screen.queryByLabelText('Filter kategori')).toBeNull()
    expect(within(table).queryByText('Kategori')).toBeNull()
    // Kolom Aksi memakai tombol ikon tanpa teks dengan urutan yang benar
    const actionButtons = [
      screen.getByRole('button', { name: 'Salin URL' }),
      screen.getByRole('button', { name: 'Edit' }),
      screen.getByRole('button', { name: 'Duplikat' }),
      screen.getByRole('button', { name: 'Unpublish' }),
      screen.getByRole('button', { name: 'Arsipkan' }),
      screen.getByRole('button', { name: 'Hapus' }),
    ]
    for (const btn of actionButtons) {
      expect(btn.textContent?.trim()).toBe('')
    }
    const actionContainer = actionButtons[0]!.parentElement!
    expect(Array.from(actionContainer.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Salin URL',
      'Edit',
      'Duplikat',
      'Unpublish',
      'Arsipkan',
      'Hapus',
    ])

    // Pindah ke tab Galeri Media R2
    fireEvent.click(screen.getByRole('button', { name: 'Galeri Media R2' }))
    expect(await screen.findByText('Banner Shopee')).toBeTruthy()
    expect(screen.getByText('WEBP')).toBeTruthy()
    expect((screen.getByLabelText('Lebar maksimal gambar') as HTMLSelectElement).value).toBe('700')
    expect((screen.getByLabelText('Target ukuran file gambar') as HTMLSelectElement).value).toBe('80')

    // Kembali ke Daftar LP -> klik "+ Buat Landing Page" -> Dialog 2 pilihan (LP Gambar & LP HTML)
    fireEvent.click(screen.getByRole('button', { name: /Daftar Landing Page/i }))
    fireEvent.click(screen.getByRole('button', { name: '+ Buat Landing Page' }))
    expect(await screen.findByRole('dialog', { name: 'Buat Landing Page' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /LP Gambar/i })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /LP HTML/i }))

    await waitFor(() => {
      expect(screen.getByText('Buat LP HTML')).toBeTruthy()
    })
    expect(screen.queryByText('Metode Pembuatan LP')).toBeNull()
    expect(screen.queryByLabelText(/Kategori/i)).toBeNull()
    expect(screen.getByLabelText(/Kode HTML Landing Page/i)).toBeTruthy()

    // Saklar CTA Section default OFF -> dropdown tersembunyi; klik ON -> dropdown muncul
    const ctaSwitch = screen.getByRole('switch', { name: /Gunakan CTA Section dari Sistem/i })
    expect(ctaSwitch.getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByLabelText('Pilih CTA Section')).toBeNull()
    fireEvent.click(ctaSwitch)
    expect(screen.getByLabelText('Pilih CTA Section')).toBeTruthy()

    // Meta Pixel cukup input ID + 2 grup event terpisah (Page & Button CTA), masing-masing 5 opsi
    expect(screen.getByLabelText(/Meta Pixel ID/i)).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Event Pixel di Halaman' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Event Pixel di Tombol CTA' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'PageView' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Initiate Checkout' })).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Purchase' })).toHaveLength(2)
  }, 15_000)

  it('halaman khusus CTA Section menjalankan alur + Section CTA Otomatis (auto cek kalender) & + Section CTA Manual', async () => {
    mockAuthorizedRequest.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/lp/cta-batches/calendar-events')) {
        return {
          advertiser_code: '01',
          assigned_product_codes: ['SHPE'],
          matched_events: [
            {
              id: 'ev-1',
              product_code: 'SHPE',
              product_name: 'Kelas Shopee',
              category: 'Seminar',
              event_date: '2026-12-20',
              start_time: '10:00',
              location: 'Hotel Aston',
              city: 'Jakarta',
              suggested_title: 'Seminar Jakarta',
              suggested_date_label: 'Minggu, 20 Des 2026',
              suggested_time_label: '10:00 WIB',
              suggested_location: 'Hotel Aston, Jakarta',
              suggested_subtitle: 'Minggu, 20 Des 2026 • 10:00 WIB • Hotel Aston, Jakarta',
            },
          ],
          other_events: [],
        }
      }
      if (path.startsWith('/api/lp/cta-batches')) {
        return {
          defaults: { template_key: 'card-clean', theme_mode: 'light' },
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
              accent_color: '#16a34a',
              template_key: 'card-clean',
              theme_mode: 'light',
              status: 'active',
              archived_at: null,
              embed_code: '<div data-dv-cta="shopee-b15"></div>',
              json_url: 'https://cdn.divination.my.id/cta/shopee-b15.json',
              open_count: 1,
              sold_out_count: 0,
              hidden_count: 0,
              total_sessions: 1,
              sessions: [
                {
                  id: 's-1',
                  batch_id: 'cta-1',
                  sort_order: 0,
                  title: 'Sesi 1 Jakarta',
                  event_date_label: 'Sabtu, 20 Des 2026',
                  event_time_label: '10:00 WIB',
                  event_location: 'Hotel Aston, Jakarta',
                  subtitle: 'Sabtu, 20 Des 2026 • 10:00 WIB • Hotel Aston, Jakarta',
                  price_label: null,
                  original_price_label: null,
                  badge_text: 'Sisa 6 Kursi',
                  button_text: null,
                  checkout_url: 'https://orderonline.id/s1',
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
          media_base_url: 'https://cdn.divination.my.id',
        }
      }
      throw new Error(`Unexpected path: ${path}`)
    })

    render(
      <MemoryRouter>
        <ToastProvider>
          <CtaJadwalPage />
        </ToastProvider>
      </MemoryRouter>,
    )

    // Daftar CTA Section, Template Default, Pratinjau, Quick Switcher Template, Quick Badge & Quick Toggle tampil
    expect(await screen.findByText('Batch 15 Shopee')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Template Default: Modern Pass/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pratinjau' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ticket Pass' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Milestone' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Badge: Sisa 6 Kursi/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sold Out' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '+ Section CTA Manual' })).toBeTruthy()

    // Klik "+ Section CTA Otomatis" -> langsung cek Kalender Event & tampilkan jadwal mendatang
    fireEvent.click(screen.getByRole('button', { name: '+ Section CTA Otomatis' }))
    expect(await screen.findByText('Seminar Jakarta')).toBeTruthy()

    // Sebelum pilih jadwal, tombol lanjut belum aktif; setelah centang jadwal & isi nama -> masuk editor dengan jadwal terpilih & Live Preview
    fireEvent.change(screen.getByLabelText('Nama CTA Section (Grup)'), { target: { value: 'Grup Shopee Des' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Lanjut Susun 1 Jadwal/i }))

    await waitFor(() => {
      expect(screen.getByText('Susun CTA Section: Grup Shopee Des')).toBeTruthy()
    })
    expect(screen.getByDisplayValue('Seminar Jakarta')).toBeTruthy()
    expect(screen.getByDisplayValue('Minggu, 20 Des 2026')).toBeTruthy()
    expect(screen.getByDisplayValue('10:00 WIB')).toBeTruthy()
    expect(screen.getByDisplayValue('Hotel Aston, Jakarta')).toBeTruthy()
    expect(screen.getByTestId('cta-live-preview-host')).toBeTruthy()

    // Label disederhanakan menjadi "Link Checkout" + checklist Link OrderOnline
    const checkoutInput = screen.getByLabelText('Link Checkout') as HTMLInputElement
    const ooCheckbox = screen.getByLabelText(/Link OrderOnline/i) as HTMLInputElement
    expect(ooCheckbox.checked).toBe(false)
    fireEvent.change(checkoutInput, { target: { value: 'https://divination.orderonline.id/kelas-shopee' } })
    expect(ooCheckbox.checked).toBe(true)
    // User tetap bebas meng-uncheck atau mencentang manual untuk custom domain
    fireEvent.click(ooCheckbox)
    expect(ooCheckbox.checked).toBe(false)
  })

  it('tetap mengizinkan hapus gambar yang dipakai banyak LP dengan daftar LP scrollable maks 7 baris', async () => {
    const usedBy = Array.from({ length: 9 }, (_, i) => ({
      id: `lp-${i + 1}`,
      title: `Promo Kelas ${i + 1}`,
      advertiser_code: '01',
      slug: `promo-kelas-${i + 1}`,
      status: i % 3 === 0 ? 'published' : i % 3 === 1 ? 'draft' : 'archived',
    }))
    let deleteCalled = false

    mockAuthorizedRequest.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path.startsWith('/api/lp/pages')) {
        return {
          pages: [],
          counts: { active: 0, archived: 0 },
          categories: [],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul', active: true }],
          cta_batches: [],
          locked_advertiser_code: null,
          can_manage_all: true,
          public_base_url: 'https://lp.divination.my.id',
          media_base_url: 'https://cdn.divination.my.id',
        }
      }
      if (path === '/api/lp/media/m-used' && opts?.method === 'DELETE') {
        deleteCalled = true
        return { deleted: true, id: 'm-used', affected_lp_count: 9 }
      }
      if (path.startsWith('/api/lp/media')) {
        return {
          items: deleteCalled
            ? []
            : [
                {
                  id: 'm-used',
                  r2_key: 'media/used.webp',
                  url: 'https://cdn.divination.my.id/media/used.webp',
                  sha256: 'b'.repeat(64),
                  title: 'Banner Promo Utama',
                  original_filename: 'promo.webp',
                  content_type: 'image/webp',
                  size_bytes: 95_000,
                  width: 1080,
                  height: 1080,
                  uploaded_by: 'u-1',
                  uploader_name: 'Zul',
                  uploader_username: 'zul',
                  usage_count: 9,
                  used_by: usedBy,
                  created_at: '2026-12-16T00:00:00Z',
                  can_delete: true,
                },
              ],
          total: deleteCalled ? 0 : 1,
          page: 1,
          page_size: 40,
          uploaders: [{ id: 'u-1', display_name: 'Zul', username: 'zul', count: 1 }],
          can_manage_all: true,
          media_base_url: 'https://cdn.divination.my.id',
        }
      }
      throw new Error(`Unexpected path: ${path}`)
    })

    render(
      <MemoryRouter>
        <ToastProvider>
          <LandingPageHub />
        </ToastProvider>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Galeri Media R2' }))
    expect(await screen.findByText('Banner Promo Utama')).toBeTruthy()

    const delBtn = screen.getByRole('button', { name: 'Hapus' })
    expect((delBtn as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(delBtn)
    expect(await screen.findByText(/Sedang dipakai di 9 Landing Page/i)).toBeTruthy()
    const listEl = screen.getByTestId('lp-media-delete-usage-list')
    expect(listEl.className).toContain('max-h-[252px]')
    expect(listEl.className).toContain('overflow-y-auto')
    expect(listEl.querySelectorAll('li')).toHaveLength(9)
    expect(screen.getByText('Promo Kelas 1')).toBeTruthy()
    expect(screen.getByText('/01/promo-kelas-9')).toBeTruthy()
    expect(screen.getByText(/Menampilkan maks\. 7 baris/i)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Tetap Hapus Permanen' }))
    await waitFor(() => {
      expect(deleteCalled).toBe(true)
    })
  })

  it('mengikuti Global Product Scope di Landing Page & CTA Section, tetapi Galeri Media R2 tetap lintas produk', async () => {
    const requestedPaths: string[] = []
    mockAuthorizedRequest.mockImplementation(async (path: string) => {
      requestedPaths.push(path)
      if (path.startsWith('/api/lp/pages/lp-km-1')) {
        return {
          page: {
            id: 'lp-km-1',
            advertiser_code: '01',
            advertiser_name: 'Zul',
            product_code: 'KM',
            product_name: 'Kuliner Mastery',
            slug: 'promo-km',
            public_url: 'https://lp.divination.my.id/01/promo-km',
            title: 'Promo KM',
            category: null,
            mode: 'html',
            status: 'draft',
            has_pixel: false,
            image_count: 0,
            cta_batch_id: null,
            cta_batch_key: null,
            cta_batch_name: null,
            cta_sticky_enabled: false,
            last_commit_sha: null,
            created_by: 'u-1',
            creator_name: 'Zul',
            updated_by: 'u-1',
            published_at: null,
            archived_at: null,
            created_at: '2026-12-16T00:00:00Z',
            updated_at: '2026-12-16T00:00:00Z',
            can_edit: true,
            pixel_code: null,
            html_content: '<h1>KM</h1>',
            image_config: null,
            referenced_media_ids: [],
          },
          media_assets: [],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul', active: true }],
          products: [
            { id: 'p-1', code: 'KM', name: 'Kuliner Mastery', active: true },
            { id: 'p-2', code: 'SO', name: 'Seminar Online', active: true },
          ],
          cta_batches: [],
          locked_advertiser_code: null,
        }
      }
      if (path.startsWith('/api/lp/pages')) {
        return {
          pages: [
            {
              id: 'lp-km-1',
              advertiser_code: '01',
              advertiser_name: 'Zul',
              product_code: 'KM',
              product_name: 'Kuliner Mastery',
              slug: 'promo-km',
              public_url: 'https://lp.divination.my.id/01/promo-km',
              title: 'Promo KM',
              category: null,
              mode: 'html',
              status: 'draft',
              has_pixel: false,
              image_count: 0,
              cta_batch_id: null,
              cta_batch_key: null,
              cta_batch_name: null,
              cta_sticky_enabled: false,
              last_commit_sha: null,
              created_by: 'u-1',
              creator_name: 'Zul',
              updated_by: 'u-1',
              published_at: null,
              archived_at: null,
              created_at: '2026-12-16T00:00:00Z',
              updated_at: '2026-12-16T00:00:00Z',
              can_edit: true,
            },
          ],
          counts: { active: 1, archived: 0 },
          categories: [],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul', active: true }],
          products: [
            { id: 'p-1', code: 'KM', name: 'Kuliner Mastery', active: true },
            { id: 'p-2', code: 'SO', name: 'Seminar Online', active: true },
          ],
          cta_batches: [],
          locked_advertiser_code: null,
          can_manage_all: true,
          public_base_url: 'https://lp.divination.my.id',
          media_base_url: 'https://cdn.divination.my.id',
        }
      }
      if (path.startsWith('/api/lp/media')) {
        return {
          items: [],
          total: 0,
          page: 1,
          page_size: 40,
          uploaders: [],
          can_manage_all: true,
          media_base_url: 'https://cdn.divination.my.id',
        }
      }
      if (path.startsWith('/api/lp/cta-batches')) {
        return {
          defaults: { template_key: 'card-clean', theme_mode: 'light' },
          batches: [],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul', active: true }],
          products: [
            { id: 'p-1', code: 'KM', name: 'Kuliner Mastery', active: true },
            { id: 'p-2', code: 'SO', name: 'Seminar Online', active: true },
          ],
          locked_advertiser_code: null,
          can_manage_all: true,
          public_base_url: 'https://lp.divination.my.id',
          media_base_url: 'https://cdn.divination.my.id',
        }
      }
      throw new Error(`Unexpected path: ${path}`)
    })

    const scopedValue: ProductScope = {
      code: 'KM',
      chosen: true,
      chosenAt: Date.now(),
      expiresAt: Date.now() + 86_400_000,
      options: [
        { value: 'KM', label: 'KM — Kuliner Mastery', name: 'Kuliner Mastery' },
        { value: 'SO', label: 'SO — Seminar Online', name: 'Seminar Online' },
      ],
      loading: false,
      error: null,
      reload: () => {},
      choose: () => {},
      selectedLabel: 'KM — Kuliner Mastery',
      pickerOpen: false,
      openPicker: () => {},
      closePicker: () => {},
      configBypass: false,
      openConfigBypass: () => {},
    }

    render(
      <MemoryRouter>
        <ProductScopeContext.Provider value={scopedValue}>
          <ToastProvider>
            <LandingPageHub />
          </ToastProvider>
        </ProductScopeContext.Provider>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(requestedPaths.some((p) => p.startsWith('/api/lp/pages') && p.includes('product_code=KM'))).toBe(true)
    })

    // Tab Galeri Media R2 tidak mengirim product_code (lintas produk)
    fireEvent.click(screen.getByRole('button', { name: 'Galeri Media R2' }))
    await waitFor(() => {
      const mediaCalls = requestedPaths.filter((p) => p.startsWith('/api/lp/media'))
      expect(mediaCalls.length).toBeGreaterThan(0)
      expect(mediaCalls.every((p) => !p.includes('product_code'))).toBe(true)
    })

    // Buka editor Buat LP -> Produk terkunci ke KM — Kuliner Mastery
    fireEvent.click(screen.getByRole('button', { name: /Daftar Landing Page/i }))
    fireEvent.click(screen.getByRole('button', { name: '+ Buat Landing Page' }))
    fireEvent.click(await screen.findByRole('button', { name: /LP HTML/i }))
    expect((await screen.findByText('KM — Kuliner Mastery')).id).toBe('lp-product-locked')

    // Kembali ke daftar -> Edit LP yang sudah ada -> Produk BISA diganti meski sedang di scope KM
    fireEvent.click(screen.getByRole('button', { name: 'Kembali ke Daftar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const editProdSelect = (await screen.findByLabelText('Produk')) as HTMLSelectElement
    expect(editProdSelect.value).toBe('KM')
    expect(editProdSelect.disabled).toBe(false)
    fireEvent.change(editProdSelect, { target: { value: 'SO' } })
    expect(editProdSelect.value).toBe('SO')

    cleanup()
    requestedPaths.length = 0

    // Saat scope "Semua Produk" (code: ''), buat LP baru mengharuskan pilih Produk manual
    render(
      <MemoryRouter>
        <ProductScopeContext.Provider value={{ ...scopedValue, code: '', selectedLabel: 'Semua Produk' }}>
          <ToastProvider>
            <LandingPageHub />
          </ToastProvider>
        </ProductScopeContext.Provider>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: '+ Buat Landing Page' }))
    fireEvent.click(await screen.findByRole('button', { name: /LP HTML/i }))
    const allScopeProdSelect = (await screen.findByLabelText('Produk')) as HTMLSelectElement
    expect(allScopeProdSelect.value).toBe('')
    expect(allScopeProdSelect.disabled).toBe(false)

    cleanup()
    requestedPaths.length = 0

    // CTA Section mengirim product_code=KM & mengunci Produk di modal + Section CTA Manual
    render(
      <MemoryRouter>
        <ProductScopeContext.Provider value={scopedValue}>
          <ToastProvider>
            <CtaJadwalPage />
          </ToastProvider>
        </ProductScopeContext.Provider>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(requestedPaths.some((p) => p.startsWith('/api/lp/cta-batches') && p.includes('product_code=KM'))).toBe(true)
    })

    fireEvent.click(screen.getByRole('button', { name: '+ Section CTA Manual' }))
    expect((await screen.findByText('KM — Kuliner Mastery')).id).toBe('cta-manual-product-locked')
  })

  it('embed.js memasang class oo-link & meneruskan fbclid, fbp, fbc, dan UTM secara real-time di dalam Shadow DOM', async () => {
    const originalFetch = globalThis.fetch
    const prevHref = window.location.href
    window.history.replaceState({}, '', '/01/kelas?fbclid=IwARAbC123=&utm_source=meta&utm_campaign=promo_des')
    document.cookie = '_fbp=fb.1.1700000000.999; path=/'

    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          version: 2,
          batch_key: 'oo-test',
          status: 'active',
          template_key: 'card-clean',
          theme_mode: 'light',
          heading: 'Pilih Jadwal',
          subheading: null,
          accent_color: '#16a34a',
          updated_at: '2026-12-17T00:00:00Z',
          sessions: [
            {
              id: 's-oo',
              title: 'Sesi OO',
              date_label: null,
              time_label: null,
              location: null,
              subtitle: null,
              badge_text: null,
              button_text: 'Daftar OO',
              checkout_url: 'https://checkout.brand.id/daftar?coupon=VIP',
              is_orderonline: true,
              status: 'open',
            },
            {
              id: 's-biasa',
              title: 'Sesi Non-OO',
              date_label: null,
              time_label: null,
              location: null,
              subtitle: null,
              badge_text: null,
              button_text: 'Daftar Biasa',
              checkout_url: 'https://wa.me/628111',
              is_orderonline: false,
              status: 'open',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', mockFetch)

    const host = document.createElement('div')
    host.setAttribute('data-dv-cta', 'oo-test')
    document.body.appendChild(host)

    try {
      const source = buildCtaEmbedScriptSource('https://cdn.divination.my.id')
      // Jalankan skrip embed persis seperti di browser LP
      new Function(source)()

      await waitFor(() => {
        expect(host.shadowRoot?.querySelector('a.oo-link')).toBeTruthy()
      })

      const ooLink = host.shadowRoot!.querySelector('a.oo-link') as HTMLAnchorElement
      const nonOoLinks = Array.from(host.shadowRoot!.querySelectorAll('a.dv-btn')).filter(
        (el) => !el.classList.contains('oo-link'),
      )
      expect(ooLink.getAttribute('data-oo-link')).toBe('true')
      expect(nonOoLinks).toHaveLength(1)

      const url1 = new URL(ooLink.getAttribute('href')!)
      expect(url1.searchParams.get('coupon')).toBe('VIP')
      expect(url1.searchParams.get('fbclid')).toBe('IwARAbC123=')
      expect(url1.searchParams.get('fbp')).toBe('fb.1.1700000000.999')
      expect(url1.searchParams.get('fbc')).toMatch(/^fb\.1\.\d+\.IwARAbC123=$/)
      expect(url1.searchParams.get('utm_source')).toBe('meta')
      expect(url1.searchParams.get('utm_campaign')).toBe('promo_des')

      // Simulasikan Meta Pixel baru selesai menulis cookie _fbc setelah render -> pointerdown wajib menyegarkan href!
      document.cookie = '_fbc=fb.1.1700000123.IwARAbC123=; path=/'
      ooLink.dispatchEvent(new Event('pointerdown'))
      const url2 = new URL(ooLink.getAttribute('href')!)
      expect(url2.searchParams.get('fbc')).toBe('fb.1.1700000123.IwARAbC123=')
    } finally {
      host.remove()
      document.cookie = '_fbp=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
      document.cookie = '_fbc=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
      window.history.replaceState({}, '', prevHref)
      vi.stubGlobal('fetch', originalFetch)
    }
  })

  it('menampilkan editor kode HTML kiri & live preview kanan bersamaan serta guard Perubahan belum disimpan (Simpan / Buang)', async () => {
    const savedCalls: Array<{ path: string; body: Record<string, unknown> }> = []
    mockAuthorizedRequest.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/lp/pages' && options?.method === 'POST') {
        const body = (options.body ?? {}) as Record<string, unknown>
        savedCalls.push({ path, body })
        return {
          page: {
            id: 'lp-saved-1',
            advertiser_code: '01',
            product_code: 'KM',
            slug: 'promo-html',
            title: 'Promo HTML',
            category: null,
            mode: 'html',
            status: 'draft',
            public_url: 'https://lp.divination.my.id/01/promo-html',
            updated_at: '2026-12-18T00:00:00Z',
          },
        }
      }
      if (path.startsWith('/api/lp/cta-batches')) return { batches: [] }
      if (path.startsWith('/api/lp/media')) return { assets: [], media_base_url: 'https://cdn.divination.my.id' }
      return {
        pages: [],
        advertisers: [{ code: '01', name: 'Adv 01' }],
        products: [{ code: 'KM', name: 'Kuliner Mastery' }],
        locked_advertiser_code: '01',
        public_base_url: 'https://lp.divination.my.id',
        media_base_url: 'https://cdn.divination.my.id',
      }
    })

    function NavProbeButton() {
      const { guardedNavigate } = useGuardedNavigate()
      return (
        <button type="button" onClick={() => guardedNavigate('/order')}>
          Pindah Menu Order
        </button>
      )
    }

    render(
      <MemoryRouter initialEntries={['/landing-page']}>
        <UnsavedChangesProvider>
          <ToastProvider>
            <NavProbeButton />
            <Routes>
              <Route path="/landing-page" element={<LandingPageHub />} />
              <Route path="/order" element={<div>Halaman Order</div>} />
            </Routes>
          </ToastProvider>
        </UnsavedChangesProvider>
      </MemoryRouter>,
    )

    // 1. Buka Buat LP HTML -> tanpa ubahan, Kembali ke Daftar langsung menutup tanpa peringatan
    fireEvent.click(await screen.findByRole('button', { name: '+ Buat Landing Page' }))
    fireEvent.click(await screen.findByRole('button', { name: /LP HTML/i }))

    // Kode HTML (kiri) dan Live Preview (kanan) tampil bersamaan (tanpa perlu pindah tab)
    const htmlArea = (await screen.findByLabelText(/Kode HTML Landing Page/i)) as HTMLTextAreaElement
    const previewIframe = screen.getByTitle('Preview Landing Page HTML') as HTMLIFrameElement
    expect(htmlArea).toBeTruthy()
    expect(previewIframe).toBeTruthy()

    // Ganti Preview HP <-> Desktop tidak menyembunyikan textarea kode HTML
    fireEvent.click(screen.getByRole('button', { name: 'Preview Desktop' }))
    expect(screen.getByLabelText(/Kode HTML Landing Page/i)).toBeTruthy()
    expect(screen.getByTitle('Preview Landing Page HTML').className).toContain('w-[1024px]')

    fireEvent.click(screen.getByRole('button', { name: 'Kembali ke Daftar' }))
    expect(screen.queryByRole('dialog', { name: 'Perubahan belum disimpan' })).toBeNull()

    // 2. Edit lalu coba keluar via Kembali ke Daftar -> muncul dialog "Perubahan belum disimpan" -> klik Buang
    fireEvent.click(await screen.findByRole('button', { name: '+ Buat Landing Page' }))
    fireEvent.click(await screen.findByRole('button', { name: /LP HTML/i }))
    fireEvent.change(await screen.findByLabelText(/Judul LP/i), { target: { value: 'Promo HTML' } })
    fireEvent.change(screen.getByLabelText(/Kode HTML Landing Page/i), { target: { value: '<h1>Halo</h1>' } })
    expect(screen.getByTitle('Preview Landing Page HTML').getAttribute('srcdoc')).toContain('<h1>Halo</h1>')

    fireEvent.click(screen.getByRole('button', { name: 'Kembali ke Daftar' }))
    const warnDialog = await screen.findByRole('dialog', { name: 'Perubahan belum disimpan' })
    expect(within(warnDialog).getByRole('button', { name: 'Buang' })).toBeTruthy()
    expect(within(warnDialog).getByRole('button', { name: 'Simpan' })).toBeTruthy()
    fireEvent.click(within(warnDialog).getByRole('button', { name: 'Buang' }))
    await waitFor(() => {
      expect(screen.queryByLabelText(/Kode HTML Landing Page/i)).toBeNull()
    })

    // 3. Edit lagi lalu pindah menu Sidebar/nav -> muncul "Perubahan belum disimpan" -> klik Simpan -> tersimpan & pindah halaman
    fireEvent.click(await screen.findByRole('button', { name: '+ Buat Landing Page' }))
    fireEvent.click(await screen.findByRole('button', { name: /LP HTML/i }))
    const prodSelect = (await screen.findByLabelText('Produk')) as HTMLSelectElement
    fireEvent.change(prodSelect, { target: { value: 'KM' } })
    fireEvent.change(screen.getByLabelText(/Judul LP/i), { target: { value: 'Promo HTML' } })
    fireEvent.change(screen.getByLabelText(/Kode HTML Landing Page/i), { target: { value: '<h1>Simpan Ya</h1>' } })

    fireEvent.click(screen.getByRole('button', { name: 'Pindah Menu Order' }))
    const navDialog = await screen.findByRole('dialog', { name: 'Perubahan belum disimpan' })
    fireEvent.click(within(navDialog).getByRole('button', { name: 'Simpan' }))

    await screen.findByText('Halaman Order')
    expect(savedCalls).toHaveLength(1)
    expect(savedCalls[0]!.body['title']).toBe('Promo HTML')
    expect(savedCalls[0]!.body['publish']).toBe(false)
  }, 15_000)
})
