/**
 * Public landing page at `/` - the one screen a visitor sees before signing in.
 *
 * It is deliberately **outside** the auth gates (like `/u/<username>`): the
 * marketing copy has to render for someone with no session. A visitor who *is*
 * signed in is sent straight to their week, so the page never replaces the app.
 *
 * Everything here is static: no Supabase reads, no loading states. The week
 * preview on the right is built from the real `Avatar` and `GymNameChip`
 * primitives (and real gym names) so it looks exactly like the product, and it
 * is labelled "Sample" so nobody mistakes it for live data.
 */
import { Link, Navigate } from 'react-router-dom'
import { ThemeToggle } from '../components/ThemeToggle'
import {
  Avatar,
  GymNameChip,
  PageLoader,
  ghostButtonClass,
  primaryButtonClass,
  secondaryButtonClass,
} from '../components/ui'
import { useAuth } from '../hooks/useAuth'
import type { Profile } from '../types'

/** Placeholder climbers for the preview card. Ids pick the avatar hue. */
const SAMPLE_PEOPLE: Record<'mara' | 'diego' | 'ana' | 'kai', Profile> = {
  mara: {
    id: 'sample-mara',
    username: 'mara',
    display_name: 'Mara',
    visibility: 'private',
    created_at: '',
    updated_at: '',
  },
  diego: {
    id: 'sample-diego',
    username: 'diego',
    display_name: 'Diego',
    visibility: 'private',
    created_at: '',
    updated_at: '',
  },
  ana: {
    id: 'sample-ana',
    username: 'ana',
    display_name: 'Ana',
    visibility: 'private',
    created_at: '',
    updated_at: '',
  },
  kai: {
    id: 'sample-kai',
    username: 'kai',
    display_name: 'Kai',
    visibility: 'private',
    created_at: '',
    updated_at: '',
  },
}

interface SampleSession {
  climber: Profile
  /** Verbatim from the real card: exact times or a slot label pair. */
  time: string
  gym: string
  note?: string
}

/** Three days of a plausible week, using gyms from the seeded list. */
const SAMPLE_WEEK: Array<{ day: string; date: string; sessions: SampleSession[] }> = [
  {
    day: 'Mon',
    date: '12',
    sessions: [{ climber: SAMPLE_PEOPLE.mara, time: '18:30 – 21:00', gym: 'Power Up TS' }],
  },
  {
    day: 'Tue',
    date: '13',
    sessions: [
      {
        climber: SAMPLE_PEOPLE.diego,
        time: '07:00 – 09:00',
        gym: 'Boulder Space',
        note: 'Sunrise session before work',
      },
      {
        climber: SAMPLE_PEOPLE.ana,
        time: 'Opening – Closing',
        gym: 'Flow State Bouldering',
      },
    ],
  },
  {
    day: 'Wed',
    date: '14',
    sessions: [
      {
        climber: SAMPLE_PEOPLE.kai,
        time: '19:00 – 22:00',
        gym: 'Either Hangar 8 or Climb Shack',
      },
    ],
  },
]

const FEATURES = [
  {
    icon: '🗓️',
    title: 'A rolling seven-day view',
    body: 'Jump a week at a time - every window has its own link.',
  },
  {
    icon: '🧗',
    title: 'Sessions in seconds',
    body: 'Pick a gym from the curated list or type your own, choose exact times or a label like "Opening", add a note, done.',
  },
  {
    icon: '🔀',
    title: 'Either X or Y',
    body: 'Still deciding? Post two gyms, or "Not sure yet" - the session still shows up and the thread settles it.',
  },
  {
    icon: '🔒',
    title: 'Private by default',
    body: 'Only accepted friends see your week. Go public when you want to appear on the climbers feed - and switch back any time.',
  },
  {
    icon: '🌐',
    title: "See who's going where",
    body: 'The feed groups sessions by day and gym, or shows a month of avatar dots. Every session has a thread, and every climber a wall.',
  },
  {
    icon: '📊',
    title: 'Stats that count plans',
    body: 'Sessions, active days, week streaks, a 13-week heatmap, and where you climb most. No hours, no leaderboards.',
  },
]

const STEPS = [
  {
    title: 'Make an account',
    body: 'Email, password, a username, and how public you want to be. About a minute, no app to install.',
  },
  {
    title: 'Post your plans',
    body: 'Gym, day, and a time window - exact clock times or a rough "Opening". Add a note if there is more to say.',
  },
  {
    title: "See who's in",
    body: "Your week fills up with friends' sessions. Comment to say you're coming, then show up.",
  },
]

const PRIVACY_POINTS = [
  'Only accepted friends can see your sessions.',
]


export default function Landing() {
  const { session, loading } = useAuth()

  // One frame of a spinner beats a flash of the marketing page for someone who
  // is already signed in; `getSession()` reads local storage, so this is quick.
  if (loading) return <PageLoader label="Loading climbcal…" />
  if (session) return <Navigate to="/week" replace />

  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-10 border-b border-zinc-800/70 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2 rounded-lg px-1 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-600"
          >
            <span className="text-xl" aria-hidden="true">
              🧗
            </span>
            <span className="text-lg font-semibold tracking-tight text-zinc-100">
              climbcal
              <span className="ml-1 text-xs font-semibold tracking-tight text-zinc-400">
                (alpha)
              </span>
            </span>
          </Link>

          <nav className="flex items-center gap-1 sm:gap-2">
            {/* The in-page links and the header's "Get started" are desktop-only:
                on a phone the hero call to action is one scroll away, and this
                row has to fit a 320px screen without wrapping. The wrappers own
                the responsive `display`, because the shared button classes
                already set `inline-flex` and would win over a bare `hidden`. */}
            <div className="hidden items-center gap-1 sm:flex">
              <a href="#features" className={`${ghostButtonClass} whitespace-nowrap`}>
                Features
              </a>
              <a href="#how-it-works" className={`${ghostButtonClass} whitespace-nowrap`}>
                How it works
              </a>
            </div>
            <ThemeToggle />
            <Link to="/login" className={`${secondaryButtonClass} whitespace-nowrap`}>
              Sign in
            </Link>
            <div className="hidden sm:block">
              <Link to="/login?mode=signup" className={primaryButtonClass}>
                Get started
              </Link>
            </div>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero ------------------------------------------------------------- */}
        <section className="mx-auto grid w-full max-w-6xl gap-10 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:pb-24 lg:pt-16">
          <div>
            <h1 className="mt-5 text-4xl font-semibold tracking-tight text-zinc-100 sm:text-5xl">
              <span className="text-emerald-400">Who</span> is climbing, <span className="text-emerald-400">where</span>, and <span className="text-emerald-400">when?</span>
            </h1>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-zinc-400">
              Post the sessions you are
              planning, then see everyone else's gym, time window, and who is coming - without
              scrolling back through the group chat.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link to="/login?mode=signup" className={`${primaryButtonClass} px-4 py-2.5 text-base`}>
                Create a free account
              </Link>
              <Link to="/login" className={`${secondaryButtonClass} px-4 py-2.5 text-base`}>
                Sign in
              </Link>
            </div>
          </div>

          <WeekPreview />
        </section>

        {/* Features --------------------------------------------------------- */}
        <section
          id="features"
          aria-labelledby="features-heading"
          className="scroll-mt-20 border-t border-zinc-800/70 bg-zinc-900/20"
        >
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-400">
              What it does
            </p>
            <h2
              id="features-heading"
              className="mt-2 max-w-2xl text-3xl font-semibold tracking-tight text-zinc-100"
            >
              Everything the group chat keeps losing
            </h2>
            <p className="mt-3 max-w-2xl text-zinc-400">
              Plans buried under memes, three people asking "so, are we climbing?" - climbcal keeps
              the week in one place, and keeps it small.
            </p>

            <ul className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <li
                  key={feature.title}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 shadow-sm shadow-black/20"
                >
                  <span className="text-2xl" aria-hidden="true">
                    {feature.icon}
                  </span>
                  <h3 className="mt-3 text-base font-semibold text-zinc-100">{feature.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{feature.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How it works ----------------------------------------------------- */}
        <section
          id="how-it-works"
          aria-labelledby="how-heading"
          className="scroll-mt-20 border-t border-zinc-800/70"
        >
          <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-400">
              How it works
            </p>
            <h2
              id="how-heading"
              className="mt-2 max-w-2xl text-3xl font-semibold tracking-tight text-zinc-100"
            >
              From "anyone climbing?" to "see you at 7"
            </h2>

            <ol className="mt-9 grid gap-4 sm:grid-cols-3">
              {STEPS.map((step, index) => (
                <li
                  key={step.title}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 shadow-sm shadow-black/20"
                >
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white"
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                  <h3 className="mt-3 text-base font-semibold text-zinc-100">{step.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Closing call to action ------------------------------------------- */}
        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <div className="rounded-2xl border border-emerald-900/60 bg-emerald-950/30 px-6 py-10 text-center shadow-sm shadow-black/20">
            <p className="text-3xl" aria-hidden="true">
              🧗‍♀️
            </p>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-100 sm:text-3xl">
              See you at the wall.
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-zinc-400">
              Post your next session and let the group know where to be. It takes less time than
              sending one more "anyone climbing tonight?".
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link to="/login?mode=signup" className={`${primaryButtonClass} px-4 py-2.5 text-base`}>
                Create a free account
              </Link>
              <Link to="/login" className={`${ghostButtonClass} text-base`}>
                I already have an account
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-800/70">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-zinc-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            <span aria-hidden="true">🧗</span> climbcal (alpha) - a shared climbing calendar for a
            friend group.
          </p>
          <nav className="flex items-center gap-4">
            <a href="#features" className="py-1 hover:text-zinc-300">
              Features
            </a>
            <a href="#how-it-works" className="py-1 hover:text-zinc-300">
              How it works
            </a>
            <Link to="/login" className="py-1 hover:text-zinc-300">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}

/**
 * The product, shown with the real primitives: the same avatar chips, gym brand
 * colours, time formatting and card shapes the week page uses.
 */
function WeekPreview() {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 shadow-xl shadow-black/20 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-zinc-100">This week</p>
        </div>
      </div>

      <div className="mt-4">
        {SAMPLE_WEEK.map((day) => (
          <div
            key={day.day}
            className="flex gap-3 border-t border-zinc-800 py-3 first:border-t-0 first:pt-0"
          >
            <div className="w-9 shrink-0 pt-0.5 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                {day.day}
              </p>
              <p className="text-sm font-semibold text-zinc-200">{day.date}</p>
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              {day.sessions.map((session) => (
                <div
                  key={`${day.day}-${session.climber.id}`}
                  className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-950/40 p-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Avatar profile={session.climber} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-zinc-100">
                        {session.climber.display_name}
                      </p>
                      <GymNameChip name={session.gym} className="mt-0.5" />
                    </div>
                  </div>
                  <p className="mt-1.5 text-xs font-medium text-emerald-300">{session.time}</p>
                  {session.note ? (
                    <p className="mt-0.5 truncate text-xs text-zinc-500">{session.note}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

