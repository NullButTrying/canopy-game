-- CANOPY ARCADE backend (Supabase PostgreSQL)
-- Run this entire file in Supabase Dashboard -> SQL Editor -> New query.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null default 'Player' check (char_length(username) between 1 and 18),
  coins integer not null default 0 check (coins >= 0),
  games_played integer not null default 0 check (games_played >= 0),
  wins integer not null default 0 check (wins >= 0),
  best_reaction_ms integer,
  daily_last_claim date,
  daily_streak integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.game_results (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null,
  coins_awarded integer not null,
  won boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.inventory (
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id text not null check (item_id in ('sparkle','midnight','clover')),
  purchased_at timestamptz not null default now(),
  primary key(user_id,item_id)
);

alter table public.profiles enable row level security;
alter table public.game_results enable row level security;
alter table public.inventory enable row level security;

drop policy if exists "Profiles are publicly readable" on public.profiles;
create policy "Profiles are publicly readable" on public.profiles for select using (true);
drop policy if exists "Users can update their own profile name" on public.profiles;
create policy "Users can update their own profile name" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists "Users can read their own inventory" on public.inventory;
create policy "Users can read their own inventory" on public.inventory for select using (auth.uid() = user_id);
drop policy if exists "Users can read their own game results" on public.game_results;
create policy "Users can read their own game results" on public.game_results for select using (auth.uid() = user_id);

create or replace function public.create_canopy_profile()
returns trigger language plpgsql security definer set search_path = public
as $$
declare chosen_name text;
begin
  chosen_name := coalesce(nullif(left(trim(new.raw_user_meta_data->>'username'),18),''), split_part(new.email,'@',1), 'Player');
  insert into public.profiles(id,username) values(new.id,chosen_name)
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists canopy_user_created on auth.users;
create trigger canopy_user_created after insert on auth.users
for each row execute procedure public.create_canopy_profile();

create or replace function public.record_game_result(p_coins integer, p_won boolean, p_best_reaction_ms integer default null)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); awarded integer := greatest(0,least(coalesce(p_coins,0),100));
begin
  if uid is null then raise exception 'Sign in required'; end if;
  update public.profiles
  set coins = coins + awarded,
      games_played = games_played + 1,
      wins = wins + case when coalesce(p_won,false) then 1 else 0 end,
      best_reaction_ms = case when p_best_reaction_ms between 1 and 10000
        then least(coalesce(best_reaction_ms,p_best_reaction_ms),p_best_reaction_ms)
        else best_reaction_ms end
  where id = uid;
  insert into public.game_results(user_id,game,coins_awarded,won)
  values(uid,'arcade',awarded,coalesce(p_won,false));
  return jsonb_build_object('coins_awarded',awarded);
end; $$;

create or replace function public.claim_daily_bonus()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); p public.profiles%rowtype; today date := (now() at time zone 'utc')::date; streak integer; reward integer;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  select * into p from public.profiles where id=uid for update;
  if p.daily_last_claim=today then raise exception 'You have already claimed today’s reward'; end if;
  streak := case when p.daily_last_claim=today-1 then least(p.daily_streak+1,7) else 1 end;
  reward := 25 + streak*5;
  update public.profiles set coins=coins+reward,daily_last_claim=today,daily_streak=streak where id=uid;
  return jsonb_build_object('coins_awarded',reward,'streak',streak);
end; $$;

create or replace function public.purchase_cosmetic(p_item_id text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); cost integer;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  cost := case p_item_id when 'sparkle' then 100 when 'midnight' then 150 when 'clover' then 75 else null end;
  if cost is null then raise exception 'Unknown store item'; end if;
  update public.profiles set coins=coins-cost where id=uid and coins>=cost;
  if not found then raise exception 'Not enough coins'; end if;
  insert into public.inventory(user_id,item_id) values(uid,p_item_id);
  return jsonb_build_object('success',true,'message','Purchased and saved to your account.');
exception when unique_violation then
  raise exception 'You already own this item';
end; $$;

create or replace view public.leaderboard as
select username,coins,wins from public.profiles order by coins desc,wins desc limit 50;

grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.leaderboard to anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.inventory, public.game_results to authenticated;
grant execute on function public.record_game_result(integer,boolean,integer) to authenticated;
grant execute on function public.claim_daily_bonus() to authenticated;
grant execute on function public.purchase_cosmetic(text) to authenticated;
