-- 카드 결제일 알림 예약 (선택)
-- 먼저: 009_report_schedule.sql 을 실행해 둘 것 (함수 주소·웹훅 비밀 값을 Vault 에 넣는 부분을 같이 씀), push-notify 함수 재배포
-- SQL Editor 에서 그대로 Run (바꿀 값 없음, 여러 번 실행해도 안전)
--
-- 보내는 시각 (한국 시간): 매일 오전 9시. 결제일이 2일 남은 카드가 있으면 청구 예정 금액을 알려요.
-- 각 기기의 🔔 알림 설정에서 "카드 결제일"을 끄면 그 기기는 받지 않아요.
-- (예산 초과 알림은 새 내역 웹훅으로 보내므로 이 파일이 필요 없어요)

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.send_card_due_push() returns void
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
    body := jsonb_build_object('type', 'CARD_DUE'),
    timeout_milliseconds := 60000
  );
end $$;
-- 앱(로그인 사용자·익명)에서는 호출 못 하게
revoke all on function public.send_card_due_push() from public, anon, authenticated;

-- cron 시각은 UTC 기준: UTC 0시 = 한국 오전 9시. 같은 이름으로 다시 실행하면 덮어씀
select cron.schedule('ledger-card-due', '0 0 * * *', $$select public.send_card_due_push()$$);

-- 바로 시험해 보려면 (결제일이 2일 남은 카드가 있으면 지금 옴):
--   select public.send_card_due_push();
-- 예약 끄기:
--   select cron.unschedule('ledger-card-due');
