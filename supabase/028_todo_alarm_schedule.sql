-- 028: 할 일 시각 지정 푸시 예약 + 담당 지정 푸시 (선택)
-- 먼저: 009_report_schedule.sql (함수 주소·비밀 값), 027, push-notify 함수 재배포
-- SQL Editor 에서 그대로 Run (바꿀 값 없음, 여러 번 실행해도 안전). 웹훅을 따로 만들 필요 없음

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 1. 5분마다: 알림 시각을 정한 할 일이 있는 가계부에 푸시를 켠 기기가 있을 때만 함수를 부름
create or replace function public.send_todo_alarms() returns void
language plpgsql security definer set search_path = public as $$
declare
  u text;
  s text;
begin
  delete from todo_push_log where sent_at < now() - interval '3 days';
  if not exists (
    select 1 from todos t
     where t.opts is not null
       and (t.opts ->> 'at' is not null or t.opts -> 'ex' is not null)
       and (t.rule is not null or (not t.done and t.due between current_date - 2 and current_date + 3))
       and exists (select 1 from push_subscriptions p where p.user_id = t.user_id)
  ) then return; end if;
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_notify_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'push_webhook_secret';
  if u is null or s is null then
    raise exception '009_report_schedule.sql 을 먼저 실행해 함수 주소·비밀 값을 저장해 주세요';
  end if;
  perform net.http_post(
    url := u,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', s),
    body := jsonb_build_object('type', 'TODO_AT'),
    timeout_milliseconds := 60000
  );
end $$;
revoke all on function public.send_todo_alarms() from public, anon, authenticated;
select cron.schedule('ledger-todo-at', '*/5 * * * *', $$select public.send_todo_alarms()$$);

-- 2. 담당이 새로 정해지면 함수를 부름 (누구에게 보낼지는 함수가 정함). 실패해도 할 일 저장은 막지 않음
create or replace function public.notify_todo_assign() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  u text;
  s text;
begin
  if current_setting('ledger.skip_log', true) = 'restore' then return null; end if;
  if new.member_id is null and new.opts is null then return null; end if;
  if tg_op = 'UPDATE' and new.member_id is not distinct from old.member_id
     and (new.opts -> 'turn') is not distinct from (old.opts -> 'turn')
     and (new.opts -> 'ex') is not distinct from (old.opts -> 'ex') then return null; end if;
  if not exists (select 1 from push_subscriptions p where p.user_id = new.user_id) then return null; end if;
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_notify_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'push_webhook_secret';
  if u is null or s is null then return null; end if;
  perform net.http_post(
    url := u,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', s),
    body := jsonb_build_object('type', 'TODO_ASSIGN', 'record', to_jsonb(new), 'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) end),
    timeout_milliseconds := 10000
  );
  return null;
exception when others then
  return null;
end $$;
revoke all on function public.notify_todo_assign() from public, anon, authenticated;
drop trigger if exists notify_todo_assign on public.todos;
create trigger notify_todo_assign after insert or update on public.todos
  for each row execute function public.notify_todo_assign();

-- 바로 시험해 보려면 (지금부터 15분 전 안에 알림 시각이 지난 할 일만 감):
--   select public.send_todo_alarms();
-- 끄기:
--   select cron.unschedule('ledger-todo-at');
--   drop trigger notify_todo_assign on public.todos;
