-- 020 카드 알림 자동 저장: 기기 연결 키, 목록·끊기, Edge Function 전용 확인 함수, 하루 한도
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
\set C '00000000-0000-0000-0000-00000000000c'
\set K1 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
\set K2 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.as_service() returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', '', false); execute 'set role service_role'; end $$;
create temp table out(n serial, name text, ok bool, detail text);
grant all on out to authenticated, anon, service_role; grant usage on sequence out_n_seq to authenticated, anon, service_role;
create or replace function pg_temp.chk(name text, ok bool, detail text default '') returns void language sql as $$ insert into out(name,ok,detail) values (name, coalesce(ok,false), detail) $$;

-- 1. 연결: 키의 해시만 저장
select pg_temp.as_user(:'A');
select create_pay_device(:'K1', ' 내 폰 ', 'm1') as d1 \gset
select create_pay_device(:'K1', '갤럭시', 'm2') as d1b \gset
reset role;
select pg_temp.chk('1. 연결하면 키 대신 해시만 저장, 같은 키로 다시 부르면 이름만 고침',
  :'d1' = :'d1b' and (select count(*) from pay_devices) = 1
  and (select name || '/' || person_id from pay_devices) = '갤럭시/m2'
  and (select token_hash from pay_devices) <> :'K1' and (select char_length(token_hash) from pay_devices) = 64);

-- 2. 잘못된 키·이름, 다른 계정이 같은 키
select pg_temp.as_user(:'A');
do $$ begin
  begin perform create_pay_device('짧은키', '폰'); perform pg_temp.chk('2a. 형식이 틀린 키는 거절', false);
  exception when sqlstate '22023' then perform pg_temp.chk('2a. 형식이 틀린 키는 거절', true); end;
  begin perform create_pay_device(repeat('c', 64), '   '); perform pg_temp.chk('2b. 빈 이름은 거절', false);
  exception when sqlstate '22023' then perform pg_temp.chk('2b. 빈 이름은 거절', true); end;
end $$;
select pg_temp.as_user(:'B');
do $$ begin
  begin perform create_pay_device(repeat('a', 64), '남의 키'); perform pg_temp.chk('2c. 다른 계정의 키는 가져갈 수 없음', false);
  exception when sqlstate '22023' then perform pg_temp.chk('2c. 다른 계정의 키는 가져갈 수 없음', true); end;
end $$;
reset role;

-- 3. 계정당 5대
select pg_temp.as_user(:'A');
select create_pay_device(repeat(x, 64), '폰' || x) from unnest(array['1','2','3','4']) x;
do $$ begin
  begin perform create_pay_device(repeat('5', 64), '여섯째'); perform pg_temp.chk('3. 계정당 최대 5대', false);
  exception when sqlstate '54000' then perform pg_temp.chk('3. 계정당 최대 5대', true); end;
end $$;
select count(*) as mine from list_pay_devices() \gset
reset role;
select pg_temp.chk('4. 목록은 내 기기만 (키·해시 없음)', :mine = 5);

-- 5. 앱은 표를 직접 못 보고, 확인 함수도 못 부름
select pg_temp.as_user(:'A');
do $$ begin
  begin perform 1 from pay_devices; perform pg_temp.chk('5a. 앱은 pay_devices 를 직접 읽을 수 없음', false);
  exception when insufficient_privilege then perform pg_temp.chk('5a. 앱은 pay_devices 를 직접 읽을 수 없음', true); end;
  begin perform pay_device_auth(repeat('a', 64)); perform pg_temp.chk('5b. 앱은 pay_device_auth 를 부를 수 없음', false);
  exception when insufficient_privilege then perform pg_temp.chk('5b. 앱은 pay_device_auth 를 부를 수 없음', true); end;
end $$;
reset role;
set role anon;
do $$ begin
  begin perform create_pay_device(repeat('9', 64), '익명'); perform pg_temp.chk('5c. 로그인 안 하면 연결 불가', false);
  exception when insufficient_privilege then perform pg_temp.chk('5c. 로그인 안 하면 연결 불가', true); end;
end $$;
reset role;

-- 6. Edge Function(service_role): 맞는 키 → 기기·가계부, 틀린 키 → 0줄
select pg_temp.as_service();
select ledger_id as l1, person_id as p1 from pay_device_auth(:'K1') \gset
select count(*) as wrong from pay_device_auth(:'K2') \gset
reset role;
select pg_temp.chk('6. 맞는 키는 기기의 가계부·사람, 틀린 키는 없음', :'l1' = :'A' and :'p1' = 'm2' and :wrong = 0
  and (select day_count from pay_devices where id = :'d1') = 1 and (select last_used_at is not null from pay_devices where id = :'d1'));

-- 7. 공유 가계부에 참여하면 그 가계부로 저장
select pg_temp.as_user(:'B');
select create_pay_device(:'K2', 'B 폰') as d2 \gset
reset role;
insert into ledger_members(user_id, ledger_id) values (:'B', :'C');
select pg_temp.as_service();
select ledger_id as l2 from pay_device_auth(:'K2', false) \gset
reset role;
select pg_temp.chk('7. 공유 가계부에 참여한 계정 → 그 가계부, p_count=false 는 횟수를 안 셈',
  :'l2' = :'C' and (select day_count from pay_devices where id = :'d2') = 0);

-- 8. 하루 한도
select pg_temp.as_service();
select count(*) from pay_device_auth(:'K2', true, 2);
select count(*) from pay_device_auth(:'K2', true, 2);
do $$ begin
  begin perform pay_device_auth(repeat('b', 64), true, 2); perform pg_temp.chk('8. 하루 한도를 넘으면 rate_limited', false);
  exception when sqlstate '54000' then perform pg_temp.chk('8. 하루 한도를 넘으면 rate_limited', true); end;
end $$;
reset role;

-- 9. 끊기: 내 기기만, 끊으면 그 키로는 안 됨
select pg_temp.as_user(:'B');
select delete_pay_device(:'d1') as other \gset
reset role;
select pg_temp.as_user(:'A');
select delete_pay_device(:'d1') as mine_del \gset
reset role;
select pg_temp.as_service();
select count(*) as after from pay_device_auth(:'K1') \gset
reset role;
select pg_temp.chk('9. 남의 기기는 못 끊고, 끊은 키로는 저장 불가', not :'other'::boolean and :'mine_del'::boolean and :after = 0);

-- 10. 계정을 지우면 기기도 지워짐
delete from auth.users where id = :'B';
select pg_temp.chk('10. 계정 삭제 → 연결 기기도 삭제', (select count(*) from pay_devices where id = :'d2') = 0);

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,100) from out order by n;
select count(*) filter (where ok) || '/' || count(*) from out;
