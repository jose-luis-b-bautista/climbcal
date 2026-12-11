import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ErrorBanner,
  Field,
  Notice,
  Spinner,
  ghostButtonClass,
  inputClass,
  primaryButtonClass,
} from '../components/ui'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  if (!isSupabaseConfigured) return null // SetupRequired handled by parent routes

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setBusy(true)

    const redirectTo = `${window.location.origin}/reset-password`
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo,
    })
    setBusy(false)

    if (resetError) {
      setError(resetError.message)
      return
    }

    setSent(true)
  }

  return (
    <div className="relative mx-auto flex min-h-svh w-full max-w-md flex-col justify-center px-4 py-12">
      <Link
        to="/"
        className={`${ghostButtonClass} absolute left-4 top-4`}
        aria-label="Back to the climbcal home page"
      >
        <span aria-hidden="true">←</span> Back
      </Link>
      <div className="mb-6 text-center">
        <p className="text-3xl" aria-hidden="true">
          🧗
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">climbcal</h1>
        <p className="mt-1 text-sm text-zinc-400">
          See who is climbing, where, and when.
        </p>
      </div>

      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
        {sent ? (
          <div className="space-y-3">
            <Notice tone="success">
              Check your inbox - follow the link to choose a new password.
            </Notice>
            <div className="rounded-lg border border-zinc-700 bg-zinc-950/60 p-3 text-xs text-zinc-400">
              The email will come from <code className="font-mono">noreply@mail.app.supabase.io</code> with subject
              <code className="font-mono">Reset your password</code>.
            </div>
            <Link to="/login" className={`${primaryButtonClass} w-full text-center`}>
              Back to sign in
            </Link>
          </div>
        ) : (
          <>
            {error ? <ErrorBanner message={error} /> : null}
            <form onSubmit={handleSubmit} className="space-y-4">
              <Field label="Email" htmlFor="forgot-email">
                <input
                  id="forgot-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className={inputClass}
                />
              </Field>

              <button type="submit" disabled={busy} className={`${primaryButtonClass} w-full flex items-center justify-center gap-2`}>
                {busy ? (
                  <>
                    <Spinner className="h-4 w-4" />
                    Sending…
                  </>
                ) : (
                  'Send reset link'
                )}
              </button>
            </form>
            <p className="mt-4 text-center text-sm text-zinc-400">
              <Link to="/login" className="underline hover:text-zinc-200">
                Remembered it? Sign in
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  )
}