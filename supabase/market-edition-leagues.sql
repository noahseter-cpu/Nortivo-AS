-- Nortivo ranked paper trading. Apply after terminal.sql; both RPCs are server-only.
BEGIN;

CREATE SCHEMA IF NOT EXISTS nortivo_league;
REVOKE ALL ON SCHEMA nortivo_league FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS nortivo_league.profiles (
  id uuid PRIMARY KEY REFERENCES public.terminal_users(id) ON DELETE CASCADE,
  seat bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  handle text NOT NULL CHECK (handle ~ '^[A-Za-z0-9._]{3,20}$'),
  handle_norm text GENERATED ALWAYS AS (lower(handle)) STORED UNIQUE,
  division integer NOT NULL DEFAULT 5 CHECK (division BETWEEN 1 AND 5),
  banned boolean NOT NULL DEFAULT false,
  administrator boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nortivo_league.leagues (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 3 AND 40),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-F0-9]{8}$'),
  owner_id uuid NOT NULL REFERENCES nortivo_league.profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS nortivo_leagues_by_owner ON nortivo_league.leagues(owner_id);

CREATE TABLE IF NOT EXISTS nortivo_league.members (
  league_id bigint NOT NULL REFERENCES nortivo_league.leagues(id) ON DELETE CASCADE,
  uid uuid NOT NULL REFERENCES nortivo_league.profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (league_id, uid)
);
CREATE INDEX IF NOT EXISTS nortivo_league_members_by_user ON nortivo_league.members(uid);

CREATE TABLE IF NOT EXISTS nortivo_league.sessions (
  uid uuid NOT NULL REFERENCES nortivo_league.profiles(id) ON DELETE CASCADE,
  day date NOT NULL,
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  seed_regime text NOT NULL CHECK (seed_regime ~ '^[a-f0-9]{64}$'),
  seed_path text NOT NULL CHECK (seed_path ~ '^[a-f0-9]{64}$'),
  started_at bigint NOT NULL CHECK (started_at BETWEEN 0 AND 8640000000000000),
  served integer NOT NULL DEFAULT 0 CHECK (served BETWEEN 0 AND 390 AND served % 5 = 0),
  fills jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(fills) = 'array' AND jsonb_array_length(fills) <= 512 AND octet_length(fills::text) <= 131072),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  points numeric(12,4),
  PRIMARY KEY (uid, day)
);

CREATE TABLE IF NOT EXISTS nortivo_league.scores (
  uid uuid NOT NULL,
  day date NOT NULL,
  points numeric(12,4) NOT NULL,
  ret numeric(12,4) NOT NULL,
  fill_count integer NOT NULL CHECK (fill_count BETWEEN 0 AND 512),
  PRIMARY KEY (uid, day),
  FOREIGN KEY (uid, day) REFERENCES nortivo_league.sessions(uid, day) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS nortivo_league_scores_by_day ON nortivo_league.scores(day);

CREATE TABLE IF NOT EXISTS nortivo_league.week_results (
  uid uuid NOT NULL REFERENCES nortivo_league.profiles(id) ON DELETE CASCADE,
  week date NOT NULL,
  division integer NOT NULL CHECK (division BETWEEN 1 AND 5),
  place integer NOT NULL CHECK (place BETWEEN 1 AND 30),
  moved integer NOT NULL CHECK (moved BETWEEN -1 AND 1),
  points numeric(12,4) NOT NULL,
  PRIMARY KEY (uid, week)
);
CREATE TABLE IF NOT EXISTS nortivo_league.week_clock (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  active_week date NOT NULL
);

ALTER TABLE nortivo_league.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE nortivo_league.leagues ENABLE ROW LEVEL SECURITY;
ALTER TABLE nortivo_league.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE nortivo_league.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE nortivo_league.scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE nortivo_league.week_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE nortivo_league.week_clock ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION nortivo_league.league_day() RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT (now() AT TIME ZONE 'America/New_York')::date;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.league_week(p_day date) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT p_day - (extract(isodow FROM p_day)::integer - 1);
$$;

INSERT INTO nortivo_league.week_clock(active_week)
VALUES (nortivo_league.league_week(nortivo_league.league_day()))
ON CONFLICT (singleton) DO NOTHING;

CREATE OR REPLACE FUNCTION nortivo_league.is_user(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM public.terminal_users u WHERE u.id = p_user AND u.kind = 'user');
$$;

CREATE OR REPLACE FUNCTION nortivo_league.table_start(p_period text, p_day date) RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  SELECT CASE p_period
    WHEN 'day' THEN p_day
    WHEN 'week' THEN league_week(p_day)
    WHEN 'month' THEN date_trunc('month', p_day::timestamp)::date
    ELSE date_trunc('year', p_day::timestamp)::date
  END;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.group_seats() RETURNS TABLE (
  uid uuid, handle text, division integer, grp integer
)
LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  SELECT id,handle,division,grp FROM (
    SELECT id,handle,division,banned,
      ((row_number() OVER (PARTITION BY division ORDER BY seat) - 1) / 30 + 1)::integer AS grp
    FROM profiles
  ) seated WHERE NOT banned;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.group_ranking(
  p_week date,p_division integer DEFAULT NULL,p_group integer DEFAULT NULL,p_visible_through date DEFAULT nortivo_league.league_day() - 1
) RETURNS TABLE (
  uid uuid, handle text, division integer, grp integer, bot boolean, points numeric,
  days jsonb, played integer, place integer
)
LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  WITH seats AS (
    SELECT * FROM group_seats() WHERE p_division IS NULL OR division = p_division
  ), groups AS (
    SELECT d.division, g.grp, coalesce(count(s.uid), 0)::integer AS occupied
    FROM generate_series(1,5) d(division)
    CROSS JOIN LATERAL generate_series(1, greatest(1,
      coalesce((SELECT max(s.grp) FROM seats s WHERE s.division = d.division),1))) g(grp)
    LEFT JOIN seats s ON s.division = d.division AND s.grp = g.grp
    WHERE (p_division IS NULL OR d.division = p_division) AND (p_group IS NULL OR g.grp = p_group)
    GROUP BY d.division, g.grp
  ), entrants AS (
    SELECT uid, handle, division, grp, false AS bot, uid::text AS seed
    FROM seats WHERE p_group IS NULL OR grp = p_group
    UNION ALL
    SELECT null::uuid, 'Sim Bot ' || g.division || '-' || g.grp || '-' || b.bot, g.division, g.grp, true,
      g.division::text || ':' || g.grp::text || ':' || b.bot
    FROM groups g CROSS JOIN LATERAL generate_series(g.occupied + 1,30) b(bot)
  ), daily AS (
    SELECT e.*, i.day, CASE
      WHEN e.bot AND p_week + i.day < league_day() THEN
        round(((hashtextextended(e.seed || ':' || p_week || ':' || i.day,0) % 201)::numeric / 100),2)
      WHEN NOT e.bot THEN s.points
    END AS score
    FROM entrants e CROSS JOIN generate_series(0,4) i(day)
    LEFT JOIN scores s ON s.uid = e.uid AND s.day = p_week + i.day AND s.day <= p_visible_through
  ), counted AS (
    SELECT *, row_number() OVER (PARTITION BY seed, bot ORDER BY score DESC NULLS LAST, day) AS best
    FROM daily
  ), ranked AS (
    SELECT uid, handle, division, grp, bot,
      round(coalesce(sum(score) FILTER (WHERE best <= 4),0),2) AS points,
      jsonb_agg(round(score,2) ORDER BY day) AS days, count(score)::integer AS played
    FROM counted GROUP BY uid,handle,division,grp,bot
  )
  SELECT *, row_number() OVER (
    PARTITION BY division,grp ORDER BY (played > 0) DESC, points DESC, played DESC, bot, handle, uid
  )::integer FROM ranked;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.advance_week() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
DECLARE
  current_week date := league_week(league_day());
  previous_week date;
  finished_week date;
BEGIN
  SELECT active_week INTO previous_week FROM week_clock;
  IF previous_week >= current_week THEN RETURN; END IF;
  SELECT active_week INTO previous_week FROM week_clock FOR UPDATE;

  -- Skip empty weeks and rank all entrants before moving anyone to a new division.
  FOR finished_week IN
    SELECT DISTINCT league_week(s.day) FROM scores s
    WHERE s.day >= previous_week AND s.day < current_week ORDER BY 1
  LOOP
    INSERT INTO week_results(uid,week,division,place,moved,points)
    SELECT r.uid,finished_week,r.division,r.place,
      CASE WHEN r.place <= 5 AND r.division > 1 THEN 1
           WHEN r.place >= 26 AND r.division < 5 THEN -1 ELSE 0 END,
      r.points
    FROM group_ranking(finished_week) r
    WHERE NOT r.bot AND r.played > 0
    ON CONFLICT (uid,week) DO NOTHING;

    UPDATE profiles p SET division = result.division - result.moved
    FROM week_results result
    WHERE result.week = finished_week AND result.uid = p.id AND result.moved <> 0;
  END LOOP;

  UPDATE week_clock SET active_week = current_week WHERE singleton;
END;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.player_history(p_uid uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'week',week,'division',division,'place',place,'moved',moved,'p',points
  ) ORDER BY week DESC),'[]'::jsonb)
  FROM (SELECT * FROM week_results WHERE uid = p_uid ORDER BY week DESC LIMIT 52) w;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.period_ranking(p_first date, p_last date, p_league bigint DEFAULT NULL, p_best_four boolean DEFAULT false)
RETURNS TABLE (uid uuid, handle text, division integer, played integer, points numeric, place integer)
LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  WITH scoped_profiles AS (
    SELECT id,handle,division FROM profiles WHERE p_league IS NULL AND NOT banned
    UNION ALL
    SELECT p.id,p.handle,p.division FROM members m JOIN profiles p ON p.id = m.uid AND NOT p.banned
    WHERE m.league_id = p_league
  ), ranking AS (
    SELECT p.id AS uid, p.handle, p.division, count(s.day)::integer AS played,
      coalesce(sum(s.points) FILTER (WHERE NOT p_best_four OR s.week_place <= 4),0) AS points
    FROM scoped_profiles p
    LEFT JOIN LATERAL (
      SELECT x.day,x.points, row_number() OVER(ORDER BY x.points DESC,x.day) AS week_place
      FROM scores x WHERE x.uid = p.id AND x.day BETWEEN p_first AND p_last
    ) s ON true

    GROUP BY p.id,p.handle,p.division
  )
  SELECT *, row_number() OVER(ORDER BY (played > 0) DESC,points DESC,played DESC,handle,uid)::integer
  FROM ranking WHERE p_league IS NOT NULL OR played > 0;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.player_year(p_uid uuid,p_day date,p_visible_through date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  WITH ranking AS (SELECT * FROM period_ranking(table_start('year',p_day),p_visible_through))
  SELECT jsonb_build_object(
    'p',coalesce((SELECT round(points,2) FROM ranking WHERE uid = p_uid),0),
    'rank',(SELECT place FROM ranking WHERE uid = p_uid),
    'of',(SELECT count(*) FROM ranking)
  );
$$;

CREATE OR REPLACE FUNCTION nortivo_league.player_profile(p nortivo_league.profiles,p_actor uuid,p_visible_through date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  SELECT jsonb_build_object(
    'handle',p.handle,'bot',false,'own',p.id = p_actor,'division',p.division,
    'banned',p.banned,'since',p.created_at::date,'today',league_day(),
    'stats',(SELECT jsonb_build_object(
      'n',count(*),'avg',round(coalesce(avg(points),0),2),'won',count(*) FILTER (WHERE points > 0),
      'best',coalesce(max(points),0),'total',coalesce(round(sum(points),2),0),'worst',coalesce(min(points),0)
      ) FROM scores WHERE uid = p.id AND day <= p_visible_through),
    'year',player_year(p.id,league_day(),p_visible_through),
    'weeks',player_history(p.id),
    'honours',(SELECT jsonb_build_object(
      'ups',count(*) FILTER(WHERE moved > 0),'weeks',count(*) FILTER(WHERE place = 1),
      'months',coalesce((
        SELECT jsonb_agg(w.month ORDER BY w.month DESC) FROM (
          SELECT to_char(s.day,'YYYY-MM') AS month,s.uid,
            row_number() OVER (PARTITION BY to_char(s.day,'YYYY-MM') ORDER BY sum(s.points) DESC,count(*) DESC,x.handle) AS place
          FROM scores s JOIN profiles x ON x.id = s.uid AND NOT x.banned
          WHERE s.day >= date_trunc('month',league_day()::timestamp)::date - interval '3 years'
            AND s.day < date_trunc('month',league_day()::timestamp)::date
          GROUP BY to_char(s.day,'YYYY-MM'),s.uid,x.handle
        ) w WHERE w.uid = p.id AND w.place = 1
      ),'[]'::jsonb)
      ) FROM week_results WHERE uid = p.id),
    'sessions',(SELECT coalesce(jsonb_agg(jsonb_build_object(
      'day',day,'p',points,'ret',ret,'f',fill_count) ORDER BY day DESC),'[]'::jsonb)
      FROM (SELECT * FROM scores WHERE uid = p.id AND day <= p_visible_through ORDER BY day DESC LIMIT 60) latest)
  );
$$;

CREATE OR REPLACE FUNCTION nortivo_league.player_streak(p_uid uuid,p_day date) RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  WITH RECURSIVE days(day) AS (
    SELECT p_day WHERE EXISTS (SELECT 1 FROM scores WHERE uid = p_uid AND day = p_day)
    UNION ALL
    SELECT previous.day FROM days
    CROSS JOIN LATERAL (
      SELECT days.day - CASE extract(isodow FROM days.day) WHEN 1 THEN 3 ELSE 1 END AS day
    ) previous
    WHERE days.day > p_day - 365
      AND EXISTS (SELECT 1 FROM scores s WHERE s.uid = p_uid AND s.day = previous.day)
  )
  SELECT count(*)::integer FROM days;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.next_code() RETURNS text
LANGUAGE sql VOLATILE SET search_path = pg_catalog AS $$
  SELECT upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
$$;

CREATE OR REPLACE FUNCTION nortivo_league.session_json(s nortivo_league.sessions) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'day',s.day,'version',s.version,'seedRegime',s.seed_regime,'seedPath',s.seed_path,'startedAt',s.started_at,
    'served',s.served,'fills',s.fills,'status',s.status,'points',s.points
  );
$$;

CREATE OR REPLACE FUNCTION public.nortivo_league_game(p_actor uuid,p_action text,p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, nortivo_league, pg_temp
SET lock_timeout = '3s'
AS $$
DECLARE
  profile profiles;
  session sessions;
  target_day date;
  expected_version integer;
  bar_count integer;
  scoring_week date;
  fill_log jsonb;
BEGIN
  IF p_input IS NULL OR jsonb_typeof(p_input) <> 'object' OR octet_length(p_input::text) > 132096 THEN
    RETURN 'null'::jsonb;
  END IF;
  IF p_action = 'replay' THEN
    IF coalesce(p_input->>'handle','') !~ '^[A-Za-z0-9._]{3,20}$'
      OR coalesce(p_input->>'day','') !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN 'null'::jsonb; END IF;
    target_day := (p_input->>'day')::date;
    SELECT * INTO profile FROM profiles WHERE handle_norm = lower(p_input->>'handle') AND NOT banned;
    IF profile.id IS NULL OR target_day >= league_day() THEN RETURN 'null'::jsonb; END IF;
    SELECT * INTO session FROM sessions WHERE uid = profile.id AND day = target_day AND status = 'done';
    IF session.uid IS NULL THEN RETURN 'null'::jsonb; END IF;
    RETURN session_json(session) || jsonb_build_object('handle',profile.handle);
  END IF;

  IF NOT is_user(p_actor) THEN RETURN 'null'::jsonb; END IF;
  IF p_action = 'profile' THEN
    SELECT * INTO profile FROM profiles WHERE id = p_actor;
    IF profile.id IS NULL THEN RETURN 'null'::jsonb; END IF;
    RETURN jsonb_build_object('handle',profile.handle,'banned',profile.banned);
  END IF;
  IF p_action NOT IN ('session','start','update','finish') OR
    coalesce(p_input->>'day','') !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN 'null'::jsonb; END IF;
  target_day := (p_input->>'day')::date;

  -- All writes lock the profile so moderation and session publication are ordered.
  IF p_action = 'session' THEN
    SELECT * INTO profile FROM profiles WHERE id = p_actor;
  ELSE
    IF p_action = 'finish' THEN
      PERFORM advance_week();
      SELECT active_week INTO scoring_week FROM week_clock FOR SHARE;
      IF league_week(target_day) <> scoring_week THEN RETURN 'false'::jsonb; END IF;
    END IF;
    SELECT * INTO profile FROM profiles WHERE id = p_actor FOR UPDATE;
  END IF;
  IF profile.id IS NULL OR profile.banned THEN
    RETURN CASE WHEN p_action IN ('update','finish') THEN 'false'::jsonb ELSE 'null'::jsonb END;
  END IF;
  IF p_action = 'session' THEN
    SELECT * INTO session FROM sessions WHERE uid = p_actor AND day = target_day;
  ELSIF p_action = 'start' THEN
    IF target_day <> league_day() OR extract(isodow FROM target_day) > 5
      OR coalesce(p_input->>'seedRegime','') !~ '^[a-f0-9]{64}$'
      OR coalesce(p_input->>'seedPath','') !~ '^[a-f0-9]{64}$'
      OR coalesce(p_input->>'startedAt','') !~ '^\d{1,16}$'
    THEN RETURN 'null'::jsonb; END IF;
    INSERT INTO sessions(uid,day,seed_regime,seed_path,started_at)
    VALUES (p_actor,target_day,p_input->>'seedRegime',p_input->>'seedPath',(p_input->>'startedAt')::bigint)
    ON CONFLICT (uid,day) DO NOTHING;
    SELECT * INTO session FROM sessions WHERE uid = p_actor AND day = target_day;
  ELSE
    IF coalesce(p_input->>'version','') !~ '^\d{1,9}$' THEN RETURN 'false'::jsonb; END IF;
    expected_version := (p_input->>'version')::integer;
    IF p_action = 'update' THEN
      fill_log := p_input->'fills';
      IF coalesce(p_input->>'served','') !~ '^\d{1,3}$' OR jsonb_typeof(fill_log) IS DISTINCT FROM 'array'
        THEN RETURN 'false'::jsonb; END IF;
      bar_count := (p_input->>'served')::integer;
      IF bar_count > 390 OR bar_count % 5 <> 0 OR jsonb_array_length(fill_log) > 512
        OR octet_length(fill_log::text) > 131072 THEN RETURN 'false'::jsonb; END IF;
      UPDATE sessions SET served = bar_count,fills = fill_log,version = version + 1
      WHERE uid = p_actor AND day = target_day AND version = expected_version
        AND status = 'open' AND bar_count >= served AND jsonb_array_length(fill_log) >= jsonb_array_length(fills);
      RETURN to_jsonb(FOUND);
    END IF;
    IF coalesce(p_input->>'points','') !~ '^-?\d{1,8}(\.\d{1,8})?$'
      OR coalesce(p_input->>'ret','') !~ '^-?\d{1,8}(\.\d{1,8})?$' THEN RETURN 'false'::jsonb; END IF;
    UPDATE sessions SET status = 'done',points = (p_input->>'points')::numeric,version = version + 1
    WHERE uid = p_actor AND day = target_day AND version = expected_version AND status = 'open' AND served = 390
    RETURNING * INTO session;
    IF NOT FOUND THEN RETURN 'false'::jsonb; END IF;
    INSERT INTO scores(uid,day,points,ret,fill_count) VALUES (
      p_actor,target_day,session.points,(p_input->>'ret')::numeric,jsonb_array_length(session.fills));
    RETURN 'true'::jsonb;
  END IF;
  IF session.uid IS NULL THEN RETURN 'null'::jsonb; END IF;
  RETURN session_json(session);
EXCEPTION
  WHEN datetime_field_overflow OR invalid_datetime_format OR check_violation OR numeric_value_out_of_range THEN
    RETURN CASE WHEN p_action IN ('update','finish') THEN 'false'::jsonb ELSE 'null'::jsonb END;
END;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.previous_market_day(p_day date) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT p_day - CASE extract(isodow FROM p_day) WHEN 1 THEN 3 WHEN 7 THEN 2 ELSE 1 END;
$$;

CREATE OR REPLACE FUNCTION nortivo_league.period_honours(p_day date,p_visible_through date) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, nortivo_league, pg_temp AS $$
  WITH points_by_period AS (
    SELECT x.kind,x.label,p.handle,count(*) AS played,round(sum(s.points),2) AS points
    FROM scores s JOIN profiles p ON p.id = s.uid AND NOT p.banned
    CROSS JOIN LATERAL (VALUES ('month',to_char(s.day,'YYYY-MM')),('year',to_char(s.day,'YYYY'))) x(kind,label)
    WHERE s.day <= p_visible_through
    GROUP BY x.kind,x.label,p.handle
  ), podium AS (
    SELECT *,row_number() OVER (PARTITION BY kind,label ORDER BY points DESC,played DESC,handle) AS place
    FROM points_by_period
  ), seasons AS (
    SELECT kind,label,jsonb_agg(jsonb_build_object('h',handle,'n',played,'p',points) ORDER BY place) AS top
    FROM podium WHERE place <= 3 GROUP BY kind,label
  )
  SELECT jsonb_build_object(
    'years',coalesce((SELECT jsonb_agg(jsonb_build_object('per',label,'open',label = to_char(p_day,'YYYY'),'top',top)
      ORDER BY label DESC) FROM (SELECT * FROM seasons WHERE kind = 'year' ORDER BY label DESC LIMIT 10) recent),'[]'::jsonb),
    'months',coalesce((SELECT jsonb_agg(jsonb_build_object('per',label,'open',label = to_char(p_day,'YYYY-MM'),'top',top)
      ORDER BY label DESC) FROM (SELECT * FROM seasons WHERE kind = 'month' ORDER BY label DESC LIMIT 36) recent),'[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.nortivo_league_rpc(p_actor uuid,p_action text,p_input jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, nortivo_league, pg_temp
SET lock_timeout = '3s'
AS $$
DECLARE
  viewer profiles;
  player profiles;
  friend_league leagues;
  current_day date := league_day();
  current_week date := league_week(current_day);
  daily_read date := previous_market_day(current_day);
  visible_through date;
  period text := coalesce(p_input->>'per','week');
  first_day date;
  last_day date;
  selected_league bigint;
  public_name text := btrim(coalesce(p_input->>'h',''));
  invite_code text;
  group_number integer := 1;
  current_division integer := 5;
  on_file_today boolean;
  table_locked boolean;
  table_rows jsonb;
  caller_row jsonb;
  my_leagues jsonb;
  my_league_view jsonb;
  group_counts jsonb;
  rank_count integer;
BEGIN
  IF p_input IS NULL OR jsonb_typeof(p_input) <> 'object' OR octet_length(p_input::text) > 4096 THEN
    RETURN jsonb_build_object('error','shape');
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('league_state','league_table','league_mine','league_profile','league_honours','league_extra',
    'league_join','league_expel','league_admin_ban','league_recode','league_leave','league_set_handle','league_create') THEN
    RETURN jsonb_build_object('error','none');
  END IF;
  IF p_actor IS NOT NULL AND NOT is_user(p_actor) THEN RETURN jsonb_build_object('error','signin'); END IF;
  IF p_actor IS NULL AND p_action NOT IN
    ('league_state','league_table','league_profile','league_honours','league_extra')
    THEN RETURN jsonb_build_object('error','signin'); END IF;

  PERFORM advance_week();
  SELECT * INTO viewer FROM profiles WHERE id = p_actor;
  on_file_today := EXISTS (SELECT 1 FROM scores WHERE uid = p_actor AND day = current_day AND NOT viewer.banned);

  visible_through := CASE WHEN on_file_today THEN current_day ELSE current_day - 1 END;

  CASE p_action
    WHEN 'league_state' THEN
      IF viewer.id IS NOT NULL AND NOT viewer.banned THEN
        SELECT division,grp INTO current_division,group_number FROM group_seats() WHERE uid = p_actor;
      END IF;
      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'h',r.handle,'b',r.bot,'n',r.played,'p',r.points,'d',r.days,
          'me',coalesce(r.uid = p_actor,false),'place',r.place,'was',w.place
        ) ORDER BY r.place),'[]'::jsonb)
        INTO table_rows FROM group_ranking(current_week,current_division,group_number,visible_through) r
        LEFT JOIN week_results w ON w.uid = r.uid AND w.week = current_week - 7
        WHERE r.division = current_division AND r.grp = group_number;
      SELECT jsonb_object_agg(d.division,greatest(1,coalesce(g.max_group,0))) INTO group_counts
      FROM generate_series(1,5) d(division)
      LEFT JOIN (SELECT division,max(grp) AS max_group FROM group_seats() GROUP BY division) g
        ON g.division = d.division;
      RETURN jsonb_build_object(
        'day',current_day,'week',current_week,'open',extract(isodow FROM current_day) BETWEEN 1 AND 5,
        'group',jsonb_build_object('division',current_division,'grp',group_number,'rows',table_rows),
        'groups',group_counts,'signed',p_actor IS NOT NULL,
        'today',jsonb_build_object('played',on_file_today,'started',EXISTS (
          SELECT 1 FROM sessions WHERE uid = p_actor AND day = current_day AND status = 'open' AND NOT viewer.banned
        ),'p',(SELECT points FROM scores WHERE uid = p_actor AND day = current_day AND NOT viewer.banned)),
        'best',(SELECT jsonb_build_object('day',day,'p',points) FROM scores
          WHERE uid = p_actor AND NOT viewer.banned ORDER BY points DESC,day DESC LIMIT 1),
        'year',CASE WHEN viewer.id IS NOT NULL AND NOT viewer.banned THEN player_year(p_actor,current_day,visible_through) END,
        'history',CASE WHEN viewer.id IS NOT NULL AND NOT viewer.banned THEN player_history(p_actor) ELSE '[]'::jsonb END,
        'streak',CASE WHEN viewer.id IS NOT NULL AND NOT viewer.banned THEN
          player_streak(p_actor,CASE WHEN on_file_today THEN current_day ELSE daily_read END) ELSE 0 END,
        'player',CASE WHEN viewer.id IS NOT NULL THEN player_profile(viewer,p_actor,visible_through) END
      );

    WHEN 'league_table' THEN
      IF period NOT IN ('day','week','month','year') THEN RETURN jsonb_build_object('error','shape'); END IF;
      last_day := CASE WHEN period = 'day' AND NOT on_file_today THEN daily_read ELSE visible_through END;
      first_day := table_start(period,CASE WHEN period = 'day' THEN last_day ELSE current_day END);
      WITH ranks AS (SELECT * FROM period_ranking(first_day,last_day))
      SELECT (SELECT count(*) FROM ranks),
        (SELECT jsonb_build_object('h',handle,'b',false,'n',played,'p',round(points,2),
             'dv',division,'me',true,'place',place) FROM ranks WHERE uid = p_actor),
        coalesce((SELECT jsonb_agg(jsonb_build_object('h',handle,'b',false,'n',played,'p',round(points,2),
             'dv',division,'me',coalesce(uid = p_actor,false),'place',place) ORDER BY place)
          FROM ranks WHERE place <= 50),'[]'::jsonb)
      INTO rank_count,caller_row,table_rows;
      RETURN jsonb_build_object('rows',table_rows,'me',caller_row,'of',rank_count,'from',first_day);

    WHEN 'league_profile' THEN
      IF public_name ~ '^Sim Bot [1-5]-[1-9][0-9]{0,5}-([1-9]|[12][0-9]|30)$' THEN
        RETURN jsonb_build_object('handle',public_name,'bot',true,'own',false,'division',split_part(substr(public_name,9),'-',1)::integer,
          'since',current_week,'today',current_day,'sessions','[]'::jsonb,'weeks','[]'::jsonb);
      END IF;
      IF public_name !~ '^[A-Za-z0-9._]{3,20}$' THEN RETURN jsonb_build_object('error','none'); END IF;
      SELECT * INTO player FROM profiles WHERE handle_norm = lower(public_name)
        AND (NOT banned OR id = p_actor OR (viewer.administrator AND NOT viewer.banned));
      IF player.id IS NULL THEN RETURN jsonb_build_object('error','none'); END IF;
      RETURN player_profile(player,p_actor,visible_through);

    WHEN 'league_honours' THEN RETURN period_honours(current_day,visible_through);

    WHEN 'league_extra' THEN
      RETURN jsonb_build_object(
        'admin',coalesce(viewer.administrator AND NOT viewer.banned,false),
        'banned',coalesce(viewer.banned,false),
        'winner',(SELECT jsonb_build_object('h',p.handle,'p',s.points,'day',s.day)
          FROM scores s JOIN profiles p ON p.id = s.uid AND NOT p.banned
          WHERE s.day = daily_read ORDER BY s.points DESC,p.handle LIMIT 1)
      );

    WHEN 'league_set_handle' THEN
      IF viewer.banned THEN RETURN jsonb_build_object('error','banned'); END IF;
      IF public_name !~ '^[A-Za-z0-9._]{3,20}$' THEN RETURN jsonb_build_object('error','shape'); END IF;
      INSERT INTO profiles(id,handle) VALUES (p_actor,public_name)
      ON CONFLICT (id) DO UPDATE SET handle = excluded.handle
        WHERE NOT profiles.banned RETURNING * INTO viewer;
      IF viewer.id IS NULL THEN RETURN jsonb_build_object('error','banned'); END IF;
      RETURN jsonb_build_object('ok',true,'handle',viewer.handle,'division',viewer.division);
    ELSE NULL;
  END CASE;

  IF viewer.id IS NULL THEN RETURN jsonb_build_object('error','name'); END IF;
  IF viewer.banned THEN RETURN jsonb_build_object('error','banned'); END IF;

  IF p_action = 'league_admin_ban' THEN
    IF NOT viewer.administrator THEN RETURN jsonb_build_object('error','admin'); END IF;
    IF public_name !~ '^[A-Za-z0-9._]{3,20}$' OR jsonb_typeof(p_input->'shut') IS DISTINCT FROM 'boolean'
      THEN RETURN jsonb_build_object('error','shape'); END IF;
    -- Do not let one league moderator lock another moderator or delete an account.
    UPDATE profiles SET banned = (p_input->>'shut')::boolean
    WHERE handle_norm = lower(public_name) AND id <> p_actor AND NOT administrator;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','none'); END IF;
    RETURN jsonb_build_object('ok',true);
  END IF;

  IF p_action IN ('league_create','league_join') THEN
    -- Serialize each person's enrollment and each league's capacity independently.
    SELECT * INTO viewer FROM profiles WHERE id = p_actor FOR UPDATE;
    IF viewer.banned THEN RETURN jsonb_build_object('error','banned'); END IF;
  END IF;

  IF p_action = 'league_create' THEN
    public_name := btrim(coalesce(p_input->>'nm',''));
    IF char_length(public_name) NOT BETWEEN 3 AND 40 OR public_name ~ '[[:cntrl:]]' THEN
      RETURN jsonb_build_object('error','shape');
    END IF;
    IF (SELECT count(*) FROM leagues WHERE owner_id = p_actor) >= 10 OR
      (SELECT count(*) FROM members WHERE uid = p_actor) >= 50 THEN RETURN jsonb_build_object('error','many'); END IF;
    LOOP
      INSERT INTO leagues(name,owner_id,code) VALUES (public_name,p_actor,next_code())
      ON CONFLICT (code) DO NOTHING RETURNING * INTO friend_league;
      EXIT WHEN FOUND;
    END LOOP;
    INSERT INTO members(league_id,uid) VALUES (friend_league.id,p_actor);
    RETURN jsonb_build_object('ok',true,'id',friend_league.id,'name',friend_league.name,
      'code',friend_league.code,'owner',true);
  END IF;

  IF p_action = 'league_join' THEN
    invite_code := upper(regexp_replace(coalesce(p_input->>'c',''),'[[:space:]-]','','g'));
    IF invite_code !~ '^[A-F0-9]{8}$' THEN RETURN jsonb_build_object('error','code'); END IF;
    SELECT * INTO friend_league FROM leagues WHERE code = invite_code FOR UPDATE;
    IF friend_league.id IS NULL THEN RETURN jsonb_build_object('error','code'); END IF;
    IF NOT EXISTS (SELECT 1 FROM members m WHERE m.league_id = friend_league.id AND m.uid = p_actor) THEN
      IF (SELECT count(*) FROM members m WHERE m.league_id = friend_league.id) >= 50 THEN
        RETURN jsonb_build_object('error','full');
      END IF;
      IF (SELECT count(*) FROM members WHERE uid = p_actor) >= 50 THEN RETURN jsonb_build_object('error','many'); END IF;
      INSERT INTO members(league_id,uid) VALUES (friend_league.id,p_actor);
    END IF;
    RETURN jsonb_build_object('ok',true,'id',friend_league.id,'name',friend_league.name,
      'code',friend_league.code,'owner',friend_league.owner_id = p_actor);
  END IF;

  IF p_input->>'lid' IS NOT NULL THEN
    IF p_input->>'lid' !~ '^[1-9]\d{0,14}$' THEN RETURN jsonb_build_object('error','shape'); END IF;
    selected_league := (p_input->>'lid')::bigint;
  END IF;

  IF p_action = 'league_mine' THEN
    IF period NOT IN ('day','week','month','year') THEN RETURN jsonb_build_object('error','shape'); END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',l.id,'name',l.name,'n',(SELECT count(*) FROM members x JOIN profiles p ON p.id = x.uid AND NOT p.banned
        WHERE x.league_id = l.id),'place',(SELECT place FROM period_ranking(current_week,visible_through,l.id,true)
        WHERE uid = p_actor)) ORDER BY l.name,l.id),'[]'::jsonb) INTO my_leagues
    FROM members m JOIN leagues l ON l.id = m.league_id WHERE m.uid = p_actor;

    SELECT l.* INTO friend_league FROM members m JOIN leagues l ON l.id = m.league_id
    WHERE m.uid = p_actor AND (selected_league IS NULL OR l.id = selected_league) ORDER BY l.name,l.id LIMIT 1;
    IF friend_league.id IS NOT NULL THEN
      last_day := CASE WHEN period = 'day' AND extract(isodow FROM current_day) > 5 THEN daily_read ELSE visible_through END;
      first_day := table_start(period,CASE WHEN period = 'day' THEN last_day ELSE current_day END);
      table_locked := period = 'day' AND extract(isodow FROM current_day) <= 5 AND NOT on_file_today;
      IF NOT table_locked THEN
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'h',r.handle,'b',false,'n',r.played,'p',round(r.points,2),'dv',r.division,
            'me',r.uid = p_actor,'place',r.place,'d',(
              SELECT jsonb_agg(round(s.points,2) ORDER BY i.day)
              FROM generate_series(0,4) i(day)
              LEFT JOIN scores s ON s.uid = r.uid AND s.day = current_week + i.day AND s.day <= visible_through
          )) ORDER BY r.place),'[]'::jsonb) INTO table_rows
        FROM period_ranking(first_day,last_day,friend_league.id,period = 'week') r;
      END IF;
      my_league_view := jsonb_build_object('id',friend_league.id,'name',friend_league.name,
        'code',friend_league.code,'mine',friend_league.owner_id = p_actor,
        'locked',table_locked,'rows',coalesce(table_rows,'[]'::jsonb));
    END IF;
    RETURN jsonb_build_object('rows',coalesce(table_rows,'[]'::jsonb),'leagues',my_leagues,'view',my_league_view);
  END IF;

  SELECT * INTO friend_league FROM leagues WHERE id = selected_league FOR UPDATE;
  IF friend_league.id IS NULL THEN RETURN jsonb_build_object('error','code'); END IF;
  IF p_action = 'league_leave' THEN
    IF friend_league.owner_id = p_actor THEN
      DELETE FROM leagues WHERE id = friend_league.id;
    ELSE
      DELETE FROM members m WHERE m.league_id = friend_league.id AND m.uid = p_actor;
    END IF;
    RETURN jsonb_build_object('ok',true);
  END IF;
  IF friend_league.owner_id <> p_actor THEN RETURN jsonb_build_object('error','owner'); END IF;
  IF p_action = 'league_expel' THEN
    DELETE FROM members m USING profiles p
    WHERE m.league_id = friend_league.id AND m.uid = p.id AND p.handle_norm = lower(public_name) AND p.id <> p_actor;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','none'); END IF;
    RETURN jsonb_build_object('ok',true);
  END IF;
  IF p_action = 'league_recode' THEN
    LOOP
      invite_code := next_code();
      EXIT WHEN invite_code <> friend_league.code AND NOT EXISTS (SELECT 1 FROM leagues WHERE code = invite_code);
    END LOOP;
    UPDATE leagues SET code = invite_code WHERE id = friend_league.id;
    RETURN jsonb_build_object('ok',true,'code',invite_code);
  END IF;
  RETURN jsonb_build_object('error','none');
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('error',CASE WHEN p_action = 'league_set_handle' THEN 'taken' ELSE 'server' END);
END;
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA nortivo_league FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA nortivo_league FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA nortivo_league FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.nortivo_league_rpc(uuid,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.nortivo_league_game(uuid,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.nortivo_league_rpc(uuid,text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.nortivo_league_game(uuid,text,jsonb) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
