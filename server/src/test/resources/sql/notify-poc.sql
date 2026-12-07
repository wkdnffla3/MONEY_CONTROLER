-- 0단계 시험 4: 바뀐 줄의 ID 만 알리는 트리거 (시험용, 아직 schema.sql 에는 넣지 않음 — 5단계에서 새 번호 업데이트로)
create or replace function public.ledger_notify() returns trigger language plpgsql as $$
declare r record;
begin
  r := coalesce(new, old);
  perform pg_notify('ledger_changes', json_build_object(
    'table', tg_table_name, 'op', tg_op, 'id', r.id, 'ledger', r.user_id)::text);
  return null;
end $$;
drop trigger if exists ledger_notify on public.transactions;
create trigger ledger_notify after insert or update or delete on public.transactions
  for each row execute function public.ledger_notify();
