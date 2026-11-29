-- 019: 저축 목표 (예: 여행 200만 원). 가계부 하나당 최대 20개, 공유 가계부 공용
-- Supabase 대시보드 → SQL Editor 에 붙여넣고 Run (여러 번 실행해도 안전, 017 이후)
-- 실행 전에도 앱은 동작해요. 그동안 만든 목표는 기기에 보관했다가 실행하면 자동으로 올라가요.

-- 1. 설정에 목표 목록 칸
alter table public.settings add column if not exists goals jsonb not null default '[]'::jsonb;
alter table public.settings drop constraint if exists settings_goals_valid;
alter table public.settings add  constraint settings_goals_valid
  check (jsonb_typeof(goals) = 'array' and jsonb_array_length(goals) <= 20 and pg_column_size(goals) <= 16384);

-- 2. 칸별 버전(017)에 goals 추가
create or replace function public.bump_settings_ver() returns trigger
language plpgsql set search_path = public as $$
declare
  c text;
  v jsonb := case when tg_op = 'UPDATE' then coalesce(old.ver, '{}'::jsonb) else '{}'::jsonb end;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  n jsonb := to_jsonb(new);
begin
  if tg_op = 'UPDATE' then
    foreach c in array array['budget', 'members', 'recurring', 'categories', 'cat_budgets', 'cards', 'favorites', 'dismissed_subs', 'goals'] loop
      if (n -> c) is distinct from (o -> c) then
        v := jsonb_set(v, array[c], to_jsonb(coalesce((v ->> c)::bigint, 0) + 1));
      end if;
    end loop;
  end if;
  new.ver := v;
  return new;
end $$;
revoke all on function public.bump_settings_ver() from public, anon, authenticated;
drop trigger if exists version_settings on public.settings;
create trigger version_settings before insert or update on public.settings
  for each row execute function public.bump_settings_ver();

-- 3. 설정 한 칸 저장(017)에서 goals 도 받기
create or replace function public.save_setting(p_col text, p_value jsonb, p_base bigint default null) returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  lid uuid := public.current_ledger();
  cur bigint;
begin
  if auth.uid() is null or lid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_col is null or p_col not in ('budget', 'members', 'recurring', 'categories', 'cat_budgets', 'cards', 'favorites', 'dismissed_subs', 'goals') then
    raise exception 'bad_column' using errcode = '22023';
  end if;
  insert into public.settings (user_id) values (lid) on conflict (user_id) do nothing;
  select coalesce((ver ->> p_col)::bigint, 0) into cur from public.settings where user_id = lid for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_base is not null and cur <> p_base then
    raise exception 'version_conflict' using errcode = 'LV409', detail = cur::text;
  end if;
  execute format(
    'update public.settings set %1$I = (jsonb_populate_record(null::public.settings, jsonb_build_object(%1$L, $1))).%1$I where user_id = $2',
    p_col) using p_value, lid;
  select coalesce((ver ->> p_col)::bigint, 0) into cur from public.settings where user_id = lid;
  return cur;
end $$;
revoke all on function public.save_setting(text, jsonb, bigint) from public, anon;
grant execute on function public.save_setting(text, jsonb, bigint) to authenticated;

notify pgrst, 'reload schema';
