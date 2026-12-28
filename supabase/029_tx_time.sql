-- 029: 내역 시각(시·분·초) transactions.tx_time + 예전 내역을 입력한 순간으로 채우기 + 백업 복원에 시각 추가
-- Supabase 대시보드 → SQL Editor 에 붙여넣고 Run (여러 번 실행해도 안전, 014·017 이후)
-- 실행 전에도 앱은 동작해요 (시각만 빼고 저장, 이 파일을 실행하면 그때까지의 내역은 입력한 순간으로 채워짐)

-- 1. 시각 칸 (없으면 날짜만 있는 내역)
alter table public.transactions add column if not exists tx_time time(0);

-- 2. 시각이 없는 내역은 입력한 순간(created_at, 한국 시간)으로 채움.
--    한 번에 모든 줄이 바뀌므로 변경 기록·버전 트리거는 잠시 끔 (기록이 쌓이거나 다른 기기에서 충돌로 보이지 않게)
do $$
declare
  has_log boolean := exists (select 1 from pg_trigger where tgname = 'log_transactions' and tgrelid = 'public.transactions'::regclass);
  has_ver boolean := exists (select 1 from pg_trigger where tgname = 'version_transactions' and tgrelid = 'public.transactions'::regclass);
begin
  if has_log then alter table public.transactions disable trigger log_transactions; end if;
  if has_ver then alter table public.transactions disable trigger version_transactions; end if;
  update public.transactions
     set tx_time = (to_timestamp(created_at / 1000.0) at time zone 'Asia/Seoul')::time(0)
   where tx_time is null and created_at > 0;
  if has_log then alter table public.transactions enable trigger log_transactions; end if;
  if has_ver then alter table public.transactions enable trigger version_transactions; end if;
end $$;

-- 3. 백업 복원: 014 와 같고 tx_time 만 추가 (예전 백업처럼 시각이 없으면 새 줄은 입력한 순간, 덮어쓰기는 지금 시각 유지)
create or replace function public.restore_backup(p_tx jsonb, p_items jsonb, p_overwrite boolean default false)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  lid uuid := public.current_ledger();
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  tx_added int := 0; tx_updated int := 0; tx_skipped int := 0;
  it_added int := 0; it_updated int := 0; it_skipped int := 0;
begin
  if auth.uid() is null or lid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  p_tx := coalesce(p_tx, '[]'::jsonb); p_items := coalesce(p_items, '[]'::jsonb);
  if jsonb_typeof(p_tx) <> 'array' or jsonb_typeof(p_items) <> 'array' then raise exception 'bad_payload' using errcode = '22023'; end if;
  if jsonb_array_length(p_tx) > 1000 or jsonb_array_length(p_items) > 1000 then raise exception 'too_many' using errcode = '22023'; end if;

  perform set_config('ledger.skip_log', 'restore', true);

  -- 내역
  create temp table if not exists _rb_tx (
    id text, type text, amount bigint, category text, memo text, date date, member_id text,
    tags jsonb, card_id text, inst_months smallint, created_at bigint, tx_time time(0)
  ) on commit drop;
  truncate _rb_tx;
  insert into _rb_tx select distinct on (x.id) x.* from jsonb_to_recordset(p_tx) as x(
    id text, type text, amount bigint, category text, memo text, date date, member_id text,
    tags jsonb, card_id text, inst_months smallint, created_at bigint, tx_time time(0)) where x.id is not null;

  with ins as (
    insert into transactions (id, user_id, type, amount, category, memo, date, member_id, tags, card_id, inst_months, created_at, tx_time)
    select id, lid, type, amount, category, coalesce(memo, ''), date, member_id, coalesce(tags, '[]'::jsonb), card_id,
           coalesce(inst_months, 1), coalesce(created_at, now_ms),
           coalesce(tx_time, (to_timestamp(coalesce(created_at, now_ms) / 1000.0) at time zone 'Asia/Seoul')::time(0))
      from _rb_tx
    on conflict (id) do nothing
    returning 1)
  select count(*) into tx_added from ins;

  if p_overwrite then
    with upd as (
      update transactions t set type = s.type, amount = s.amount, category = s.category, memo = coalesce(s.memo, ''),
             date = s.date, member_id = s.member_id, tags = coalesce(s.tags, '[]'::jsonb), card_id = s.card_id,
             inst_months = coalesce(s.inst_months, 1), created_at = coalesce(s.created_at, t.created_at), tx_time = coalesce(s.tx_time, t.tx_time)
        from _rb_tx s
       where t.id = s.id and t.user_id = lid
         and (t.type, t.amount, t.category, t.memo, t.date, t.member_id, t.tags, t.card_id, t.inst_months, t.tx_time)
             is distinct from
             (s.type, s.amount, s.category, coalesce(s.memo, ''), s.date, s.member_id, coalesce(s.tags, '[]'::jsonb), s.card_id, coalesce(s.inst_months, 1), coalesce(s.tx_time, t.tx_time))
      returning 1)
    select count(*) into tx_updated from upd;
  end if;
  select count(*) into tx_skipped from _rb_tx s
   where not exists (select 1 from transactions t where t.id = s.id and t.user_id = lid);

  -- 장보기 물품
  create temp table if not exists _rb_it (
    id text, name text, qty integer, price bigint, category text, member_id text, memo text,
    checked boolean, status text, paid bigint, tx_id text, bought_at date, created_at bigint
  ) on commit drop;
  truncate _rb_it;
  insert into _rb_it select distinct on (x.id) x.* from jsonb_to_recordset(p_items) as x(
    id text, name text, qty integer, price bigint, category text, member_id text, memo text,
    checked boolean, status text, paid bigint, tx_id text, bought_at date, created_at bigint) where x.id is not null;

  with ins as (
    insert into shopping_items (id, user_id, name, qty, price, category, member_id, memo, checked, status, paid, tx_id, bought_at, created_at)
    select id, lid, name, coalesce(qty, 1), coalesce(price, 0), category, member_id, coalesce(memo, ''), coalesce(checked, false),
           coalesce(status, 'todo'), paid, tx_id, bought_at, coalesce(created_at, now_ms)
      from _rb_it
    on conflict (id) do nothing
    returning 1)
  select count(*) into it_added from ins;

  if p_overwrite then
    with upd as (
      update shopping_items t set name = s.name, qty = coalesce(s.qty, 1), price = coalesce(s.price, 0), category = s.category,
             member_id = s.member_id, memo = coalesce(s.memo, ''), checked = coalesce(s.checked, false), status = coalesce(s.status, 'todo'),
             paid = s.paid, tx_id = s.tx_id, bought_at = s.bought_at, created_at = coalesce(s.created_at, t.created_at)
        from _rb_it s
       where t.id = s.id and t.user_id = lid
         and (t.name, t.qty, t.price, t.category, t.member_id, t.memo, t.checked, t.status, t.paid, t.tx_id, t.bought_at)
             is distinct from
             (s.name, coalesce(s.qty, 1), coalesce(s.price, 0), s.category, s.member_id, coalesce(s.memo, ''), coalesce(s.checked, false),
              coalesce(s.status, 'todo'), s.paid, s.tx_id, s.bought_at)
      returning 1)
    select count(*) into it_updated from upd;
  end if;
  select count(*) into it_skipped from _rb_it s
   where not exists (select 1 from shopping_items t where t.id = s.id and t.user_id = lid);

  perform set_config('ledger.skip_log', 'off', true);
  return jsonb_build_object(
    'tx_added', tx_added, 'tx_updated', tx_updated, 'tx_skipped', tx_skipped,
    'items_added', it_added, 'items_updated', it_updated, 'items_skipped', it_skipped);
end $$;
revoke all on function public.restore_backup(jsonb, jsonb, boolean) from public, anon;
grant execute on function public.restore_backup(jsonb, jsonb, boolean) to authenticated;

notify pgrst, 'reload schema';
