-- 2026-05-30 이후 만든 Supabase 프로젝트 흉내: 새 테이블에 접근 권한을 자동으로 주지 않음
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
