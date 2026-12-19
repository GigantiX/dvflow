// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { authorizedRequest } from '../src/lib/session'
import { supabaseSelect } from '../src/lib/supabase-rest'
import { FollowUpModal } from '../src/pages/order/FollowUpModal'
import { FollowUpTemplatePage } from '../src/pages/follow-up/FollowUpTemplatePage'
import { ProductScopeContext, type ProductScope } from '../src/layout/ProductScope'
import type { OrderRow } from '../src/lib/queries'

vi.mock('../src/lib/session', () => ({ authorizedRequest: vi.fn() }))
vi.mock('../src/lib/supabase-rest', () => ({ supabaseSelect: vi.fn(), supabaseRpc: vi.fn() }))
vi.mock('../src/ui/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

const ORDER = {
  id: 'o1',
  order_id: 'MTIX-283818331',
  name: 'Budi Santoso',
  phone: '0812-3456-7890',
  email: null,
  product_raw: 'MTIX01WS60 - S1 - Tegal',
  product_parse_status: 'valid',
  product_code: 'MTIX',
  product_name: 'Master Tiktok Indonesia',
  advertiser_code: '01',
  advertiser_name: 'Zul',
  event_type: 'Hybrid',
  batch: '60',
  session: 'S1',
  city: 'Tegal',
  app_status: 'Paid',
  raw_status: 'paid',
  payment_method: null,
  payment_provider: null,
  payment_identifier: null,
  gross_amount: 100000,
  tax_amount: 0,
  net_amount: 100000,
  tax_mapping_status: 'unmapped',
  fee_rule_name_snapshot: null,
  fee_type_snapshot: null,
  fee_value_snapshot: null,
  source_created_at: null,
  source_updated_at: null,
  created_at: '2026-11-14T03:00:00.000Z',
  paid_at: null,
  updated_at: '2026-11-14T03:00:00.000Z',
} as OrderRow

const CONTEXT = {
  order: {
    order_id: 'MTIX-283818331',
    name: 'Budi Santoso',
    phone: '0812-3456-7890',
    phone_wa: '6281234567890',
    product_code: 'MTIX',
    product_name: 'Master Tiktok Indonesia',
    advertiser_name: 'Zul',
    event_type: 'Hybrid',
    batch: '60',
    session: 'S1',
    city: 'Tegal',
    is_ots: false,
  },
  event_type: { code: 'WS', name: 'Workshop' },
  templates: [
    { slot: 1, body: 'Halo {nama}, ini {jenis} {produk}. Link: {e-ticket}' },
    { slot: 2, body: 'Reminder batch {batch} sesi {sesi}.' },
  ],
  marks: [],
  template_updated: { at: '2026-11-14T03:00:00.000Z', by: 'Admin Satu' },
}

function mockContext(context = CONTEXT): void {
  vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
    if (typeof path === 'string' && path.endsWith('/follow-up') && options?.method === 'POST') {
      return { order_id: 'MTIX-283818331', slot: (options.body as { slot: number }).slot, used_at: '2026-11-14T05:00:00.000Z', used_by_name: 'Admin Satu' }
    }
    if (typeof path === 'string' && path.endsWith('/follow-up')) return context
    return {}
  })
}

describe('Follow Up Manual (A76)', () => {
  it('menampilkan bubble, preview, dan membuka api.whatsapp.com saat Kirim', async () => {
    mockContext()
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window)
    render(<FollowUpModal order={ORDER} onClose={() => {}} />)

    expect(await screen.findByText('Master Tiktok Indonesia')).toBeDefined()
    expect(screen.getByText(/Workshop/)).toBeDefined()
    expect(screen.getByText('6281234567890')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Welcome' }))
    const preview = screen.getByText(/Halo Budi Santoso, ini Workshop Master Tiktok Indonesia/)
    expect(preview).toBeDefined()
    expect(preview.textContent).toContain('/access/MTIX/283818331')

    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
    const openedUrl = String(open.mock.calls[0]?.[0] ?? '')
    expect(openedUrl.startsWith('https://api.whatsapp.com/send?phone=6281234567890&text=')).toBe(true)
    expect(openedUrl.includes('wa.me')).toBe(false)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Welcome' }).className).toContain('bg-sky-500/15')
    })
  })

  it('order OTS tidak mengisi link tiket', async () => {
    mockContext({
      ...CONTEXT,
      order: { ...CONTEXT.order, order_id: 'OTS-000009', is_ots: true, event_type: 'Seminar Offline' },
      event_type: { code: 'SO', name: 'Seminar Offline' },
      templates: [{ slot: 1, body: 'Halo {nama}. Link: {e-ticket}' }],
    })
    render(<FollowUpModal order={{ ...ORDER, order_id: 'OTS-000009' }} onClose={() => {}} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Welcome' }))
    const preview = screen.getByText(/Halo Budi Santoso\. Link:/)
    expect(preview.textContent).not.toContain('/access/')
  })

  it('menampilkan arahan bila template belum diatur', async () => {
    mockContext({ ...CONTEXT, templates: [] })
    render(<FollowUpModal order={ORDER} onClose={() => {}} />)

    expect(await screen.findByText(/Belum ada template untuk produk ini/)).toBeDefined()
    expect(screen.getByRole('link', { name: 'Atur di WA Gateway' })).toBeDefined()
  })

  it('menampilkan tombol Kirim via Fonnte & format Sesi - 1 saat Device Fonnte aktif tersedia', async () => {
    vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
      if (typeof path === 'string' && path.endsWith('/follow-up/send') && options?.method === 'POST') {
        return {
          sent: true,
          error: null,
          dispatch: {
            id: 'disp-1',
            slot: 2,
            status: 'sent',
            fonnte_message_id: 'fnt-1',
            error: null,
            sent_by_name: 'Admin Satu',
            created_at: '2026-12-16T05:00:00.000Z',
          },
          mark: {
            order_id: 'MTIX-283818331',
            slot: 2,
            used_at: '2026-12-16T05:00:00.000Z',
            used_by_name: 'Admin Satu',
          },
          device: { id: 'dev-1', label: 'WA CS Zul', device_number: '6281111222233' },
        }
      }
      if (typeof path === 'string' && path.endsWith('/follow-up')) {
        return {
          ...CONTEXT,
          order: {
            ...CONTEXT.order,
            session: 'Sesi - 1',
            schedule_summary: 'Sabtu, 20 Des 2026, 10:00 WIB — Hotel Aston',
            schedule_found: true,
          },
          fonnte_device: {
            id: 'dev-1',
            label: 'WA CS Zul',
            scope_type: 'advertiser',
            device_number: '6281111222233',
            device_status: 'connect',
          },
        }
      }
      return {}
    })

    render(<FollowUpModal order={ORDER} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Paid' }))
    expect(screen.getByText(/Reminder batch 60 sesi Sesi - 1\./)).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Kirim via WA Gateway' }))
    await waitFor(() => {
      expect(vi.mocked(authorizedRequest)).toHaveBeenCalledWith(
        '/api/orders/MTIX-283818331/follow-up/send',
        expect.objectContaining({ method: 'POST' }),
      )
    })
  })

  it('menampilkan tombol Masukkan Antrean & enqueue order ke antrean produk', async () => {
    vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
      if (typeof path === 'string' && path.endsWith('/follow-up/enqueue') && options?.method === 'POST') {
        return {
          queued: true,
          duplicate: false,
          item: { id: 'q-1', status: 'queued', priority: 30, product_code: 'MTIX', slot: 1 },
        }
      }
      if (typeof path === 'string' && path.endsWith('/follow-up')) {
        return {
          ...CONTEXT,
          fonnte_device: {
            id: 'dev-1',
            label: 'WA CS Zul',
            scope_type: 'advertiser',
            device_number: '6281111222233',
            device_status: 'connect',
          },
        }
      }
      return {}
    })

    render(<FollowUpModal order={ORDER} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Welcome' }))
    fireEvent.click(screen.getByRole('button', { name: 'Masukkan Antrean' }))
    await waitFor(() => {
      expect(vi.mocked(authorizedRequest)).toHaveBeenCalledWith(
        '/api/orders/MTIX-283818331/follow-up/enqueue',
        expect.objectContaining({ method: 'POST' }),
      )
    })
  })

  it('menyalin pesan preview saat tombol Salin Pesan diklik', async () => {
    mockContext()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    render(<FollowUpModal order={ORDER} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Welcome' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salin Pesan' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0]?.[0]).toContain('Halo Budi Santoso, ini Workshop Master Tiktok Indonesia')
    expect(await screen.findByRole('button', { name: 'Tersalin' })).toBeDefined()
  })
})

describe('Template Follow Up (A76 & 6 Slot Per Advertiser)', () => {
  it('memuat 6 slot (F1-F6), tab Koneksi Fonnte, & menyimpannya', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([{ code: 'MTIX', name: 'Master Tiktok Indonesia', active: true }])
    vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
      if (path === '/api/follow-up-templates' && options?.method === 'PUT') return { saved: true }
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [
            { id: 'et-so', code: 'SO', name: 'Seminar Offline', kind: 'seminar', active: true },
            { id: 'et-ws', code: 'WS', name: 'Workshop', kind: 'hybrid', active: true },
          ],
          templates: [
            { event_type_id: 'et-ws', slot: 1, body: 'Halo {nama}', updated_at: '2026-11-14T03:00:00.000Z' },
          ],
        }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)

    expect(await screen.findByLabelText('Welcome')).toBeDefined()
    fireEvent.change(screen.getByLabelText('Jenis Acara'), { target: { value: 'WS' } })
    await waitFor(() => expect((screen.getByLabelText('Welcome') as HTMLTextAreaElement).value).toBe('Halo {nama}'))

    fireEvent.change(screen.getByLabelText('Paid'), { target: { value: 'Reminder {batch}' } })

    // Uji kontrol jadwal langsung di dalam kartu FU-1 (tanpa pindah tab):
    // dropdown Jam (1-48) -> pindah ke Hari (1-14) + aktifkan toggle lalu klik Simpan Template.
    const satuanFu1 = screen.getByLabelText('Satuan waktu FU-1') as HTMLSelectElement
    expect(satuanFu1.value).toBe('hours')
    expect((screen.getByLabelText('Jumlah jam FU-1') as HTMLSelectElement).options.length).toBe(48)

    fireEvent.change(satuanFu1, { target: { value: 'days' } })
    const hariFu1 = screen.getByLabelText('Jumlah hari FU-1') as HTMLSelectElement
    expect(hariFu1.options.length).toBe(14)
    fireEvent.change(hariFu1, { target: { value: '2' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Aktifkan FU-1' }))

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Template' }))

    await waitFor(() => {
      expect(vi.mocked(authorizedRequest)).toHaveBeenCalledWith('/api/follow-up-templates', expect.objectContaining({
        method: 'PUT',
        body: expect.objectContaining({ productCode: 'MTIX', eventTypeCode: 'WS' }),
      }))
      expect(vi.mocked(authorizedRequest)).toHaveBeenCalledWith('/api/follow-up/auto-rules', expect.objectContaining({
        method: 'PUT',
        body: expect.objectContaining({
          product_code: 'MTIX',
          slot: 3,
          schedule_mode: 'days',
          schedule_value: 2,
          is_active: true,
        }),
      }))
    })
  })

  it('A107: mengunci dropdown Produk ke produk aktif saat 1 produk dipilih di Product Scope', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([
      { code: 'KULI', name: 'Kuliner Masteri', active: true },
      { code: 'MTIX', name: 'Master Tiktok Indonesia', active: true },
    ])
    vi.mocked(authorizedRequest).mockImplementation(async (path) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-so', code: 'SO', name: 'Seminar Offline', kind: 'seminar', active: true }],
          templates: [{ event_type_id: 'et-so', slot: 1, body: 'Halo {nama} MTIX', updated_at: '2026-12-06T03:00:00.000Z' }],
        }
      }
      return {}
    })

    const scope: ProductScope = {
      code: 'MTIX',
      chosen: true,
      chosenAt: Date.now(),
      expiresAt: Date.now() + 3_600_000,
      options: [
        { value: 'KULI', label: 'KULI — Kuliner Masteri', name: 'Kuliner Masteri' },
        { value: 'MTIX', label: 'MTIX — Master Tiktok Indonesia', name: 'Master Tiktok Indonesia' },
      ],
      loading: false,
      error: null,
      reload: vi.fn(),
      choose: vi.fn(),
      selectedLabel: 'Master Tiktok Indonesia',
      pickerOpen: false,
      openPicker: vi.fn(),
      closePicker: vi.fn(),
      configBypass: false,
      openConfigBypass: vi.fn(),
    }

    render(
      <ProductScopeContext.Provider value={scope}>
        <FollowUpTemplatePage />
      </ProductScopeContext.Provider>,
    )

    const select = screen.getByLabelText('Produk') as HTMLSelectElement
    expect(select.disabled).toBe(true)
    expect(select.value).toBe('MTIX')
    expect(select.selectedOptions[0]?.textContent).toBe('MTIX — Master Tiktok Indonesia')

    await waitFor(() => {
      expect(vi.mocked(authorizedRequest)).toHaveBeenCalledWith('/api/follow-up-templates?product=MTIX')
    })
    await waitFor(() => {
      expect((screen.getByLabelText('Welcome') as HTMLTextAreaElement).value).toBe('Halo {nama} MTIX')
    })
  })

  it('A107: mengaktifkan dropdown Produk saat Semua Produk dipilih di Product Scope', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([
      { code: 'KULI', name: 'Kuliner Masteri', active: true },
      { code: 'MTIX', name: 'Master Tiktok Indonesia', active: true },
    ])
    vi.mocked(authorizedRequest).mockImplementation(async (path) => {
      if (typeof path === 'string' && path.includes('product=MTIX')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-so', code: 'SO', name: 'Seminar Offline', kind: 'seminar', active: true }],
          templates: [{ event_type_id: 'et-so', slot: 1, body: 'Template MTIX', updated_at: '2026-12-06T03:00:00.000Z' }],
        }
      }
      if (typeof path === 'string' && path.includes('product=KULI')) {
        return {
          product: { code: 'KULI', name: 'Kuliner Masteri' },
          event_types: [{ id: 'et-so', code: 'SO', name: 'Seminar Offline', kind: 'seminar', active: true }],
          templates: [{ event_type_id: 'et-so', slot: 1, body: 'Template KULI', updated_at: '2026-12-06T03:00:00.000Z' }],
        }
      }
      return {}
    })

    const scope: ProductScope = {
      code: '',
      chosen: true,
      chosenAt: Date.now(),
      expiresAt: Date.now() + 3_600_000,
      options: [
        { value: 'KULI', label: 'KULI — Kuliner Masteri', name: 'Kuliner Masteri' },
        { value: 'MTIX', label: 'MTIX — Master Tiktok Indonesia', name: 'Master Tiktok Indonesia' },
      ],
      loading: false,
      error: null,
      reload: vi.fn(),
      choose: vi.fn(),
      selectedLabel: 'Semua Produk',
      pickerOpen: false,
      openPicker: vi.fn(),
      closePicker: vi.fn(),
      configBypass: false,
      openConfigBypass: vi.fn(),
    }

    render(
      <ProductScopeContext.Provider value={scope}>
        <FollowUpTemplatePage />
      </ProductScopeContext.Provider>,
    )

    const select = screen.getByLabelText('Produk') as HTMLSelectElement
    expect(select.disabled).toBe(false)
    await waitFor(() => expect((screen.getByLabelText('Welcome') as HTMLTextAreaElement).value).toBe('Template KULI'))

    fireEvent.change(select, { target: { value: 'MTIX' } })
    await waitFor(() => expect((screen.getByLabelText('Welcome') as HTMLTextAreaElement).value).toBe('Template MTIX'))
  })

  it('menampilkan tab Antrean & Auto-FU (delay 15-25s, prioritas Paid #1, & dry-run FU massal)', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([{ code: 'MTIX', name: 'Master Tiktok Indonesia', active: true }])
    vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-so', code: 'SO', name: 'Seminar Offline', kind: 'seminar', active: true }],
          templates: [],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue/bulk') && options?.method === 'POST') {
        return {
          dry_run: true,
          matched_count: 4,
          eligible_count: 3,
          skipped_sent_count: 1,
          skipped_queued_count: 0,
          invalid_phone_count: 0,
          sample: [{ order_id: 'MTIX-100', name: 'Andi', phone: '08123', app_status: 'Paid', batch: '60', session: 'Sesi - 1', city: 'Tegal' }],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return {
          products: [{ code: 'MTIX', name: 'Master Tiktok Indonesia' }],
          summary_by_product: [
            {
              product_code: 'MTIX',
              product_name: 'Master Tiktok Indonesia',
              min_delay_seconds: 15,
              max_delay_seconds: 25,
              is_paused: false,
              next_allowed_at: null,
              queued_count: 2,
              processing_count: 0,
              sent_today_count: 5,
              failed_count: 0,
            },
          ],
          auto_rules: [
            {
              id: 'rule-1',
              product_code: 'MTIX',
              trigger_status: 'Paid',
              slot: 2,
              schedule_mode: 'instant',
              schedule_value: 0,
              send_time: null,
              delay_minutes: 0,
              is_active: true,
              cancel_on_paid: false,
              updated_at: '2026-12-16T06:00:00.000Z',
            },
          ],
          items: [
            {
              id: 'q-paid',
              product_code: 'MTIX',
              order_id: 'MTIX-283818331',
              slot: 1,
              priority: 10,
              trigger_source: 'auto_paid',
              expected_order_status: 'Paid',
              status: 'queued',
              scheduled_at: '2026-12-16T06:00:00.000Z',
              attempts: 0,
              sent_at: null,
              last_error: null,
              created_by_name: 'Auto-Trigger',
              created_at: '2026-12-16T06:00:00.000Z',
              customer_name: 'Budi Santoso',
              customer_phone: '08123456789',
              order_status: 'Paid',
              order_batch: '60',
              order_session: 'Sesi - 1',
              order_city: 'Tegal',
            },
          ],
        }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Antrean' }))

    expect(await screen.findByText('Antrean & Jeda Random-Delay per Produk')).toBeDefined()
    expect((screen.getByLabelText('Min (detik)') as HTMLInputElement).value).toBe('15')
    expect((screen.getByLabelText('Max (detik)') as HTMLInputElement).value).toBe('25')
    expect(screen.getByText('Prioritas #1 · Paid')).toBeDefined()
    expect(screen.getByText('Monitor Antrean (1)')).toBeDefined()
    expect(screen.queryByText('Pengiriman FU Massal ke Antrean Produk')).toBeNull()
  })

  it('tab Antrean mematuhi Product Scope saat 1 produk dipilih (hanya tampilkan kartu & antrean produk tersebut)', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([
      { code: 'KULI', name: 'Kuliner Masteri', active: true },
      { code: 'MTIX', name: 'Master Tiktok Indonesia', active: true },
    ])
    vi.mocked(authorizedRequest).mockImplementation(async (path) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-so', code: 'SO', name: 'Seminar Offline', kind: 'seminar', active: true }],
          templates: [],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return {
          products: [
            { code: 'KULI', name: 'Kuliner Masteri' },
            { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          ],
          summary_by_product: [
            {
              product_code: 'KULI',
              product_name: 'Kuliner Masteri',
              min_delay_seconds: 15,
              max_delay_seconds: 25,
              is_paused: false,
              next_allowed_at: null,
              queued_count: 1,
              processing_count: 0,
              sent_today_count: 0,
              failed_count: 0,
            },
            {
              product_code: 'MTIX',
              product_name: 'Master Tiktok Indonesia',
              min_delay_seconds: 20,
              max_delay_seconds: 30,
              is_paused: false,
              next_allowed_at: null,
              queued_count: 2,
              processing_count: 0,
              sent_today_count: 3,
              failed_count: 0,
            },
          ],
          auto_rules: [],
          items: [],
        }
      }
      return {}
    })

    const scope: ProductScope = {
      code: 'MTIX',
      chosen: true,
      chosenAt: Date.now(),
      expiresAt: Date.now() + 3_600_000,
      options: [
        { value: 'KULI', label: 'KULI — Kuliner Masteri', name: 'Kuliner Masteri' },
        { value: 'MTIX', label: 'MTIX — Master Tiktok Indonesia', name: 'Master Tiktok Indonesia' },
      ],
      loading: false,
      error: null,
      reload: vi.fn(),
      choose: vi.fn(),
      selectedLabel: 'Master Tiktok Indonesia',
      pickerOpen: false,
      openPicker: vi.fn(),
      closePicker: vi.fn(),
      configBypass: false,
      openConfigBypass: vi.fn(),
    }

    render(
      <ProductScopeContext.Provider value={scope}>
        <FollowUpTemplatePage />
      </ProductScopeContext.Provider>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Antrean' }))

    expect(await screen.findByText('Antrean & Jeda Random-Delay')).toBeDefined()
    expect(screen.getByText('MTIX — Master Tiktok Indonesia')).toBeDefined()
    expect(screen.queryByText('KULI — Kuliner Masteri')).toBeNull()
    expect(screen.queryByLabelText('Filter produk antrean')).toBeNull()
    expect(vi.mocked(authorizedRequest)).toHaveBeenCalledWith('/api/follow-up/queue?product=MTIX')
  })

  it('WA Gateway -> tab Nomor WA menampilkan banner tegas saat ada nomor terputus dan input token bertipe password', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([{ code: 'MTIX', name: 'Master Tiktok Indonesia', active: true }])
    vi.mocked(authorizedRequest).mockImplementation(async (path) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-ws', code: 'WS', name: 'Workshop', kind: 'hybrid', active: true }],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul' }],
          templates: [],
          default_templates: [],
        }
      }
      if (path === '/api/follow-up/devices') {
        return {
          devices: [
            {
              id: 'dev-1',
              scope_type: 'advertiser',
              advertiser_id: 'adv-1',
              advertiser_code: '01',
              advertiser_name: 'Zul',
              product_id: null,
              product_code: null,
              product_name: null,
              label: 'WA CS Dina — HP Kantor 1',
              has_token: true,
              device_number: '6281234567899',
              device_name: 'Dina CS',
              device_status: 'disconnect',
              device_quota: '900',
              device_package: 'Reguler',
              device_expired: '2027-01-01',
              last_error: null,
              last_checked_at: '2026-12-16T08:00:00.000Z',
              is_active: true,
              updated_at: '2026-12-16T08:00:00.000Z',
              can_edit: true,
            },
          ],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul' }],
          products: [{ id: 'p-1', code: 'MTIX', name: 'Master Tiktok Indonesia' }],
          locked_advertiser_code: null,
          can_manage_all: true,
        }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)
    expect(await screen.findByText('WA Gateway')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Nomor WA' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('WA CS Dina — HP Kantor 1')
    expect(alert.textContent).toContain('6281234567899')

    fireEvent.click(screen.getByRole('button', { name: '+ Tambah Nomor WA' }))
    expect((screen.getByLabelText('Device Token Fonnte') as HTMLInputElement).type).toBe('password')
    expect(screen.getByLabelText('Nama Nomor WA (Punya Siapa)')).toBeDefined()

    fireEvent.change(screen.getByLabelText('Provider WA Gateway'), { target: { value: 'woowa' } })
    expect((screen.getByLabelText('API Key WooWA') as HTMLInputElement).type).toBe('password')
    expect(screen.queryByLabelText('Base URL Server WooWA (opsional)')).toBeNull()
    expect(screen.queryByLabelText('Dipakai Untuk (Cakupan)')).toBeNull()
  })

  it('WA Gateway -> tab Broadcast Manual mengikuti Product Scope, mendukung banyak batch, sesi/semua sesi, paid/unpaid/both, dry-run & enqueue', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([
      { code: 'MTIX', name: 'Master Tiktok Indonesia', active: true },
      { code: 'KMXX', name: 'Kuliner Mastery', active: true },
    ])
    vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-ws', code: 'WS', name: 'Workshop', kind: 'hybrid', active: true }],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul' }],
          templates: [],
          default_templates: [],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return {
          products: [
            { code: 'MTIX', name: 'Master Tiktok Indonesia' },
            { code: 'KMXX', name: 'Kuliner Mastery' },
          ],
          sessions: [
            { code: 'S1', name: 'Sesi 1' },
            { code: 'S2', name: 'Sesi 2' },
            { code: 'S3', name: 'Sesi 3' },
          ],
          batches: ['60', '59', '58'],
          summary_by_product: [
            {
              product_code: 'MTIX',
              product_name: 'Master Tiktok Indonesia',
              min_delay_seconds: 15,
              max_delay_seconds: 25,
              is_paused: false,
              next_allowed_at: null,
              queued_count: 0,
              processing_count: 0,
              sent_today_count: 0,
              failed_count: 0,
            },
          ],
          auto_rules: [],
          items: [],
        }
      }
      if (path === '/api/follow-up/broadcast' && options?.method === 'POST') {
        const body = options.body as { dry_run?: boolean }
        if (body.dry_run) {
          return {
            dry_run: true,
            product_code: 'MTIX',
            product_name: 'Master Tiktok Indonesia',
            matched_count: 14,
            eligible_count: 12,
            invalid_phone_count: 1,
            skipped_duplicate_phone_count: 1,
            by_batch: [
              { batch: '60', count: 7 },
              { batch: '59', count: 5 },
            ],
            preview_message: 'Halo Budi Santoso, acara dimulai pukul 09.00 WIB.',
            sample: [
              {
                order_id: 'MTIX-1',
                name: 'Budi Santoso',
                phone: '08123456789',
                product_code: 'MTIX',
                batch: '60',
                session: 'Sesi - 1',
                city: 'Jakarta',
                app_status: 'Paid',
              },
            ],
          }
        }
        return {
          dry_run: false,
          broadcast_id: 'bc-123',
          product_code: 'MTIX',
          title: 'Info Jam Mulai',
          enqueued_count: 12,
          by_batch: [],
          skipped_duplicate_phone_count: 1,
          invalid_phone_count: 1,
        }
      }
      return {}
    })

    const lockedScope: ProductScope = {
      code: 'MTIX',
      chosen: true,
      chosenAt: Date.now(),
      expiresAt: Date.now() + 3_600_000,
      options: [{ value: 'MTIX', label: 'MTIX — Master Tiktok Indonesia', name: 'Master Tiktok Indonesia' }],
      loading: false,
      error: null,
      reload: vi.fn(),
      choose: vi.fn(),
      selectedLabel: 'Master Tiktok Indonesia',
      pickerOpen: false,
      openPicker: vi.fn(),
      closePicker: vi.fn(),
      configBypass: false,
      openConfigBypass: vi.fn(),
    }

    render(
      <ProductScopeContext.Provider value={lockedScope}>
        <FollowUpTemplatePage />
      </ProductScopeContext.Provider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Broadcast Manual' }))

    expect(await screen.findByText('Broadcast Manual WhatsApp')).toBeDefined()
    // Produk terkunci ke scope global MTIX.
    expect((screen.getByLabelText('1. Produk') as HTMLSelectElement).disabled).toBe(true)

    // Pilih banyak batch (60 & 59), pilih sesi Sesi 1 (tanpa prefix S1 —; Sesi 3 disembunyikan di tombol +1 Lainnya), dan pilih Keduanya.
    fireEvent.click(await screen.findByRole('button', { name: /Batch 60/ }))
    fireEvent.click(screen.getByRole('button', { name: /Batch 59/ }))
    expect(screen.queryByRole('button', { name: /S1 — Sesi 1/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Sesi 3/ })).toBeNull()
    expect(screen.getByRole('button', { name: '+1 Lainnya' })).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: /Sesi 1/ }))
    fireEvent.click(screen.getByRole('button', { name: /Keduanya \(Paid & Pending\)/ }))
    fireEvent.change(screen.getByLabelText('Isi Pesan Broadcast'), {
      target: { value: 'Halo {nama}, acara dimulai pukul 09.00 WIB.' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Cek Jumlah Penerima' }))
    const sendBtn = await screen.findByRole('button', { name: 'Masukkan 12 Penerima ke Antrean' })
    expect(sendBtn).toBeDefined()

    fireEvent.click(sendBtn)
    expect(await screen.findByText('12 pesan broadcast berhasil masuk antrean MTIX!')).toBeDefined()
    expect(authorizedRequest).toHaveBeenCalledWith(
      '/api/follow-up/broadcast',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({
          product_code: 'MTIX',
          batches: ['60', '59'],
          sessions: ['S1'],
          payment_status: 'both',
          dry_run: false,
        }),
      }),
    )
  })

  it('menampilkan Master Switch ON/OFF dan 3 grup chip placeholder + live preview variabel OrderOnline', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([{ code: 'MTIX', name: 'Master Tiktok Indonesia', active: true }])
    vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
      if (path === '/api/follow-up/queue/master' && options?.method === 'POST') {
        const body = options.body as { enabled: boolean }
        return { master_enabled: body.enabled }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          master_enabled: false,
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-so', code: 'SO', name: 'Seminar Offline', kind: 'seminar', active: true }],
          templates: [
            {
              event_type_id: 'et-so',
              slot: 1,
              body: 'Halo {{nama}}, bayar {{e_payment_link}} / {{bank_accounts}}',
              updated_at: '2026-12-18T01:00:00.000Z',
            },
          ],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return {
          master_enabled: false,
          products: [{ code: 'MTIX', name: 'Master Tiktok Indonesia' }],
          summary_by_product: [],
          auto_rules: [],
          items: [],
        }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)

    // Master Switch default OFF tampil di atas Tab Template & Jadwal
    expect(await screen.findByText('Pengiriman Auto-FU WhatsApp')).toBeDefined()
    expect(screen.getByText('OFF · Nonaktif')).toBeDefined()

    // 3 grup placeholder + live preview berisi sampel e_payment_link & bank_accounts
    expect(await screen.findByText('Peserta & Order')).toBeDefined()
    expect(screen.getByText('Acara & Jadwal')).toBeDefined()
    expect(screen.getByText('Pembayaran & Link')).toBeDefined()
    expect(screen.getByRole('button', { name: '{{e_payment_link}}' })).toBeDefined()
    expect(screen.getByRole('button', { name: '{{bank_accounts}}' })).toBeDefined()
    expect(await screen.findByText(/payments\.orderonline\.id/)).toBeDefined()

    // Klik Aktifkan Auto-FU (ON) -> memanggil POST /api/follow-up/queue/master
    fireEvent.click(screen.getByRole('button', { name: 'Aktifkan Auto-FU (ON)' }))
    await waitFor(() => {
      expect(authorizedRequest).toHaveBeenCalledWith(
        '/api/follow-up/queue/master',
        expect.objectContaining({ method: 'POST', body: { enabled: true } }),
      )
    })
    expect(await screen.findByText('ON · Aktif')).toBeDefined()
  })

  it('mengelola Rekening Bank Level Produk (terstruktur) & langsung memperbarui Live Preview {bank_accounts}', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([{ code: 'MTIX', name: 'Master Tiktok Indonesia', active: true }])
    vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
      if (path === '/api/follow-up/bank-accounts' && options?.method === 'PUT') {
        const body = options.body as { product_code: string; bank_accounts: Array<{ bank: string; account_number: string; account_name: string }> }
        return { product_code: body.product_code, bank_accounts: body.bank_accounts }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          master_enabled: false,
          product: {
            code: 'MTIX',
            name: 'Master Tiktok Indonesia',
            bank_accounts: [],
            fallback_bank_accounts: [{ bank: 'BRI', account_number: '999000', account_name: 'Toko MTIX' }],
          },
          event_types: [{ id: 'et-so', code: 'SO', name: 'Seminar Offline', kind: 'seminar', active: true }],
          templates: [
            {
              event_type_id: 'et-so',
              slot: 1,
              body: 'Transfer ke:\n{bank_accounts}',
              updated_at: '2026-12-18T02:00:00.000Z',
            },
          ],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return {
          master_enabled: false,
          products: [{ code: 'MTIX', name: 'Master Tiktok Indonesia', bank_accounts: [] }],
          summary_by_product: [],
          auto_rules: [],
          items: [],
        }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)

    // Awalnya memakai fallback OrderOnline (BRI) di ringkasan & Live Preview
    expect(await screen.findByText(/Rekening Bank Produk \(MTIX\)/)).toBeDefined()
    expect(screen.getByText('Fallback OrderOnline (1)')).toBeDefined()
    expect(await screen.findByText(/Transfer ke:\s*BRI — 999000 a\.n\. Toko MTIX/)).toBeDefined()

    // Buka form terstruktur, isi rekening khusus produk MTIX, & simpan
    fireEvent.click(screen.getByRole('button', { name: 'Atur Rekening' }))
    fireEvent.change(screen.getByLabelText('Nama Bank'), { target: { value: 'BSI' } })
    fireEvent.change(screen.getByLabelText('No. Rekening'), { target: { value: '777888999' } })
    fireEvent.change(screen.getByLabelText('Atas Nama'), { target: { value: 'PT MTIX Khusus' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Rekening Produk' }))

    await waitFor(() => {
      expect(authorizedRequest).toHaveBeenCalledWith(
        '/api/follow-up/bank-accounts',
        expect.objectContaining({
          method: 'PUT',
          body: {
            product_code: 'MTIX',
            bank_accounts: [{ bank: 'BSI', account_number: '777888999', account_name: 'PT MTIX Khusus' }],
          },
        }),
      )
    })

    // Badge & Live Preview langsung berganti ke rekening produk BSI
    expect(await screen.findByText('1 Rekening Produk')).toBeDefined()
    expect(await screen.findByText(/Transfer ke:\s*BSI — 777888999 a\.n\. PT MTIX Khusus/)).toBeDefined()
  })

  it('menyisipkan placeholder {{var}} tepat di posisi kursor di tengah teks pada Template FU', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([
      { code: 'MTIX', name: 'Master Tiktok Indonesia', active: true },
    ])
    vi.mocked(authorizedRequest).mockImplementation(async (path) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-ws', code: 'WS', name: 'Workshop', kind: 'hybrid', active: true }],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul' }],
          templates: [
            { slot: 1, event_type_id: 'et-ws', body: 'Halo  acara dimulai.', updated_at: '2026-12-18T00:00:00Z' },
          ],
          default_templates: [],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return { products: [], sessions: [], batches: [], summary_by_product: [], auto_rules: [], items: [] }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)
    const welcomeArea = (await screen.findByLabelText('Welcome')) as HTMLTextAreaElement
    await waitFor(() => expect(welcomeArea.value).toBe('Halo  acara dimulai.'))

    fireEvent.focus(welcomeArea)
    welcomeArea.setSelectionRange(5, 5)
    fireEvent.select(welcomeArea)

    fireEvent.click(screen.getByRole('button', { name: '{{nama}}' }))
    await waitFor(() => expect(welcomeArea.value).toBe('Halo {{nama}} acara dimulai.'))
  })

  it('WA Gateway -> tab Nomor WA mengunci Produk sesuai Global Product Scope dan tetap tampil tanpa cakupan', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([
      { code: 'MTIX', name: 'Master Tiktok Indonesia', active: true },
      { code: 'AIRV', name: 'AI Revolusioner', active: true },
    ])
    vi.mocked(authorizedRequest).mockImplementation(async (path) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'AIRV', name: 'AI Revolusioner' },
          event_types: [{ id: 'et-ws', code: 'WS', name: 'Workshop', kind: 'hybrid', active: true }],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul' }],
          templates: [],
          default_templates: [],
        }
      }
      if (path === '/api/follow-up/devices') {
        return {
          devices: [
            {
              id: 'dev-airv',
              provider: 'woowa',
              scope_type: 'product',
              advertiser_id: null,
              advertiser_code: null,
              advertiser_name: null,
              product_id: 'p-airv',
              product_code: 'AIRV',
              product_name: 'AI Revolusioner',
              label: 'Tiktok AIRV',
              has_token: true,
              device_number: '6281234567890',
              device_name: null,
              device_status: 'connect',
              device_quota: null,
              device_package: null,
              device_expired: null,
              last_error: null,
              last_checked_at: null,
              is_active: true,
              updated_at: '2026-12-19T00:00:00.000Z',
              can_edit: true,
            },
            {
              id: 'dev-mtix',
              provider: 'fonnte',
              scope_type: 'product',
              advertiser_id: null,
              advertiser_code: null,
              advertiser_name: null,
              product_id: 'p-mtix',
              product_code: 'MTIX',
              product_name: 'Master Tiktok Indonesia',
              label: 'MTIX CS',
              has_token: true,
              device_number: '628999999999',
              device_name: null,
              device_status: 'connect',
              device_quota: null,
              device_package: null,
              device_expired: null,
              last_error: null,
              last_checked_at: null,
              is_active: true,
              updated_at: '2026-12-19T00:00:00.000Z',
              can_edit: true,
            },
          ],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul' }],
          products: [
            { id: 'p-airv', code: 'AIRV', name: 'AI Revolusioner' },
            { id: 'p-mtix', code: 'MTIX', name: 'Master Tiktok Indonesia' },
          ],
          locked_advertiser_code: null,
          can_manage_all: true,
        }
      }
      return {}
    })

    const scope: ProductScope = {
      code: 'AIRV',
      chosen: true,
      chosenAt: Date.now(),
      expiresAt: Date.now() + 3_600_000,
      options: [{ value: 'AIRV', label: 'AIRV — AI Revolusioner', name: 'AI Revolusioner' }],
      loading: false,
      error: null,
      reload: vi.fn(),
      choose: vi.fn(),
      selectedLabel: 'AIRV — AI Revolusioner',
      pickerOpen: false,
      openPicker: vi.fn(),
      closePicker: vi.fn(),
      configBypass: false,
      openConfigBypass: vi.fn(),
    }

    render(
      <ProductScopeContext.Provider value={scope}>
        <FollowUpTemplatePage />
      </ProductScopeContext.Provider>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Nomor WA' }))
    expect(await screen.findByText('Tiktok AIRV')).toBeDefined()
    expect(screen.queryByText('MTIX CS')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ Tambah Nomor WA' }))
    expect(screen.getByText('AIRV — AI Revolusioner')).toBeDefined()
    expect(screen.queryByLabelText('Produk')).toBeNull()
  })

  it('menampilkan switch Override Teks Follow Up Default untuk pengiklan (read-only Default Produk saat OFF)', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([{ code: 'MTIX', name: 'Master Tiktok Indonesia', active: true }])
    vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
      if (path === '/api/follow-up-templates' && options?.method === 'PUT') return { saved: true }
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-ws', code: 'WS', name: 'Workshop', kind: 'hybrid', active: true }],
          advertisers: [{ id: 'adv-1', code: '01', name: 'Zul' }],
          locked_advertiser_code: '01',
          templates: [],
          default_templates: [
            { slot: 1, event_type_id: 'et-ws', body: 'Teks Default Produk {{nama}}', updated_at: '2026-12-19T00:00:00Z' },
          ],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return { products: [], sessions: [], batches: [], summary_by_product: [], auto_rules: [], items: [] }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)
    const overrideSwitch = await screen.findByRole('switch', { name: 'Override Teks Follow Up Default' })
    expect(overrideSwitch.getAttribute('aria-checked')).toBe('false')

    const welcomeArea = screen.getByLabelText('Welcome') as HTMLTextAreaElement
    await waitFor(() => expect(welcomeArea.value).toBe('Teks Default Produk {{nama}}'))
    expect(welcomeArea.disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Simpan Template' })).toBeNull()

    // Nyalakan Override -> textarea bisa diedit dan Simpan Template muncul
    fireEvent.click(overrideSwitch)
    expect(overrideSwitch.getAttribute('aria-checked')).toBe('true')
    expect(welcomeArea.disabled).toBe(false)
    expect(screen.getByRole('button', { name: 'Simpan Template' })).toBeDefined()
  })

  it('menampilkan {{venue}} dengan tooltip hover, modal Lihat Penjelasan, & menghapus paragraf keterangan panjang', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([{ code: 'MTIX', name: 'Master Tiktok Indonesia', active: true }])
    vi.mocked(authorizedRequest).mockImplementation(async (path) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [{ id: 'et-ws', code: 'WS', name: 'Workshop', kind: 'hybrid', active: true }],
          advertisers: [],
          templates: [],
          default_templates: [],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return { products: [], sessions: [], batches: [], summary_by_product: [], auto_rules: [], items: [] }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)
    const venueBtn = await screen.findByRole('button', { name: '{{venue}}' })
    expect(venueBtn.getAttribute('title')).toContain('Hotel untuk seminar / Zoom untuk webinar')
    expect(screen.queryByRole('button', { name: '{{lokasi}}' })).toBeNull()
    expect(screen.queryByText(/terisi otomatis dari Kalender Event sesuai batch/)).toBeNull()

    fireEvent.mouseEnter(venueBtn)
    expect(screen.getByRole('tooltip').textContent).toContain('Hotel untuk seminar / Zoom untuk webinar')
    fireEvent.mouseLeave(venueBtn)

    fireEvent.click(screen.getByRole('button', { name: 'Lihat Penjelasan' }))
    expect(await screen.findByText('Penjelasan Variabel Dinamis')).toBeDefined()
    expect(screen.getByText(/Jam mulai acara \+ zona waktu/)).toBeDefined()
  })

  it('menampilkan filter Jenis Acara pada Broadcast Manual dan preview Zoom untuk template Webinar', async () => {
    vi.mocked(supabaseSelect).mockResolvedValue([{ code: 'MTIX', name: 'Master Tiktok Indonesia', active: true }])
    vi.mocked(authorizedRequest).mockImplementation(async (path) => {
      if (typeof path === 'string' && path.startsWith('/api/follow-up-templates')) {
        return {
          product: { code: 'MTIX', name: 'Master Tiktok Indonesia' },
          event_types: [
            { id: 'et-sem', code: 'SM', name: 'Seminar Offline', kind: 'seminar', active: true },
            { id: 'et-web', code: 'WB', name: 'Webinar Online', kind: 'webinar', active: true },
          ],
          advertisers: [],
          templates: [
            { event_type_id: 'et-web', advertiser_id: null, slot: 1, label: 'Welcome', body: 'Lokasi: {{venue}}', updated_at: '', updated_by: null },
          ],
          default_templates: [],
        }
      }
      if (typeof path === 'string' && path.startsWith('/api/follow-up/queue')) {
        return {
          products: [{ code: 'MTIX', name: 'Master Tiktok Indonesia' }],
          sessions: [{ code: 'S1', name: 'Sesi 1' }],
          batches: ['5'],
          event_types: ['Seminar Offline', 'Webinar Online'],
          summary_by_product: [],
          auto_rules: [],
          items: [],
        }
      }
      if (path === '/api/follow-up/broadcast') {
        return {
          dry_run: true,
          product_code: 'MTIX',
          product_name: 'Master Tiktok Indonesia',
          matched_count: 4,
          eligible_count: 4,
          invalid_phone_count: 0,
          skipped_duplicate_phone_count: 0,
          by_batch: [{ batch: '5', count: 4 }],
          preview_message: 'Halo Webinar',
          sample: [],
        }
      }
      return {}
    })

    render(<FollowUpTemplatePage />)
    await screen.findByRole('option', { name: 'Webinar Online' })
    fireEvent.change(screen.getByLabelText('Jenis Acara'), { target: { value: 'WB' } })
    expect(await screen.findByText(/Lokasi: Zoom Meeting/)).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Broadcast Manual' }))
    fireEvent.click(await screen.findByRole('button', { name: /Webinar Online/ }))
    fireEvent.change(screen.getByLabelText('Isi Pesan Broadcast'), {
      target: { value: 'Halo {{nama}}, link Zoom {{venue}}' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cek Jumlah Penerima' }))

    await waitFor(() => {
      expect(authorizedRequest).toHaveBeenCalledWith(
        '/api/follow-up/broadcast',
        expect.objectContaining({
          body: expect.objectContaining({
            event_types: ['Webinar Online'],
          }),
        }),
      )
    })
  })
})
