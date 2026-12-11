# User profiles, public profiles & admin in climbcal

A porting guide: how climbcal models a **user profile**, a **public/shareable profile**, a
**profile wall (guestbook)**, and an **admin dashboard** on top of Supabase
(Auth + Postgres + Row Level Security), with a React/Vite frontend.

The whole design rests on one rule: **the browser is untrusted, so the database decides.**
Every "who can see / who can write" rule lives in RLS policies and `security definer`
functions. The UI only mirrors those rules for a nicer experience — it never enforces them.

> Nothing here needs a custom backend. The React app talks to Supabase directly with a
> **publishable / anon** key. RLS is the security boundary. Never ship a `service_role` key
> to the browser.

---

## 1. Mental model

Four separate ideas that are easy to conflate — keep them apart when porting:

| Concept | What it is | Where it lives |
| --- | --- | --- |
| **Account** | Supabase `auth.users` row (email + password) | Supabase Auth |
| **Profile** | App-level public identity for that account: username, display name, visibility, admin flag | `public.profiles` (1:1 with `auth.users`) |
| **Public profile** | The shareable `/u/<username>` view of a profile's data, readable **without an account** | `public.shared_profile()` RPC |
| **Wall** | A guestbook of notes *about* a profile, signed-in only | `public.profile_comments` |
| **Admin** | The same profile row with `is_admin = true`, plus RLS policies that honour it | `public.profiles.is_admin` + policies |

The **admin flag lives on the profile**, not in a separate roles table. That is enough for a
small app and keeps the RLS helpers one query wide.

---

## 2. The `profiles` table

Created in `supabase/migrations/20260919000000_init.sql`, extended by
`20260920000400_admin.sql`.

```sql
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text unique,
  display_name text,
  visibility   public.visibility not null default 'private',  -- enum: public | private
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint profiles_username_format
    check (username is null or username ~ '^[a-z0-9_]{3,24}$'),
  -- added by the admin migration:
  is_admin     boolean not null default false
);

-- Case-insensitive lookups by username (share links lower() the input).
create index profiles_username_idx on public.profiles (lower(username));
```

Key decisions:

- **`id` is the `auth.users` id** — the profile is a 1:1 extension of the auth row, not a
  separate id space. Everything that references a person (`climbs.user_id`,
  `friendships.*`, comments) points at `auth.users`, so the profile is always reachable by
  the same id.
- **`username` is nullable on purpose.** A fresh account has a profile row but no username
  yet; that "no username" state *is* the onboarding gate (see §4).
- **Format is enforced in the database**, not only in the form. The app normalises to
  lowercase `a-z0-9_`, 3–24 chars, and the `check` constraint is the backstop.
- **`visibility` defaults to `private`** — opt-in to being visible.
- **`on delete cascade`** — deleting the auth user removes the profile and everything hanging
  off it.

### 2.1 Profile row is created automatically on sign-up

```sql
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
```

Because the row always exists, the client never has to decide "create or update?" — it
`upsert`s (onboarding) or `update`s (settings). `security definer` is required because
`auth.users` is owned by Supabase and the trigger must write as the definer.

### 2.2 `updated_at` is trigger-maintained

```sql
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();
```

### 2.3 Profile RLS — read by any signed-in user, write only by owner

```sql
alter table public.profiles enable row level security;

create policy profiles_select_authenticated on public.profiles
  for select to authenticated using (true);           -- needed for search / feed names

create policy profiles_insert_self on public.profiles
  for insert to authenticated with check (id = auth.uid());

create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

grant select, insert, update, delete on public.profiles to authenticated;
```

- Reads are open **to authenticated users only** — profiles need to be searchable and
  show up as attribution on feeds.
- Writes are owner-only. There is deliberately **no admin write policy on `profiles`** in
  this codebase — the admin flag is set once from the SQL editor (`update public.profiles
  set is_admin = true where username = '<you>'`). If you want in-app promotion, add an
  `is_admin(auth.uid())` update policy; for a small team the SQL editor is safer.
- **`anon` gets nothing** on the table. The public share page goes through a function
  instead (§6), so the table itself is never exposed to the internet.

---

## 3. Auth context: the client's view of the profile

`src/hooks/useAuth.tsx` is a React context that wraps Supabase Auth and loads the profile
row once the session resolves.

```tsx
interface AuthContextValue {
  session: Session | null
  userId: string | null
  profile: Profile | null
  loading: boolean          // initial session lookup
  profileLoading: boolean   // profile row fetch in flight
  profileResolved: boolean  // fetch finished for this user id
  needsOnboarding: boolean  // signed in + resolved + no username
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}
```

Implementation notes worth copying:

- Subscribe with `supabase.auth.onAuthStateChange` **and** call `getSession()` once on
  mount (the callback does not fire for the already-persisted session).
- Track **which user id the profile was resolved for** (`resolvedForUserId`) instead of a
  plain boolean. This avoids a flash where a returning user looks brand new before the row
  has loaded:

  ```tsx
  const activeProfile = userId ? profile : null
  const profileResolved = Boolean(userId) && resolvedForUserId === userId
  const profileLoading = Boolean(userId) && !profileResolved
  const needsOnboarding = profileResolved && !activeProfile?.username
  ```

- Load with `.select('*').eq('id', userId).maybeSingle()` and always set
  `resolvedForUserId` (even on error) so the app does not hang in a loading state.
- Do all state writes **inside an async function** in the effect, not in the effect body.

---

## 4. Route gating: session gate vs. onboarding gate

`src/components/ProtectedRoute.tsx` exposes two `<Outlet/>` wrappers, composed in
`src/App.tsx`:

```tsx
export function RequireAuth() {
  const { session, loading } = useAuth()
  if (!isSupabaseConfigured) return <SetupRequired />
  if (loading) return <PageLoader label="Checking your session…" />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <Outlet />
}

export function RequireProfile() {
  const { session, loading, profileLoading, needsOnboarding } = useAuth()
  if (!isSupabaseConfigured) return <SetupRequired />
  if (loading) return <PageLoader />
  if (!session) return <Navigate to="/login" replace />
  if (profileLoading) return <PageLoader label="Loading your profile…" />
  if (needsOnboarding) return <Navigate to="/onboarding" replace />
  return <Outlet />
}
```

Route tree:

```tsx
<Routes>
  <Route path="/" element={<Landing />} />                 {/* public */}
  <Route path="/u/:username" element={<SharedProfile />} /> {/* public share page */}
  <Route path="/login" element={<Login />} />

  {/* session required, but onboarding may still run */}
  <Route element={<RequireAuth />}>
    <Route path="/onboarding" element={<Onboarding />} />
  </Route>

  {/* session + username chosen required; app shell + all real pages */}
  <Route element={<RequireProfile />}>
    <Route element={<Layout />}>
      <Route path="/week" element={<Week />} />
      <Route path="/settings" element={<Settings />} />
      {/* unlinked: reachable only by typing /admin */}
      <Route path="/admin" element={<Admin />} />
      {/* ... */}
    </Route>
  </Route>

  <Route path="*" element={<Navigate to="/" replace />} />
</Routes>
```

Why two gates: onboarding must be reachable by a signed-in user who has **no username yet**,
so it cannot sit behind `RequireProfile` (that would redirect to onboarding → itself). Every
real page sits behind `RequireProfile`, which is also where "don't bounce a returning user
through onboarding" is handled by waiting for `profileLoading` to finish.

---

## 5. Onboarding & settings: creating and editing the profile

Onboarding (`src/pages/Onboarding.tsx`) and Settings (`src/pages/Settings.tsx`) share the
same three fields and the same normalisation helper (`src/lib/format.ts`).

### 5.1 Username normalisation is one tested function

```ts
export function normaliseUsername(raw: string): { value: string } | { error: string } {
  const value = raw.trim().toLowerCase().replace(/^@/, '')
  if (value.length < 3)  return { error: 'Username must be at least 3 characters.' }
  if (value.length > 24) return { error: 'Username must be 24 characters or fewer.' }
  if (!/^[a-z0-9_]+$/.test(value)) {
    return { error: 'Usernames can only use letters, numbers and underscores.' }
  }
  return { value }
}
```

This runs **before** the write so the user gets a friendly message, while the DB `check`
constraint remains the real guarantee.

### 5.2 Onboarding inserts/upserts; settings updates

```tsx
// Onboarding — the row already exists, so upsert on id (idempotent, safe on re-run).
const { error } = await supabase.from('profiles').upsert(
  {
    id: userId,
    username: result.value,
    display_name: displayName.trim() || null,
    visibility,               // 'public' | 'private'
  },
  { onConflict: 'id' },
)
```

```tsx
// Settings — same fields, but as an update on the current row.
const { error } = await supabase
  .from('profiles')
  .update({
    username: result.value,
    display_name: displayName.trim() || null,
    visibility,
  })
  .eq('id', userId)
```

Both then call `await refreshProfile()` so the context (and every consumer) sees the new
values, and onboarding navigates to `/week`.

### 5.3 Handle the unique violation explicitly

`username` is `unique`; a duplicate arrives as Postgres error code **`23505`**. Translate it:

```tsx
if (saveError?.code === '23505') {
  setError('That username is already taken - try another one.')
  return
}
```

Do this everywhere a username can be written (onboarding + settings).

### 5.4 Settings also owns the share link

Settings renders the public share path and explains what it exposes. It only becomes a
working link when the profile is `public`:

```tsx
<ShareLink path={profileSharePath(profile.username)} />
```

```ts
export function profileSharePath(username: string): string {
  return `/u/${encodeURIComponent(username)}`
}
```

---

## 6. Public / shareable profile (`/u/<username>`)

This is the interesting part: a link that must open for someone **with no account**, without
opening the `profiles` and `climbs` tables to anonymous reads.

### 6.1 The design choice: one narrow door, not table access

Opening the tables to `anon` would hand the entire dataset (notes included) to anyone with a
browser. Instead, `supabase/migrations/20260924000000_public_profile_share.sql` adds a single
`security definer` function that reads past RLS and returns **only** a public profile's week,
with session **notes stripped**.

Properties to preserve when porting:

- **`security definer` + pinned `search_path`** — it reads as the owner and cannot be
  hijacked by schema shadowing.
- **`null` for both "unknown username" and "private profile"** — the same answer on purpose,
  so a share link cannot be used to probe whether an account exists.
- **The payload is a hand-built allow-list.** Do not `select *` into the JSON: notes, gym
  ids, and anything else you don't name never appear. (The gym name is resolved from the
  join, so the public payload exposes names, not ids.)
- **The week is passed in from the client** (`p_week_start`) so a shared link agrees with the
  visitor's calendar across timezones; it falls back to the server's week when omitted.
- **`anon` may execute this function and nothing else.** No table grants change.

```sql
create or replace function public.shared_profile(
  p_username text,
  p_week_start date default null
)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  with target as (
    select p.id, p.username, p.display_name, p.visibility, p.created_at, p.updated_at
    from public.profiles p
    where p.username is not null
      and lower(p.username) = lower(btrim(coalesce(p_username, '')))
      and p.visibility = 'public'          -- private => no row => null result
  ),
  week as (
    select coalesce(p_week_start, date_trunc('week', current_date)::date) as week_start
  )
  select case
    when not exists (select 1 from target) then null
    else jsonb_build_object(
      'profile', (select to_jsonb(t) from target t),
      'week_start', (select week_start from week),
      'sessions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'climb_date', c.climb_date,
          'start_time', c.start_time, 'end_time', c.end_time,
          'start_slot', c.start_slot, 'end_slot', c.end_slot,
          'gym_name',   coalesce(g1.name, nullif(btrim(c.custom_gym_name), '')),
          'gym_name_2', coalesce(g2.name, nullif(btrim(c.custom_gym_name_2), ''))
        ) order by c.climb_date, c.start_time nulls last, c.start_slot nulls last)
        from public.climbs c
        left join public.gyms g1 on g1.id = c.gym_id
        left join public.gyms g2 on g2.id = c.gym_id_2
        cross join week w
        where c.user_id = (select id from target)
          and c.climb_date >= w.week_start
          and c.climb_date <  w.week_start + 7
      ), '[]'::jsonb)
    )
  end;
$$;

grant usage on schema public to anon;
grant execute on function public.shared_profile(text, date) to anon, authenticated;
```

Note that `date_trunc('week', …)` and the app's `startOfWeek` both use **Monday** as the
first day; keep the two in step or the shared week and the calendar disagree.

### 6.2 The hook maps the JSON into app types

`src/hooks/useSharedProfile.ts` calls the RPC and reshapes the payload for the existing
`SessionCard`/`ClimbEntry` types:

```ts
const { data, error } = await supabase.rpc('shared_profile', {
  p_username: username,
  p_week_start: weekStart,
})
// data === null  -> notFound (unknown OR private)
// otherwise      -> data.profile, data.sessions (notes forced to null, gym ids emptied)
```

Because the payload has no note, the hook explicitly sets `note: null` and wraps gym names
into `{ id: '', name }`. A stale value can never leak through.

The page (`src/pages/SharedProfile.tsx`) sits **outside both auth gates**, brings its own
light header instead of the app shell, and switches its call-to-action by viewer:

- signed out → "Create a free account" / "Sign in" with
  `/login?next=<share path>` so the auth round-trip returns to the link;
- signed in, not the owner → "Add them as a friend" → `/friends`;
- the owner → a "this is what visitors see" notice + a copy/share control.

The client type mirrors the RPC (`src/types.ts`):

```ts
export type SharedProfilePayload = {
  profile: ProfileRow
  week_start: string
  sessions: SharedProfileSession[]   // no note field - by design
}
```

### 6.3 Redirect safety (do this if you copy the `?next=` flow)

`src/lib/routes.ts` refuses anything that is not a same-origin absolute path:

```ts
export function safeRedirectPath(value?: string | null): string | null {
  if (!value) return null
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null
  return value
}

export function loginRedirectPath({ next, from, fallback = '/week' }) {
  return safeRedirectPath(next) ?? safeRedirectPath(from) ?? fallback
}
```

This blocks `//evil.com` and `/\evil.com` (which browsers normalise to `//evil.com`) right
after a visitor types their password.

---

## 7. The profile wall (guestbook)

Each profile can have a wall of notes at `/wall/<userId>`. This is **signed-in only** and is
deliberately kept off the public share page (which stays text-free).

### 7.1 Table

```sql
create table public.profile_comments (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profile_comments_body_length check (length(btrim(body)) between 1 and 280)
);
create index profile_comments_profile_idx on public.profile_comments (profile_id, created_at);
create index profile_comments_user_idx    on public.profile_comments (user_id);
```

`profile_id` → the wall owner, `user_id` → the note's author.

### 7.2 Who may read/write is a `security definer` predicate

Keeping the rule in one function means the SELECT and INSERT policies (and the client, if it
wants) can never drift apart:

```sql
create or replace function public.can_view_wall(target uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = target
      and (
        p.id = auth.uid()              -- the climber themselves
        or p.visibility = 'public'     -- anyone, while the profile is public
        or public.are_friends(auth.uid(), p.id)  -- accepted friends
      )
  );
$$;
```

`are_friends(a, b)` is a `security definer` helper over `friendships` (§9) — it must be
`security definer` so it can read `friendships` from inside a policy without recursing into
that table's RLS.

```sql
create policy profile_comments_select_visible on public.profile_comments
  for select to authenticated using (public.can_view_wall(profile_id));

create policy profile_comments_insert_visible on public.profile_comments
  for insert to authenticated
  with check (user_id = auth.uid() and public.can_view_wall(profile_id));

create policy profile_comments_update_own on public.profile_comments
  for update to authenticated
  using (user_id = auth.uid() and public.can_view_wall(profile_id))
  with check (user_id = auth.uid() and public.can_view_wall(profile_id));

-- Moderation: the author may delete their own; the wall owner may delete any.
create policy profile_comments_delete_author_or_owner on public.profile_comments
  for delete to authenticated
  using (user_id = auth.uid() or profile_id = auth.uid());

grant select, insert, update, delete on public.profile_comments to authenticated;
```

Notes:

- **Read mirrors the profile's visibility**, not the client's guess. A private profile's wall
  is visible to the owner + accepted friends only.
- **Update freezes everything but `body`** (a trigger compares the row minus `body` /
  `updated_at`), so a note cannot be reassigned to another author or moved to another wall.
- **Moderation is local**: there is no admin queue; the wall owner is the moderator.
- The React page (`src/pages/Wall.tsx`) computes `isSelf || isFriend || target.visibility ===
  'public'` only to decide whether to show the composer; **RLS still enforces it**.

---

## 8. Admin

Admin is **not** a separate account type or table. It is a boolean on the profile plus
policies that read it, and a password-locked dashboard UI that is unlinked from navigation.

### 8.1 The flag and a reusable helper

From `supabase/migrations/20260920000400_admin.sql`:

```sql
alter table public.profiles
  add column if not exists is_admin boolean not null default false;

create or replace function public.is_admin(user_id uuid)
returns boolean language sql stable security definer
set search_path = public
as $$
  select coalesce((select is_admin from public.profiles where id = user_id), false)
$$;

grant execute on function public.is_admin(uuid) to authenticated;
```

`security definer` + pinned `search_path` lets it read `profiles` inside a policy on an
adjacent table without recursing into RLS.

Promote the first admin **once**, from the SQL editor (runs as owner, bypasses RLS):

```sql
update public.profiles set is_admin = true where username = '<you>';
```

> `auth.uid()` is `null` in the SQL editor, so `select public.is_admin(auth.uid())` there
> always returns false. That is expected; it says nothing about the app.

### 8.2 What admins may do that others cannot

Every admin power is an RLS policy, not an `if (admin)` in the UI:

```sql
-- Gyms are reference data: everyone reads, only admins write.
create policy gyms_insert_admin on public.gyms
  for insert to authenticated with check (public.is_admin(auth.uid()));
create policy gyms_update_admin on public.gyms
  for update to authenticated
  using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));
create policy gyms_delete_admin on public.gyms
  for delete to authenticated using (public.is_admin(auth.uid()));

-- Admins may read every row, so dashboard numbers are the real totals.
create policy climbs_select_admin on public.climbs
  for select to authenticated using (public.is_admin(auth.uid()));

grant insert, update, delete on public.gyms to authenticated;
```

The `feedback` table (`20270912000000_feedback.sql`) follows the same pattern:

```sql
create policy feedback_insert_authenticated on public.feedback
  for insert to authenticated with check (true);          -- anyone signed in may submit

create policy feedback_select_admin on public.feedback
  for select to authenticated using (public.is_admin(auth.uid()));

create policy feedback_update_admin on public.feedback
  for update to authenticated
  using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

create policy feedback_delete_admin on public.feedback
  for delete to authenticated
  using (public.is_admin(auth.uid()) and status in ('resolved', 'dismissed'));
```

Because policies are **permissive (OR'd)**, adding `climbs_select_admin` widens SELECT for
admins without removing the owner/friend/public rule — a non-admin keeps exactly the normal
visibility.

### 8.3 The hidden route + password is a UX lock, not security

`src/lib/admin.ts`:

```ts
export const ADMIN_PASSWORD = 'ilikepie'   // ships in the bundle — readable by anyone
const UNLOCK_KEY = 'climbcal-admin'

export function isAdminUnlocked(): boolean {
  try { return sessionStorage.getItem(UNLOCK_KEY) === 'yes' } catch { return false }
}
export function unlockAdmin(): void {
  try { sessionStorage.setItem(UNLOCK_KEY, 'yes') } catch { /* in-memory state still works */ }
}
export function lockAdmin(): void {
  try { sessionStorage.removeItem(UNLOCK_KEY) } catch { /* ignore */ }
}
```

- **`/admin` is unlinked** from the nav in `Layout.tsx`; only typing the URL reaches it.
- The route still sits behind `RequireProfile` + `Layout`, so you must be signed in first.
- The password only decides whether the dashboard **renders**. A signed-in non-admin who
  unlocks it gets a dashboard whose every write is refused by RLS (`42501`). The UI even
  turns that into a useful message:

  ```tsx
  if (error.code === '42501') {
    return 'Only admins can change the gym list. Ask an admin to set is_admin on your profile.'
  }
  ```

- Unlock lives in `sessionStorage` (per tab, gone when the browser closes) and is wrapped in
  `try/catch` because storage can throw in private mode.
- A **Lock** button calls `lockAdmin()` and flips local state back to the password form.

If your other project needs real admin security, do **not** rely on this password — gate the
whole route on the profile flag (`profile.is_admin`) *and* keep the RLS policies. The bundle
password is only there so a casual visitor doesn't stumble into a dashboard.

### 8.4 What the dashboard contains

`src/pages/Admin.tsx` is a set of small components, each querying what its policy allows:

| Section | Query | Notes |
| --- | --- | --- |
| **Numbers** | `count: 'exact', head: true` on `profiles`, public `profiles`, `gyms`, upcoming `climbs` | `head: true` counts without shipping rows |
| **Climbs** | every `climbs` row (admin SELECT policy), embedded gym names, then a second query for author profiles | `limit` + "showing N most recent" notice; search + visibility filter |
| **Feedback** | `feedback` rows, filter by status, update `status` | admin-only select/update |
| **Gyms** | reuse `useGyms()`, insert/update/delete | errors `23505` = duplicate name, `42501` = not an admin |

Two details worth copying:

- The climb list fetches **profiles separately** (`climbs.user_id` and `profiles.id` both
  reference `auth.users`, so PostgREST cannot embed one through the other). Build a
  `Record<id, Profile>` and join in memory.
- Cap the list (200) and say so. "See any row" is the feature; "read the whole table" is not.

---

## 9. Friends: the other half of "private"

Visibility ("private = accepted friends only") only works if the app can answer "are these
two friends?". That lives in `friendships`:

```sql
create table public.friendships (
  id           uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  addressee_id uuid not null references auth.users (id) on delete cascade,
  status       public.friendship_status not null default 'pending',  -- pending | accepted
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint friendships_no_self check (requester_id <> addressee_id)
);

-- One row per pair, regardless of direction: A→B and B→A can never both exist.
create unique index friendships_pair_key on public.friendships (
  (least(requester_id, addressee_id)),
  (greatest(requester_id, addressee_id))
);
```

`are_friends(a, b)` (used by the `climbs` SELECT policy and `can_view_wall`) is a
`security definer` SQL function:

```sql
create or replace function public.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a))
  );
$$;
```

The addressee-only accept rule is a trigger, so it holds even against a crafted request:

```sql
if new.status = 'accepted' and old.status <> 'accepted' and auth.uid() <> old.addressee_id then
  raise exception 'Only the addressee can accept a friend request';
end if;
```

The client hook (`src/hooks/useFriends.ts`) loads rows where you are either party, derives
`friendIds`, and exposes `sendRequest / acceptRequest / declineRequest / removeFriend /
searchProfiles`. It treats `23505` on insert as "you already have a request with this
climber".

### Visibility rule in one place

`profile_is_public(target)` (used by the `climbs` SELECT policy):

```sql
create or replace function public.profile_is_public(target uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = target and p.visibility = 'public'
  );
$$;
```

Then the read rule for a person's data is the same everywhere:

```
you are the owner  OR  you are an accepted friend  OR  the owner's profile is public
```

---

## 10. Rendering a profile: the small shared helpers

Profiles are shown all over the app (feed, cards, comments, wall, admin). Three helpers keep
the presentation consistent.

### 10.1 Name and handle (`src/lib/format.ts`)

```ts
export function displayNameOf(profile: Profile | null | undefined): string {
  if (!profile) return 'Unknown climber'
  return profile.display_name?.trim()
    || (profile.username ? `@${profile.username}` : 'Unknown climber')
}

export function usernameOf(profile: Profile | null | undefined): string | null {
  const username = profile?.username?.trim()
  return username ? `@${username}` : null
}
```

Both tolerate `null` — every surface can pass a missing profile without guarding first.

### 10.2 Initials + stable avatar colour

`initialsOf` cuts on **grapheme** boundaries (via `Intl.Segmenter` with an `Array.from`
fallback) so emoji don't render as `�`:

```ts
// "Luis" → "LU"; "Ana Maria" → "AM"; "🧗‍♀️" → "🧗‍♀️"
export function initialsOf(profile) {
  const source = profile?.display_name?.trim() || profile?.username?.trim() || ''
  if (!source) return '?'
  // ...split words, take 1-2 graphemes, never pair an emoji with a half
}
```

`avatarHueFor(id)` hashes the user id to a fixed palette index, so a climber keeps the same
colour everywhere instead of flickering on each render:

```ts
export function avatarHueFor(seed: string | null | undefined): AvatarHue {
  const key = seed ?? ''
  let hash = 0
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % 1_000_003
  }
  return AVATAR_HUES[hash % AVATAR_HUES.length]
}
```

`<Avatar profile={p} size="xs|sm|md" />` and `<VisibilityBadge visibility={p.visibility} />`
are the two profile primitives in `src/components/ui.tsx`.

---

## 11. Porting checklist

Roughly in this order; each step is independently testable.

1. **Auth provider + config.** Wire `createClient` with the publishable key and env guards.
   Expose `isSupabaseConfigured` so a missing env renders a setup screen instead of errors.
2. **`profiles` migration.** Table + enum + username `check` + unique index + `touch_updated_at`
   + `handle_new_user` trigger on `auth.users` + RLS (select authenticated / write self).
   Verify: sign up → a private profile row appears.
3. **`useAuth` + route gates.** Context with `profileResolved` / `needsOnboarding`, then
   `RequireAuth` (session) and `RequireProfile` (session + username).
4. **Onboarding + Settings.** Same fields; `normaliseUsername` before write; upsert vs update;
   catch `23505`; `refreshProfile()` after success.
5. **Visibility-driven reads.** Add `visibility` enum, `profile_is_public(target)` and apply it
   to whatever private data you own (climbcal applies it to `climbs`).
6. **Friends (if visibility says "friends only").** `friendships` + `are_friends()` +
   the addressee-only-accept trigger.
7. **Public share page.** Add `shared_profile()` as a `security definer` allow-list function,
   grant execute to `anon` **only**, and build a `/u/:username` page outside the auth gates.
   Keep the `safeRedirectPath` helper for `?next=`.
8. **Wall.** Add `profile_comments` + `can_view_wall()` + the four policies + the
   body-frozen update trigger.
9. **Admin.** Add `is_admin` + `is_admin()`; add admin write policies (gyms/reference data) and
   any admin-only SELECT (so numbers are real); add the unlinked `/admin` route, the
   sessionStorage password lock, and the dashboard sections. Promote the first admin in SQL.
10. **Feedback (optional).** Insert for authenticated, select/update/delete for admins.
11. **Tests.** Unit-test the pure helpers (`normaliseUsername`, `safeRedirectPath`,
    `displayNameOf`, `avatarHueFor`, `initialsOf`) and mock the Supabase client for hooks
    (climbcal keeps a `src/test` mock covering tables + `rpc`).

---

## 12. Gotchas that will bite you

- **RLS is permissive OR.** Multiple `select` policies on one table are OR'd. That is exactly
  why `climbs_select_admin` can be added without touching the normal rule — and why an
  accidental `using (true)` anywhere opens everything.
- **`security definer` needs a pinned `search_path`.** Always
  `set search_path = public, pg_temp`, or the function is hijackable.
- **`auth.uid()` is null in the SQL editor.** Admin checks "fail" there but work in the app.
  SQL-editor writes also bypass RLS, so "it worked in the editor" proves nothing about the app.
- **`anon` should own nothing.** The only `anon` grant in climbcal is `execute` on
  `shared_profile`. If you open a table to `anon`, remember notes/private columns come with it.
- **Both `climbs.user_id` and `profiles.id` reference `auth.users`.** PostgREST cannot embed
  one through the other; fetch author profiles separately and join in memory.
- **Unique violations are `23505`.** Map them to a friendly message in every write path.
- **Two selects of the same table need named FKs.** If a table references another twice, every
  embed must name its foreign key (`gym:gyms!climbs_gym_id_fkey`) or PostgREST errors.
- **Don't trust the redirect param.** `?next=` must be a same-origin absolute path; reject
  `//host` and `/\host`.
- **The admin password is in the bundle.** Treat it as a UX lock only; the flag + RLS are the
  real gate.
- **A profile with no username is normal, not broken.** It is the onboarding state; every
  username-bearing surface must handle `null` (the wall link uses the user id instead).

---

## 13. File map (climbcal)

| Concern | Files |
| --- | --- |
| Schema, profiles, RLS, triggers, friends | `supabase/migrations/20260919000000_init.sql` |
| Admin flag + admin policies | `supabase/migrations/20260920000400_admin.sql` |
| Public share RPC | `supabase/migrations/20260924000000_public_profile_share.sql` |
| Wall table + `can_view_wall` + RLS | `supabase/migrations/20261110000000_comments.sql` |
| Feedback table + RLS | `supabase/migrations/20270912000000_feedback.sql` |
| Client types mirroring the schema | `src/types.ts` |
| Supabase client + env guard | `src/lib/supabase.ts` |
| Auth context | `src/hooks/useAuth.tsx` |
| Route gates | `src/components/ProtectedRoute.tsx`, `src/App.tsx` |
| Onboarding / Settings | `src/pages/Onboarding.tsx`, `src/pages/Settings.tsx` |
| Public share page + hook | `src/pages/SharedProfile.tsx`, `src/hooks/useSharedProfile.ts` |
| Wall page | `src/pages/Wall.tsx` |
| Admin dashboard + password lock | `src/pages/Admin.tsx`, `src/lib/admin.ts` |
| Friends hook | `src/hooks/useFriends.ts`, `src/hooks/usePublicClimbers.ts` |
| Name/handle/username helpers | `src/lib/format.ts` |
| Avatar colour + initials | `src/lib/avatar.ts`, `src/components/ui.tsx` |
| Share/wall paths + safe redirects | `src/lib/routes.ts` |

---

### Minimal SQL to lift (in order)

1. `visibility` enum + `friendship_status` enum.
2. `profiles` (+ `is_admin`) with constraints and indexes.
3. `handle_new_user()` + `touch_updated_at()` + triggers.
4. `friendships` + `are_friends()` + `enforce_friendship_update()` (if needed).
5. `profile_is_public()`.
6. RLS: `profiles_*`, plus whatever private tables you gate on visibility.
7. `shared_profile()` + `grant execute … to anon` (the only anon grant).
8. `profile_comments` + `can_view_wall()` + policies (if you want a wall).
9. `is_admin()` + admin policies (reference data writes, admin-only reads).
10. `feedback` + policies (optional).

