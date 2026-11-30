/**
 * The auth screen is the first thing a new visitor sees, so it needs the theme
 * switch (and the theme switch needs a provider above it).
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../hooks/useAuth'
import { THEME_STORAGE_KEY, ThemeProvider } from '../hooks/useTheme'
import Login from './Login'

// No session here, otherwise <Login> redirects to the week view.
vi.mock('../lib/supabase', async () => {
  const { createSupabaseMock } = await import('../test/supabaseMock')
  return {
    isSupabaseConfigured: true,
    supabase: createSupabaseMock(() => ({ data: null, error: null }), null),
  }
})

function renderLogin(path = '/login') {
  // Same provider nesting as main.tsx.
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <Login />
        </AuthProvider>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('<Login />', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('offers the theme switch before signing in', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')

    renderLogin()

    expect(await screen.findByRole('heading', { name: 'climbcal' })).toBeTruthy()
    expect(screen.getByLabelText('Email')).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeTruthy()

    // The landing page is one click away, and the logo screen still offers it.
    expect(
      screen.getByRole('link', { name: 'Back to the climbcal home page' }).getAttribute('href'),
    ).toBe('/')

    // Seeded dark preference ⇒ the switch offers light mode.
    const toggle = screen.getByRole('button', { name: 'Switch to light mode' })
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    fireEvent.click(toggle)

    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toBeTruthy()
  })

  it('opens on the create-account tab that the landing page links to', async () => {
    renderLogin('/login?mode=signup')

    expect(await screen.findByLabelText('Email')).toBeTruthy()
    // The password hint only exists on the sign-up form.
    expect(screen.getByText('At least 6 characters.')).toBeTruthy()
  })
})