-- 027 할 일 추가 설정 + 028 시각·담당 푸시 (러너가 009 → 027 → 028 을 먼저 적용)
create temp table out(n serial, name text, ok bool, detail text);
grant all on out to authenticated, anon; grant usage on sequence out_n_seq to authenticated, anon;
create or replace function pg_temp.chk(name text, ok bool, detail text default '') returns void language sql as $$ insert into out(name,ok,detail) values (name, coalesce(ok,false), detail) $$;
create or replace function pg_temp.fails(name text, q text, codes text[]) returns void language plpgsql as $$
begin begin execute q; perform pg_temp.chk(name, false, '성공함'); exception when others then perform pg_temp.chk(name, sqlstate = any(codes), sqlstate || ' ' || sqlerrm); end; end $$;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-00000000000a','a@x.com'),('00000000-0000-0000-0000-00000000000b','b@x.com') on conflict do nothing;

select pg_temp.chk('1. 5분마다 예약', (select schedule from cron.job where jobname='ledger-todo-at') = '*/5 * * * *');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false); set role authenticated;
insert into todos(id,user_id,title,due,opts) values ('a','00000000-0000-0000-0000-00000000000a','약',current_date,'{"at":"19:00"}');
select pg_temp.chk('2. opts 저장, 버전 1', (select opts->>'at'='19:00' and version=1 from todos where id='a'));
update todos set opts='{"at":"20:00"}' where id='a';
select pg_temp.chk('3. opts 를 바꾸면 버전이 오름', (select version=2 from todos where id='a'));
select pg_temp.fails('4. 배열 거절', $q$update todos set opts='[]' where id='a'$q$, array['23514']);
select pg_temp.fails('5. 너무 크면 거절', $q$update todos set opts=jsonb_build_object('x', repeat('a',33000)) where id='a'$q$, array['23514']);
select pg_temp.fails('6. 보낸 기록은 앱에서 못 봄', 'select * from todo_push_log', array['42501']);
select pg_temp.fails('7. 예약 함수는 앱에서 호출 불가', 'select public.send_todo_alarms()', array['42501']);
select pg_temp.fails('8. 트리거 함수는 앱에서 호출 불가', 'select public.notify_todo_assign()', array['42501','0A000']);
reset role;
select pg_temp.chk('9. 푸시 켠 기기가 없으면 담당을 정해도 부르지 않음', (select count(*) from net.calls)=0);
select public.send_todo_alarms();
select pg_temp.chk('10. 푸시 켠 기기가 없으면 시각 푸시도 부르지 않음', (select count(*) from net.calls)=0);
insert into push_subscriptions(user_id,account_id,device_id,endpoint,p256dh,auth)
  values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000a','d','https://fcm.googleapis.com/fcm/send/x', repeat('p',87), repeat('a',22));
select public.send_todo_alarms();
select pg_temp.chk('11. 알림 시각이 있으면 TODO_AT', (select count(*)=1 and bool_and(body->>'type'='TODO_AT' and headers->>'x-webhook-secret' is not null) from net.calls));
delete from net.calls; update todos set done=true where id='a';
select public.send_todo_alarms();
select pg_temp.chk('12. 끝낸 것만 있으면 부르지 않음', (select count(*)=0 from net.calls));

set role authenticated;
insert into todos(id,user_id,title,member_id,opts) values ('b','00000000-0000-0000-0000-00000000000a','청소','m2','{"by":"m1"}');
insert into todos(id,user_id,title) values ('c','00000000-0000-0000-0000-00000000000a','공동');
reset role;
select pg_temp.chk('13. 담당이 있는 새 할 일만 TODO_ASSIGN', (select count(*)=1 and bool_and(body->>'type'='TODO_ASSIGN' and body->'record'->>'member_id'='m2' and body->'old_record'='null'::jsonb) from net.calls));
delete from net.calls;
set role authenticated;
update todos set title='대청소', done=true, opts='{"by":"m2"}' where id='b';
reset role;
select pg_temp.chk('14. 담당이 그대로면 부르지 않음', (select count(*)=0 from net.calls));
set role authenticated;
update todos set member_id='m1' where id='b';
update todos set opts='{"turn":["m1","m2"]}' where id='b';
reset role;
select pg_temp.chk('15. 담당·번갈아를 바꾸면 이전 값과 함께', (select count(*)=2 and bool_or(body->'old_record'->>'member_id'='m2') from net.calls));
delete from net.calls;
set role authenticated;
select pg_temp.chk('16. 복원: opts 도 되살림', (public.restore_todos('[{"id":"z","title":"복원","member_id":"m2","opts":{"by":"m1","goal":"week"},"due":"2026-12-06"},{"id":"y","title":"빈값","opts":null}]','[]')->>'todos_added')='2');
select pg_temp.chk('16-2. opts 값, 빈 값은 null', (select opts->>'goal' from todos where id='z')='week' and (select opts is null from todos where id='y'));
select pg_temp.chk('17. 복원: 덮어쓰기', (public.restore_todos('[{"id":"z","title":"복원","due":"2026-12-06","opts":{"goal":"month"}}]','[]',true)->>'todos_updated')='1');
select pg_temp.chk('17-2. 덮어쓴 값', (select opts->>'goal' from todos where id='z')='month');
reset role;
select pg_temp.chk('18. 복원은 담당 알림을 보내지 않음', (select count(*)=0 from net.calls));
select set_config('ledger.skip_log', '', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false); set role authenticated;
select pg_temp.chk('19. 다른 가계부에서는 안 보임', (select count(*)=0 from todos));
reset role;
insert into todo_push_log(id,user_id,sent_at) values ('old','00000000-0000-0000-0000-00000000000a', now()-interval '4 days'),('new','00000000-0000-0000-0000-00000000000a', now());
select public.send_todo_alarms();
select pg_temp.chk('20. 3일 지난 보낸 기록만 지움', (select array_agg(id)='{new}' from todo_push_log));
delete from vault.secrets;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false); set role authenticated;
insert into todos(id,user_id,title,member_id) values ('q','00000000-0000-0000-0000-00000000000a','저장','m2');
select pg_temp.chk('21. 비밀 값이 없어도 저장은 됨', (select count(*)=1 from todos where id='q'));
reset role;
\i :migration
\i :mig028
select pg_temp.chk('22. 다시 실행해도 안전, 값 그대로', (select opts->>'goal' from todos where id='z')='month' and (select count(*)=1 from cron.job where jobname='ledger-todo-at'));
delete from auth.users where id='00000000-0000-0000-0000-00000000000a';
select pg_temp.chk('23. 탈퇴하면 보낸 기록도 지워짐', (select count(*)=0 from todo_push_log));

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,100) from out order by n;
select count(*) filter (where ok) || '/' || count(*) from out;
