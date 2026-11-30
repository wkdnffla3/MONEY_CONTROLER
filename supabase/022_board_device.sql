-- 022: 게시판 글·의견을 쓴 기기 — 알림을 "쓴 기기만 빼고" 보내기 위함 (계정 하나를 여러 기기·사람이 함께 쓸 때)
-- 필요 조건: 021. 여러 번 실행해도 안전. 이 파일 없이도 앱·함수는 동작(예전처럼 쓴 계정의 모든 기기를 뺌)
-- 고칠 수 있는 칸(021 의 칸 권한)에 넣지 않으므로 쓴 뒤에는 못 바꿈

alter table public.board_posts add column if not exists device_id text;
alter table public.board_comments add column if not exists device_id text;

alter table public.board_posts drop constraint if exists board_posts_device_id_check;
alter table public.board_posts add constraint board_posts_device_id_check
  check (device_id is null or char_length(device_id) between 1 and 64);
alter table public.board_comments drop constraint if exists board_comments_device_id_check;
alter table public.board_comments add constraint board_comments_device_id_check
  check (device_id is null or char_length(device_id) between 1 and 64);

notify pgrst, 'reload schema';
