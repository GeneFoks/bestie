-- ============================================================================
-- @TowerCrewBot («Вышки в США») — free registration for Tower USA events
-- (first: Tower Technician Appreciation Day, 5 May 2027, AGORA TEXAS).
-- Independent of the other tower migrations. Safe to re-run.
--
-- tg_event_regs  one row per person per event (event = slug, e.g. 'ttad-2027').
--                status: registered → cancelled (the person can come back).
--                guests = how many people come, the person included (1–10).
--
-- RLS on, no policies → only the service role (server) can read or write.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tg_event_regs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event            TEXT NOT NULL CHECK (event ~ '^[a-z0-9-]{2,40}$'),
  telegram_user_id BIGINT NOT NULL,
  name             TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  guests           INTEGER NOT NULL DEFAULT 1 CHECK (guests BETWEEN 1 AND 10),
  state            TEXT CHECK (state IS NULL OR state ~ '^[A-Z]{2}$'),
  phone            TEXT CHECK (phone IS NULL OR
                     (char_length(phone) <= 30 AND phone ~ '^\+?[0-9() -]+$')),
  status           TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'cancelled')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event, telegram_user_id)
);

CREATE INDEX IF NOT EXISTS tg_event_regs_event_idx ON public.tg_event_regs (event, status);

ALTER TABLE public.tg_event_regs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tg_event_regs FROM anon, authenticated;
