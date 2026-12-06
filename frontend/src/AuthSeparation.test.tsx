import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as api from './lib/api'

describe('AMQUANT Global vs Indian Platform Authentication Separation', () => {
  beforeEach(() => {
    vi.spyOn(api, 'checkApiHealth').mockResolvedValue(true)
    vi.spyOn(api, 'checkAccessStatus').mockResolvedValue({ authenticated: false })
    vi.spyOn(api, 'revokeAccessSession').mockResolvedValue(undefined)
    vi.spyOn(api, 'getIndiaMarketOverview').mockResolvedValue({
      macro_snapshot: {
        rbi_repo_rate: 6.5,
        india_10y_gsec_yield: 6.82,
        t_bill_91d_yield: 6.65,
        cpi_inflation: 5.12,
        usd_inr_rate: 84.38,
        india_vix: 13.85,
        as_of_date: '2026-11-12',
        provenance_source: 'Reserve Bank of India (RBI)',
      },
      macro_history: [
        { period: '2024-Q3', repo_rate: 6.5, gsec_10y: 6.86, cpi: 3.65, usd_inr: 83.95, vix: 13.2 },
      ],
      headline_quotes: [
        { symbol: 'NIFTY 50', ticker: '^NSEI', price: 25299.35, previous_close: 25255.05, change: 44.3, change_pct: 0.18, currency: 'INR', exchange: 'NSE' },
      ],
      market_breadth: {
        total_analyzed: 5,
        advances: 3,
        declines: 2,
        unchanged: 0,
        advance_decline_ratio: 1.5,
        pct_above_50d_sma: 60.0,
        pct_above_200d_sma: 80.0,
      },
    })
    vi.spyOn(api, 'getIndiaInstruments').mockResolvedValue([])
    vi.spyOn(api, 'getIndiaBacktestStrategies').mockResolvedValue([])
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    api.setAccessSessionToken(null)
  })

  it('1-3: Landing page / is public, Global Markets opens without password, and refreshing /global does not trigger Indian auth', () => {
    window.history.pushState({}, '', '/')
    const { unmount } = render(<App initialAccessUnlocked={false} />)

    // 1. Landing page renders immediately with both cards and without PasswordGate
    expect(screen.getByRole('heading', { name: 'GLOBAL MARKETS' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'INDIAN MARKETS' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Private Access' })).not.toBeInTheDocument()

    // 2. Clicking Global Markets opens /global immediately without password
    fireEvent.click(screen.getByRole('button', { name: /Explore Global Markets/i }))
    expect(window.location.pathname).toBe('/global')
    expect(screen.getByRole('heading', { name: /Good morning/i })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Private Access' })).not.toBeInTheDocument()
    expect(api.checkAccessStatus).not.toHaveBeenCalled()

    unmount()

    // 3. Simulating browser refresh on /global
    window.history.pushState({}, '', '/global')
    render(<App initialAccessUnlocked={false} />)
    expect(screen.getByRole('heading', { name: /Good morning/i })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Private Access' })).not.toBeInTheDocument()
    expect(api.checkAccessStatus).not.toHaveBeenCalled()
  })

  it('4-6: Clicking Indian Markets navigates to Private Access screen, blocks wrong password, and opens /india after valid password', async () => {
    const verifySpy = vi
      .spyOn(api, 'verifyAccessPassword')
      .mockRejectedValueOnce(new Error('Incorrect access password. Please verify and retry.'))
      .mockResolvedValueOnce({
        ok: true,
        session_token: 'india-access-jwt',
        expires_at: '2026-12-15T00:00:00Z',
      })

    window.history.pushState({}, '', '/')
    render(<App initialAccessUnlocked={false} />)

    // 4. Click Indian Markets -> shows Private Access page before opening /india
    fireEvent.click(screen.getByRole('button', { name: /Explore Indian Markets/i }))
    expect(window.location.pathname).toBe('/india/access')

    expect(await screen.findByRole('heading', { name: 'Private Access' })).toBeInTheDocument()
    expect(
      screen.getByText('Limited Access – AMQUANT INDIA is restricted to authorised users only.')
    ).toBeInTheDocument()
    expect(screen.getByLabelText(/Enter access password/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Unlock AMQUANT/i })).toBeInTheDocument()

    // 6. Entering incorrect password keeps user on authorization screen and shows error
    const input = screen.getByLabelText(/Enter access password/i)
    fireEvent.change(input, { target: { value: 'wrong-pass' } })
    fireEvent.click(screen.getByRole('button', { name: /Unlock AMQUANT/i }))

    expect(await screen.findByText(/Incorrect access password/i)).toBeInTheDocument()
    expect(window.location.pathname).toBe('/india/access')
    expect(screen.queryByText('NSE · BSE · DERIVATIVES')).not.toBeInTheDocument()

    // 5. Entering valid password unlocks and redirects to /india
    fireEvent.change(input, { target: { value: 'correct-india-password' } })
    fireEvent.click(screen.getByRole('button', { name: /Unlock AMQUANT/i }))

    await waitFor(() => expect(verifySpy).toHaveBeenCalledWith('correct-india-password'))
    await waitFor(() => expect(window.location.pathname).toBe('/india'))
    expect(await screen.findByText('NSE · BSE · DERIVATIVES')).toBeInTheDocument()
  })

  it('7 & 10a: Directly visiting /india or /india/* subroute without authorization is blocked and preserves target post-unlock', async () => {
    vi.spyOn(api, 'verifyAccessPassword').mockResolvedValue({
      ok: true,
      session_token: 'india-access-jwt',
      expires_at: '2026-12-15T00:00:00Z',
    })

    window.history.pushState({}, '', '/india/backtest-intraday')
    render(<App initialAccessUnlocked={false} />)

    // Blocked and redirected to /india/access; IndiaApp never fetched Indian market overview
    expect(await screen.findByRole('heading', { name: 'Private Access' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/india/access')
    expect(api.getIndiaMarketOverview).not.toHaveBeenCalled()

    // Unlock redirects straight back to requested subroute /india/backtest-intraday
    fireEvent.change(screen.getByLabelText(/Enter access password/i), { target: { value: 'valid-india-pw' } })
    fireEvent.click(screen.getByRole('button', { name: /Unlock AMQUANT/i }))

    await waitFor(() => expect(window.location.pathname).toBe('/india/backtest-intraday'))
    expect(await screen.findByText('NSE · BSE · DERIVATIVES')).toBeInTheDocument()
  })

  it('10b: Refreshing /india/futures with valid backend session keeps access intact', async () => {
    vi.spyOn(api, 'checkAccessStatus').mockResolvedValue({ authenticated: true })

    window.history.pushState({}, '', '/india/futures')
    render(<App initialAccessUnlocked={false} />)

    await waitFor(() => expect(api.checkAccessStatus).toHaveBeenCalled())
    expect(await screen.findByText('NSE · BSE · DERIVATIVES')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/india/futures')
  })

  it('9 & 11: Locking / logging out of Indian Markets revokes /india access without affecting Global Markets', async () => {
    vi.spyOn(api, 'verifyAccessPassword').mockResolvedValue({
      ok: true,
      session_token: 'india-access-jwt',
      expires_at: '2026-12-15T00:00:00Z',
    })

    window.history.pushState({}, '', '/india')
    render(<App initialAccessUnlocked={false} />)

    // Unlock AMQUANT INDIA
    expect(await screen.findByRole('heading', { name: 'Private Access' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Enter access password/i), { target: { value: 'valid-india-pw' } })
    fireEvent.click(screen.getByRole('button', { name: /Unlock AMQUANT/i }))
    expect(await screen.findByText('NSE · BSE · DERIVATIVES')).toBeInTheDocument()

    // Lock Indian Markets
    fireEvent.click(screen.getByRole('button', { name: /^Lock$/i }))

    // Immediately redirected back to Private Access screen
    await waitFor(() => expect(window.location.pathname).toBe('/india/access'))
    expect(await screen.findByRole('heading', { name: 'Private Access' })).toBeInTheDocument()

    // Navigating to Global Markets from Private Access opens /global cleanly without password
    fireEvent.click(screen.getByRole('link', { name: /Global Markets/i }))
    await waitFor(() => expect(window.location.pathname).toBe('/global'))
    expect(screen.getByRole('heading', { name: /Good morning/i })).toBeInTheDocument()
  })
})
