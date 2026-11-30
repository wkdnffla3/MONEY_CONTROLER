-- 할 일 아침 푸시 예약 (선택)
-- 먼저: 009_report_schedule.sql (함수 주소·웹훅 비밀 값을 Vault 에 넣는 부분을 같이 씀), 023, push-notify 함수 재배포
-- SQL Editor 에서 그대로 Run (바꿀 값 없음, 여러 번 실행해도 안전)
--
-- 매시간 함수를 부르고, 함수가 "지금이 그 기기의 알림 시각(🔔 알림 설정, 처음엔 오전 8시, 기기 시간대)"인 기기에만
-- 오늘까지이거나 지난 할 일을 모아 하나로 보냄. 할 일이 없으면 보내지 않음.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.send_todo_push() returns void
language plpgsql security definer set search_path = public as $$
declare
  u text;
  s text;
begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_notify_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'push_webhook_secret';
  if u is null or s is null then
    raise exception '009_report_schedule.sql 을 먼저 실행해 함수 주소·비밀 값을 저장해 주세요';
  end if;
  perform net.http_post(
    url := u,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', s),
    body := jsonb_build_object('type', 'TODO'),
    timeout_milliseconds := 60000
  );
end $$;
-- 앱(로그인 사용자·익명)에서는 호출 못 하게
revoke all on function public.send_todo_push() from public, anon, authenticated;

-- 매시 정각. 같은 이름으로 다시 실행하면 덮어씀
select cron.schedule('ledger-todo', '0 * * * *', $$select public.send_todo_push()$$);

-- 바로 시험해 보려면 (알림 시각이 지금 시인 기기에만 옴):
--   select public.send_todo_push();
-- 예약 끄기:
--   select cron.unschedule('ledger-todo');
