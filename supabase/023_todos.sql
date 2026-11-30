-- 023: 할 일(To Do List) — 가계부를 함께 쓰는 사람끼리 같이 보는 할 일 목록
-- 필요 조건: 008 (공유 가계부 current_ledger). 017·021·022 없이도 실행됨. 여러 번 실행해도 안전.
-- 앱은 이 파일 없이도 동작 (할 일 화면에 안내만, 미리 적은 할 일은 기기에 보관됐다가 실행 후 올라감)

create table if not exists public.todos (
  id           text primary key check (char_length(id) between 1 and 64),          -- 앱이 만듦 (다시 보내도 한 줄)
  user_id      uuid not null references auth.users (id) on delete cascade,          -- 어느 가계부
  title        text not null check (char_length(title) <= 100 and char_length(btrim(title)) >= 1),
  memo         text not null default '' check (char_length(memo) <= 200),
  due          date,
  member_id    text check (member_id is null or char_length(member_id) between 1 and 64), -- 담당 (없으면 공동)
  done         boolean not null default false,
  done_at      bigint check (done_at is null or done_at between 0 and 9007199254740991),  -- 완료한 시각 (ms)
  created_at   bigint not null default 0 check (created_at between 0 and 9007199254740991),
  version      bigint not null default 1
);
create index if not exists todos_ledger_idx on public.todos (user_id);

-- 동시에 고칠 때 덮어쓰기 방지 (017 과 같은 방식): 내용이 바뀔 때만 +1, 앱이 직접 못 바꿈
create or replace function public.bump_todo_version() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.version := 1; return new; end if;
  if (to_jsonb(new) - 'version') = (to_jsonb(old) - 'version') then new.version := old.version;
  else new.version := old.version + 1; end if;
  return new;
end $$;
revoke all on function public.bump_todo_version() from public, anon, authenticated;
drop trigger if exists version_todos on public.todos;
create trigger version_todos before insert or update on public.todos
  for each row execute function public.bump_todo_version();

alter table public.todos enable row level security;
drop policy if exists "ledger todos" on public.todos;
create policy "ledger todos" on public.todos for all
  using (user_id = (select public.current_ledger()))
  with check (user_id = (select public.current_ledger()));

-- 로그인 없이는 아무것도 못 함
revoke all on public.todos from anon;
revoke all on public.todos from authenticated;
grant select, insert, update, delete on public.todos to authenticated;
grant all on public.todos to service_role;

do $$ begin
  alter publication supabase_realtime add table public.todos;
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
