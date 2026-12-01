-- 027: 할 일 추가 설정(todos.opts) — 주·월 목표, 알림 시각, 담당 번갈아, 이번 것만 고치기 + 시각 푸시를 보낸 기록
-- 필요 조건: 025. 여러 번 실행해도 안전.
-- 앱은 이 파일 없이도 동작 (이 기능을 쓴 할 일은 기기에 보관됐다가 올라감)

-- 1. { goal, at, before, turn, ex, by }
alter table public.todos add column if not exists opts jsonb;
alter table public.todos drop constraint if exists todos_opts_valid;
alter table public.todos add  constraint todos_opts_valid
  check (opts is null or (jsonb_typeof(opts) = 'object' and octet_length(opts::text) <= 32768));

-- 2. 시각 푸시를 이미 보낸 기기·차례 (같은 알림을 두 번 보내지 않게). 서버 함수만 씀, 3일 뒤 지움(028)
create table if not exists public.todo_push_log (
  id       text primary key,
  user_id  uuid not null references auth.users (id) on delete cascade,
  sent_at  timestamptz not null default now()
);
alter table public.todo_push_log enable row level security;
revoke all on public.todo_push_log from anon, authenticated;
grant all on public.todo_push_log to service_role;

-- 3. 백업 복원에 opts 포함 (025 와 같은 함수)
create or replace function public.restore_todos(p_todos jsonb, p_checks jsonb, p_overwrite boolean default false)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  lid uuid := public.current_ledger();
  t_added int := 0; t_updated int := 0; t_skipped int := 0; c_added int := 0;
begin
  if auth.uid() is null or lid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  perform set_config('ledger.skip_log', 'restore', true); -- 담당 지정 알림(028)을 보내지 않게 (이 요청 동안만)
  p_todos := coalesce(p_todos, '[]'::jsonb); p_checks := coalesce(p_checks, '[]'::jsonb);
  if jsonb_typeof(p_todos) <> 'array' or jsonb_typeof(p_checks) <> 'array' then raise exception 'bad_payload' using errcode = '22023'; end if;
  if jsonb_array_length(p_todos) > 1000 or jsonb_array_length(p_checks) > 1000 then raise exception 'too_many' using errcode = '22023'; end if;

  create temp table if not exists _rb_td (
    id text, title text, memo text, due date, member_id text, done boolean, done_at bigint, created_at bigint, rule jsonb, pay jsonb, opts jsonb
  ) on commit drop;
  truncate _rb_td;
  -- jsonb 'null' 은 SQL null 로
  insert into _rb_td select distinct on (x.id) x.id, x.title, coalesce(x.memo, ''), x.due, x.member_id, coalesce(x.done, false), x.done_at,
         coalesce(x.created_at, 0), nullif(x.rule, 'null'::jsonb), nullif(x.pay, 'null'::jsonb), nullif(x.opts, 'null'::jsonb)
    from jsonb_to_recordset(p_todos) as x(
      id text, title text, memo text, due date, member_id text, done boolean, done_at bigint, created_at bigint, rule jsonb, pay jsonb, opts jsonb)
   where x.id is not null;

  with ins as (
    insert into todos (id, user_id, title, memo, due, member_id, done, done_at, created_at, rule, pay, opts)
    select id, lid, title, memo, due, member_id, done, done_at, created_at, rule, pay, opts from _rb_td
    on conflict (id) do nothing
    returning 1)
  select count(*) into t_added from ins;
  if p_overwrite then
    with upd as (
      update todos t set title = s.title, memo = s.memo, due = s.due, member_id = s.member_id, done = s.done, done_at = s.done_at,
             created_at = s.created_at, rule = s.rule, pay = s.pay, opts = s.opts
        from _rb_td s
       where t.id = s.id and t.user_id = lid
         and (t.title, t.memo, t.due, t.member_id, t.done, t.done_at, t.created_at, t.rule, t.pay, t.opts)
             is distinct from (s.title, s.memo, s.due, s.member_id, s.done, s.done_at, s.created_at, s.rule, s.pay, s.opts)
      returning 1)
    select count(*) into t_updated from upd;
  end if;
  select count(*) into t_skipped from _rb_td s where not exists (select 1 from todos t where t.id = s.id and t.user_id = lid);

  create temp table if not exists _rb_tc (
    id text, todo_id text, date date, status text, member_id text, checked_at bigint
  ) on commit drop;
  truncate _rb_tc;
  insert into _rb_tc select distinct on (x.id) x.* from jsonb_to_recordset(p_checks) as x(
    id text, todo_id text, date date, status text, member_id text, checked_at bigint) where x.id is not null;
  with ins as (
    insert into todo_checks (id, user_id, todo_id, date, status, member_id, checked_at)
    select id, lid, todo_id, date, coalesce(status, 'done'), member_id, coalesce(checked_at, 0) from _rb_tc
    on conflict (id) do nothing
    returning 1)
  select count(*) into c_added from ins;
  if p_overwrite then
    update todo_checks t set status = coalesce(s.status, 'done'), member_id = s.member_id, checked_at = coalesce(s.checked_at, 0)
      from _rb_tc s
     where t.id = s.id and t.user_id = lid
       and (t.status, t.member_id, t.checked_at) is distinct from (coalesce(s.status, 'done'), s.member_id, coalesce(s.checked_at, 0));
  end if;

  return jsonb_build_object('todos_added', t_added, 'todos_updated', t_updated, 'todos_skipped', t_skipped, 'checks_added', c_added);
end $$;
revoke all on function public.restore_todos(jsonb, jsonb, boolean) from public, anon;
grant execute on function public.restore_todos(jsonb, jsonb, boolean) to authenticated;

notify pgrst, 'reload schema';
