import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { RequireAuth, RequireProfile } from './components/ProtectedRoute'
import Admin from './pages/Admin'
import Feed from './pages/Feed'
import Friends from './pages/Friends'
import Landing from './pages/Landing'
import Login from './pages/Login'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import Onboarding from './pages/Onboarding'
import Settings from './pages/Settings'
import SharedProfile from './pages/SharedProfile'
import Stats from './pages/Stats'
import Wall from './pages/Wall'
import Week from './pages/Week'

export default function App() {
  return (
    <Routes>
      {/* Public on purpose: the marketing page a visitor lands on before
          signing in. A signed-in visitor is redirected to their week by the
          page itself, so this route stays outside both auth gates. */}
      <Route path="/" element={<Landing />} />

      {/* Public: share link - anyone can open. */}

      {/* Public: forgot password - anyone can request a reset link. */}
      <Route path="/forgot-password" element={<ForgotPassword />} />

      {/* Public: reset password - lands here after clicking the reset link in email.
          The supabase-js `detectSessionInUrl: true` client config automatically processes
          the hash tokens to establish a recovery session. */}
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* Public on purpose: a share link has to open for someone who has not
          signed up, so this route sits outside both auth gates. */}
      <Route path="/u/:username" element={<SharedProfile />} />

      <Route path="/login" element={<Login />} />

      {/* Session required, but onboarding is still allowed to run. */}
      <Route element={<RequireAuth />}>
        <Route path="/onboarding" element={<Onboarding />} />
      </Route>

      {/* Session + completed profile required. */}
      <Route element={<RequireProfile />}>
        <Route element={<Layout />}>
          <Route path="/week" element={<Week />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/friends" element={<Friends />} />
          <Route path="/feed" element={<Feed />} />
          {/* A climber's wall (guestbook): notes, not sessions. */}
          <Route path="/wall/:userId" element={<Wall />} />
          <Route path="/settings" element={<Settings />} />
          {/* Deliberately unlinked: reachable only by typing /admin. */}
          <Route path="/admin" element={<Admin />} />
        </Route>
      </Route>

      {/* An unknown URL is not an error page: send the visitor back through the
          landing page, which forwards signed-in climbers on to their week. */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
