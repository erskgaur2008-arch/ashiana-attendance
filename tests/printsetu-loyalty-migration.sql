DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;

CREATE TABLE public.qr_print_stations (
  id uuid PRIMARY KEY
);
CREATE TABLE public.qr_print_jobs (
  id uuid PRIMARY KEY,
  station_id uuid NOT NULL REFERENCES public.qr_print_stations(id),
  status text NOT NULL,
  source_type text NOT NULL DEFAULT 'CUSTOMER_UPLOAD',
  phone text,
  loyalty_phone_hash text
);
CREATE TABLE public.qr_print_loyalty_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES public.qr_print_stations(id) ON DELETE CASCADE,
  phone_hash text NOT NULL,
  eligible_print_count integer NOT NULL DEFAULT 0 CHECK (eligible_print_count >= 0),
  free_prints_earned integer NOT NULL DEFAULT 0 CHECK (free_prints_earned >= 0),
  free_prints_redeemed integer NOT NULL DEFAULT 0 CHECK (free_prints_redeemed >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(station_id, phone_hash)
);
\i supabase/migrations/20261224130000_printsetu_loyalty_idempotency.sql

INSERT INTO public.qr_print_stations(id) VALUES ('00000000-0000-0000-0000-000000000001');
INSERT INTO public.qr_print_loyalty_accounts(station_id, phone_hash, eligible_print_count, free_prints_earned, free_prints_redeemed)
VALUES ('00000000-0000-0000-0000-000000000001', repeat('a',64), 9, 1, 0);

INSERT INTO public.qr_print_jobs(id, station_id, status, source_type, phone, loyalty_phone_hash)
VALUES
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','UPLOADING','CUSTOMER_UPLOAD','9999999999',repeat('a',64)),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001','PRINTED','CUSTOMER_UPLOAD','9999999999',repeat('a',64));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.qr_print_jobs, public.qr_print_loyalty_accounts, public.qr_print_loyalty_redemptions, public.qr_print_loyalty_earnings TO service_role;
SET ROLE service_role;
DO $$
DECLARE r jsonb; redeemed integer; earned integer; count_now integer;
BEGIN
  r := public.printsetu_reserve_loyalty_reward('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011',repeat('a',64));
  IF (r->>'reserved')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'first reward reservation failed: %', r; END IF;
  r := public.printsetu_reserve_loyalty_reward('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011',repeat('a',64));
  IF (r->>'reserved')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'idempotent reservation retry failed: %', r; END IF;
  SELECT free_prints_redeemed INTO redeemed FROM public.qr_print_loyalty_accounts WHERE phone_hash=repeat('a',64);
  IF redeemed <> 1 THEN RAISE EXCEPTION 'duplicate reservation changed balance more than once: %', redeemed; END IF;

  PERFORM public.printsetu_release_loyalty_reward('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011');
  PERFORM public.printsetu_release_loyalty_reward('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011');
  SELECT free_prints_redeemed INTO redeemed FROM public.qr_print_loyalty_accounts WHERE phone_hash=repeat('a',64);
  IF redeemed <> 0 THEN RAISE EXCEPTION 'release was not idempotent: %', redeemed; END IF;

  UPDATE public.qr_print_jobs SET status='PRINTING' WHERE id='00000000-0000-0000-0000-000000000011';
  r := public.printsetu_reserve_loyalty_reward('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011',repeat('a',64));
  IF (r->>'reserved')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'reward re-reservation failed: %', r; END IF;
  UPDATE public.qr_print_jobs SET status='PRINTED' WHERE id='00000000-0000-0000-0000-000000000011';
  PERFORM public.printsetu_settle_loyalty_reward('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011');
  PERFORM public.printsetu_settle_loyalty_reward('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011');
  SELECT free_prints_redeemed INTO redeemed FROM public.qr_print_loyalty_accounts WHERE phone_hash=repeat('a',64);
  IF redeemed <> 1 THEN RAISE EXCEPTION 'settlement changed reward balance incorrectly: %', redeemed; END IF;

  r := public.printsetu_record_loyalty_earning('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012',repeat('a',64),10);
  IF (r->>'recorded')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'loyalty earning failed: %', r; END IF;
  r := public.printsetu_record_loyalty_earning('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012',repeat('a',64),10);
  IF (r->>'recorded')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'loyalty earning retry was not idempotent: %', r; END IF;
  SELECT eligible_print_count, free_prints_earned INTO count_now, earned FROM public.qr_print_loyalty_accounts WHERE phone_hash=repeat('a',64);
  IF count_now <> 10 OR earned <> 2 THEN RAISE EXCEPTION 'loyalty counters incorrect: count %, earned %', count_now, earned; END IF;
END $$;
RESET ROLE;
