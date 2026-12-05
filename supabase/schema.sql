-- Crowd-sourced kacha bazar prices.
--
-- The app is static-first: visitors read prices from `/data/prices.json`,
-- which the nightly sync publishes. This table is the one part that is
-- live — it is where a shopper's price report lands the moment they submit
-- it, and where the next sync picks it up to fold into the static snapshot.
--
-- Run this once in the Supabase SQL editor, then set the two env vars:
--
--   VITE_SUPABASE_URL      — Project Settings → API → Project URL
--   VITE_SUPABASE_ANON_KEY — Project Settings → API → anon public key
--
-- The anon key is a *public* key by design: it is safe to ship in the
-- client bundle, and the policies below are what actually protect the
-- data. That is why the policies are narrow — anyone may insert a report,
-- and anyone may read the recent ones, but nobody may update or delete.

create table if not exists public.kacha_bazar_reports (
  id uuid primary key default gen_random_uuid(),
  product_id text not null,
  area text not null,
  bazar_name text,
  price numeric not null check (price > 0 and price < 100000),
  note text,
  created_at timestamptz not null default now()
);

comment on table public.kacha_bazar_reports is
  'Crowd-reported kacha bazar prices, merged into the static snapshot by the nightly sync.';

-- The sync reads the last 7 days for every product, so the index is on
-- (product_id, created_at desc) — it serves that query exactly.
create index if not exists kacha_bazar_reports_product_created_idx
  on public.kacha_bazar_reports (product_id, created_at desc);

-- ------------------------------------------------------------------
-- Row Level Security
-- ------------------------------------------------------------------
--
-- RLS is what makes the anon key safe to ship. With it enabled, every
-- statement is checked against the policies below — and an empty policy
-- set means an empty table, which is the safe default.

alter table public.kacha_bazar_reports enable row level security;

-- Anyone may report a price. The check constraint on `price` already
-- rejects nonsense, so an open insert policy is not a data hazard.
create policy "public can insert reports"
  on public.kacha_bazar_reports
  for insert
  to anon, authenticated
  with check (true);

-- Anyone may read reports from the last 14 days. Older rows are not
-- interesting — a price from three weeks ago is not a price today — and
-- limiting the window keeps the public read surface small.
--
-- The window is enforced in the policy rather than only in the query, so
-- it holds for every client, including one that crafts its own request.
create policy "public can read recent reports"
  on public.kacha_bazar_reports
  for select
  to anon, authenticated
  using (created_at >= now() - interval '14 days');

-- No update and no delete policies are created on purpose. A report is a
-- claim about a moment in time; letting it be edited in place would make
-- the record unfalsifiable. A wrong report is corrected by the next
-- report, and discarded by the sync's outlier filter.
