-- 024: 반복 할 일 — 할 일에 반복 규칙(rule) 칸, 날짜별 완료·건너뛰기 기록(todo_checks)
-- 필요 조건: 023. 여러 번 실행해도 안전.
-- 앱은 이 파일 없이도 동작 (일·주·월 보기와 보통 할 일은 그대로, 미리 만든 반복 할 일은 기기에 보관됐다가 올라감)
--
-- 반복 할 일은 날짜마다 줄을 만들지 않음: 규칙 하나(todos.rule, 시작일 = due) + 처리한 날짜만 기록

alter table public.todos add column if not exists rule jsonb;
alter table public.todos drop constraint if exists todos_rule_valid;
alter table public.todos add  constraint todos_rule_valid
  check (rule is null or (jsonb_typeof(rule) = 'object' and octet_length(rule::text) <= 1000 and due is not null));

create table if not exists public.todo_checks (
  id           text primary key check (char_length(id) between 1 and 80),   -- 'tc-<할 일 ID>-<날짜>' → 여러 기기가 눌러도 한 줄
  user_id      uuid not null references auth.users (id) on delete cascade,  -- 어느 가계부
  todo_id      text not null check (char_length(todo_id) between 1 and 64), -- 할 일을 지워도 남아서 되살리면 다시 이어짐
  date         date not null,
  status       text not null default 'done' check (status in ('done', 'skip')),
  member_id    text check (member_id is null or char_length(member_id) between 1 and 64), -- 누른 사람
  checked_at   bigint not null default 0 check (checked_at between 0 and 9007199254740991)
);
create index if not exists todo_checks_ledger_idx on public.todo_checks (user_id, date);

alter table public.todo_checks enable row level security;
drop policy if exists "ledger todo checks" on public.todo_checks;
create policy "ledger todo checks" on public.todo_checks for all
  using (user_id = (select public.current_ledger()))
  with check (user_id = (select public.current_ledger()));

revoke all on public.todo_checks from anon;
revoke all on public.todo_checks from authenticated;
grant select, insert, update, delete on public.todo_checks to authenticated;
grant all on public.todo_checks to service_role;

-- 가끔, 지운 지 오래된 할 일의 기록을 정리 (30일 넘은 기록만, 호출한 사람 권한 → 같은 가계부만)
create or replace function public.clean_todo_checks() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if random() < 0.02 then
    delete from public.todo_checks c
     where c.user_id = new.user_id
       and c.checked_at < (extract(epoch from now()) * 1000)::bigint - 30::bigint * 86400000
       and not exists (select 1 from public.todos t where t.id = c.todo_id and t.user_id = c.user_id);
  end if;
  return null;
end $$;
revoke all on function public.clean_todo_checks() from public, anon, authenticated;
drop trigger if exists clean_todo_checks on public.todo_checks;
create trigger clean_todo_checks after insert on public.todo_checks
  for each row execute function public.clean_todo_checks();

do $$ begin
  alter publication supabase_realtime add table public.todo_checks;
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
