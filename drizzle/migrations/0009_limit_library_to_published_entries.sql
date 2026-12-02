ALTER TABLE public.doubt_library
  ADD COLUMN is_published boolean NOT NULL DEFAULT false;

UPDATE public.doubt_library
SET is_published = true
WHERE is_published = false;

DROP POLICY "anyone can browse the library" ON public.doubt_library;
CREATE POLICY "browse published library entries"
  ON public.doubt_library
  FOR SELECT
  TO anon, authenticated
  USING (is_published = true);

DROP POLICY "share solved doubts to library" ON public.doubt_library;
CREATE POLICY "share solved doubts to library"
  ON public.doubt_library
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND is_published = true);

CREATE OR REPLACE FUNCTION public.toggle_doubt_heart(_doubt_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  liked boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.doubt_library
    WHERE id = _doubt_id AND is_published = true
  ) THEN
    RAISE EXCEPTION 'Doubt not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.doubt_hearts
    WHERE doubt_id = _doubt_id AND user_id = (select auth.uid())
  ) THEN
    DELETE FROM public.doubt_hearts
    WHERE doubt_id = _doubt_id AND user_id = (select auth.uid());
    UPDATE public.doubt_library
    SET hearts = GREATEST(hearts - 1, 0)
    WHERE id = _doubt_id AND is_published = true;
    liked := false;
  ELSE
    INSERT INTO public.doubt_hearts (doubt_id, user_id)
    VALUES (_doubt_id, (select auth.uid()));
    UPDATE public.doubt_library
    SET hearts = hearts + 1
    WHERE id = _doubt_id AND is_published = true;
    liked := true;
  END IF;

  RETURN liked;
END;
$$;

GRANT EXECUTE ON FUNCTION public.toggle_doubt_heart(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.toggle_doubt_heart(uuid) FROM anon;