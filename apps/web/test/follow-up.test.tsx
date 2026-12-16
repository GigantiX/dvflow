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
    { slot: 1, body: 'Halo {nama}, ini {jenis} {produk}. Link: {link}' },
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

    fireEvent.click(screen.getByRole('button', { name: 'F1' }))
    const preview = screen.getByText(/Halo Budi Santoso, ini Workshop Master Tiktok Indonesia/)
    expect(preview).toBeDefined()
    expect(preview.textContent).toContain('/access/MTIX/283818331')

    fireEvent.click(screen.getByRole('button', { name: 'Kirim' }))
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
    const openedUrl = String(open.mock.calls[0]?.[0] ?? '')
    expect(openedUrl.startsWith('https://api.whatsapp.com/send?phone=6281234567890&text=')).toBe(true)
    expect(openedUrl.includes('wa.me')).toBe(false)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'F1' }).className).toContain('bg-success-soft')
    })
  })

  it('order OTS tidak mengisi link tiket', async () => {
    mockContext({
      ...CONTEXT,
      order: { ...CONTEXT.order, order_id: 'OTS-000009', is_ots: true, event_type: 'Seminar Offline' },
      event_type: { code: 'SO', name: 'Seminar Offline' },
      templates: [{ slot: 1, body: 'Halo {nama}. Link: {link}' }],
    })
    render(<FollowUpModal order={{ ...ORDER, order_id: 'OTS-000009' }} onClose={() => {}} />)

    fireEvent.click(await screen.findByRole('button', { name: 'F1' }))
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
    fireEvent.click(await screen.findByRole('button', { name: 'F2' }))
    expect(screen.getByText(/Reminder batch 60 sesi Sesi - 1\./)).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Kirim via Fonnte' }))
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
    fireEvent.click(await screen.findByRole('button', { name: 'F1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Masukkan Antrean' }))
    await waitFor(() => {
      expect(vi.mocked(authorizedRequest)).toHaveBeenCalledWith(
        '/api/orders/MTIX-283818331/follow-up/enqueue',
        expect.objectContaining({ method: 'POST' }),
      )
    })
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

    expect(await screen.findByLabelText('F1')).toBeDefined()
    fireEvent.change(screen.getByLabelText('Jenis Acara'), { target: { value: 'WS' } })
    await waitFor(() => expect((screen.getByLabelText('F1') as HTMLTextAreaElement).value).toBe('Halo {nama}'))

    fireEvent.change(screen.getByLabelText('F2'), { target: { value: 'Reminder {batch}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Template' }))

    await waitFor(() => {
      expect(vi.mocked(authorizedRequest)).toHaveBeenCalledWith('/api/follow-up-templates', expect.objectContaining({
        method: 'PUT',
        body: expect.objectContaining({ productCode: 'MTIX', eventTypeCode: 'WS' }),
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
      expect((screen.getByLabelText('F1') as HTMLTextAreaElement).value).toBe('Halo {nama} MTIX')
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
    await waitFor(() => expect((screen.getByLabelText('F1') as HTMLTextAreaElement).value).toBe('Template KULI'))

    fireEvent.change(select, { target: { value: 'MTIX' } })
    await waitFor(() => expect((screen.getByLabelText('F1') as HTMLTextAreaElement).value).toBe('Template MTIX'))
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
              slot: 1,
              delay_minutes: 0,
              is_active: true,
              cancel_on_paid: true,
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
    fireEvent.click(await screen.findByRole('button', { name: 'Antrean & Auto-FU' }))

    expect(await screen.findByText('Antrean Spesifik per Produk & Jeda Manusiawi')).toBeDefined()
    expect((screen.getByLabelText('Min (detik)') as HTMLInputElement).value).toBe('15')
    expect((screen.getByLabelText('Max (detik)') as HTMLInputElement).value).toBe('25')
    expect(screen.getByText('Prioritas #1 · Paid')).toBeDefined()
    expect(screen.getByText('Status Paid (#1)')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Cek Jumlah Target' }))
    expect(await screen.findByRole('button', { name: 'Masukkan 3 Peserta ke Antrean' })).toBeDefined()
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
    fireEvent.click(screen.getByRole('button', { name: 'Nomor WA (Fonnte)' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('WA CS Dina — HP Kantor 1')
    expect(alert.textContent).toContain('6281234567899')
    expect((screen.getByLabelText('Device Token Fonnte') as HTMLInputElement).type).toBe('password')
    expect(screen.getByLabelText('Nama Nomor WA (Punya Siapa)')).toBeDefined()
  })
})
