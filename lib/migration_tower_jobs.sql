-- ============================================================================
-- @TowerCrewBot («Вышки в США») — job board «Работа» in the Mini App.
-- Independent of the other tower migrations. Safe to re-run.
--
-- tg_listings  vacancies (kind 'hiring') and «ищу работу» ('seeking').
--              status: open → closed (author) / hidden (moderator). An open
--              listing past expires_at is «истекло» and is not on the board.
--              bumped_at = created / last «Продлить» (board order).
--              boosted = vacancy of an Admin-plan author (or a group admin):
--              📢, top of the board for 7 days from boosted_at, posted once
--              to the group
--              (group_chat_id / group_message_id of the bot's post).
--              contact_username = the poster's own verified Telegram
--              @username (never typed); at least one contact.
--
-- RLS on, no policies → only the service role (server) can read or write.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tg_listings (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id            BIGINT NOT NULL,
  author_telegram_id BIGINT NOT NULL,
  kind               TEXT NOT NULL CHECK (kind IN ('hiring', 'seeking')),
  title              TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 80),
  company            TEXT CHECK (company IS NULL OR char_length(company) <= 80),
  states             TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(states) <= 5),
  city               TEXT CHECK (city IS NULL OR char_length(city) <= 60),
  skills             TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(skills) <= 6),
  pay                TEXT NOT NULL CHECK (char_length(pay) BETWEEN 1 AND 60),
  per_diem           TEXT CHECK (per_diem IS NULL OR char_length(per_diem) <= 40),
  duration           TEXT CHECK (duration IS NULL OR char_length(duration) <= 60),
  description        TEXT CHECK (description IS NULL OR char_length(description) <= 1500),
  contact_username   TEXT CHECK (contact_username IS NULL OR contact_username ~ '^[A-Za-z0-9_]{1,64}$'),
  contact_phone      TEXT CHECK (contact_phone IS NULL OR
                       (char_length(contact_phone) <= 30 AND contact_phone ~ '^\+?[0-9() -]+$')),
  status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'hidden')),
  boosted            BOOLEAN NOT NULL DEFAULT false,
  boosted_at         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  bumped_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at         TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  group_chat_id      BIGINT,
  group_message_id   BIGINT,
  CONSTRAINT tg_listings_contact CHECK (contact_username IS NOT NULL OR contact_phone IS NOT NULL),
  CONSTRAINT tg_listings_company CHECK (kind = 'hiring' OR company IS NULL)
);

CREATE INDEX IF NOT EXISTS tg_listings_board_idx
  ON public.tg_listings (status, kind, bumped_at DESC);
CREATE INDEX IF NOT EXISTS tg_listings_author_idx
  ON public.tg_listings (author_telegram_id, status);

ALTER TABLE public.tg_listings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tg_listings FROM anon, authenticated;

-- PostgREST: pick up the new table right away.
NOTIFY pgrst, 'reload schema';
