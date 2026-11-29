-- 019 저축 목표: goals 칸 제한, 칸별 버전, save_setting
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create temp table out(n serial, name text, ok bool, detail text);
grant all on out to authenticated, anon; grant usage on sequence out_n_seq to authenticated, anon;
create or replace function pg_temp.chk(name text, ok bool, detail text default '') returns void language sql as $$ insert into out(name,ok,detail) values (name, coalesce(ok,false), detail) $$;

insert into ledger_members(user_id, ledger_id) values (:'B', :'A');

select pg_temp.as_user(:'A');
select save_setting('goals', '[{"id":"g1","name":"여행","target":2000000,"base":0,"since":"2026-11-01"}]'::jsonb, 0) as v1 \gset
reset role;
select pg_temp.chk('1. save_setting 으로 목표 저장 → 버전 1', :v1 = 1 and (select goals -> 0 ->> 'name' from settings where user_id = :'A') = '여행');

-- 공유 참여자도 같은 목표를 보고 고침
select pg_temp.as_user(:'B');
select jsonb_array_length(goals) as n from settings \gset
select save_setting('goals', '[{"id":"g1","name":"여행","target":3000000,"base":0,"since":"2026-11-01"}]'::jsonb, 1) as v2 \gset
reset role;
select pg_temp.chk('2. 공유 참여자도 보고 고침 → 버전 2', :n = 1 and :v2 = 2 and (select (goals -> 0 ->> 'target')::int from settings where user_id = :'A') = 3000000);

select pg_temp.as_user(:'A');
do $$ begin
  begin perform save_setting('goals', '[]'::jsonb, 1); perform pg_temp.chk('3. 옛 버전으로 저장하면 version_conflict', false);
  exception when sqlstate 'LV409' then perform pg_temp.chk('3. 옛 버전으로 저장하면 version_conflict', true); end;
end $$;
reset role;

-- 21개는 거절
do $$ begin
  begin
    update settings set goals = (select jsonb_agg(jsonb_build_object('id', 'g' || i)) from generate_series(1, 21) i) where user_id = '00000000-0000-0000-0000-00000000000a';
    perform pg_temp.chk('4. 목표 21개는 거절', false);
  exception when check_violation then perform pg_temp.chk('4. 목표 21개는 거절', true); end;
end $$;

-- 다른 칸을 바꿔도 goals 버전은 그대로
update settings set budget = 100 where user_id = :'A';
select pg_temp.chk('5. 다른 칸을 바꿔도 goals 버전은 그대로', (select (ver ->> 'goals')::int from settings where user_id = :'A') = 2);

-- 다른 가계부(C)는 못 봄
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select count(*) as c from settings where user_id = :'A' \gset
reset role;
select pg_temp.chk('6. 다른 사람은 목표를 못 봄', :c = 0);

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,100) from out order by n;
select count(*) filter (where ok) || '/' || count(*) from out;
