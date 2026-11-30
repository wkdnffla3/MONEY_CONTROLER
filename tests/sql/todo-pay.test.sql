-- 025 할 일 가계부 기록 칸, 백업 복원(restore_todos)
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
insert into ledger_members(user_id, ledger_id) values (:'B', :'A');

select pg_temp.as_user(:'A');
insert into todos(id, user_id, title, pay) values ('t1', :'A', '관리비', '{"amount":1000,"category":"주거"}');
select pg_temp.rejects('1. 객체가 아닌 값 거절', format('update todos set pay = %L where id = %L', '[]', 't1'), '23514');
select pg_temp.rejects('2. 큰 값 거절', format('update todos set pay = jsonb_build_object(''a'', repeat(''x'', 600)) where id = %L', 't1'), '23514');
select restore_todos('[{"id":"t1","title":"바뀜"},{"id":"n1","title":"새것","due":"2026-12-01","rule":{"freq":"day","every":1,"active":true},"pay":null},{"id":"n2","title":"보통","rule":null}]'::jsonb,
  '[{"id":"tc-n1-2026-12-01","todo_id":"n1","date":"2026-12-01","status":"skip","member_id":null,"checked_at":7}]'::jsonb, false) as r \gset
reset role;
select pg_temp.chk('3. 없는 것만 추가', (:'r'::jsonb) @> '{"todos_added":2,"todos_updated":0,"todos_skipped":0,"checks_added":1}', :'r');
select pg_temp.chk('4. 있던 것은 그대로, 가계부는 호출한 사람 것, null 은 빈 칸',
  (select title from todos where id = 't1') = '관리비'
  and (select user_id = :'A' and version = 1 and pay is null and rule is not null from todos where id = 'n1')
  and (select rule is null from todos where id = 'n2')
  and (select status = 'skip' and user_id = :'A' from todo_checks where id = 'tc-n1-2026-12-01'));

select pg_temp.as_user(:'B');
select restore_todos('[{"id":"t1","title":"바뀜","pay":{"amount":5,"category":"식비"}},{"id":"n2","title":"보통"}]'::jsonb,
  '[{"id":"tc-n1-2026-12-01","todo_id":"n1","date":"2026-12-01","status":"done","checked_at":9}]'::jsonb, true) as r2 \gset
reset role;
select pg_temp.chk('5. 참여자 B가 덮어쓰기: 다른 것만 고치고 버전 +1', (:'r2'::jsonb) @> '{"todos_added":0,"todos_updated":1}'
  and (select title = '바뀜' and version = 2 from todos where id = 't1') and (select version = 1 from todos where id = 'n2')
  and (select status from todo_checks where id = 'tc-n1-2026-12-01') = 'done', :'r2');

select pg_temp.as_user(:'C');
select restore_todos('[{"id":"t1","title":"훔침"}]'::jsonb, '[{"id":"tc-n1-2026-12-01","todo_id":"n1","date":"2026-12-01","status":"skip"}]'::jsonb, true) as r3 \gset
reset role;
select pg_temp.chk('6. 다른 가계부의 같은 ID는 건너뜀', (:'r3'::jsonb) @> '{"todos_added":0,"todos_updated":0,"todos_skipped":1,"checks_added":0}'
  and (select title from todos where id = 't1') = '바뀜' and (select status from todo_checks where id = 'tc-n1-2026-12-01') = 'done', :'r3');

select pg_temp.as_user(:'A');
select pg_temp.rejects('7. 1000건 넘으면 거절', 'select restore_todos((select jsonb_agg(jsonb_build_object(''id'', i::text)) from generate_series(1,1001) i), ''[]'', false)', '22023');
select pg_temp.rejects('8. 검사 제약 그대로 (빈 제목)', 'select restore_todos(''[{"id":"z","title":" "}]'', ''[]'', false)', '23514');
select pg_temp.rejects('9. 시작일 없는 반복 거절', 'select restore_todos(''[{"id":"z","title":"x","rule":{"freq":"day"}}]'', ''[]'', false)', '23514');
reset role;
select set_config('request.jwt.claim.sub', '', false); set role anon;
select pg_temp.rejects('10. 로그인 없이 호출 불가', 'select restore_todos(''[]'', ''[]'', false)', '42501');
reset role;

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,100) from out order by n;
select count(*) filter (where ok) || '/' || count(*) from out;
