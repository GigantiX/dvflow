// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/** Sidebar accordion single-open, simbol tiap menu, scroll terpisah, & menu akun di header. */
const sessionState = {
  profile: {
    user_id: '1',
    username: 'dev',
    role: 'owner' as const,
    role_name: 'Owner',
    permissions: [] as string[],
    display_name: 'Dev',
    avatar_emoji: null as string | null,
    advertiser_salutation: null as string | null,
  },
}

vi.mock('../src/lib/useSession', () => ({
  useSession: () => ({
    status: 'authenticated',
    profile: sessionState.profile,
  }),
}))

const { Sidebar } = await import('../src/layout/Sidebar')
const { HeaderAccountMenu, formatAccountGreeting, getTimeGreeting } = await import('../src/layout/HeaderAccountMenu')

afterEach(() => {
  cleanup()
  sessionState.profile = {
    user_id: '1',
    username: 'dev',
    role: 'owner',
    role_name: 'Owner',
    permissions: [],
    display_name: 'Dev',
    avatar_emoji: null,
    advertiser_salutation: null,
  }
})

describe('Sidebar accordion single-open & simbol menu', () => {
  it('menampilkan Dashboard di atas dan kategori bersifat collapsible (hanya 1 terbuka pada satu waktu)', () => {
    render(<MemoryRouter initialEntries={['/']}><Sidebar /></MemoryRouter>)

    // Dashboard selalu tampil di paling atas tanpa dropdown.
    const dashboardLink = screen.getByRole('link', { name: 'Dashboard' })
    expect(dashboardLink).toBeTruthy()
    expect(dashboardLink.querySelector('svg')).not.toBeNull()
    expect(dashboardLink.className.split(/\s+/)).toContain('gap-3')

    // Seluruh kategori tampil sebagai tombol accordion dalam keadaan tertutup di '/'.
    const orderBtn = screen.getByRole('button', { name: 'Order & Transaksi' })
    const opsBtn = screen.getByRole('button', { name: 'Operasional Acara' })
    expect(orderBtn.getAttribute('aria-expanded')).toBe('false')
    expect(opsBtn.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Order' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Scan QR' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Menu akun' })).toBeNull()

    // Buka kategori pertama -> item muncul beserta simbol.
    fireEvent.click(orderBtn)
    expect(orderBtn.getAttribute('aria-expanded')).toBe('true')
    const orderLink = screen.getByRole('link', { name: 'Order' })
    expect(orderLink).toBeTruthy()
    expect(orderLink.querySelector('svg')).not.toBeNull()
    expect(orderLink.className.split(/\s+/)).toContain('gap-3')

    // Buka kategori lain -> kategori sebelumnya otomatis tertutup.
    fireEvent.click(opsBtn)
    expect(opsBtn.getAttribute('aria-expanded')).toBe('true')
    expect(orderBtn.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Order' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Scan QR' })).toBeTruthy()

    // Klik kategori yang sedang terbuka -> menutupnya kembali.
    fireEvent.click(opsBtn)
    expect(opsBtn.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Scan QR' })).toBeNull()
  })

  it('otomatis membuka kategori yang memuat rute aktif saat dimuat', () => {
    render(<MemoryRouter initialEntries={['/scan-qr']}><Sidebar /></MemoryRouter>)

    const opsBtn = screen.getByRole('button', { name: 'Operasional Acara' })
    const orderBtn = screen.getByRole('button', { name: 'Order & Transaksi' })
    expect(opsBtn.getAttribute('aria-expanded')).toBe('true')
    expect(orderBtn.getAttribute('aria-expanded')).toBe('false')

    const active = screen.getByRole('link', { name: 'Scan QR' })
    expect(active.className.split(/\s+/)).toContain('bg-primary-soft')
    expect(active.className.split(/\s+/)).toContain('text-ink')
  })

  it('memiliki area scroll terpisah dan pemisah kategori jelas', () => {
    render(<MemoryRouter initialEntries={['/']}><Sidebar /></MemoryRouter>)

    const nav = screen.getByRole('navigation', { name: 'Menu utama' })
    expect(nav.className.split(/\s+/)).toEqual(expect.arrayContaining(['h-full', 'min-h-0', 'flex-col']))
    const scrollArea = nav.querySelector('.overflow-y-auto')
    expect(scrollArea).not.toBeNull()
    expect(scrollArea!.className.split(/\s+/)).toContain('min-h-0')

    const section = screen.getByRole('button', { name: 'Operasional Acara' }).closest('section')
    expect(section).not.toBeNull()
    expect(section!.className.split(/\s+/)).toEqual(expect.arrayContaining(['border-t', 'border-line']))
  })
})

describe('HeaderAccountMenu di pojok kanan atas (A105)', () => {
  it('menghitung sapaan waktu lokal dengan format Title Case dan sapaan pengiklan', () => {
    expect(getTimeGreeting(new Date(2026, 11, 6, 7, 30))).toBe('Pagi')
    expect(getTimeGreeting(new Date(2026, 11, 6, 12, 0))).toBe('Siang')
    expect(getTimeGreeting(new Date(2026, 11, 6, 16, 15))).toBe('Sore')
    expect(getTimeGreeting(new Date(2026, 11, 6, 20, 0))).toBe('Malam')
    expect(getTimeGreeting(new Date(2026, 11, 6, 2, 0))).toBe('Malam')
    expect(formatAccountGreeting('zul', new Date(2026, 11, 6, 12, 30), 'mas')).toBe('Hai Mas Zul, Selamat Siang!')
    expect(formatAccountGreeting('mas zul', new Date(2026, 11, 6, 12, 30), 'Mas')).toBe('Hai Mas Zul, Selamat Siang!')
    expect(formatAccountGreeting('budi santoso', new Date(2026, 11, 6, 8, 0), null)).toBe('Hai Budi Santoso, Selamat Pagi!')
  })

  it('menampilkan sapaan + avatar dan membuka dropdown Profil & Ganti Password serta Logout', () => {
    sessionState.profile = {
      ...sessionState.profile,
      display_name: 'zul',
      advertiser_salutation: 'mas',
    }
    render(
      <MemoryRouter initialEntries={['/']}>
        <HeaderAccountMenu now={new Date(2026, 11, 6, 13, 0)} />
      </MemoryRouter>,
    )

    const trigger = screen.getByRole('button', { name: 'Menu akun' })
    expect(trigger.textContent).toContain('Hai Mas Zul, Selamat Siang!')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('menuitem', { name: 'Profil & Ganti Password' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Logout' })).toBeTruthy()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })
})
