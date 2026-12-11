import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ErrorBanner,
  Field,
  Notice,
  PageLoader,
  Spinner,
  ghostButtonClass,
  inputClass,
  primaryButtonClass,
} from '../components/ui'
import { useAuth } from '../hooks/useAuth'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

export default function ResetPassword() {
  const { session, loading } = useAuth()
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sessionResolved, setSessionResolved] = useState(false)
  // The recovery flow:
  // 1. User clicks link in email -> lands here with hash tokens
  // 2. supabase-js (detectSessionInUrl: true) picks up tokens and creates a session
  // 3. onAuthStateChange fires SIGNED_IN with that session
  // 4. useAuth sees the session -> we show the "choose new password" form
  // 5. User submits new password -> updateUser({ password }) -> signOut to clear recovery session

  // Wait for the auth listener to settle (it runs on mount in AuthProvider).
  // If we don't have a session after loading settled, no reset was in progress.
  useEffect(() => {
    if (loading) return
    setSessionResolved(true)
  }, [loading])


  if (!isSupabaseConfigured) return null // SetupRequired handled by parent routes
  if (loading) return <PageLoader label="Checking your session…" />
  if (!sessionResolved) return null

  // Password was just updated. Keep showing this even after signOut() clears
  // the recovery session, so the user actually sees the confirmation.
  if (success) {
    return (
      <div className="flex min-h-svh w-full max-w-md flex-col justify-center px-4 py-12">
        <Link
          to="/"
          className={`${ghostButtonClass} absolute left-4 top-4`}
          aria-label="Back to the climbcal home page"
        >
          <span aria-hidden="true">←</span> Back
        </Link>
        <div className="mb-6 text-center">
          <p className="text-3xl" aria-hidden="true">🧗</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">climbcal</h1>
          <p className="mt-1 text-sm text-zinc-400">See who is climbing, where, and when.</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-center space-y-3">
          <Notice tone="success">
            Password updated. You can now sign in with your new password.
          </Notice>
          <Link to="/login" className={`${primaryButtonClass} w-full text-center`}>
            Sign in
          </Link>
        </div>
      </div>
    )
  }


  // No session = no recovery tokens in the URL = user landed here directly.
  // Show a friendly message and link back to login/forgot-password.
  if (!session) {
    return (
      <div className="flex min-h-svh w-full max-w-md flex-col justify-center px-4 py-12">
        <Link
          to="/"
          className={`${ghostButtonClass} absolute left-4 top-4`}
          aria-label="Back to the climbcal home page"
        >
          <span aria-hidden="true">←</span> Back
        </Link>
        <div className="mb-6 text-center">
          <p className="text-3xl" aria-hidden="true">🧗</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">climbcal</h1>
          <p className="mt-1 text-sm text-zinc-400">See who is climbing, where, and when.</p>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-center">
          <Notice>
            No password reset in progress.{' '}
            <Link to="/forgot-password" className="underline hover:text-emerald-300">
              Request a new link
            </Link>{' '}
            or{' '}
            <Link to="/login" className="underline hover:text-emerald-300">
              sign in
            </Link>
            .
          </Notice>
        </div>
      </div>
    )
  }


  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }

    setBusy(true)
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword })
    setBusy(false)

    if (updateError) {
      setError(updateError.message)
      return
    }

    // Password updated. Clear the recovery session so the user lands on login cleanly.
    await supabase.auth.signOut()
    setSuccess(true)
  }


  return (
    <div className="flex min-h-svh w-full max-w-md flex-col justify-center px-4 py-12">
      <Link
        to="/"
        className={`${ghostButtonClass} absolute left-4 top-4`}
        aria-label="Back to the climbcal home page"
      >
        <span aria-hidden="true">←</span> Back
      </Link>
      <div className="mb-6 text-center">
        <p className="text-3xl" aria-hidden="true">🧗</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">climbcal</h1>
        <p className="mt-1 text-sm text-zinc-400">See who is climbing, where, and when.</p>
      </div>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        {error ? <ErrorBanner message={error} /> : null}
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="New password" htmlFor="reset-new-password" hint="At least 6 characters.">
            <input
              id="reset-new-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className={inputClass}
            />
          </Field>

          <Field label="Confirm new password" htmlFor="reset-confirm-password">
            <input
              id="reset-confirm-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className={inputClass}
            />
          </Field>

          <button type="submit" disabled={busy} className={`${primaryButtonClass} w-full flex items-center justify-center gap-2`}>
            {busy ? (
              <>
                <Spinner className="h-4 w-4" />
                Updating…
              </>
            ) : (
              'Update password'
            )}
          </button>
        </form>
      </div>
    </div>
  )
}
