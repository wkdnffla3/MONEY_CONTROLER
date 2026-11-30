-- 021: 게시판 — 가계부를 함께 쓰는 사람끼리 주제(글)를 올리고 의견(댓글)을 남김
-- 필요 조건: 008 (공유 가계부 current_ledger). 여러 번 실행해도 안전. 앱은 이 파일 없이도 동작(게시판 화면에 안내만).
--
-- 읽기·쓰기: 같은 가계부만. 수정·삭제: 쓴 사람만. 글을 지우면 달린 의견도 함께 지워짐
-- author_name 은 앱이 보낸 값이라 믿지 않음 → 화면·알림은 계정에 연결된 사람 이름을 보여 줌 (tx_comments 와 같음)

create table if not exists public.board_posts (
  id           text primary key check (char_length(id) between 1 and 64),
  user_id      uuid not null references auth.users (id) on delete cascade,  -- 어느 가계부
  author       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name  text not null check (char_length(author_name) between 1 and 20),
  title        text not null check (char_length(title) <= 60 and char_length(btrim(title)) >= 1),
  body         text not null default '' check (char_length(body) <= 2000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz,
  unique (id, user_id)
);
create index if not exists board_posts_ledger_idx on public.board_posts (user_id, created_at);
create index if not exists board_posts_author_idx on public.board_posts (author);

create table if not exists public.board_comments (
  id           text primary key check (char_length(id) between 1 and 64),
  user_id      uuid not null references auth.users (id) on delete cascade,  -- 어느 가계부
  post_id      text not null check (char_length(post_id) between 1 and 64),
  author       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name  text not null check (char_length(author_name) between 1 and 20),
  body         text not null check (char_length(body) <= 500 and char_length(btrim(body)) >= 1),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz,
  -- 같은 가계부의 글에만 의견을 달 수 있게 가계부까지 함께 참조
  foreign key (post_id, user_id) references public.board_posts (id, user_id) on delete cascade
);
create index if not exists board_comments_ledger_idx on public.board_comments (user_id, created_at);
create index if not exists board_comments_post_idx on public.board_comments (post_id, user_id);
create index if not exists board_comments_author_idx on public.board_comments (author);

-- 쓴 시각·고친 시각은 서버가 정함 (앱이 보낸 값 무시)
create or replace function public.board_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := null;
  else
    new.created_at := old.created_at;
    new.updated_at := old.updated_at;
    if to_jsonb(new) is distinct from to_jsonb(old) then new.updated_at := now(); end if;
  end if;
  return new;
end $$;
revoke all on function public.board_stamp() from public, anon, authenticated;
drop trigger if exists board_posts_stamp on public.board_posts;
create trigger board_posts_stamp before insert or update on public.board_posts
  for each row execute function public.board_stamp();
drop trigger if exists board_comments_stamp on public.board_comments;
create trigger board_comments_stamp before insert or update on public.board_comments
  for each row execute function public.board_stamp();

alter table public.board_posts enable row level security;
alter table public.board_comments enable row level security;

drop policy if exists "ledger board posts read" on public.board_posts;
create policy "ledger board posts read" on public.board_posts for select
  using (user_id = (select public.current_ledger()));
drop policy if exists "ledger board posts write" on public.board_posts;
create policy "ledger board posts write" on public.board_posts for insert
  with check (user_id = (select public.current_ledger()) and author = auth.uid());
drop policy if exists "own board posts update" on public.board_posts;
create policy "own board posts update" on public.board_posts for update
  using (author = auth.uid() and user_id = (select public.current_ledger()))
  with check (author = auth.uid() and user_id = (select public.current_ledger()));
drop policy if exists "own board posts delete" on public.board_posts;
create policy "own board posts delete" on public.board_posts for delete
  using (author = auth.uid() and user_id = (select public.current_ledger()));

drop policy if exists "ledger board comments read" on public.board_comments;
create policy "ledger board comments read" on public.board_comments for select
  using (user_id = (select public.current_ledger()));
drop policy if exists "ledger board comments write" on public.board_comments;
create policy "ledger board comments write" on public.board_comments for insert
  with check (user_id = (select public.current_ledger()) and author = auth.uid());
drop policy if exists "own board comments update" on public.board_comments;
create policy "own board comments update" on public.board_comments for update
  using (author = auth.uid() and user_id = (select public.current_ledger()))
  with check (author = auth.uid() and user_id = (select public.current_ledger()));
drop policy if exists "own board comments delete" on public.board_comments;
create policy "own board comments delete" on public.board_comments for delete
  using (author = auth.uid() and user_id = (select public.current_ledger()));

-- 고칠 수 있는 칸은 제목·내용뿐 (쓴 사람·이름·가계부·글 번호는 못 바꿈). 로그인 없이는 아무것도 못 함
revoke all on public.board_posts, public.board_comments from anon;
revoke update, truncate on public.board_posts, public.board_comments from authenticated;
grant select, insert, delete on public.board_posts, public.board_comments to authenticated;
grant update (title, body) on public.board_posts to authenticated;
grant update (body) on public.board_comments to authenticated;
grant all on public.board_posts, public.board_comments to service_role;

do $$ begin
  alter publication supabase_realtime add table public.board_posts;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.board_comments;
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';
