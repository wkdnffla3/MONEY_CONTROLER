-- 029 내역 시각: 칸 추가·여러 번 실행, 예전 내역을 입력한 순간(한국 시간)으로 채움(변경 기록·버전 그대로), 잘못된 시각 거절, 백업 복원
\set A '00000000-0000-0000-0000-00000000000a'
\set B '00000000-0000-0000-0000-00000000000b'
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

-- 시각 없는 예전 내역 (1798434245000 = 2026-12-28 05:04:05 UTC = 한국 14:04:05) + 이미 시각이 있는 내역
insert into transactions(id,user_id,type,amount,category,memo,date,created_at) values
  ('old', :'A', 'expense', 1000, '식비', '점심', '2026-12-28', 1798434245000),
  ('zero', :'A', 'expense', 1000, '식비', '', '2026-12-28', 0);
insert into transactions(id,user_id,type,amount,category,memo,date,created_at,tx_time) values
  ('has', :'A', 'expense', 2000, '식비', '저녁', '2026-12-28', 1798434245000, '19:30:15');
update transactions set tx_time = null where id in ('old', 'zero');
select version as v_old from transactions where id = 'old' \gset
delete from activity_log;

-- 여러 번 실행해도 안전
\i :migration
\i :migration

select pg_temp.chk('1. 시각 없던 내역은 입력한 순간(한국 시간)으로', (select tx_time::text from transactions where id = 'old') = '14:04:05',
  (select coalesce(tx_time::text, 'null') from transactions where id = 'old'));
select pg_temp.chk('2. 이미 있던 시각은 그대로', (select tx_time::text from transactions where id = 'has') = '19:30:15');
select pg_temp.chk('3. 입력 시각을 모르는 줄(created_at 0)은 비워 둠', (select tx_time is null from transactions where id = 'zero'));
select pg_temp.chk('4. 채우면서 변경 기록이 쌓이지 않음', (select count(*) from activity_log) = 0, (select count(*) from activity_log)::text);
select pg_temp.chk('5. 채우면서 버전이 바뀌지 않음 (다른 기기에서 충돌로 안 보임)', (select version from transactions where id = 'old') = :v_old);
select pg_temp.chk('6. 트리거는 다시 켜짐', (select count(*) from pg_trigger where tgrelid = 'public.transactions'::regclass
  and tgname in ('log_transactions', 'version_transactions') and tgenabled = 'O') = 2);

-- 앱에서 시각 저장·수정
insert into ledger_members(user_id, ledger_id) values (:'B', :'A');
select pg_temp.as_user(:'B');
insert into transactions(id,user_id,type,amount,category,memo,date,created_at,tx_time) values ('new', :'A', 'expense', 500, '식비', '', '2026-12-28', 1, '07:08:09');
update transactions set tx_time = '23:59:59' where id = 'old';
reset role;
select pg_temp.chk('7. 공유 참여자가 시각을 넣고 고칠 수 있음', (select string_agg(tx_time::text, ',' order by id) from transactions where id in ('new', 'old')) = '07:08:09,23:59:59');
select pg_temp.chk('8. 시각 수정은 변경 기록에 남음', (select count(*) from activity_log where row_id = 'old' and action = 'update'
  and before->>'tx_time' = '14:04:05' and after->>'tx_time' = '23:59:59') = 1);
select pg_temp.rejects('9. 없는 시각은 거절', $q$insert into transactions(id,user_id,type,amount,category,memo,date,tx_time) values ('bad','00000000-0000-0000-0000-00000000000a','expense',1,'식비','','2026-12-28','25:00:00')$q$, '22008');

-- 백업 복원: 시각 있는 백업 / 시각 없는 예전 백업
\set tx '[{"id":"r1","type":"expense","amount":1,"category":"식비","memo":"","date":"2026-12-01","created_at":1798434245000,"tx_time":"06:07:08"},{"id":"r2","type":"expense","amount":2,"category":"식비","memo":"","date":"2026-12-01","created_at":1798434245000},{"id":"has","type":"expense","amount":2000,"category":"식비","memo":"저녁","date":"2026-12-28","created_at":1798434245000}]'
select pg_temp.as_user(:'A');
select restore_backup(:'tx'::jsonb, '[]'::jsonb, true) as r1 \gset
reset role;
select pg_temp.chk('10. 복원: 백업의 시각 그대로', (select tx_time::text from transactions where id = 'r1') = '06:07:08');
select pg_temp.chk('11. 복원: 시각 없는 예전 백업은 입력한 순간으로', (select tx_time::text from transactions where id = 'r2') = '14:04:05');
select pg_temp.chk('12. 덮어쓰기: 시각 없는 백업은 지금 시각을 지우지 않고, 바뀐 게 없으면 수정 0건',
  (select tx_time::text from transactions where id = 'has') = '19:30:15' and (:'r1'::jsonb->>'tx_updated')::int = 0, :'r1');
\set tx2 '[{"id":"has","type":"expense","amount":2000,"category":"식비","memo":"저녁","date":"2026-12-28","created_at":1798434245000,"tx_time":"20:00:00"}]'
select pg_temp.as_user(:'A');
select restore_backup(:'tx2'::jsonb, '[]'::jsonb, true) as r2 \gset
reset role;
select pg_temp.chk('13. 덮어쓰기: 시각이 다른 백업은 시각을 되돌림', (select tx_time::text from transactions where id = 'has') = '20:00:00' and (:'r2'::jsonb->>'tx_updated')::int = 1, :'r2');

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,100) from out order by n;
select count(*) filter (where ok) || '/' || count(*) from out;
