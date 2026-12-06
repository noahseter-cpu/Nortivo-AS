BEGIN;

CREATE TABLE IF NOT EXISTS public.market_edition_budget_reservations (
  provider text NOT NULL CHECK (provider IN ('finnhub', 'fmp')),
  caller text NOT NULL CHECK (caller ~ '^[a-f0-9]{64}$'),
  units integer NOT NULL CHECK (units BETWEEN 1 AND 25),
  reserved_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS market_edition_budget_provider_time
  ON public.market_edition_budget_reservations (provider, reserved_at);

ALTER TABLE public.market_edition_budget_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_edition_budget_reservations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.market_edition_budget_reservations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.market_edition_budget_reservations TO service_role;

CREATE OR REPLACE FUNCTION public.market_edition_reserve_budget(p_route text, p_caller text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp
SET lock_timeout = '2s'
AS $$
DECLARE
  source text;
  cost integer;
  minute_limit integer;
  day_limit integer;
  caller_short_limit integer;
  caller_day_limit integer;
  checked_at timestamptz;
  minute_start timestamptz;
  day_start timestamptz;
  caller_start timestamptz;
  minute_spend integer;
  day_spend integer;
  caller_short_spend integer;
  caller_day_spend integer;
  oldest_minute timestamptz;
  oldest_day timestamptz;
  oldest_caller_short timestamptz;
  oldest_caller_day timestamptz;
  retry_at timestamptz;
BEGIN
  IF p_caller IS NULL OR p_caller !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid market budget caller';
  END IF;
  IF p_route IN ('quote', 'news', 'analysts', 'search') THEN
    source := 'finnhub';
    cost := 1;
    minute_limit := 40;
    day_limit := 1000;
    caller_short_limit := 20;
    caller_day_limit := 120;
  ELSIF p_route IN ('fundamentals', 'peers') THEN
    source := 'fmp';
    -- Fundamentals calls eight APIs. Peers can call one list and
    -- four APIs for each of six companies.
    cost := CASE WHEN p_route = 'fundamentals' THEN 8 ELSE 25 END;
    minute_limit := 55;
    day_limit := 220;
    caller_short_limit := 40;
    caller_day_limit := 75;
  ELSE
    RAISE EXCEPTION 'Invalid market budget route';
  END IF;

  -- Everyone sharing a provider key must pass the same checks and reserve
  -- the full route cost within one transaction, before any upstream request.
  PERFORM pg_advisory_xact_lock(1981128610, CASE source WHEN 'finnhub' THEN 1 ELSE 2 END);
  checked_at := clock_timestamp();
  minute_start := checked_at - interval '1 minute';
  day_start := checked_at - interval '24 hours';
  caller_start := checked_at - interval '10 minutes';

  SELECT coalesce(sum(r.units) FILTER (WHERE r.reserved_at > minute_start), 0),
         coalesce(sum(r.units), 0),
         coalesce(sum(r.units) FILTER (WHERE r.caller = p_caller AND r.reserved_at > caller_start), 0),
         coalesce(sum(r.units) FILTER (WHERE r.caller = p_caller), 0),
         min(r.reserved_at) FILTER (WHERE r.reserved_at > minute_start),
         min(r.reserved_at),
         min(r.reserved_at) FILTER (WHERE r.caller = p_caller AND r.reserved_at > caller_start),
         min(r.reserved_at) FILTER (WHERE r.caller = p_caller)
    INTO minute_spend, day_spend, caller_short_spend, caller_day_spend,
         oldest_minute, oldest_day, oldest_caller_short, oldest_caller_day
    FROM public.market_edition_budget_reservations r
    WHERE r.provider = source AND r.reserved_at > day_start;

  retry_at := greatest(
    CASE WHEN minute_spend + cost > minute_limit THEN oldest_minute + interval '1 minute' END,
    CASE WHEN day_spend + cost > day_limit THEN oldest_day + interval '24 hours' END,
    CASE WHEN caller_short_spend + cost > caller_short_limit THEN oldest_caller_short + interval '10 minutes' END,
    CASE WHEN caller_day_spend + cost > caller_day_limit THEN oldest_caller_day + interval '24 hours' END
  );
  IF retry_at IS NOT NULL THEN
    RETURN jsonb_build_object('allowed', false, 'retryAfterMs', greatest(1, ceil(extract(epoch FROM retry_at - checked_at) * 1000)));
  END IF;

  DELETE FROM public.market_edition_budget_reservations
    WHERE provider = source AND reserved_at <= day_start;
  INSERT INTO public.market_edition_budget_reservations (provider, caller, units, reserved_at)
    VALUES (source, p_caller, cost, checked_at);
  RETURN jsonb_build_object('allowed', true, 'retryAfterMs', 0);
END;
$$;

REVOKE ALL ON FUNCTION public.market_edition_reserve_budget(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.market_edition_reserve_budget(text, text) TO service_role;
COMMIT;
