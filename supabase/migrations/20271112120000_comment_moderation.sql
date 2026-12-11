-- climbcal — comment moderation: profanity filter + spam guards
--
-- Server-side enforcement of the rules the client mirrors (see
-- `src/lib/moderation.ts` and `useComments.post`):
--   * a comment body containing a banned word is rejected on insert/edit;
--   * an identical body from the same climber on the same target is a duplicate
--     and is rejected;
--   * more than five comments by one climber on one target within an hour is
--     treated as spam and rejected.
--
-- Banned words live in `public.comment_banned_words` so the list can be tuned
-- with a data change rather than a migration. The client keeps the same list
-- in `src/lib/moderation.ts` for instant feedback; the database is the
-- authority, so direct PostgREST writes are held to the same rules.
--
-- Idempotent: `create table if not exists`, `create or replace` for functions,
-- `drop trigger if exists` before every trigger, `on conflict do nothing` for
-- the seed words.

-- ----------------------------------------------------------------- words ----

create table if not exists public.comment_banned_words (
  word text primary key
);

-- Seeded from the same list the client uses (`PROFANITY_WORDS`).
insert into public.comment_banned_words (word) values
  ('fuck'),
  ('shit'),
  ('bitch'),
  ('cunt'),
  ('asshole'),
  ('bastard'),
  ('dick'),
  ('cock'),
  ('piss'),
  ('whore'),
  ('slut'),
  ('damn'),
  ('hell'),
  ('crap'),
  ('douche'),
  ('twat'),
  ('wanker'),
  ('arsehole'),
  ('motherfucker'),
  ('bullshit')
on conflict (word) do nothing;

-- --------------------------------------------------------------- checking ----

-- True when `body` contains a banned word as a whole word. The boundaries are
-- start/end of string or a non-alphanumeric character on either side, so
-- "class" never trips on "ass" and "hell" does not trip inside "hello".
-- `~*` is case-insensitive regex matching; the stored words carry no regex
-- metacharacters, so each is interpolated literally.
create or replace function public.comment_body_is_profane(p_body text)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.comment_banned_words b
    where p_body ~* ('(^|[^[:alnum:]])' || b.word || '($|[^[:alnum:]])')
  );
$$;

-- --------------------------------------------------------------- trigger ----

-- One function for both threads, branched on `TG_TABLE`. Runs before an
-- insert, or before an edit that touches the body, so a comment can be neither
-- written nor rewritten around the rules. `security definer` with a pinned
-- search_path matches `enforce_comment_update` above it in the comments
-- migration, and lets the duplicate/rate probes read past RLS.
create or replace function public.enforce_comment_content()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.comment_body_is_profane(new.body) then
    raise exception 'Comment contains a blocked word.';
  end if;

  if TG_TABLE = 'climb_comments' then
    if exists (
      select 1
      from public.climb_comments c
      where c.climb_id = new.climb_id
        and c.user_id = new.user_id
        and c.body = new.body
        and (TG_OP = 'INSERT' or c.id <> new.id)
    ) then
      raise exception 'Duplicate comment.';
    end if;

    if (
      select count(*)
      from public.climb_comments c
      where c.climb_id = new.climb_id
        and c.user_id = new.user_id
        and c.created_at > now() - interval '1 hour'
    ) >= 5 then
      raise exception 'Too many comments in a short time.';
    end if;
  else
    if exists (
      select 1
      from public.profile_comments c
      where c.profile_id = new.profile_id
        and c.user_id = new.user_id
        and c.body = new.body
        and (TG_OP = 'INSERT' or c.id <> new.id)
    ) then
      raise exception 'Duplicate comment.';
    end if;

    if (
      select count(*)
      from public.profile_comments c
      where c.profile_id = new.profile_id
        and c.user_id = new.user_id
        and c.created_at > now() - interval '1 hour'
    ) >= 5 then
      raise exception 'Too many comments in a short time.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists climb_comments_enforce_content on public.climb_comments;
create trigger climb_comments_enforce_content
  before insert or update of body on public.climb_comments
  for each row execute function public.enforce_comment_content();

drop trigger if exists profile_comments_enforce_content on public.profile_comments;
create trigger profile_comments_enforce_content
  before insert or update of body on public.profile_comments
  for each row execute function public.enforce_comment_content();

-- --------------------------------------------------------------- grants ----

grant execute on function public.comment_body_is_profane(text) to authenticated;

-- PostgREST keeps its own schema cache; reload it so the new table is
-- queryable the moment this migration finishes.
notify pgrst, 'reload schema';