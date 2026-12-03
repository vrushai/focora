ALTER TABLE public.study_groups
  ADD COLUMN today_goal text NOT NULL DEFAULT '',
  ADD COLUMN today_goal_date date;

GRANT UPDATE (name, goal, today_goal, today_goal_date) ON TABLE public.study_groups TO authenticated;

CREATE TABLE public.group_focus_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid(),
  subject text NOT NULL DEFAULT 'General',
  planned_min integer NOT NULL CHECK (planned_min BETWEEN 5 AND 240),
  started_at timestamptz,
  ends_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT group_focus_time_pair_check CHECK (
    (started_at IS NULL AND ends_at IS NULL)
    OR (started_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > started_at)
  )
);
GRANT SELECT ON TABLE public.group_focus_sessions TO authenticated;
GRANT ALL ON TABLE public.group_focus_sessions TO service_role;
ALTER TABLE public.group_focus_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "group members read focus sessions" ON public.group_focus_sessions
  FOR SELECT TO authenticated
  USING ((select public.is_group_member(group_id, (select auth.uid()))));
CREATE UNIQUE INDEX group_focus_one_open_session_per_group_idx
  ON public.group_focus_sessions (group_id)
  WHERE finished_at IS NULL;
CREATE INDEX group_focus_sessions_group_created_idx
  ON public.group_focus_sessions (group_id, created_at DESC);

CREATE TABLE public.group_focus_participants (
  session_id uuid NOT NULL REFERENCES public.group_focus_sessions(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, user_id)
);
GRANT SELECT ON TABLE public.group_focus_participants TO authenticated;
GRANT ALL ON TABLE public.group_focus_participants TO service_role;
ALTER TABLE public.group_focus_participants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "group members read focus participants" ON public.group_focus_participants
  FOR SELECT TO authenticated
  USING ((select public.is_group_member(group_id, (select auth.uid()))));
CREATE INDEX group_focus_participants_group_user_idx
  ON public.group_focus_participants (group_id, user_id);
CREATE INDEX group_focus_participants_session_joined_idx
  ON public.group_focus_participants (session_id, joined_at);

CREATE OR REPLACE FUNCTION public.start_group_focus(_group_id uuid, _planned_min integer, _subject text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id uuid := auth.uid();
  session_id uuid;
BEGIN
  IF current_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _planned_min < 5 OR _planned_min > 240 THEN RAISE EXCEPTION 'Focus duration must be between 5 and 240 minutes'; END IF;

  PERFORM 1 FROM public.study_groups WHERE id = _group_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_group_member(_group_id, current_user_id) THEN
    RAISE EXCEPTION 'You must be a group member to start a focus room';
  END IF;

  UPDATE public.group_focus_sessions
  SET finished_at = ends_at
  WHERE group_id = _group_id AND finished_at IS NULL AND ends_at <= clock_timestamp();

  IF EXISTS (SELECT 1 FROM public.group_focus_sessions WHERE group_id = _group_id AND finished_at IS NULL) THEN
    RAISE EXCEPTION 'This group already has a waiting or active focus room';
  END IF;

  INSERT INTO public.group_focus_sessions (group_id, created_by, subject, planned_min)
  VALUES (_group_id, current_user_id, COALESCE(NULLIF(left(trim(_subject), 120), ''), 'General'), _planned_min)
  RETURNING id INTO session_id;

  INSERT INTO public.group_focus_participants (session_id, group_id, user_id)
  VALUES (session_id, _group_id, current_user_id);
  RETURN session_id;
END;
$$;
REVOKE ALL ON FUNCTION public.start_group_focus(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_group_focus(uuid, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.join_group_focus(_session_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id uuid := auth.uid();
  room public.group_focus_sessions%ROWTYPE;
  participant_count integer;
  actual_start timestamptz;
BEGIN
  IF current_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO room FROM public.group_focus_sessions WHERE id = _session_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Focus room not found'; END IF;
  IF NOT public.is_group_member(room.group_id, current_user_id) THEN
    RAISE EXCEPTION 'You must be a group member to join this focus room';
  END IF;
  IF room.finished_at IS NOT NULL THEN RAISE EXCEPTION 'This focus room has ended'; END IF;
  IF room.ends_at IS NOT NULL AND room.ends_at <= clock_timestamp() THEN
    UPDATE public.group_focus_sessions SET finished_at = ends_at WHERE id = room.id;
    RETURN;
  END IF;

  INSERT INTO public.group_focus_participants (session_id, group_id, user_id)
  VALUES (room.id, room.group_id, current_user_id)
  ON CONFLICT (session_id, user_id) DO NOTHING;

  IF room.started_at IS NULL THEN
    SELECT count(*) INTO participant_count
    FROM public.group_focus_participants WHERE session_id = room.id;
    IF participant_count >= 2 THEN
      actual_start := clock_timestamp();
      UPDATE public.group_focus_sessions
      SET started_at = actual_start,
          ends_at = actual_start + make_interval(mins => planned_min)
      WHERE id = room.id;
    END IF;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.join_group_focus(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_group_focus(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.leave_group_focus(_session_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id uuid := auth.uid();
  room public.group_focus_sessions%ROWTYPE;
BEGIN
  IF current_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO room FROM public.group_focus_sessions WHERE id = _session_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Focus room not found'; END IF;
  IF NOT public.is_group_member(room.group_id, current_user_id) THEN
    RAISE EXCEPTION 'You must be a group member to leave this focus room';
  END IF;

  DELETE FROM public.group_focus_participants
  WHERE session_id = room.id AND user_id = current_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not in this focus room'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.group_focus_participants WHERE session_id = room.id) THEN
    UPDATE public.group_focus_sessions
    SET finished_at = COALESCE(finished_at, clock_timestamp())
    WHERE id = room.id;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.leave_group_focus(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_group_focus(uuid) TO authenticated;