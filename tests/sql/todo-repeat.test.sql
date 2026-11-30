-- 024 반복 할 일: 규칙 칸 제한, 날짜별 기록의 가계부 분리·고정 ID·제한, 로그인 없이 불가
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
\set C '00000000-0000-0000-0000-00000000000c'
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create temp table out(n serial, name text, ok bool, detail text);
grant all on out to authenticated, anon; grant usage on sequence out_n_seq to authenticated, anon;
create or replace function pg_temp.chk(name text, ok bool, detail text default '') returns void language sql as $$ insert into out(name,ok,detail) values (name, coalesce(ok,false), detail) $$;
create or replace function pg_temp.rejects(name text, q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then perform pg_temp.chk(name, sqlstate = want, sqlstate || ' ' || sqlerrm); return; end;
  perform pg_temp.chk(name, false, '거절되지 않음');
end $$;
\i :migration
\i :migration
-- 예전 파일(023)을 다시 실행해도 규칙 칸이 그대로
\i :mig023
insert into ledger_members(user_id, ledger_id) values (:'B', :'A');

select pg_temp.as_user(:'A');
insert into todos(id, user_id, title, due, rule) values ('t1', :'A', '약', '2026-12-01', '{"freq":"day","every":1,"active":true}');
update todos set rule = '{"freq":"day","every":2,"active":true}' where id = 't1' and version = 1;
reset role;
select pg_temp.chk('1. 규칙을 고치면 version +1', (select version = 2 and (rule->>'every')::int = 2 from todos where id = 't1'));
select pg_temp.as_user(:'A');
update todos set rule = '{"active":true,"every":2,"freq":"day"}' where id = 't1';
reset role;
select pg_temp.chk('2. 키 순서만 다른 같은 규칙은 그대로', (select version from todos where id = 't1') = 2);

select pg_temp.as_user(:'A');
select pg_temp.rejects('3. 시작일 없는 반복 거절', format('insert into todos(id,user_id,title,rule) values (%L,%L,%L,%L)', 'x', :'A', 'x', '{}'), '23514');
select pg_temp.rejects('4. 객체가 아닌 규칙 거절', format('insert into todos(id,user_id,title,due,rule) values (%L,%L,%L,%L,%L)', 'x', :'A', 'x', '2026-12-01', '[]'), '23514');
select pg_temp.rejects('5. 큰 규칙 거절', format('insert into todos(id,user_id,title,due,rule) values (%L,%L,%L,%L,jsonb_build_object(''a'', repeat(''x'', 1100)))', 'x', :'A', 'x', '2026-12-01'), '23514');
insert into todo_checks(id, user_id, todo_id, date, checked_at) values ('tc-t1-2026-12-01', :'A', 't1', '2026-12-01', 1);
reset role;

select pg_temp.as_user(:'B');
select pg_temp.chk('6. 참여자 B도 기록을 봄', (select count(*) from todo_checks) = 1);
insert into todo_checks(id, user_id, todo_id, date, status, member_id, checked_at) values ('tc-t1-2026-12-01', :'A', 't1', '2026-12-01', 'skip', 'm2', 2)
  on conflict (id) do update set status = excluded.status, member_id = excluded.member_id, checked_at = excluded.checked_at;
reset role;
select pg_temp.chk('7. 같은 날짜를 다시 눌러도 한 줄', (select count(*) = 1 and max(status) = 'skip' from todo_checks));

select pg_temp.as_user(:'C');
select pg_temp.chk('8. 다른 가계부 C에겐 안 보임', (select count(*) from todo_checks) = 0);
with u as (update todo_checks set status = 'done' returning 1) select count(*) as n from u \gset
with d as (delete from todo_checks returning 1) select count(*) as m from d \gset
select pg_temp.chk('9. C는 고치거나 지울 수 없음', :n = 0 and :m = 0);
select pg_temp.rejects('10. C가 A 가계부에 쓸 수 없음', format('insert into todo_checks(id,user_id,todo_id,date) values (%L,%L,%L,%L)', 'x', :'A', 't1', '2026-12-02'), '42501');
reset role;

select pg_temp.as_user(:'A');
select pg_temp.rejects('11. 없는 상태 거절', format('insert into todo_checks(id,user_id,todo_id,date,status) values (%L,%L,%L,%L,%L)', 'x', :'A', 't1', '2026-12-02', 'maybe'), '23514');
select pg_temp.rejects('12. 긴 ID 거절', format('insert into todo_checks(id,user_id,todo_id,date) values (repeat(''a'',81),%L,%L,%L)', :'A', 't1', '2026-12-02'), '23514');
select pg_temp.rejects('13. truncate 불가', 'truncate todo_checks', '42501');
delete from todos where id = 't1';
reset role;
select pg_temp.chk('14. 할 일을 지워도 기록은 남음 (되살리면 이어짐)', (select count(*) from todo_checks) = 1);

-- 정리 트리거: 확률(2%)이라 여러 번 넣어서 확인. 지운 할 일의 오래된 기록만 사라지고 최근 것은 남음
select pg_temp.as_user(:'A');
insert into todos(id, user_id, title, due, rule) values ('t2', :'A', '물', '2026-12-01', '{"freq":"day","every":1,"active":true}');
insert into todo_checks(id, user_id, todo_id, date, checked_at) select 'tc-t2-' || i, :'A', 't2', date '2020-01-01' + i, (extract(epoch from now()) * 1000)::bigint from generate_series(1, 2000) i;
insert into todo_checks(id, user_id, todo_id, date, checked_at) values ('old-live', :'A', 't2', '2019-01-01', 1);
insert into todo_checks(id, user_id, todo_id, date, checked_at) values ('new-gone', :'A', 'gone', '2026-12-01', (extract(epoch from now()) * 1000)::bigint);
reset role;
select pg_temp.chk('15. 오래된, 지운 할 일의 기록만 정리', not exists (select 1 from todo_checks where id = 'tc-t1-2026-12-01')
  and exists (select 1 from todo_checks where id = 'old-live') and exists (select 1 from todo_checks where id = 'new-gone')
  and (select count(*) from todo_checks where todo_id = 't2') = 2001);

select set_config('request.jwt.claim.sub', '', false); set role anon;
select pg_temp.rejects('16. 로그인 없이 읽기 불가', 'select * from todo_checks', '42501');
reset role;
select pg_temp.chk('17. 실시간 목록에 들어 있음', exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'todo_checks'));
delete from auth.users where id = :'A';
select pg_temp.chk('18. 가계부 주인 계정을 지우면 함께 지워짐', (select count(*) from todo_checks) = 0);

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,100) from out order by n;
select count(*) filter (where ok) || '/' || count(*) from out;
