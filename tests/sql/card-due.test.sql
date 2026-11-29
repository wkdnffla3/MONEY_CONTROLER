-- 018 카드 결제일 알림 예약 (러너가 009 → 018 을 먼저 적용)
create temp table out(n serial, name text, ok bool, detail text);
grant all on out to authenticated, anon; grant usage on sequence out_n_seq to authenticated, anon;
create or replace function pg_temp.chk(name text, ok bool, detail text default '') returns void language sql as $$ insert into out(name,ok,detail) values (name, coalesce(ok,false), detail) $$;

select pg_temp.chk('1. 매일 UTC 0시(= 한국 오전 9시) 예약, 리포트 예약 2개는 그대로',
  (select schedule from cron.job where jobname = 'ledger-card-due') = '0 0 * * *' and (select count(*) from cron.job) = 3,
  (select string_agg(jobname||'='||schedule, ',' order by jobname) from cron.job));
select public.send_card_due_push();
select pg_temp.chk('2. 호출하면 Vault 의 주소·비밀 값으로 CARD_DUE 요청',
  (select count(*) from net.calls)=1 and (select body->>'type' from net.calls)='CARD_DUE'
  and (select headers->>'x-webhook-secret' from net.calls) is not null,
  (select body::text || ' ' || headers::text from net.calls limit 1));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false); set role authenticated;
do $$ begin begin perform public.send_card_due_push(); perform pg_temp.chk('3. 앱(로그인 사용자)에서는 호출 불가', false);
  exception when insufficient_privilege then perform pg_temp.chk('3. 앱(로그인 사용자)에서는 호출 불가', true); end; end $$;
reset role;
\i :migration
select pg_temp.chk('4. 018 을 다시 실행해도 안전 (예약 3개 그대로)', (select count(*) from cron.job)=3);
delete from vault.secrets;
do $$ begin begin perform public.send_card_due_push(); perform pg_temp.chk('5. 009 전(비밀 값 없음)이면 안내와 함께 멈춤', false);
  exception when others then perform pg_temp.chk('5. 009 전(비밀 값 없음)이면 안내와 함께 멈춤', sqlerrm like '%009%', sqlerrm); end; end $$;

select n, case when ok then 'PASS' else 'FAIL' end, name, left(detail,100) from out order by n;
select count(*) filter (where ok) || '/' || count(*) from out;
