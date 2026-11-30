/**
 * The landing page is the one screen a visitor sees with no session, so this
 * test covers what that has to mean: the pitch renders outside the app shell,
 * both calls to action lead to the auth screen (the primary one opening the
 * create-account tab), the signed-in visitor is forwarded to their week instead
 * of seeing marketing copy again, and an unknown URL falls back here.
 */
import type { Session } from '@supabase/supabase-js'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { AuthProvider } from '../hooks/useAuth'
import { THEME_STORAGE_KEY, ThemeProvider } from '../hooks/useTheme'
import { makeTestSession } from '../test/supabaseMock'

/** The row `AuthProvider` reads for a signed-in visitor (see the redirect test). */
const state = vi.hoisted(() => ({
  session: null as Session | null,
  profile: {
    id: '11111111-1111-1111-1111-111111111111',
    username: 'luis',
    display_name: 'Luis',
    visibility: 'private' as const,
    created_at: '2026-09-01T10:00:00.000Z',
    updated_at: '2026-09-01T10:00:00.000Z',
  },
}))

vi.mock('../lib/supabase', async () => {
  const { createSupabaseMock } = await import('../test/supabaseMock')
  return {
    isSupabaseConfigured: true,
    supabase: createSupabaseMock(
      ({ table, filters }) =>
        // The profile *row* lookup (`.eq('id', …).maybeSingle()`) is the only
        // read that expects a single object; every list read gets an empty one.
        table === 'profiles' && typeof filters.id === 'string'
          ? { data: state.profile, error: null }
          : { data: [], error: null },
      () => state.session,
    ),
  }
})

function renderApp(path = '/') {
  // Same provider nesting as main.tsx.
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('<Landing />', () => {
  beforeEach(() => {
    window.localStorage.clear()
    state.session = null
  })

  it('explains what climbcal is to a visitor with no account', async () => {
    renderApp()

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Who is climbing, where, and when?',
      }),
    ).toBeTruthy()

    // The pitch is readable without the app shell: no nav, no sign out.
    expect(screen.queryByRole('link', { name: 'Public Feed' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()

    // Both ways in lead to the auth screen; every create-account call to
    // action asks for the sign-up tab.
    const createLinks = screen.getAllByRole('link', { name: 'Create a free account' })
    expect(createLinks.length).toBeGreaterThan(0)
    for (const link of createLinks) expect(link.getAttribute('href')).toBe('/login?mode=signup')
    const signInLinks = screen.getAllByRole('link', { name: 'Sign in' })
    expect(signInLinks.length).toBeGreaterThan(0)
    for (const link of signInLinks) expect(link.getAttribute('href')).toBe('/login')

    // The feature sections are real headings, and the preview uses the seeded
    // gym names (so the sample looks like the product).
    expect(
      screen.getByRole('heading', { level: 2, name: 'Everything the group chat keeps losing' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('heading', { level: 2, name: 'From "anyone climbing?" to "see you at 7"' }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'Either X or Y' })).toBeTruthy()

    expect(screen.getByText('Power Up TS')).toBeTruthy()
    expect(screen.getByText('Opening – Closing')).toBeTruthy()
    expect(screen.getByText('Either Hangar 8 or Climb Shack')).toBeTruthy()
  })

  it('offers the theme switch before signing in', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')

    renderApp()

    const toggle = await screen.findByRole('button', { name: 'Switch to light mode' })
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    fireEvent.click(toggle)

    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toBeTruthy()
  })

  it('sends a signed-in visitor straight to their week', async () => {
    state.session = makeTestSession()

    renderApp()

    expect(await screen.findByRole('heading', { name: 'Climbing calendar' })).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 1, name: /Who is climbing/ })).toBeNull()
  })

  it('is where an unknown URL lands', async () => {
    renderApp('/not-a-page')

    expect(
      await screen.findByRole('heading', { level: 1, name: /Who is climbing, where, and when/ }),
    ).toBeTruthy()
  })
})
