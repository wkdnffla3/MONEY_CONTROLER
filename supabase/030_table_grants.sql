-- 030: 테이블 접근 권한을 직접 줌 (2026-05-30 이후 만든 Supabase 프로젝트용)
-- 예전 Supabase 는 새 테이블에 접근 권한을 자동으로 줬지만, 이제는 직접 주지 않으면 로그인한 사용자도
-- "permission denied for table transactions" (42501)로 막힘. 021 이후 테이블은 각 파일에서 이미 줬고, 여기는 그전 테이블.
-- 필요 조건: 010. 여러 번 실행해도 안전. 예전에 만든 프로젝트엔 이미 있는 권한이라 실행하지 않아도 되고, 실행해도 달라지지 않음.
-- 어떤 줄을 볼 수 있는지는 예전처럼 RLS 규칙이 정함 (권한을 줘도 남의 가계부는 안 보임). anon 에는 주지 않음

grant select, insert, update, delete on
  public.transactions, public.settings, public.shopping_items, public.push_subscriptions to authenticated;
grant select on public.activity_log to authenticated;                    -- 기록은 DB 트리거만 씀
grant select, insert, delete on public.tx_comments to authenticated;     -- 댓글은 수정 없음
-- ledger_members·ledger_invites 는 앱이 직접 읽고 쓰지 않음 (함수로만) → authenticated 에 주지 않음

grant all on
  public.transactions, public.settings, public.shopping_items, public.push_subscriptions, public.activity_log,
  public.tx_comments, public.ledger_members, public.ledger_invites to service_role;

notify pgrst, 'reload schema';
