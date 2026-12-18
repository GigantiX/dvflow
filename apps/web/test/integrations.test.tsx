vi.mock('../src/lib/useSession', () => ({ useSession: () => ({ status: 'authenticated', profile: { role: 'developer' } }) }))
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { IntegrationsPage } from '../src/pages/config/IntegrationsPage'
import { authorizedRequest } from '../src/lib/session'
vi.mock('../src/lib/session', () => ({ authorizedRequest: vi.fn() }))
vi.mock('../src/ui/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }))
afterEach(() => { cleanup(); vi.clearAllMocks() })
it('saves a connection, clears its token and displays the generated webhook', async () => {
  vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
    if (options?.method === 'POST') return { id: 'connection1' }
    if (path.endsWith('/webhook')) return { url: 'https://dvflow.test/api/webhooks/orderonline/connection1/secret' }
    return { rows: [] }
  })
  render(<IntegrationsPage />)
  fireEvent.change(screen.getByLabelText('Nama Toko'), { target: { value: 'Toko satu' } })
  fireEvent.change(screen.getByLabelText(/Kode Toko/), { target: { value: 'TK1' } })
  fireEvent.change(screen.getByLabelText(/Personal Access Token/), { target: { value: 'test-private-token' } })
  fireEvent.click(screen.getByRole('button', { name: 'Tambah Koneksi' }))
  await waitFor(() => expect(authorizedRequest).toHaveBeenCalledWith('/api/integrations/orderonline', { method: 'POST', body: { name: 'Toko satu', slug: 'TK1', api_token: 'test-private-token', active: true } }))
  await screen.findByText(/1. URL Webhook OrderOnline/)
  expect((screen.getByLabelText(/Personal Access Token/) as HTMLInputElement).value).toBe('')
})
it('renders backup sync status and triggers manual sync per connection', async () => {
  vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
    if (path === '/api/integrations/orderonline/sync' && options?.method === 'POST') {
      return { checked: 1, synced: 2, results: [{ error: null }] }
    }
    return {
      rows: [
        {
          id: 'conn-1',
          name: 'Master TikTok',
          slug: 'MTIX',
          active: true,
          has_api_token: true,
          last_received_at: '2026-12-17T02:00:00Z',
          sync_state: {
            last_checked_at: '2026-12-17T02:05:00Z',
            last_synced_order_at: '2026-12-17T01:55:00Z',
            needs_catchup: false,
            cooldown_until: null,
            last_missing_count: 2,
            last_error: null,
          },
        },
      ],
    }
  })
  render(<IntegrationsPage />)
  await screen.findByText(/Menambal 2 order/)
  fireEvent.click(screen.getByRole('button', { name: 'Sync' }))
  await waitFor(() =>
    expect(authorizedRequest).toHaveBeenCalledWith('/api/integrations/orderonline/sync', {
      method: 'POST',
      body: { connection_id: 'conn-1' },
    }),
  )
})

it('starts 30-day background backfill and allows stopping an active background backfill', async () => {
  const syncCalls: Array<Record<string, unknown>> = []
  let active = false
  vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
    if (path === '/api/integrations/orderonline/sync' && options?.method === 'POST') {
      const body = (options.body ?? {}) as Record<string, unknown>
      syncCalls.push(body)
      if (body.cancel_backfill) {
        active = false
        return { checked: 0, synced: 0, cancelled: true, results: [] }
      }
      active = true
      return { checked: 0, synced: 0, queued: true, cooldown_until: '2026-12-18T08:30:00Z', results: [] }
    }
    return {
      rows: [
        {
          id: 'conn-dv02',
          name: 'AI Revolusioner',
          slug: 'DV02',
          active: true,
          has_api_token: true,
          last_received_at: '2026-12-18T07:00:00Z',
          sync_state: active
            ? {
                last_checked_at: '2026-12-18T07:32:00Z',
                last_synced_order_at: '2026-12-18T06:43:00Z',
                needs_catchup: false,
                cooldown_until: null,
                last_missing_count: 0,
                last_error: null,
                backfill_active: true,
                backfill_page: 4,
                backfill_synced: 120,
              }
            : null,
        },
      ],
    }
  })

  render(<IntegrationsPage />)
  await screen.findByText('DV02')
  fireEvent.click(screen.getByRole('button', { name: 'Backfill 30 Hari' }))
  await screen.findByText(/Backfill 30 Hari \(Background\) — DV02/)
  fireEvent.click(screen.getByRole('button', { name: 'Jalankan di Background' }))

  await screen.findByText(/Backfill background hal\. 4 · 120 masuk/)
  fireEvent.click(screen.getByRole('button', { name: 'Hentikan Backfill' }))

  await waitFor(() =>
    expect(syncCalls).toEqual([
      { connection_id: 'conn-dv02', lookback_days: 30, background: true },
      { connection_id: 'conn-dv02', cancel_backfill: true },
    ]),
  )
})
