-- @TowerCrewBot, event registration: e-mail, language and reminders.
-- Run BEFORE the code is live. Safe to re-run.
ALTER TABLE public.tg_event_regs ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.tg_event_regs ADD COLUMN IF NOT EXISTS lang text NOT NULL DEFAULT 'ru';
ALTER TABLE public.tg_event_regs ADD COLUMN IF NOT EXISTS reminded text;
ALTER TABLE public.tg_event_regs ADD COLUMN IF NOT EXISTS remind_failed boolean NOT NULL DEFAULT false;
