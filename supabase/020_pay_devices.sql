-- 020: 카드 알림 자동 저장 — 안드로이드 앱(android/)을 "연결 키"로 가계부에 연결
-- 필요 조건: 008 (공유 가계부 ledger_members). 여러 번 실행해도 안전.
--
-- 흐름
--  1) 안드로이드 앱이 무작위 연결 키(64자리 16진수)를 만들어 가계부 웹앱을 #paylink=<키> 로 엶
--  2) 로그인한 웹앱이 사람에게 확인받고 create_pay_device(키, 기기 이름, 누가) → 키의 해시만 저장 (키 자체는 저장 안 함)
--  3) 안드로이드 앱은 결제 알림이 오면 키와 알림 글을 Edge Function(pay-save)에 보냄
--     → 함수(service_role)가 pay_device_auth(키)로 기기·가계부를 확인하고 내역을 저장
--  비밀번호는 안드로이드 앱에 들어가지 않음. 키는 웹앱 "카드 알림 자동 저장"에서 언제든 끊을 수 있음(연결 끊기 = 행 삭제)
--  가계부는 저장할 때마다 계정의 지금 가계부(current_ledger 와 같은 규칙)로 정함 → 공유 가계부에 참여·나가기를 따라감

create table if not exists public.pay_devices (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references auth.users(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 30),
  person_id    text check (person_id is null or char_length(person_id) between 1 and 64),
  token_hash   text not null unique check (char_length(token_hash) = 64),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  day          date,
  day_count    int not null default 0
);
create index if not exists pay_devices_account_idx on public.pay_devices (account_id);
alter table public.pay_devices enable row level security;
-- 정책 없음 + 권한 회수: 앱(anon·authenticated)은 이 표를 직접 읽거나 쓸 수 없음. 아래 함수로만
revoke all on public.pay_devices from public, anon, authenticated;
grant all on public.pay_devices to service_role;

create or replace function public.pay_token_hash(p_token text) returns text
language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;
revoke all on function public.pay_token_hash(text) from public, anon, authenticated;

-- 웹앱: 이 계정에 기기 연결 (같은 키로 다시 부르면 이름·사람만 고침 → 다시 눌러도 안전). 계정당 최대 5대
create or replace function public.create_pay_device(p_token text, p_name text, p_person text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  h text;
  nm text := btrim(coalesce(p_name, ''));
  d public.pay_devices;
  new_id uuid;
begin
  if me is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then raise exception 'bad_token' using errcode = '22023'; end if;
  if char_length(nm) not between 1 and 30 then raise exception 'bad_name' using errcode = '22023'; end if;
  if p_person is not null and char_length(p_person) not between 1 and 64 then raise exception 'bad_person' using errcode = '22023'; end if;
  h := public.pay_token_hash(p_token);
  select * into d from public.pay_devices where token_hash = h;
  if found then
    if d.account_id <> me then raise exception 'token_taken' using errcode = '22023'; end if;
    update public.pay_devices set name = nm, person_id = p_person where id = d.id;
    return d.id;
  end if;
  perform pg_advisory_xact_lock(hashtext('pay_devices:' || me::text));
  if (select count(*) from public.pay_devices where account_id = me) >= 5 then
    raise exception 'too_many_devices' using errcode = '54000';
  end if;
  insert into public.pay_devices (account_id, name, person_id, token_hash) values (me, nm, p_person, h) returning id into new_id;
  return new_id;
end $$;

-- 웹앱: 내 계정에 연결된 기기 목록 (키·해시는 돌려주지 않음)
create or replace function public.list_pay_devices()
returns table (id uuid, name text, person_id text, created_at timestamptz, last_used_at timestamptz)
language sql stable security definer set search_path = public as $$
  select d.id, d.name, d.person_id, d.created_at, d.last_used_at
  from public.pay_devices d where d.account_id = auth.uid() order by d.created_at;
$$;

-- 웹앱: 연결 끊기 (내 계정의 기기만). 끊으면 그 키로는 더 저장할 수 없음
create or replace function public.delete_pay_device(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  delete from public.pay_devices where id = p_id and account_id = auth.uid();
  return found;
end $$;

-- Edge Function(pay-save, service_role 전용): 키 → 기기·지금 가계부. 틀린 키면 0줄.
-- p_count = true 면 하루 저장 횟수를 세고 한도(p_limit)를 넘으면 rate_limited
create or replace function public.pay_device_auth(p_token text, p_count boolean default true, p_limit int default 200)
returns table (device_id uuid, account_id uuid, ledger_id uuid, person_id text, name text)
language plpgsql security definer set search_path = public as $$
declare
  d public.pay_devices;
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return; end if;
  select * into d from public.pay_devices x where x.token_hash = public.pay_token_hash(p_token) for update;
  if not found then return; end if;
  if p_count and d.day = today and d.day_count >= p_limit then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  update public.pay_devices x set last_used_at = now(),
    day = case when p_count then today else x.day end,
    day_count = case when not p_count then x.day_count when x.day = today then x.day_count + 1 else 1 end
  where x.id = d.id;
  return query select d.id, d.account_id,
    coalesce((select m.ledger_id from public.ledger_members m where m.user_id = d.account_id), d.account_id),
    d.person_id, d.name;
end $$;

revoke all on function public.create_pay_device(text, text, text) from public, anon;
revoke all on function public.list_pay_devices() from public, anon;
revoke all on function public.delete_pay_device(uuid) from public, anon;
revoke all on function public.pay_device_auth(text, boolean, int) from public, anon, authenticated;
grant execute on function public.create_pay_device(text, text, text) to authenticated;
grant execute on function public.list_pay_devices() to authenticated;
grant execute on function public.delete_pay_device(uuid) to authenticated;
grant execute on function public.pay_device_auth(text, boolean, int) to service_role;
grant execute on function public.pay_token_hash(text) to service_role;

notify pgrst, 'reload schema';
