-- ============================================================================
-- Crew AI agents: nobody can read an api_key through the public API.
--
-- The "crew members read agents" policy opens whole rows, api_key included, to
-- every member of the crew. Row policies cannot hide one column, so the column
-- is closed with grants. Members still see skills / provider / status.
-- Saving an agent goes through POST /api/swarm/agent (service key), which never
-- returns the key. Stored keys stay as they are. Safe to re-run.
-- ============================================================================

REVOKE ALL ON public.crew_ai_agents FROM anon, authenticated;

GRANT SELECT (id, user_id, crew_id, provider, skills, is_active, created_at, updated_at)
  ON public.crew_ai_agents TO authenticated;
