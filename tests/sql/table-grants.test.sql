-- 030 테이블 권한: 권한을 자동으로 주지 않는 새 Supabase 프로젝트에서도 로그인한 사용자가 쓸 수 있고, 줄 권한 이상은 없음
create temp table out(n serial, name text, ok bool, detail text);
create or replace function pg_temp.chk(name text, ok bool, detail text default '') returns void language sql as $$ insert into out(name,ok,detail) values (name, coalesce(ok,false), detail) $$;
create or replace function pg_temp.privs(r text, t text) returns text language sql as $$
  select coalesce(string_agg(p, ',' order by p), '') from unnest(array['DELETE','INSERT','SELECT','UPDATE']) p where has_table_privilege(r, 'public.' || t, p) $$;

\i :migration
\i :migration

select pg_temp.chk('로그인한 사용자: ' || t, pg_temp.privs('authenticated', t) = want, pg_temp.privs('authenticated', t))
  from (values ('transactions', 'DELETE,INSERT,SELECT,UPDATE'), ('settings', 'DELETE,INSERT,SELECT,UPDATE'), ('shopping_items', 'DELETE,INSERT,SELECT,UPDATE'),
    ('push_subscriptions', 'DELETE,INSERT,SELECT,UPDATE'), ('activity_log', 'SELECT'), ('tx_comments', 'DELETE,INSERT,SELECT'),
    ('ledger_members', ''), ('ledger_invites', ''), ('pay_devices', ''), ('todos', 'DELETE,INSERT,SELECT,UPDATE'), ('todo_checks', 'DELETE,INSERT,SELECT,UPDATE'),
    ('todo_push_log', ''), ('board_posts', 'DELETE,INSERT,SELECT'), ('board_comments', 'DELETE,INSERT,SELECT')) v(t, want);
select pg_temp.chk('로그인 전(anon)은 없음: ' || tablename, pg_temp.privs('anon', tablename) = '', pg_temp.privs('anon', tablename)) from pg_tables where schemaname = 'public';
select pg_temp.chk('서버 함수(service_role): ' || tablename, pg_temp.privs('service_role', tablename) = 'DELETE,INSERT,SELECT,UPDATE') from pg_tables where schemaname = 'public';
select pg_temp.chk('RLS 켜짐: ' || relname, relrowsecurity) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r';

-- 실제로 써 보기: A 는 저장·읽기, B 에게는 안 보임
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
set role authenticated;
insert into transactions(id, user_id, type, amount, category, memo, date, created_at) values ('g1', '00000000-0000-0000-0000-00000000000a', 'expense', 1000, '식비', '', '2026-12-29', 1);
insert into settings(user_id, budget) values ('00000000-0000-0000-0000-00000000000a', 5);
select count(*) as a_sees from transactions \gset
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select count(*) as b_sees from transactions \gset
reset role;
select pg_temp.chk('A 는 저장하고 읽음', :a_sees = 1);
select pg_temp.chk('B 에게는 A 의 내역이 안 보임', :b_sees = 0);
select n, case when ok then 'PASS' else 'FAIL' end, name, detail from out order by n;
