-- Apply after terminal.sql. Browser-facing access stays behind the same-origin terminal function.
BEGIN;

CREATE TABLE IF NOT EXISTS public.nortivo_forum_posts (
  id uuid PRIMARY KEY,
  author_id uuid NOT NULL REFERENCES public.terminal_users(id) ON DELETE CASCADE,
  author_label text NOT NULL CHECK (author_label ~ '^Member [0-9a-f]{12}$'),
  parent_id uuid REFERENCES public.nortivo_forum_posts(id) ON DELETE CASCADE,
  title text CHECK (char_length(title) BETWEEN 3 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 3000),
  source text CHECK (source ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.[a-z_]{2,20}$'),
  posted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  hidden_at timestamptz,
  CHECK ((parent_id IS NULL AND title IS NOT NULL) OR (parent_id IS NOT NULL AND title IS NULL AND source IS NULL)),
  CHECK (parent_id IS DISTINCT FROM id)
);
CREATE INDEX IF NOT EXISTS nortivo_forum_page_idx
  ON public.nortivo_forum_posts (parent_id, posted_at DESC, id DESC) WHERE hidden_at IS NULL;
CREATE INDEX IF NOT EXISTS nortivo_forum_posts_author_idx
  ON public.nortivo_forum_posts(author_id);

CREATE TABLE IF NOT EXISTS public.nortivo_forum_reports (
  post_id uuid NOT NULL REFERENCES public.nortivo_forum_posts(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES public.terminal_users(id) ON DELETE CASCADE,
  reported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (post_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS nortivo_forum_reports_recent_idx ON public.nortivo_forum_reports(reported_at DESC);
CREATE INDEX IF NOT EXISTS nortivo_forum_reports_latest_idx
  ON public.nortivo_forum_reports(post_id,reported_at DESC,reporter_id DESC);
CREATE INDEX IF NOT EXISTS nortivo_forum_reports_reporter_idx
  ON public.nortivo_forum_reports(reporter_id);

ALTER TABLE public.nortivo_forum_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nortivo_forum_posts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.nortivo_forum_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nortivo_forum_reports FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.nortivo_forum_posts, public.nortivo_forum_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.nortivo_forum_posts TO service_role;
GRANT SELECT, INSERT ON public.nortivo_forum_reports TO service_role;

CREATE OR REPLACE FUNCTION public.nortivo_forum_rpc(p_actor uuid, p_action text, p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
SET lock_timeout = '2s'
AS $$
DECLARE
  thread_id uuid;
  post_id uuid;
  cursor_id uuid;
  cursor_reported_at timestamptz;
  next_reported_at text;
  found_post public.nortivo_forum_posts%ROWTYPE;
  cursor_post public.nortivo_forum_posts%ROWTYPE;
  entries jsonb;
  total integer;
BEGIN
  IF p_action IN ('feed', 'thread') THEN
    thread_id := (p_input->>'thread')::uuid;
    cursor_id := (p_input->>'before')::uuid;
    IF p_action='thread' THEN
      SELECT * INTO found_post FROM public.nortivo_forum_posts
        WHERE id=thread_id AND parent_id IS NULL AND hidden_at IS NULL;
      IF NOT FOUND THEN RETURN jsonb_build_object('error','missing'); END IF;
    END IF;
    IF cursor_id IS NOT NULL THEN
      SELECT * INTO cursor_post FROM public.nortivo_forum_posts
        WHERE id=cursor_id AND parent_id IS NOT DISTINCT FROM thread_id AND hidden_at IS NULL;
      IF NOT FOUND THEN RETURN jsonb_build_object('error','cursor'); END IF;
    END IF;

    SELECT coalesce(jsonb_agg(
      jsonb_build_object('id',q.id,'author',q.author_label,'title',q.title,'body',
        CASE WHEN p_action='feed' AND char_length(q.body)>280 THEN left(q.body,280) || '…' ELSE q.body END,
        'source',q.source,'postedAt',q.posted_at)
      ORDER BY q.posted_at DESC,q.id DESC), '[]'::jsonb), count(*)
    INTO entries,total
    FROM (
      SELECT id,author_label,title,body,source,posted_at FROM public.nortivo_forum_posts
      WHERE parent_id IS NOT DISTINCT FROM thread_id AND hidden_at IS NULL
        AND (cursor_id IS NULL OR (posted_at,id)<(cursor_post.posted_at,cursor_post.id))
      ORDER BY posted_at DESC,id DESC LIMIT 21
    ) q;
    RETURN jsonb_strip_nulls(jsonb_build_object('entries',CASE WHEN total>20 THEN entries-20 ELSE entries END,
      'next',CASE WHEN total>20 THEN entries->19->>'id' END,
      'thread',CASE WHEN p_action='thread' THEN
        jsonb_build_object('id',found_post.id,'author',found_post.author_label,'title',found_post.title,
          'body',found_post.body,'source',found_post.source,'postedAt',found_post.posted_at) END));
  END IF;

  IF p_actor IS NULL THEN RETURN jsonb_build_object('error','signin'); END IF;
  IF p_action='reports' THEN
    cursor_id := (p_input->>'before')::uuid;
    IF cursor_id IS NOT NULL THEN
      SELECT r.reported_at INTO cursor_reported_at
      FROM public.nortivo_forum_reports r
      JOIN public.nortivo_forum_posts p ON p.id=r.post_id
      LEFT JOIN public.nortivo_forum_posts parent ON parent.id=p.parent_id
      WHERE r.post_id=cursor_id AND p.hidden_at IS NULL AND parent.hidden_at IS NULL
        -- Keep the original boundary if another report arrived between requests.
        AND (p_input->>'beforeAt' IS NULL OR
          to_char(r.reported_at AT TIME ZONE 'UTC','YYYYMMDDHH24MISSUS')=p_input->>'beforeAt')
      ORDER BY r.reported_at DESC LIMIT 1;
      IF NOT FOUND THEN RETURN jsonb_build_object('error','cursor'); END IF;
    END IF;
    -- Page by the newest report per visible post. A popular post must
    -- occupy one slot regardless of its number of independent reporters.
    WITH page AS (
      SELECT p.id,p.author_label,p.title,p.body,p.posted_at,r.reported_at
      FROM public.nortivo_forum_reports r
      JOIN public.nortivo_forum_posts p ON p.id=r.post_id
      LEFT JOIN public.nortivo_forum_posts parent ON parent.id=p.parent_id
      WHERE p.hidden_at IS NULL AND parent.hidden_at IS NULL
        AND (cursor_id IS NULL OR (r.reported_at,r.post_id)<(cursor_reported_at,cursor_id))
        AND NOT EXISTS (
          SELECT 1 FROM public.nortivo_forum_reports newer
          WHERE newer.post_id=r.post_id AND
            (newer.reported_at,newer.reporter_id)>(r.reported_at,r.reporter_id))
      ORDER BY r.reported_at DESC,r.post_id DESC LIMIT 21
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'author',q.author_label,'title',q.title,
      'body',q.body,'postedAt',q.posted_at,'reports',
        (SELECT count(*) FROM public.nortivo_forum_reports r WHERE r.post_id=q.id))
      ORDER BY q.reported_at DESC,q.id DESC),'[]'::jsonb), count(*),
      (SELECT to_char(b.reported_at AT TIME ZONE 'UTC','YYYYMMDDHH24MISSUS')
       FROM page b ORDER BY b.reported_at DESC,b.id DESC OFFSET 19 LIMIT 1)
    INTO entries,total,next_reported_at FROM page q;
    IF total>20 THEN
      RETURN jsonb_build_object('entries',entries-20,'next',entries->19->>'id','nextAt',next_reported_at);
    END IF;
    RETURN jsonb_build_object('entries',entries);
  END IF;

  post_id := (p_input->>'id')::uuid;
  IF p_action IN ('create','reply') THEN
    thread_id := (p_input->>'thread')::uuid;
    IF p_action='reply' THEN
      PERFORM 1 FROM public.nortivo_forum_posts
        WHERE id=thread_id AND parent_id IS NULL AND hidden_at IS NULL FOR SHARE;
      IF NOT FOUND THEN RETURN jsonb_build_object('error','missing'); END IF;
    END IF;
    INSERT INTO public.nortivo_forum_posts(id,author_id,author_label,parent_id,title,body,source)
      VALUES(post_id,p_actor,p_input->>'author',thread_id,p_input->>'title',p_input->>'body',p_input->>'source')
      ON CONFLICT(id) DO NOTHING;
    IF NOT FOUND THEN
      PERFORM 1 FROM public.nortivo_forum_posts WHERE id=post_id AND author_id=p_actor AND hidden_at IS NULL
        AND parent_id IS NOT DISTINCT FROM thread_id AND title IS NOT DISTINCT FROM (p_input->>'title')
        AND body=p_input->>'body' AND source IS NOT DISTINCT FROM (p_input->>'source');
      IF NOT FOUND THEN RETURN jsonb_build_object('error','conflict'); END IF;
    END IF;
    RETURN jsonb_build_object('ok',true,'thread',coalesce(thread_id,post_id));
  END IF;

  IF p_action='report' THEN
    PERFORM 1 FROM public.nortivo_forum_posts
      WHERE id=post_id AND hidden_at IS NULL AND author_id<>p_actor FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','missing'); END IF;
    INSERT INTO public.nortivo_forum_reports(post_id,reporter_id) VALUES(post_id,p_actor) ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('ok',true);
  END IF;

  IF p_action IN ('hide','remove') THEN
    UPDATE public.nortivo_forum_posts SET hidden_at=clock_timestamp()
      WHERE id=post_id AND hidden_at IS NULL AND (p_action='hide' OR author_id=p_actor);
    RETURN CASE WHEN FOUND THEN jsonb_build_object('ok',true) ELSE jsonb_build_object('error','missing') END;
  END IF;

  RETURN jsonb_build_object('error','invalid');
END;
$$;
REVOKE ALL ON FUNCTION public.nortivo_forum_rpc(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nortivo_forum_rpc(uuid,text,jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
