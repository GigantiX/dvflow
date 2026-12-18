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

it('runs chunked 30-day backfill across batches and pages until complete', async () => {
  const syncPayloads: Array<Record<string, unknown>> = []
  vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
    if (path === '/api/integrations/orderonline/sync' && options?.method === 'POST') {
      const body = (options.body ?? {}) as Record<string, unknown>
      syncPayloads.push(body)
      if (body.page === 1 && (body.skip_order_ids as string[]).length === 0) {
        return {
          checked: 1,
          synced: 6,
          results: [
            {
              scanned: 50,
              synced: 6,
              noop: 0,
              error: null,
              backfill: {
                page: 1,
                next_page: 1,
                has_more: true,
                attempted_order_ids: ['O1', 'O2', 'O3', 'O4', 'O5', 'O6'],
                skipped: 0,
                reached_cutoff: false,
              },
            },
          ],
        }
      }
      if (body.page === 1) {
        return {
          checked: 1,
          synced: 1,
          results: [
            {
              scanned: 50,
              synced: 1,
              noop: 0,
              error: null,
              backfill: {
                page: 1,
                next_page: 2,
                has_more: true,
                attempted_order_ids: ['O7'],
                skipped: 1,
                reached_cutoff: false,
              },
            },
          ],
        }
      }
      return {
        checked: 1,
        synced: 2,
        results: [
          {
            scanned: 10,
            synced: 2,
            noop: 1,
            error: null,
            backfill: {
              page: 2,
              next_page: null,
              has_more: false,
              attempted_order_ids: ['O8', 'O9'],
              skipped: 0,
              reached_cutoff: true,
            },
          },
        ],
      }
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
          sync_state: null,
        },
      ],
    }
  })

  render(<IntegrationsPage />)
  await screen.findByText('DV02')
  fireEvent.click(screen.getByRole('button', { name: 'Backfill 30 Hari' }))
  await screen.findByText(/Backfill 30 Hari — DV02/)
  fireEvent.click(screen.getByRole('button', { name: 'Mulai Backfill 30 Hari' }))

  await screen.findByText(/Backfill 30 hari selesai dalam 3 batch\./)
  expect(syncPayloads).toEqual([
    { connection_id: 'conn-dv02', lookback_days: 30, page: 1, skip_order_ids: [] },
    {
      connection_id: 'conn-dv02',
      lookback_days: 30,
      page: 1,
      skip_order_ids: ['O1', 'O2', 'O3', 'O4', 'O5', 'O6'],
    },
    { connection_id: 'conn-dv02', lookback_days: 30, page: 2, skip_order_ids: [] },
  ])
})

it('auto-retries 30-day backfill after rate-limit delay from OrderOnline without restarting from page 1', async () => {
  const syncPayloads: Array<Record<string, unknown>> = []
  let callCount = 0
  vi.mocked(authorizedRequest).mockImplementation(async (path, options) => {
    if (path === '/api/integrations/orderonline/sync' && options?.method === 'POST') {
      callCount += 1
      syncPayloads.push((options.body ?? {}) as Record<string, unknown>)
      if (callCount === 1) {
        return {
          checked: 1,
          synced: 2,
          results: [
            {
              scanned: 50,
              synced: 2,
              noop: 0,
              error: 'DETAIL_HTTP_429',
              cooldown: true,
              retry_after_seconds: 1,
              backfill: {
                page: 1,
                next_page: 1,
                has_more: true,
                attempted_order_ids: ['O1', 'O2'],
                skipped: 0,
                reached_cutoff: false,
              },
            },
          ],
        }
      }
      return {
        checked: 1,
        synced: 1,
        results: [
          {
            scanned: 50,
            synced: 1,
            noop: 0,
            error: null,
            cooldown: false,
            retry_after_seconds: null,
            backfill: {
              page: 1,
              next_page: null,
              has_more: false,
              attempted_order_ids: ['O3'],
              skipped: 0,
              reached_cutoff: true,
            },
          },
        ],
      }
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
          sync_state: null,
        },
      ],
    }
  })

  render(<IntegrationsPage />)
  await screen.findByText('DV02')
  fireEvent.click(screen.getByRole('button', { name: 'Backfill 30 Hari' }))
  fireEvent.click(screen.getByRole('button', { name: 'Mulai Backfill 30 Hari' }))

  await screen.findByText(/sesuai header OrderOnline/)
  await screen.findByText(/Backfill 30 hari selesai dalam 2 batch\./, {}, { timeout: 4000 })
  expect(syncPayloads).toEqual([
    { connection_id: 'conn-dv02', lookback_days: 30, page: 1, skip_order_ids: [] },
    { connection_id: 'conn-dv02', lookback_days: 30, page: 1, skip_order_ids: ['O1', 'O2'] },
  ])
})
