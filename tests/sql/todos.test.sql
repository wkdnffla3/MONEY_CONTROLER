-- 023 할 일: 같은 가계부만, 버전, 글자 수 제한, 로그인 없이 불가, 실시간, 여러 번 실행, 탈퇴 시 삭제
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

-- 여러 번 실행해도 안전
\i :migration
\i :migration
insert into ledger_members(user_id, ledger_id) values (:'B', :'A');

select pg_temp.as_user(:'A');
insert into todos(id, user_id, title, due, member_id, created_at, version) values ('t1', :'A', '관리비 내기', '2026-12-01', 'm1', 1, 99);
reset role;
select pg_temp.chk('1. 새 할 일은 version 1 (앱이 보낸 값 무시)', (select version from todos where id = 't1') = 1);

select pg_temp.as_user(:'B');
select pg_temp.chk('2. 참여자 B도 봄', (select count(*) from todos) = 1);
update todos set done = true, done_at = 1700000000000 where id = 't1' and version = 1;
reset role;
select pg_temp.chk('3. 참여자 B가 완료 → version 2', (select done and version = 2 from todos where id = 't1'));

select pg_temp.as_user(:'A');
with u as (update todos set title = '덮어씀' where id = 't1' and version = 1 returning 1) select count(*) as n from u \gset
update todos set done = true, version = 50 where id = 't1';
reset role;
select pg_temp.chk('4. 옛 버전으로 고치면 0줄', :n = 0 and (select title from todos where id = 't1') = '관리비 내기');
select pg_temp.chk('5. 같은 내용 다시 저장·version 직접 변경은 버전 그대로', (select version from todos where id = 't1') = 2);

select pg_temp.as_user(:'C');
select pg_temp.chk('6. 다른 가계부 C에겐 안 보임', (select count(*) from todos) = 0);
with u as (update todos set title = 'x' where id = 't1' returning 1) select count(*) as n from u \gset
with d as (delete from todos where id = 't1' returning 1) select count(*) as m from d \gset
select pg_temp.chk('7. C는 고치거나 지울 수 없음', :n = 0 and :m = 0);
select pg_temp.rejects('8. C가 A 가계부에 쓸 수 없음', format('insert into todos(id,user_id,title) values (%L,%L,%L)', 'x', :'A', 'x'), '42501');
reset role;

select pg_temp.as_user(:'A');
select pg_temp.rejects('9. 다른 가계부로 옮길 수 없음', format('update todos set user_id = %L where id = %L', :'C', 't1'), '42501');
select pg_temp.rejects('10. 빈 제목 거절', format('insert into todos(id,user_id,title) values (%L,%L,%L)', 'x', :'A', '  '), '23514');
select pg_temp.rejects('11. 제목 101자 거절', format('insert into todos(id,user_id,title) values (%L,%L,repeat(''가'',101))', 'x', :'A'), '23514');
select pg_temp.rejects('12. 메모 201자 거절', format('insert into todos(id,user_id,title,memo) values (%L,%L,''x'',repeat(''가'',201))', 'x', :'A'), '23514');
select pg_temp.rejects('13. 긴 ID 거절', format('insert into todos(id,user_id,title) values (repeat(''a'',65),%L,''x'')', :'A'), '23514');
select pg_temp.rejects('14. 같은 ID 두 번은 거절 (재전송 판단)', format('insert into todos(id,user_id,title) values (%L,%L,%L)', 't1', :'A', 'x'), '23505');
select pg_temp.rejects('15. truncate 불가', 'truncate todos', '42501');
insert into todos(id, user_id, title, memo) values ('t2', :'A', repeat('가', 100), repeat('나', 200));
reset role;
select pg_temp.chk('16. 제목 100자·메모 200자는 저장됨', exists (select 1 from todos where id = 't2'));

select set_config('request.jwt.claim.sub', '', false); set role anon;
select pg_temp.rejects('17. 로그인 없이 읽기 불가', 'select * from todos', '42501');
select pg_temp.rejects('18. 로그인 없이 쓰기 불가', format('insert into todos(id,user_id,title) values (%L,%L,%L)', 'x', :'A', 'x'), '42501');
reset role;

select pg_temp.chk('19. 실시간 목록에 들어 있음', exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'todos'));
select pg_temp.as_user(:'B');
with d as (delete from todos where id = 't1' and version = 2 returning 1) select count(*) as n from d \gset
reset role;
select pg_temp.chk('20. 참여자 B가 삭제', :n = 1);
delete from auth.users where id = :'A';
select pg_temp.chk('21. 가계부 주인 계정을 지우면 함께 지워짐', (select count(*) from todos) = 0);

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,100) from out order by n;
select count(*) filter (where ok) || '/' || count(*) from out;
