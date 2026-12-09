-- Tekalna Steza Pro — vklop RLS (NE zaženi na produkciji, dokler ni pripravljen prehod na prijavo).
-- Zaženi v Supabase: SQL Editor → New query → prilepi → Run.
-- Ta datoteka se iz repozitorija NE izvede sama.

-- Aplikacija danes uporablja javni publishable ključ brez Supabase Auth.
-- Ko je RLS vklopljen in ni politike za vlogo anon, ta ključ ne more več brati niti pisati.
-- Priporočilo: dodaj Supabase Auth, stolpec user_id uuid references auth.users(id)
-- in zamenjaj spodnje politike z using (auth.uid() = user_id).
-- Politika "authenticated sme vse" je samo vmesni korak: vsak prijavljeni uporabnik
-- še vedno vidi vse vrstice, anonimni obiskovalec pa ne.

alter table if exists public.profiles enable row level security;
alter table if exists public.workouts enable row level security;
alter table if exists public.routes enable row level security;
alter table if exists public.interval_programs enable row level security;

revoke all on table public.profiles from anon;
revoke all on table public.workouts from anon;
revoke all on table public.routes from anon;
revoke all on table public.interval_programs from anon;

grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.workouts to authenticated;
grant select, insert, update, delete on table public.routes to authenticated;
grant select, insert, update, delete on table public.interval_programs to authenticated;

drop policy if exists profiles_authenticated_all on public.profiles;
create policy profiles_authenticated_all on public.profiles
  for all to authenticated
  using (true)
  with check (true);

drop policy if exists workouts_authenticated_all on public.workouts;
create policy workouts_authenticated_all on public.workouts
  for all to authenticated
  using (true)
  with check (true);

drop policy if exists routes_authenticated_all on public.routes;
create policy routes_authenticated_all on public.routes
  for all to authenticated
  using (true)
  with check (true);

drop policy if exists interval_programs_authenticated_all on public.interval_programs;
create policy interval_programs_authenticated_all on public.interval_programs
  for all to authenticated
  using (true)
  with check (true);

-- Aplikacija ne pošilja več gravity_pct in impact_saved_kg (bila sta konstanti).
-- Če sta stolpca NOT NULL brez privzete vrednosti, vstavljanje vadb pade, dokler to ne poženeš.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'workouts' and column_name = 'gravity_pct'
  ) then
    execute 'alter table public.workouts alter column gravity_pct drop not null';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'workouts' and column_name = 'impact_saved_kg'
  ) then
    execute 'alter table public.workouts alter column impact_saved_kg drop not null';
  end if;
end $$;
